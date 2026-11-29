# Tenant Onboarding & Configuration Agent (`tenant_agent`)
 
The **Tenant Agent** is Schedulux's zero-code AI Booking Architect that turns natural-language descriptions, website crawls, and vertical templates into validated, database-backed multi-tenant scheduling configurations (`AgentRuntimeConfig`) ready for live customer traffic.
 
**Primary Code Modules:**
- Graph & session orchestration: `apps/AI-orchestration/src/agent_orchestrator/workflows/tenant_agent/agent.py`
- Nodes, prompt assembly & routing: `apps/AI-orchestration/src/agent_orchestrator/workflows/tenant_agent/nodes.py`
- State, checklist & structured action schema: `apps/AI-orchestration/src/agent_orchestrator/workflows/tenant_agent/state.py`
- JSON-merge & semantic ID resolution: `apps/AI-orchestration/src/agent_orchestrator/workflows/tenant_agent/tools.py`
- Gap computation, TOON formatter & deterministic greetings: `apps/AI-orchestration/src/agent_orchestrator/workflows/tenant_agent/utils.py`
- Service & memory integration: `apps/AI-orchestration/src/agent_orchestrator/services/onboarding_service.py`, `services/memory_service.py`
---
 
## 1. End-to-End Onboarding & Live Deployment Flow
 
```mermaid
sequenceDiagram
    autonumber
 
    box rgba(99, 102, 241, 0.14) Client edge
        participant UI as Tenant Dashboard<br/>React Canvas
        participant GW as api-gateway<br/>REST / SSE
    end
    box rgba(139, 92, 246, 0.14) AI orchestration
        participant OS as OnboardingService<br/>gRPC Server
        participant TA as tenant_agent<br/>LangGraph
    end
    box rgba(14, 165, 233, 0.14) State and memory
        participant Cache as Redis<br/>Draft Cache
        participant DB as MongoDB<br/>Draft / Msg / Runtime
        participant Q as Qdrant + Voyage<br/>Semantic Memory
    end
    box rgba(16, 185, 129, 0.14) Downstream services
        participant SI as scheduling-inventory<br/>gRPC
        participant SQS as AWS SQS<br/>Memory Queue
    end
    box rgba(245, 158, 11, 0.14) Observability
        participant LS as LangSmith<br/>LLM Tracer
        participant Obs as OTel Pipeline<br/>Collector · Kafka<br/>OpenSearch
    end
 
    Note over UI,TA: Zero-token POST /onboarding/start bypasses LLM via deterministic vertical greeting
 
    rect rgba(99, 102, 241, 0.10)
        Note over UI,TA: <b>Phase 1 · Turn initialization & context hydration</b>
        UI->>GW: POST /onboarding/message/stream (SSE)
        GW->>OS: ResumeSessionStream (gRPC)
        OS->>DB: Save tenant message (AgentMessage)
        OS->>TA: resume_onboarding_session_stream()
        TA->>Cache: Check weekly token quota & hydrate draft
    end
 
    rect rgba(139, 92, 246, 0.10)
        Note over TA,Obs: <b>Phase 2 · LangGraph execution & correlated telemetry</b>
        TA->>Q: Retrieve top-5 semantic facts (score >= 0.45)
        TA->>TA: Run StateGraph (astream_events v2)
        par Async telemetry (otel_trace_id)
            TA--)LS: LangChainTracer + otel_trace_id metadata
        and
            TA--)Obs: OTLP gRPC :4317 (spans + trace-tagged logs)
        end
        TA-->>GW: Stream SemanticAction.question deltas
        GW-->>UI: SSE token deltas + draft_schema_json
    end
 
    rect rgba(16, 185, 129, 0.12)
        Note over TA,SQS: <b>Phase 3 · Live publish & memory consolidation</b>
        opt Live publish (explicit finalize intent & gaps == 0)
            TA->>SI: BatchSyncInventory (resources + services)
            TA->>DB: Persist AgentRuntimeConfig (status=live)
            TA->>Cache: Refresh draft & invalidate biz_context / tenant_agents
        end
        OS->>DB: Save agent reply (AgentMessage)
        OS-)SQS: Async check_and_trigger_memory (agent-memory-queue)
    end
```
 
---
 
## 2. LangGraph State Machine & ReAct Verification Loop
 
The compiled workflow (`build_tenant_onboarding_graph` in `workflows/tenant_agent/agent.py`) runs a bounded ReAct loop that validates every schema mutation against Pydantic models and subscription tier limits before showing the final confirmation to the user.
 
