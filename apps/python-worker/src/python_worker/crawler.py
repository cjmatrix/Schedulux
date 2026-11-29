import asyncio
import json
import os
import re
from urllib.parse import urlparse, urljoin, urlunparse
from pydantic import BaseModel, Field
from crawl4ai import AsyncWebCrawler, BrowserConfig, CrawlerRunConfig, CacheMode
from python_worker.queues import (
    get_redis_client,
    publish_schema_failure_event,
    publish_schema_generation_job,
)
from python_worker.tracing import get_tracer

tracer = get_tracer("crawler-worker.crawler")

try:
    from langchain_google_genai import ChatGoogleGenerativeAI
except ImportError:
    ChatGoogleGenerativeAI = None

try:
    from langchain_groq import ChatGroq
except ImportError:
    ChatGroq = None


DEFAULT_MAX_LINKS = 10
MAX_CRAWL_ATTEMPTS = 3
CRAWL_RETRY_BACKOFF_SECONDS = (5, 15)


class PermanentCrawlError(Exception):
    """Raised when a crawl failure is fatal/permanent (e.g. 404, 403, invalid domain) and should not be retried."""
    pass


browser_cfg = BrowserConfig(
    headless=True,
    verbose=False,
    user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) SchedulerCrawler/1.0",
    light_mode=True,
    text_mode=True,
    memory_saving_mode=True,
    extra_args=["--disable-dev-shm-usage", "--no-sandbox", "--disable-gpu"],
)


THEME_EXTRACTION_JS = """
try {
  const toRgb = (raw) => {
    if (!raw || typeof raw !== 'string') return null;
    const s = raw.trim();
    if (s === 'transparent' || s === 'none') return null;
    const rgbMatch = s.match(/rgba?\\((\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)(?:\\s*,\\s*([\\d.]+))?\\)/i);
    if (rgbMatch) {
      const a = rgbMatch[4] !== undefined ? parseFloat(rgbMatch[4]) : 1;
      if (a < 0.25) return null;
      return [parseInt(rgbMatch[1], 10), parseInt(rgbMatch[2], 10), parseInt(rgbMatch[3], 10)];
    }
    const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hexMatch) {
      let h = hexMatch[1];
      if (h.length === 3) h = h.split('').map((c) => c + c).join('');
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    return null;
  };
  const rgbToHex = ([r, g, b]) =>
    '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
  const isNeutral = ([r, g, b]) => {
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return spread < 22 || luma > 235 || luma < 18;
  };
  const colorScores = new Map();
  const addColor = (raw, weight) => {
    const rgb = toRgb(raw);
    if (!rgb || isNeutral(rgb)) return;
    const hex = rgbToHex(rgb);
    const prev = colorScores.get(hex) || { rgb, score: 0 };
    prev.score += weight;
    colorScores.set(hex, prev);
  };

  const metaTheme = document.querySelector('meta[name="theme-color"]')?.getAttribute('content');
  if (metaTheme) addColor(metaTheme, 25);

  const rootStyle = getComputedStyle(document.documentElement);
  for (const prop of ['--primary', '--primary-color', '--brand', '--brand-color', '--accent', '--accent-color', '--theme-color']) {
    const val = rootStyle.getPropertyValue(prop);
    if (val) addColor(val, 22);
  }

  const ctaEls = document.querySelectorAll('button, [type="submit"], [role="button"], a[class*="btn"], a[class*="button"], a[class*="cta"]');
  let ctaCount = 0;
  let detectedRadius = null;
  for (const el of ctaEls) {
    if (ctaCount++ > 35) break;
    const cs = getComputedStyle(el);
    addColor(cs.backgroundColor, 15);
    addColor(cs.borderColor, 6);
    if (!detectedRadius && cs.borderRadius) {
      const rVal = parseFloat(cs.borderRadius);
      if (!Number.isNaN(rVal) && rVal >= 2 && rVal <= 28) {
        detectedRadius = `${Math.round(Math.max(6, Math.min(24, rVal)))}px`;
      }
    }
  }

  const linkEls = document.querySelectorAll('header a, nav a, h1, h2');
  let linkCount = 0;
  for (const el of linkEls) {
    if (linkCount++ > 30) break;
    const cs = getComputedStyle(el);
    addColor(cs.color, 4);
  }

  const sorted = [...colorScores.entries()].sort((a, b) => b[1].score - a[1].score);
  const candidates = [];
  const chosenRgbs = [];
  for (const [hex, info] of sorted) {
    const tooClose = chosenRgbs.some(([r, g, b]) =>
      (r - info.rgb[0]) ** 2 + (g - info.rgb[1]) ** 2 + (b - info.rgb[2]) ** 2 < 1600
    );
    if (!tooClose) {
      candidates.push(hex);
      chosenRgbs.push(info.rgb);
      if (candidates.length >= 3) break;
    }
  }

  const bodyStyle = getComputedStyle(document.body);
  const htmlStyle = getComputedStyle(document.documentElement);
  const bgRgb = toRgb(bodyStyle.backgroundColor) || toRgb(htmlStyle.backgroundColor);
  let themeMode = 'light';
  let backgroundColor = null;
  if (bgRgb) {
    backgroundColor = rgbToHex(bgRgb);
    const bgLuma = 0.2126 * bgRgb[0] + 0.7152 * bgRgb[1] + 0.0722 * bgRgb[2];
    if (bgLuma < 95) themeMode = 'dark';
  }

  return {
    candidate_colors: candidates,
    theme_mode: themeMode,
    background_color: backgroundColor,
    border_radius: detectedRadius,
    font_family: bodyStyle.fontFamily ? bodyStyle.fontFamily.slice(0, 120) : null,
  };
} catch (e) {
  return {};
}
"""


