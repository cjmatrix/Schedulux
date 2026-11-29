import {
  ArrowRight,
  BookOpen,
  Bot,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Globe,
  Layers,
  Lock,
  MessageSquare,
  Palette,
  Play,
  RefreshCw,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Terminal,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { PublicLayout } from '../components/PublicLayout';

type EmbedTab = 'floating' | 'inline' | 'react' | 'api';

const QUICK_NAV = [
  { id: 'tutorial', label: '1. Step-by-Step Tutorial' },
  { id: 'canvas', label: '2. Understanding Your Canvas' },
  { id: 'capabilities', label: '3. What Your Assistant Can Do' },
  { id: 'widget-style', label: '4. Widget Look & Feel' },
  { id: 'embed', label: '5. Add to Your Website' },
  { id: 'day-two', label: '6. Managing After Launch' },
];

const STARTER_OPTIONS = [
  {
    title: 'Option A: Scan Your Existing Website (Fastest)',
    desc: 'Paste your website address and Schedulux automatically reads up to 10 key pages—such as Services, Pricing, Team, Hours, and Contact—plus your brand colors and button roundness to pre-build your setup in seconds.',
    badge: 'Recommended if you have a website',
  },
  {
    title: 'Option B: Industry Starter Templates',
    desc: 'No website yet? Pick Medical & Dental Clinics (15-min cleanup buffers & phone verification), Auto Repair & Services (bays & lifts), Hospitality & Rooms (check-in/out date ranges & turnover blocks), or Custom Service.',
    badge: 'Great for starting fresh',
  },
];

const TUTORIAL_STEPS = [
  {
    step: '01',
    title: 'Create Your Agent Draft',
    summary:
      'Enter your website link or pick an industry template. Within moments, Schedulux creates an editable draft containing your business profile, operating hours, services, and staff or rooms.',
    tip: 'If your website leaves out details like durations or prices, Schedulux fills in safe placeholders so you can review and adjust them right away.',
    icon: Globe,
  },
  {
    step: '02',
    title: 'Customize by Chatting with Agent Architect',
    summary:
      'In the Agent Builder Studio, type instructions on the left in plain English—no forms or coding needed. Watch the visual Canvas on the right update in real time as you chat.',
    tip: 'Try saying: "Add Haircut for 45 mins at $40 with Maya, close on Sundays, and require a 24-hour cancellation notice."',
    icon: MessageSquare,
  },
  {
    step: '03',
    title: 'Review Your Canvas & Pending Changes',
    summary:
      'Use the Logic & Rules tabs on the right to verify your Business Profile, Scheduling Rules, Services, Staff Roster, and Safety Guardrails. Click the settings icon anytime to see every change made since your last live publish.',
    tip: 'AI can make mistakes—always scan your Services, Hours, and Prices on the Canvas before clicking Publish Agent.',
    icon: Layers,
  },
  {
    step: '04',
    title: 'Upload Policy & FAQ PDFs (Optional)',
    summary:
      'Open the Knowledge Base page for your agent and drag-and-drop PDF files (up to 25 MB each)—such as prep instructions, insurance info, cancellation terms, or brochures—so your assistant answers from your real documents.',
    tip: 'You can delete and re-upload updated PDFs anytime without rebuilding your agent.',
    icon: FileText,
  },
  {
    step: '05',
    title: 'Test Safely in the Preview Sandbox',
    summary:
      'Switch the top-right tab to Test Sandbox to chat with your widget in Desktop or Mobile phone view. Test asking about services, checking open times, and booking an appointment—then hit Reset to start a clean test conversation.',
    tip: 'Draft mode previews your colors and greeting; once published, Test Sandbox runs live scheduling and document lookups safely.',
    icon: Play,
  },
  {
    step: '06',
    title: 'Publish & Share or Embed Anywhere',
    summary:
      'Click Publish Agent in the top-right (or ask Agent Architect to publish). Once live, share your direct Hosted Booking Link immediately or copy a 1-line embed snippet onto your website.',
    tip: 'Publishing is protected by a checklist—Schedulux ensures your business name, phone, hours, services, and at least one staff/resource are filled in first.',
    icon: Sparkles,
  },
];

const CANVAS_MODULES = [
  {
    title: 'Business Profile',
    icon: Globe,
    color: 'text-indigo-600 bg-indigo-50',
    items: [
      'Business name, industry category, address, phone number, and support email',
      'Local timezone and currency (e.g., USD, INR, EUR) so times and prices always match your customers',
      'Weekly opening & closing hours plus special holiday or closure blackout dates',
    ],
  },
  {
    title: 'Scheduling Engine',
    icon: Clock,
    color: 'text-blue-600 bg-blue-50',
    items: [
      'Time-Slot appointments (e.g., 10:30 AM consultation) or Date-Range bookings (multi-day stays & rentals)',
      'Minimum advance notice (lead time) and how many days ahead customers can book',
      'Cancellation cutoff window and temporary slot hold time while a customer finishes booking',
    ],
  },
  {
    title: 'Services Catalog',
    icon: BookOpen,
    color: 'text-emerald-600 bg-emerald-50',
    items: [
      'Service name, category, description, duration, and cleanup/buffer time after each appointment',
      'Flexible pricing types: Fixed, Starting At, Hourly, Free, or Custom quote',
      'Staff or room assignment: let customers choose their preferred specialist or auto-assign who is free',
    ],
  },
  {
    title: 'Resources Roster',
    icon: Users,
    color: 'text-amber-600 bg-amber-50',
    items: [
      'Add people (doctors, stylists, consultants) or physical assets (rooms, chairs, service bays, vehicles)',
      'Custom 7-day shift schedules per person or room when someone works different hours than the main business',
      'Availability status controls (Active, On Leave, Maintenance, Inactive, Retired)',
    ],
  },
  {
    title: 'Security Guardrails',
    icon: ShieldCheck,
    color: 'text-rose-600 bg-rose-50',
    items: [
      'SMS Phone Verification (OTP): require a 6-digit code globally or only on specific high-value services',
      'Privacy Scrubbing (PHI): extra confidentiality protection for clinics and sensitive consultations',
      'Emergency Triage: instant safety reply when customers mention urgent keywords you define',
      'Human Handoff: automatically direct complex or sensitive topics to your team contact info',
    ],
  },
];

const AGENT_CAPABILITIES = [
  {
    title: 'Answers Questions from Your Docs & Catalog',
    desc: 'Customers can ask about prices, service durations, what to bring, parking, or cancellation rules. Your assistant pulls accurate answers directly from your uploaded PDFs and live service catalog.',
    example: '"How much is a dental implant and do I need to fast beforehand?"',
    icon: FileText,
  },
  {
    title: 'Checks Live Availability Without Double-Booking',
    desc: 'Understands everyday dates like "next Tuesday morning" or "this Friday at 3 PM", checks real calendars, respects staff shifts and cleanup buffers, and temporarily holds chosen slots so two customers cannot book the same time.',
    example: '"Do you have anything open with Dr. Sarah tomorrow afternoon?"',
    icon: Calendar,
  },
  {
    title: 'Books, Reschedules & Cancels Appointments',
    desc: 'Guides customers step-by-step to pick a service, specialist, and open slot, displays a clear booking confirmation card with a reference number, and lets verified customers view, move, or cancel bookings inside your cancellation window.',
    example: '"Can I move my Friday appointment to Monday at 11 AM?"',
    icon: CheckCircle2,
  },
  {
    title: 'Handles Combined Questions in One Turn',
    desc: 'If a customer asks a policy question and requests an appointment in the same message, the assistant answers both smoothly in one unified reply instead of ignoring half the question.',
    example: '"What is your refund policy, and can I book a deep clean this Saturday?"',
    icon: Sparkles,
  },
  {
    title: 'Protects Bookings with 6-Digit SMS Verification',
    desc: 'When OTP verification is enabled for a booking or change, the assistant sends a 6-digit SMS code and remembers the verified phone number for 24 hours in that conversation.',
    example: 'Preview note: when testing in portfolio environments where public SMS is restricted, enter 123456 or 000000.',
    icon: Lock,
  },
  {
    title: 'Knows When to Escalate to a Human',
    desc: 'If a customer triggers your emergency keywords or brings up a handoff topic (such as billing disputes or urgent symptoms), the assistant immediately shares your custom guidance and reception contact.',
    example: '"I am having severe chest pain" or "Please connect me to a manager"',
    icon: ShieldCheck,
  },
];

const WIDGET_CONTROLS = [
  {
    label: 'Launcher Shape',
    values: 'Floating Bubble (round button, default), Pill ("Book with AI" button), or Compact Bar',
  },
  {
    label: 'Launcher Icon',
    values: 'Chat Bubble (default), Calendar, or Help icon',
  },
  {
    label: 'Brand Colors & Theme Mode',
    values: 'Primary brand color, Light / Dark / Auto mode, corner roundness, and font family (text contrast is automatically balanced for readability)',
  },
  {
    label: 'Assistant Identity & Prompts',
    values: 'Display name, subtitle, custom avatar/logo URL, welcome greeting, input placeholder, and up to 3 quick-tap starter questions',
  },
  {
    label: 'Screen Position & Behavior',
    values: 'Bottom-right, bottom-left, top-right, or top-left corner, edge spacing, optional welcome sound, and optional auto-open delay',
  },
];

const FLOATING_SNIPPET = `<!-- Paste right before </body> on your website -->
<script
  src="https://app.schedulux.xyz/widget.js"
  data-tenant-id="YOUR_TENANT_ID"
  data-agent-id="YOUR_AGENT_ID"
  data-api-base="https://client-api.schedulux.xyz"
  defer
></script>`;

const INLINE_SNIPPET = `<!-- 1. Place this container where you want the chat box to appear -->
<div id="schedulux-chat-container" style="width: 100%; height: 650px; max-width: 480px; margin: 0 auto;"></div>

<!-- 2. Load the widget inside that container -->
<script
  src="https://app.schedulux.xyz/widget.js"
  data-tenant-id="YOUR_TENANT_ID"
  data-agent-id="YOUR_AGENT_ID"
  data-api-base="https://client-api.schedulux.xyz"
  data-container="#schedulux-chat-container"
  data-inline="true"
  defer
></script>`;

const REACT_SNIPPET = `import { useEffect } from 'react';

export default function BookingWidget() {
  useEffect(() => {
    const script = document.createElement('script');
    script.src = 'https://app.schedulux.xyz/widget.js';
    script.setAttribute('data-tenant-id', 'YOUR_TENANT_ID');
    script.setAttribute('data-agent-id', 'YOUR_AGENT_ID');
    script.setAttribute('data-api-base', 'https://client-api.schedulux.xyz');
    script.defer = true;
    document.body.appendChild(script);

    return () => {
      window.ScheduluxWidget?.destroy('YOUR_TENANT_ID', 'YOUR_AGENT_ID');
      script.remove();
    };
  }, []);

  return null;
}`;

const JS_API_SNIPPET = `// Open the widget when a visitor clicks your own "Book Now" button
document.getElementById('book-now-btn')?.addEventListener('click', () => {
  window.ScheduluxWidget?.open();
});

// Send a pre-filled message or adjust appearance on the fly
window.ScheduluxWidget?.sendMessage('Do you have availability tomorrow?');
window.ScheduluxWidget?.updateConfig({
  theme: { primary_color: '#0F172A', theme_mode: 'dark' }
});`;

export default function DocsPage() {
  const [embedTab, setEmbedTab] = useState<EmbedTab>('floating');

  const activeSnippet =
    embedTab === 'floating'
      ? FLOATING_SNIPPET
      : embedTab === 'inline'
        ? INLINE_SNIPPET
        : embedTab === 'react'
          ? REACT_SNIPPET
          : JS_API_SNIPPET;

  return (
    <PublicLayout>
      <main className="max-w-5xl mx-auto px-6 sm:px-8 pt-14 pb-24 space-y-20">
        {/* Hero */}
        <section className="space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold border border-indigo-100">
            <BookOpen className="w-3.5 h-3.5" />
            User Guide &amp; Agent Builder Handbook
          </div>

          <div className="space-y-4">
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-neutral-950 leading-[1.08]">
              Build, customize, and launch your AI booking assistant
            </h1>
            <p className="text-base sm:text-lg text-neutral-500 leading-relaxed max-w-3xl">
              Everything you need to turn your website, services, and schedule into a 24/7 customer
              booking assistant—explained simply, with zero coding required.
            </p>
          </div>

          {/* Quick section jump links */}
          <div className="flex flex-wrap gap-2 pt-2">
            {QUICK_NAV.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 transition"
              >
                {item.label}
              </a>
            ))}
          </div>
        </section>

        {/* Section 1: Step-by-step Tutorial */}
        <section id="tutorial" className="space-y-8 scroll-mt-24">
          <div className="space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
              1. Step-by-Step Tutorial: From Idea to Live Agent
            </h2>
            <p className="text-sm text-neutral-600 max-w-2xl">
              Schedulux replaces complicated form builders with a guided studio. Start one of two
              ways, then refine everything by chatting.
            </p>
          </div>

          {/* Starting Options */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {STARTER_OPTIONS.map((opt) => (
              <div
                key={opt.title}
                className="rounded-3xl border border-neutral-200 bg-neutral-50/70 p-6 space-y-3"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white border border-neutral-200 text-neutral-700">
                  {opt.badge}
                </span>
                <h3 className="text-base font-bold text-neutral-950">{opt.title}</h3>
                <p className="text-sm text-neutral-600 leading-relaxed">{opt.desc}</p>
              </div>
            ))}
          </div>

          {/* 6 Steps */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {TUTORIAL_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="rounded-3xl border border-neutral-200 bg-white p-6 space-y-3 shadow-2xs"
                >
                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center gap-2 text-xs font-bold text-indigo-600">
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-100">
                        Step {item.step}
                      </span>
                    </div>
                    <Icon className="w-4 h-4 text-neutral-400" />
                  </div>
                  <h3 className="text-base font-bold text-neutral-950">{item.title}</h3>
                  <p className="text-sm text-neutral-600 leading-relaxed">{item.summary}</p>
                  <div className="rounded-2xl bg-neutral-50 border border-neutral-100 px-3.5 py-2.5 text-xs text-neutral-700 leading-relaxed">
                    <span className="font-semibold text-neutral-900">Tip: </span>
                    {item.tip}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 2: Studio Canvas Modules */}
        <section id="canvas" className="space-y-8 scroll-mt-24">
          <div className="space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
              2. What Each Part of Your Studio Canvas Controls
            </h2>
            <p className="text-sm text-neutral-600 max-w-2xl">
              The right side of the Agent Builder Studio organizes your entire business configuration
              into 5 clear modules. You can view them all together or filter by tab.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {CANVAS_MODULES.map((mod) => {
              const Icon = mod.icon;
              return (
                <div
                  key={mod.title}
                  className="rounded-3xl border border-neutral-200 p-6 space-y-4 bg-white"
                >
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-xl ${mod.color}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <h3 className="text-base font-bold text-neutral-950">{mod.title}</h3>
                  </div>
                  <ul className="space-y-2 text-sm text-neutral-600 leading-relaxed">
                    {mod.items.map((bullet) => (
                      <li key={bullet} className="flex items-start gap-2">
                        <span className="mt-2 w-1.5 h-1.5 rounded-full bg-neutral-400 shrink-0" />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 3: Capabilities */}
        <section id="capabilities" className="space-y-8 scroll-mt-24">
          <div className="space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
              3. What Your Customer Assistant Can Do Out of the Box
            </h2>
            <p className="text-sm text-neutral-600 max-w-2xl">
              Once published, your assistant becomes a full customer concierge—able to answer policy
              questions, check live openings, verify phone numbers, and confirm appointments.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {AGENT_CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <div
                  key={cap.title}
                  className="rounded-3xl border border-neutral-200 p-6 space-y-3 bg-white"
                >
                  <div className="flex items-center gap-2.5">
                    <Bot className="w-4 h-4 text-indigo-600 shrink-0" />
                    <h3 className="text-base font-bold text-neutral-950">{cap.title}</h3>
                  </div>
                  <p className="text-sm text-neutral-600 leading-relaxed">{cap.desc}</p>
                  <div className="flex items-start gap-2 rounded-2xl bg-indigo-50/60 border border-indigo-100 px-3.5 py-2.5 text-xs text-indigo-950">
                    <Icon className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                    <span className="italic">{cap.example}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 4: Widget Look & Customization */}
        <section id="widget-style" className="space-y-6 scroll-mt-24">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
              <Palette className="w-4 h-4" />
              Widget Appearance &amp; Branding
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
              4. Customizing Your Chat Widget’s Look &amp; Feel
            </h2>
            <p className="text-sm text-neutral-600 max-w-2xl">
              Ask Agent Architect in plain English to match your website style (for example:{' '}
              <span className="italic text-neutral-800">
                "Use teal #0D9488 in light mode, change the greeting, and add 3 quick questions"
              </span>
              ). The widget safely protects text contrast and isolates its CSS from your website so
              your site styles never clash.
            </p>
          </div>

          <div className="rounded-3xl border border-neutral-200 divide-y divide-neutral-100 overflow-hidden bg-white">
            {WIDGET_CONTROLS.map((ctrl) => (
              <div
                key={ctrl.label}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-6"
              >
                <span className="text-sm font-bold text-neutral-950 sm:w-56 shrink-0 flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-neutral-400" />
                  {ctrl.label}
                </span>
                <span className="text-sm text-neutral-600 leading-relaxed flex-1">
                  {ctrl.values}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Section 5: Add to Your Website */}
        <section id="embed" className="space-y-8 scroll-mt-24">
          <div className="space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
              5. How to Put Your Agent Live on Your Website
            </h2>
            <p className="text-sm text-neutral-600 max-w-2xl">
              From your dashboard’s <strong>Embed Chat Widget</strong> page, copy your ready-made
              IDs and choose the option that fits your setup.
            </p>
          </div>

          {/* No website needed card */}
          <div className="rounded-3xl bg-indigo-50/70 border border-indigo-100 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
                <Share2 className="w-3.5 h-3.5" />
                No Website Yet? Use Your Hosted Booking Link
              </div>
              <p className="text-sm text-neutral-700 leading-relaxed">
                Every published agent gets a standalone booking page at{' '}
                <code className="px-1.5 py-0.5 rounded bg-white border border-indigo-100 font-mono text-xs text-neutral-900">
                  https://app.schedulux.xyz/chat/YOUR_TENANT_ID/YOUR_AGENT_ID
                </code>
                . Share it directly in your Instagram bio, WhatsApp, SMS, or Google Business profile.
              </p>
            </div>
          </div>

          {/* Code Tabs */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'floating', label: 'Floating Chat Bubble (Recommended)', icon: Smartphone },
                  { id: 'inline', label: 'Inline Section', icon: Layers },
                  { id: 'react', label: 'React / Next.js', icon: RefreshCw },
                  { id: 'api', label: 'Custom Button Control (JS API)', icon: Terminal },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = embedTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setEmbedTab(tab.id)}
                    className={`px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                      active
                        ? 'bg-neutral-950 text-white'
                        : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <pre className="rounded-2xl bg-neutral-950 text-neutral-100 p-5 text-xs font-mono overflow-x-auto leading-relaxed">
              {activeSnippet}
            </pre>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-neutral-600">
              <div className="rounded-2xl border border-neutral-200 p-4 space-y-1.5 bg-white">
                <p className="font-bold text-neutral-950">WordPress, Shopify &amp; Webflow</p>
                <p className="leading-relaxed">
                  <strong>WordPress:</strong> Paste the Floating Bubble snippet into the Footer box
                  using the WPCode plugin. <strong>Shopify:</strong> Paste it right before{' '}
                  <code className="font-mono">&lt;/body&gt;</code> in{' '}
                  <code className="font-mono">theme.liquid</code>. <strong>Webflow/HTML:</strong>{' '}
                  Add to your site footer code.
                </p>
              </div>
              <div className="rounded-2xl border border-neutral-200 p-4 space-y-1.5 bg-white">
                <p className="font-bold text-neutral-950">Domain Security (Allowed Origins)</p>
                <p className="leading-relaxed">
                  Add your website domain (like <code className="font-mono">myclinic.com</code> or{' '}
                  <code className="font-mono">*.myclinic.com</code>) on the Embed page so no other
                  website can embed your assistant. Leave it empty only while allowing all domains.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 6: Day-2 Management */}
        <section id="day-two" className="space-y-6 scroll-mt-24">
          <div className="space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
              6. Managing Everything After Launch
            </h2>
            <p className="text-sm text-neutral-600 max-w-2xl">
              Your dashboard and AI assistant always stay in sync—edit whichever way feels easiest.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="rounded-3xl border border-neutral-200 p-6 space-y-2 bg-white">
              <RefreshCw className="w-5 h-5 text-indigo-600" />
              <h3 className="font-bold text-neutral-950 text-sm">Automatic Two-Way Sync</h3>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Update a price, add a new staff shift, or edit hours in the Dashboard—and your live
                chat assistant knows immediately. Or chat with Agent Architect and click Publish to
                update your dashboard.
              </p>
            </div>
            <div className="rounded-3xl border border-neutral-200 p-6 space-y-2 bg-white">
              <Calendar className="w-5 h-5 text-emerald-600" />
              <h3 className="font-bold text-neutral-950 text-sm">Bookings &amp; Customers</h3>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Track all confirmed, rescheduled, and canceled bookings, inspect customer profiles,
                and manage staff schedules right from your agent’s Dashboard menu.
              </p>
            </div>
            <div className="rounded-3xl border border-neutral-200 p-6 space-y-2 bg-white">
              <Users className="w-5 h-5 text-amber-600" />
              <h3 className="font-bold text-neutral-950 text-sm">Team Access &amp; Quotas</h3>
              <p className="text-xs text-neutral-600 leading-relaxed">
                Invite Workspace Users with role-based permissions and monitor your AI token &amp;
                service allowances anytime on the Billing page.
              </p>
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="rounded-3xl bg-neutral-950 text-white p-8 sm:p-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h2 className="text-2xl font-bold tracking-tight">
              Ready to build your AI booking assistant?
            </h2>
            <p className="text-sm text-neutral-300 leading-relaxed">
              Create your workspace, paste your website URL or pick a template, and test your agent
              in minutes.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <Link
              to="/register"
              className="rounded-full bg-white text-neutral-950 px-6 py-3 text-sm font-semibold hover:bg-neutral-200 transition inline-flex items-center gap-2"
            >
              Get started free
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/product"
              className="rounded-full border border-neutral-700 text-white px-6 py-3 text-sm font-medium hover:bg-neutral-900 transition"
            >
              Explore Product
            </Link>
          </div>
        </section>
      </main>
    </PublicLayout>
  );
}