```mermaid
flowchart TD
    Start(["<b>Entry</b><br/>resume_onboarding_session / _stream"])
    Load["<b>load_draft</b><br/>Normalize v2.4 draft<br/>Compute structural gaps, reset counters"]
 
    subgraph loop["ReAct verification loop · MAX_REACT_STEPS = 2"]
        Review{{"<b>llm_semantic_review</b><br/>TOON draft + Summary + Qdrant facts + Tier quotas<br/>Gemini primary → Groq fallback"}}
        Patch["<b>apply_draft_update</b><br/>apply_draft_merge + StrictDraftPatchValidator<br/>Quota check"]
    end
 
    Block["<b>block_incomplete_finalize</b><br/>List missing checklist requirements"]
    Ask["<b>ask_human_semantic</b><br/>Save AgentDraft checkpoint<br/>status = awaiting_input"]
    Finalize["<b>finalize_and_save</b><br/>Check quotas · gRPC BatchSyncInventory<br/>Save AgentRuntimeConfig status=live<br/>Invalidate Redis"]
    EndAsk(["<b>END</b><br/>draft_schema_json + question"])
    EndDone(["<b>END</b><br/>status=complete + live_schema_json"])
 
    Start --> Load
    Load --> Review
 
    Review -->|"update_schema"| Patch
    Review -->|"ask_user"| Ask
    Review -->|"finalize + gaps #gt; 0"| Block
    Review -->|"finalize + gaps = 0<br/>no explicit save intent"| Ask
    Review -->|"finalize + gaps = 0<br/>explicit save command"| Finalize
 
    Patch -->|"patch ok · steps #lt; 2<br/>inject SYSTEM OBSERVATION"| Review
    Patch -.->|"patch / quota error · retries #lt; max<br/>3 schema / 2 quota<br/>inject SystemMessage feedback"| Review
    Patch -->|"ask_user · steps #gt;= 2<br/>or max retries"| Ask
 
    Block --> Ask
    Ask --> EndAsk
    Finalize --> EndDone
 
    classDef entryNode fill:#eef2ff,stroke:#4f46e5,stroke-width:2px,color:#1e1b4b
    classDef processNode fill:#f8fafc,stroke:#475569,stroke-width:1.5px,color:#0f172a
    classDef llmNode fill:#f5f3ff,stroke:#7c3aed,stroke-width:2px,color:#2e1065
    classDef patchNode fill:#eff6ff,stroke:#2563eb,stroke-width:1.5px,color:#1e3a8a
    classDef warnNode fill:#fffbeb,stroke:#d97706,stroke-width:1.5px,color:#78350f
    classDef askNode fill:#f0f9ff,stroke:#0284c7,stroke-width:1.5px,color:#0c4a6e
    classDef deployNode fill:#ecfdf5,stroke:#059669,stroke-width:2px,color:#064e3b
 
    class Start entryNode
    class Load processNode
    class Review llmNode
    class Patch patchNode
    class Block warnNode
    class Ask,EndAsk askNode
    class Finalize,EndDone deployNode
 
    style loop fill:transparent,stroke:#7c3aed,stroke-width:1.5px,stroke-dasharray:6 4,color:#7c3aed
    linkStyle 6,12 stroke:#059669,stroke-width:2px
    linkStyle 8 stroke:#d97706,stroke-width:1.5px
```
 
### Graph State (`GraphState`)
 
| Key | Purpose |
| :--- | :--- |
| `tenant_id`, `agent_id`, `tier` | Multi-tenant identity and subscription tier (`starter`, `pro`, `business`, `enterprise`) |
| `draft` | Working configuration dictionary matching the canonical v2.4 agent schema |
| `messages` | `add_messages`-annotated sequence containing rehydrated turns and ReAct `SystemMessage` observations |
| `structural_gaps` | Dynamically computed list of missing deployment prerequisites (`STRUCTURAL_REQUIREMENTS`) |
| `decision`, `pending_draft_update` | Output decision from `SemanticAction` (`update_schema`, `ask_user`, `finalize`) and partial delta |
| `react_step_count`, `patch_retries` | Loop bounds preventing infinite self-correction (`MAX_REACT_STEPS = 2`, max 3 schema retries) |
| `status`, `semantic_note` | Turn lifecycle status (`onboarding`, `awaiting_input`, `complete`) and GFM markdown reply |
 
---
 
## 3. Key Architectural Patterns
 