def _build_run_config(
    wait_until: str = "domcontentloaded",
    delay_before_return_html: float = 0.1,
    js_code: str | None = None,
) -> CrawlerRunConfig:
    """Constructs a consistent CrawlerRunConfig with increased page timeout for slow JS sites."""
    return CrawlerRunConfig(
        cache_mode=CacheMode.BYPASS,
        word_count_threshold=3,
        excluded_tags=["nav", "header", "footer", "aside", "script", "style", "svg", "noscript"],
        remove_overlay_elements=True,
        remove_consent_popups=True,
        exclude_all_images=True,
        exclude_external_links=True,
        exclude_social_media_links=True,
        page_timeout=90000,
        wait_until=wait_until,
        delay_before_return_html=delay_before_return_html,
        js_code=js_code,
    )


run_cfg = _build_run_config()
homepage_run_cfg = _build_run_config(js_code=THEME_EXTRACTION_JS)
homepage_fallback_run_cfg = _build_run_config(
    wait_until="commit", delay_before_return_html=2.0, js_code=THEME_EXTRACTION_JS
)


def _extract_theme_hints(result) -> dict:
    """Safely extract candidate CSS/theme tokens from Crawl4AI's homepage js_execution_result."""
    raw = getattr(result, "js_execution_result", None)
    if not isinstance(raw, dict) or not raw.get("success"):
        return {}
    results = raw.get("results")
    if not isinstance(results, list) or not results:
        return {}
    payload = results[0]
    if not isinstance(payload, dict) or payload.get("success") is False:
        return {}
    cleaned: dict = {}
    colors = payload.get("candidate_colors")
    if isinstance(colors, list) and colors:
        cleaned["candidate_colors"] = [str(c) for c in colors[:3] if c]
    if payload.get("theme_mode") in ("light", "dark"):
        cleaned["theme_mode"] = payload["theme_mode"]
    if payload.get("border_radius"):
        cleaned["border_radius"] = str(payload["border_radius"])
    if payload.get("font_family"):
        cleaned["font_family"] = str(payload["font_family"])
    return cleaned


