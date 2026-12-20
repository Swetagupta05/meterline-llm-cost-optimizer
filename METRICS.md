# Product Metrics (`METRICS.md`)

**Target length:** 200–500 words.  
*Note: Meterline is an episodic lead-generation optimizer used a few times a year when bills spike or architectures change—Daily Active Users (DAU) is the wrong metric.*

---

## North Star Metric
**Qualified Savings Reports Generated per Week** *(defined as confirmed reports created with valid workloads where `currentMonthlyUsd >= $500` or identified `monthlySavingsUsd >= $200`—representing real engineering teams with meaningful recurring LLM spend).*

**Why:** Pageviews or raw form starts can be inflated by curiosity clicks, and DAU penalizes healthy infrequent usage. Qualified reports measure genuine value delivery *before* any email gate and correlate directly with Meterline's target pipeline.

---

## 3 Input Metrics That Drive the North Star
1. **Landing -> Confirmed Report Completion Rate** *(Target assumption: `>= 35%`)* — Measures whether cold visitors get past token-count friction using either plain-English intake or the manual form.
2. **Public Report Share Rate (`Copy Link` or `/report/[id]` secondary visits)** *(Target assumption: `>= 15%`)* — Measures the organic team-sharing growth loop when an engineer sends a breakdown to a CTO or teammate.
3. **Report -> Email Save / Consultation Request Rate** *(Target assumption: `>= 10%` overall, `>= 20%` on `>$1,000/mo` reports)* — Measures post-value trust and direct conversion intent for Meterline.

---

## What We Would Instrument First
1. Server-side funnel events in `reports` / `leads` + lightweight privacy-safe event log (no raw prompts or PII):
   - `intake_submitted` (`status: success | fallback | rate_limited | budget_cap`)
   - `report_created` (`workloadCount`, `savingsBand`, `source: ai_assisted | manual`)
   - `report_viewed_public` (`isUniqueSession`)
   - `lead_submitted` (`purpose: save_report | book_consultation`, `savingsBand` — price-drop alerts reuse `save_report` cleanly against DB constraints)

---

## What Number Would Make Us Change Direction
- If **Intake -> Confirmed Report Completion drops below `15%`** (users bounce during onboarding), simplify default presets / pre-filled industry templates instead of adding more form fields.
- If **`Report -> Email/Consultation` stays below `3%`** across `>= 100` high-savings (`>$1,000/mo`) reports, our recommendations or provenance aren't credible enough—shift priority to deeper evidence cards and live spot-check comparisons.

## Current Instrumentation Status
- Core funnel endpoints (`/api/intake`, `/api/reports`, `/api/leads`, `GET /report/[id]`) are implemented in Next.js App Router and store sanitized snapshots/leads in Postgres migrations `0003`–`0005`. Post-deployment warehouse/analytics event forwarding remains planned outside the P0 MVP.