### Zero-Token Deterministic Session Initialization
- Before starting any session (`start_onboarding_session`), `TokenTrackingService.check_weekly_quota` enforces the tenant's weekly AI token allowance.
- If no prior conversation exists, `start_onboarding_session` bypasses the LLM entirely and calls `generate_deterministic_onboarding_greeting(draft, gaps)`, returning a vertical-aware welcome (`web_crawl`, `medical`, `auto`, `hospitality`, `salons`, `consulting`, or `custom`) and the first missing checklist prompt in **under 2ms with 0 tokens**.
### Token-Optimized Context & TOON Serialization
- Rather than passing raw, deeply nested JSON schemas in every prompt, `_format_draft_toon(draft)` in `utils.py` serializes `business_profile`, `operating_hours`, `resources`, `services`, `scheduling_engine`, `guardrails`, `widget_config`, and `supervisor_prompt` into a compact tabular **TOON** representation.
- `STATIC_SYSTEM_PROMPT` stays constant across turns to maximize provider prompt caching while dynamic context (`conversation_summary`, Qdrant facts, TOON draft, tier quotas, structural gaps, and ReAct observations) is appended per turn.
### Long-Term Rolling Memory & Fact Retrieval
- Unsummarized chat history is rehydrated from MongoDB `AgentMessage` (`seq > last_summarized_seq`) within `MEMORY_TRIGGER_TOKEN_THRESHOLD` (`3000` tokens).
- `node_llm_semantic_review` embeds the latest user message via Voyage (`embed_query`) and retrieves up to 5 permanent business rules/facts from Qdrant (`agent_semantic_memory`, `score_threshold=0.45`), combined with `AgentDraft.conversation_summary`.
- After each turn (`OnboardingService`), `MemoryService.check_and_trigger_memory` enqueues asynchronous consolidation jobs on AWS SQS (`agent-memory-queue`) so older turns are summarized and distilled into Qdrant facts without blocking user latency.
### Minimal-Delta JSON Merge & Semantic ID Integrity (`tools.py`)
- The LLM emits only modified fields in `SemanticAction.draft_update` (`StrictDraftPatchValidator`), never echoing unchanged arrays.
- `apply_draft_merge` uses `jsonmerge` (`arrayMergeById` keyed on `service_id`, `resource_id`, and `blackout_dates.date`):
  - **Idempotent Name/ID Matching:** Matches incoming services or resources by normalized name or existing ID to avoid duplicates, or generates deterministic-prefix semantic IDs (`srv_<slug>_<hex>`, `res_<slug>_<hex>`).
  - **Relational Remapping:** Updates `services[].resource_requirements[].eligible_resource_ids` when resource IDs are normalized.
  - **Soft-Delete Cascade:** Marking a resource `is_deleted=True` sets `dispatch_status="retired"`, `is_bookable=False`, and strips its ID from all service requirements automatically.
### Multi-Layer Guardrails & Safe Live Deployment
1. **Tier Capacity Enforcement:** Checked both in the LLM prompt (`tier_quota_block`), deterministically inside `node_apply_draft_update` (`TierQuotaExceededException`), and again before publishing in `node_finalize_and_save`.
2. **Checklist Gate (`STRUCTURAL_REQUIREMENTS`):** Blocks finalization until `business_profile.name`, `vertical`, `timezone`, `public_phone`, weekday `operating_hours`, at least one active service (with duration, buffer, price, and assigned `resource_requirements`), and at least one active resource are configured.
3. **Explicit User Confirmation Gate (`route_semantic`):** Prevents autonomous publishing even when gaps reach zero—requires explicit deployment intent (`save`, `deploy`, `publish`, `go live`, etc.) in the user's message.
4. **Atomic Inventory Sync (`finalize_and_save`):** Syncs canonical resources and services via gRPC (`sync_agent_inventory` → `BatchSyncInventory` on `scheduling-inventory`), saves `AgentRuntimeConfig` (`status="live"`), snapshots `AgentDraft`, and invalidates Redis `biz_context` and `tenant_agents` caches.
---
 
## 4. Real-Time Token Streaming & LLM Failover
 
- **Streaming Structured Output (`resume_onboarding_session_stream`):** Runs `_graph.astream_events(initial, version="v2")` and listens for `on_parser_stream` chunks on `SemanticAction.question`, streaming incremental Markdown text tokens to the frontend canvas while waiting for `on_chain_end` to emit the finalized `done` payload (`draft_schema_json` and `live_schema_json`).
- **Provider Failover:** Configured via `workflows/llm_factory.py`—invokes **Gemini** first (`GEMINI_API_KEY` / `GEMINI_MODEL`) and automatically falls back to **Groq** (`GROQ_API_KEY` / `GROQ_MODEL`) if the primary structured output call fails.
- **Observability & Billing:** Attaches OpenTelemetry trace metadata (`otel_trace_id`, `tenant_id`, `agent_id`, `tier`) to `LangChainTracer(project_name="tenant-onboarding-agent")` for **LangSmith** LLM run inspection, exports OTLP spans/logs (`:4317`) through **OTel Collector → Kafka (`otel-traces`, `otel-logs`) → `otel-ingestor` → OpenSearch** (with metrics to Grafana Cloud), and records token usage via `TokenTrackingService.record_tokens(..., source="tenant_agent")`.
 