JUNK_REGEX = re.compile(
    r'/(privacy(-policy)?|terms(-of-service|-and-conditions)?|cookie(-policy)?|'
    r'legal|disclaimer|dmca|copyright|imprint|policy|policies|'
    r'blog|news|press|articles?|posts?|feed|tags?|categor(y|ies)|author|archives|'
    r'careers?|jobs?|work-with-us|internships?|'
    r'login|signin|sign-in|signup|sign-up|register|auth|password|account|profile|dashboard|'
    r'cart|checkout|basket|order-status|wishlist|'
    r'wp-content|wp-includes|wp-admin|wp-json|xmlrpc|cgi-bin)/?',
    re.IGNORECASE
)


class SelectedLinksSchema(BaseModel):
    selected_urls: list[str] = Field(
        default_factory=list,
        description="List of selected internal URLs most relevant for services, pricing, hours, staff, and booking."
    )


def clean_page_markdown(text: str) -> str:
    """Strips base64 payloads, markdown image embeds, comments, and excessive whitespace."""
    if not text:
        return ""
    # Strip base64 inline images
    text = re.sub(r'data:image/[^;]+;base64,[A-Za-z0-9+/=]+', '', text)
    # Strip markdown image embeds
    text = re.sub(r'!\[.*?\]\(.*?\)', '', text)
    # Strip html comments
    text = re.sub(r'<!--[\s\S]*?-->', '', text)
    # Collapse 3+ newlines into double newlines
    text = re.sub(r'\n{3,}', '\n\n', text)
    return text.strip()


def extract_and_score_candidate_links(base_url: str, raw_links: list) -> list[dict]:
    """
    Stage 1: Deterministic heuristic filtering and relevance scoring.
    Filters out media, anchors, junk paths, and ranks links by booking relevance.
    """
    parsed_base = urlparse(base_url)
    base_domain = parsed_base.netloc.lower()
    ignored_extensions = (
        '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.pdf',
        '.docx', '.zip', '.css', '.js', '.mp4', '.mp3', '.ico', '.xml', '.txt', '.json'
    )

    seen = {}
    for link in raw_links:
        href = link.get('href', '').strip()
        text = (link.get('text') or link.get('title') or '').strip()

        if not href or href.startswith(('#', 'mailto:', 'tel:', 'javascript:')):
            continue

        absolute_url = urljoin(base_url, href)
        parsed = urlparse(absolute_url)

        if parsed.netloc.lower() != base_domain:
            continue

        clean_path = parsed.path.rstrip('/')
        if not clean_path:
            continue

        if clean_path.lower().endswith(ignored_extensions):
            continue

   
        normalized_url = urlunparse((parsed.scheme, parsed.netloc, clean_path, '', '', ''))

        if normalized_url == base_url.rstrip('/'):
            continue

     
        if JUNK_REGEX.search(clean_path):
            continue

        depth = len([seg for seg in clean_path.split('/') if seg])
        score = max(0, 5 - depth)

        if normalized_url not in seen or score > seen[normalized_url]['score']:
            seen[normalized_url] = {
                'url': normalized_url,
                'path': clean_path,
                'text': text[:100],
                'score': score
            }

    candidates = sorted(seen.values(), key=lambda x: x['score'], reverse=True)
    return candidates


def filter_internal_links(base_url: str, raw_links: list) -> set:
    """Legacy compatibility helper: returns normalized non-junk internal links."""
    candidates = extract_and_score_candidate_links(base_url, raw_links)
    return {c['url'] for c in candidates}


def _get_classifier_llm():
    """Initializes a lightweight LLM for fast URL classification (Gemini or Groq)."""
    gemini_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if gemini_key and ChatGoogleGenerativeAI:
        model = os.environ.get("GEMINI_MODEL") or "gemini-2.5-flash"
        if "gemma" in model.lower():
            model = "gemini-2.5-flash"
        return ChatGoogleGenerativeAI(
            model=model,
            google_api_key=gemini_key,
            temperature=0,
            max_retries=1,
            timeout=15,
        )

    groq_key = os.environ.get("GROQ_API_KEY")
    if groq_key and ChatGroq:
        model = os.environ.get("GROQ_MODEL") or "openai/gpt-oss-120b"
        return ChatGroq(
            model_name=model,
            groq_api_key=groq_key,
            temperature=0,
            max_retries=1,
            request_timeout=15,
        )

    return None


async def select_relevant_links_with_llm(
    base_url: str,
    candidates: list[dict],
    max_links: int = DEFAULT_MAX_LINKS
) -> list[str]:
 
    if not candidates:
        return []

    if len(candidates) <= max_links:
        print(f"[Crawl Link Selector] Site has only {len(candidates)} candidate links <= max {max_links}. Selecting all.")
        return [c['url'] for c in candidates]

   
    candidate_sample = candidates[:50]
    llm = _get_classifier_llm()

    selected_urls: list[str] = []

    if llm:
        try:
            formatted_links = [
                {"url": c["url"], "path": c["path"], "anchor_text": c["text"]}
                for c in candidate_sample
            ]
            prompt = (
                f"You are an AI crawler optimizer for Schedulux, an automated booking & scheduling system.\n"
                f"The business homepage is: {base_url}\n"
                f"Review the candidate internal links below and select the most crucial pages needed to extract:\n"
                f"1. Offered services, treatments, procedures, or bookable assets\n"
                f"2. Pricing, service rates, packages, or membership plans\n"
                f"3. Operating hours, location, and contact information\n"
                f"4. Staff members, practitioners, or specialists\n"
                f"5. Booking policies and guidelines\n\n"
                f"Select up to {max_links} most relevant links.\n"
                f"Only select URLs from this candidate list:\n{json.dumps(formatted_links, indent=2)}\n"
            )

            structured_llm = llm.with_structured_output(SelectedLinksSchema)
            res = await structured_llm.ainvoke(prompt)

            raw_selected = getattr(res, "selected_urls", []) if res else []
            candidate_url_set = {c["url"] for c in candidates}

            for u in raw_selected:
                u_clean = u.strip()
                
                if u_clean in candidate_url_set and u_clean not in selected_urls:
                    selected_urls.append(u_clean)
                else:
                   
                    for c_url in candidate_url_set:
                        if (c_url.endswith(u_clean) or u_clean.endswith(c_url)) and c_url not in selected_urls:
                            selected_urls.append(c_url)
                            break

            print(f"[Crawl Link Selector] LLM selected {len(selected_urls)} high-priority URLs.")
        except Exception as e:
            print(f"[Crawl Link Selector] LLM selection failed ({e}). Falling back to heuristic scoring.", flush=True)

  
    if not selected_urls:
        selected_urls = [cand["url"] for cand in candidates[:max_links]]

  
    final_urls = selected_urls[:max_links]
    print(f"[Crawl Link Selector] Final targeted crawl list ({len(final_urls)} links): {final_urls}", flush=True)
    return final_urls


async def _fetch_homepage_result(crawler: AsyncWebCrawler, target_url: str):
    """Fetches homepage with theme extraction JS, falling back to wait_until='commit' on timeout."""
    result = await crawler.arun(url=target_url, config=homepage_run_cfg)
    error_msg = getattr(result, "error_message", "") or ""
    if not getattr(result, "success", False) and "timeout" in error_msg.lower():
        print(
            f"[Crawl] Homepage domcontentloaded timed out for {target_url}; retrying with wait_until='commit'",
            flush=True,
        )
        result = await crawler.arun(url=target_url, config=homepage_fallback_run_cfg)
    return result


def _format_crawl_error(exc: Exception) -> str:
    """Formats a user-friendly crawl error message for Redis status and SSE notifications."""
    raw = str(exc)
    if isinstance(exc, PermanentCrawlError):
        return raw
    if "timeout" in raw.lower():
        return "Timed out while loading the website. The site took too long to respond; please verify the URL or try again."
    return f"Website crawl failed: {raw}"


async def crawl_site_knowledge(
    target_url: str,
    tenant_id: str = "default",
    theme_hints_out: dict | None = None,
) -> dict:
    semaphore = asyncio.Semaphore(2)
    site_knowledge = {}
    urls_to_crawl = []

    async with AsyncWebCrawler(config=browser_cfg) as crawler:
        print(f"[Crawl] Starting discovery on: {target_url}")
        with tracer.start_as_current_span(
            "crawl.homepage.fetch",
            attributes={"crawl.url": target_url, "tenant.id": tenant_id},
        ) as hp_span:
            initial_result = await _fetch_homepage_result(crawler, target_url)

            status_code = getattr(initial_result, "status_code", None)
            error_msg = getattr(initial_result, "error_message", "") or ""
            if status_code:
                hp_span.set_attribute("http.status_code", status_code)

            if status_code in (401, 403, 404, 410, 451):
                raise PermanentCrawlError(
                    f"HTTP {status_code}: Site returned client error or access denied"
                )

            permanent_network_indicators = [
                "ERR_NAME_NOT_RESOLVED",
                "ERR_CONNECTION_REFUSED",
                "ERR_INVALID_URL",
                "ERR_CERT_",
                "DNS_PROBE_",
            ]
            if any(ind in error_msg for ind in permanent_network_indicators):
                raise PermanentCrawlError(
                    f"Unreachable domain or invalid URL ({error_msg})"
                )

            if not initial_result.success:
                lower_err = error_msg.lower()
                if "404" in lower_err or "not found" in lower_err:
                    raise PermanentCrawlError(f"Page not found (404): {error_msg}")
                if any(kw in lower_err for kw in ("403", "forbidden", "cloudflare", "access denied", "blocked")):
                    raise PermanentCrawlError(f"Access blocked or forbidden: {error_msg}")
                raise Exception(f"Failed to crawl homepage: {error_msg}")

            clean_home_md = clean_page_markdown(initial_result.markdown)
            if not clean_home_md or len(clean_home_md.strip()) < 10:
                raise PermanentCrawlError("Homepage contained no readable content or extractable text.")

            site_knowledge[target_url] = clean_home_md
            if theme_hints_out is not None:
                extracted_theme = _extract_theme_hints(initial_result)
                if extracted_theme:
                    theme_hints_out.update(extracted_theme)
                    print(f"[Crawl] Extracted theme hints: {extracted_theme}", flush=True)

        raw_links = initial_result.links.get("internal", [])

        candidate_links = extract_and_score_candidate_links(target_url, raw_links)
        print(f"[Crawl] Discovered {len(candidate_links)} non-junk candidate internal links.")

        with tracer.start_as_current_span(
            "crawl.links.llm_select",
            attributes={"candidate_links_count": len(candidate_links)},
        ):
            urls_to_crawl = await select_relevant_links_with_llm(
                target_url,
                candidate_links,
                max_links=DEFAULT_MAX_LINKS
            )

        print(f"[Crawl] Scanning {len(urls_to_crawl)} targeted pages (max {DEFAULT_MAX_LINKS} links).")

        async def crawl_single_page(page_url: str):
            async with semaphore:
                print(f"[Crawl] Crawling targeted page: {page_url}")
                try:
                    with tracer.start_as_current_span(
                        "crawl.page.fetch",
                        attributes={"crawl.page_url": page_url},
                    ) as page_span:
                        res = await crawler.arun(url=page_url, config=run_cfg)
                        page_status = getattr(res, "status_code", 0) or 0
                        if page_status:
                            page_span.set_attribute("http.status_code", page_status)
                        if res.success:
                            clean_md = clean_page_markdown(res.markdown)
                            site_knowledge[page_url] = clean_md
                        else:
                            print(f"[Crawl] Failed: {page_url} - {res.error_message}")
                except Exception as e:
                    print(f"[Crawl] Error on {page_url}: {str(e)}")

        tasks = [crawl_single_page(url) for url in urls_to_crawl]
        if tasks:
            await asyncio.gather(*tasks)

    return site_knowledge


async def process_crawl_job(data: dict):
    """SQS message processor — receives a crawl-site job, retries transient failures, crawls, and publishes to schema-generation-queue."""
    tenant_id = data.get("tenant_id", "default")
    url = data.get("url")
    job_id = data.get("job_id")
    redis = get_redis_client()

    print(f"[Crawler Worker] Processing job {job_id} for tenant {tenant_id} — URL: {url}", flush=True)

    try:
        status_payload = {
            "status": "active",
            "tenant_id": tenant_id,
            "url": url,
            "job_id": job_id,
            "pages": {},
        }
        await redis.setex(f"crawl:job:{job_id}", 86400, json.dumps(status_payload))

        last_exc: Exception | None = None
        knowledge: dict | None = None
        theme_hints: dict = {}
        for attempt in range(1, MAX_CRAWL_ATTEMPTS + 1):
            try:
                theme_hints.clear()
                knowledge = await crawl_site_knowledge(
                    url, tenant_id=tenant_id, theme_hints_out=theme_hints
                )
                break
            except PermanentCrawlError as exc:
                last_exc = exc
                break
            except Exception as exc:
                last_exc = exc
                if attempt < MAX_CRAWL_ATTEMPTS:
                    delay = CRAWL_RETRY_BACKOFF_SECONDS[
                        min(attempt - 1, len(CRAWL_RETRY_BACKOFF_SECONDS) - 1)
                    ]
                    print(
                        f"[Crawler Worker] Job {job_id} attempt {attempt}/{MAX_CRAWL_ATTEMPTS} failed transiently ({exc}); retrying in {delay}s...",
                        flush=True,
                    )
                    await asyncio.sleep(delay)

        if knowledge is None:
            assert last_exc is not None
            raise last_exc

        with tracer.start_as_current_span("crawl.schema.publish"):
            await publish_schema_generation_job(
                tenant_id=tenant_id,
                url=url,
                job_id=job_id,
                crawled_data=knowledge,
                theme_hints=theme_hints,
            )

        status_payload["status"] = "completed"
        status_payload["pages"] = knowledge
        await redis.setex(f"crawl:job:{job_id}", 86400, json.dumps(status_payload))

        print(f"[Crawler Worker] Job {job_id} complete — {len(knowledge)} pages crawled and pushed to schema-generation-queue", flush=True)
        return knowledge

    except Exception as e:
        is_permanent = isinstance(e, PermanentCrawlError)
        friendly_err = _format_crawl_error(e)
        print(
            f"[Crawler Worker] Job {job_id} failed (permanent={is_permanent}): {str(e)}",
            flush=True,
        )
        try:
            err_payload = {
                "status": "failed",
                "permanent": is_permanent,
                "tenant_id": tenant_id,
                "url": url,
                "job_id": job_id,
                "error": friendly_err,
            }
            await redis.setex(f"crawl:job:{job_id}", 86400, json.dumps(err_payload))
        except Exception:
            pass
        await publish_schema_failure_event(tenant_id, url or "", job_id or "", friendly_err)
        raise
    finally:
        try:
            active_lock_key = f"tenant:{tenant_id}:crawl:active"
            current_active = await redis.get(active_lock_key)
            if current_active == job_id or not current_active:
                await redis.delete(active_lock_key)
                print(f"[Crawler Worker] Released crawl lock '{active_lock_key}' for job {job_id}", flush=True)
        except Exception as lock_err:
            print(f"[Crawler Worker] Error releasing crawl lock: {lock_err}", flush=True)
