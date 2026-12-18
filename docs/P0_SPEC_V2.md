# Meterline P0 Product Specification (V2 — Tightened 3-Day Build)

**Remaining Build Window:** Dec 18–20, 2026  
**Baseline Preserved:** Stage 01 catalogue & validation (`src/lib/catalog/*`, `supabase/migrations/0001*`, `0002*`) remain untouched.

---

## Scope Discipline: Kept in P0 vs. Cut / Deferred

### Kept in P0 (Required for MVP & Assignment Rubric)
1. **Landing Page** (`/`)
2. **Manual Multi-Workload Form** (max **5** workloads, `localStorage`-persisted, works with AI off)
3. **Natural-Language Intake & Editable Review** (`POST /api/intake` with strict Zod validation, inferred markers, and automatic manual fallback)
4. **Results Dashboard** (headline savings, per-line breakdown, top-3 qualified alternatives, lever chart, one Meterline CTA with threshold message)
5. **Sanitized Public Report** (`/report/[id]` with static Open Graph / Twitter metadata, UUID v4 lookup, 404 handling, generic workload labels)
6. **Lead Capture with Resend** (`POST /api/leads` with `consentTransactional`, Supabase private row, Resend email, Postgres-backed IP rate limit)

### P1 / Not Built in This 3-Day Sprint (Explicitly Cut or Deferred)
- **Price-drop alerts** (no `price_drop_alert` signup flow or automated repricing cron)
- **Custom price override** (users select from the verified catalog; custom per-token override deferred)
- **Dynamic OG image generation** (use static Open Graph + Twitter/X meta tags on `/report/[id]`)
- **Card duplicate & collapse controls** (keep simple Add / Remove workload cards, max 5)
- **Disposable-email domain checks** (standard email regex/Zod validation + IP rate limit + deduplication)
- **Audio / voice transcription** (text intake + manual entry only)
- **Three-tier CTA branching** (use **one** Meterline consultation/save CTA with a simple threshold message distinguishing high vs. modest savings)
- **Lighthouse numeric score targets as acceptance gates** (follow clean mobile-first & accessibility practices, but treat formal Lighthouse audits as post-MVP verification rather than blocking P0 acceptance)

---

## End-to-End P0 User Journey

1. Visitor lands on `/` (cold traffic, zero login).
2. Visitor either describes their workloads in plain English (`POST /api/intake`) or skips directly to the manual multi-workload cards (or loads a clearly labelled demo fixture).
3. If AI intake succeeds, extracted workload fields populate the cards with `"Inferred"` badges for human review; if AI fails, times out, hits rate/budget caps, or is disabled, a clear banner activates manual entry without losing the visitor's text.
4. Visitor confirms/edits up to 5 workloads and clicks **Calculate Savings**, triggering `POST /api/reports` (or local deterministic calculation if DB is unavailable in dev) with a visible privacy notice stating that public report links expose models, generic workload labels, volumes, and savings—never emails, company names, or raw intake text.
5. Results view shows current spend, optimized spend, annual savings, per-line recommendations, top-3 qualified alternatives, lever contribution chart, and one Meterline CTA with a threshold-aware message.
6. Visitor can copy their immutable `/report/[id]` share link or submit their email (`POST /api/leads`) to receive the link via Resend.

---

## Screen-by-Screen Specification

### 1. Landing Page (`/`)
- **Purpose**: Explain Meterline in <5 seconds and route cold visitors immediately into workload analysis without a login wall.
- **User Actions**:
  - Click primary CTA (`"Analyze Your LLM Spend"`) to focus the workspace.
  - Click `"Load Sample Stack"` to prefill 2 synthetic demo workloads.
  - Expand/read FAQ items (including *"Is my data stored?"* and *"How accurate is this?"*).
- **Required Fields**: None.
- **Validation**: N/A (static/SSR content; any illustrative social proof must be explicitly labelled mocked).
- **States**:
  - *Empty/Default*: SSR hero, 3-step explanation, 6-provider trust bar, FAQ, and workspace below.
  - *Loading*: Instant SSR render (no client loading gate).
  - *Error*: Zero runtime API dependency for landing render.
  - *Success*: Smooth scroll/focus to intake/manual workspace.
- **Mobile Behavior**: Single-column vertical stack (`>=360px`), `>=44px` button heights, zero horizontal scroll.
- **Accessibility**: Single `<h1>`, `<header>`/`<main>`/`<footer>` landmarks, keyboard-accessible `<details>`/`<button>` FAQ items, `>=4.5:1` text contrast.
- **Acceptance Criteria**:
  - Cold user reaches input controls with 0 logins and 0 external API failures.
  - Hero `<=10` words and subheadline `<=25` words matching `LANDING_COPY.md`.

### 2. Multi-Workload Manual Onboarding (`#workspace`)
- **Purpose**: Primary deterministic workload editor and guaranteed zero-AI fallback.
- **User Actions**:
  - Add or remove workload cards (`1` min, **`5` max**).
  - Select current provider & verified model offering.
  - Enter monthly requests, avg input/output tokens, task type, quality requirement, repeated-prefix %, and batch-eligible %.
  - Optionally expand collapsed `"Required capabilities & existing discounts (optional)"` (tool calling, strict JSON, existing cache %, existing batch %).
  - Clear draft or submit confirmed workloads.
- **Required Fields (per workload, 1–5 workloads)**:
  - `offeringId`: verified catalog offering ID (enum/allowlist from `verified-catalog.json`).
  - `taskType`: `chat | classification_extraction | summarisation | code_generation | rag_qa | agentic_multi_step`.
  - `qualityRequirement`: `must_stay_frontier | good_enough | cheapest_that_works`.
  - `requestsPerMonth`: integer `1 .. 100_000_000` (zero blocked cleanly in UI/API; engine `0`-volume behavior remains unit-tested separately).
  - `avgInputTokens`: integer `1 .. 2_000_000` (zero blocked cleanly in UI/API).
  - `avgOutputTokens`: integer `1 .. 200_000` (zero blocked cleanly in UI/API).
  - `repeatedPrefixPct`: number `0 .. 100` (slider + numeric input).
  - `batchEligiblePct`: number `0 .. 100` (slider + numeric input).
  - *Optional collapsed*: `requiresToolCalling` (boolean), `requiresStrictJson` (boolean), `existingCacheHitPct` (`0..100`), `existingBatchPct` (`0..100`).
- **Validation**:
  - Shared client/server Zod schema; finite non-negative numbers; inline field errors.
  - `localStorage` persistence under `meterline:draft:v2` storing structured numeric/enum fields only (no raw prompts or PII).
- **States**:
  - *Empty*: 1 clean card (or restored draft with `"Clear draft"` button).
  - *Loading*: Submit button disabled (`"Calculating..."`) during `POST /api/reports`.
  - *Error*: `role="alert"` summary + focus moved to first invalid input.
  - *Success*: Renders Results Dashboard with confirmed inputs.
- **Mobile Behavior**: Stacked cards; every slider paired with an `inputmode="numeric"` number box; wrap-friendly Add/Remove controls.
- **Accessibility**: Explicit `<label for>`, visible units (`tokens/call`, `%`, `calls/month`), `aria-invalid` + `aria-describedby`, keyboard-accessible selects and sliders.
- **Acceptance Criteria**:
  - Entering 2 workloads, refreshing the browser, editing 1, and calculating works with `OPENROUTER_API_KEY` unset.
  - Trying to add a 6th workload is cleanly prevented with a clear max-5 message.

### 3. Natural-Language Intake & Review (`POST /api/intake`)
- **Purpose**: Convert plain-English stack descriptions into editable draft workloads for user review before any cost calculation.
- **User Actions**:
  - Type/paste description or click `"Try example description"`.
  - Click `"Extract Workloads"` or `"Skip and enter manually"`.
  - Review `"AI-drafted, please check"` badges (`Explicit` / `Inferred` / `Unknown — fill manually`), edit any field, then submit confirmed cards.
- **Required Fields**:
  - `description`: trimmed string, `10 .. 2,000` characters (`8 KB` max HTTP request body).
- **Validation**:
  - Client & server enforce `10..2,000` chars via `.strict()` `IntakeRequestSchema`.
  - Server sends description as untrusted delimited data to pinned OpenRouter structured-output model (`OPENROUTER_API_KEY`, `OPENROUTER_INTAKE_MODEL`, `temperature: 0`, `max_tokens: 1,200`), validates JSON via `.strict()` `IntakeExtractionResponseSchema`, reconciles every `offeringId` against the verified catalog (remapping unambiguous bare `modelId`s to `"inferred"` or dropping unknown IDs to `null` / `"unknown"`), caps at 5 workloads, and records per-field `fieldSources`. Raw `description` is never logged or stored.
  - Protected by fail-closed Postgres per-IP rate limit and atomic `$5.00/day` UTC budget reservation.
- **States**:
  - *Empty*: Textarea + char counter (`0 / 2,000`) + `"Skip and enter manually"` button.
  - *Loading*: `"Extracting..."` button disabled state + `aria-live="polite"` progress status, 12s timeout, duplicate clicks blocked.
  - *Error / Fallback*: Timeout, 429, `$5/day` cap reached, invalid JSON, or missing API key shows non-blocking fallback alert preserving user text in the textarea; manual form stays fully usable.
  - *Success*: Populates `1..5` cards with visible `"AI-drafted, please check"` text badges requiring explicit user review before calculation.
- **Mobile Behavior**: Auto-sized textarea (`>=4` rows), `>=44px` touch buttons.
- **Accessibility**: Labelled textarea, `aria-live="polite"` status region, `role="alert"` error fallback, text-labelled `"AI-drafted, please check"` badges (not color-only).
- **Acceptance Criteria**:
  - Malformed LLM JSON, unknown model IDs, prompt-injection payloads, and exhausted budget never crash or compute bogus numbers—all fall back cleanly to the manual form while keeping the user's text intact.

### 4. Results Dashboard
- **Purpose**: Present deterministic savings, per-workload explanations, top-3 qualified alternatives, and lever attribution clearly enough to screenshot and trust.
- **User Actions**:
  - Review headline monthly/annual savings and percentage.
  - Inspect per-line card (`Current -> Recommended -> Savings` + 1-sentence reason + expandable top-3 options & excluded-model reasons + source links).
  - Inspect lever contribution chart (`Routing`, `Downgrade`, `Prompt Caching`, `Batch`, `Meterline 20% Assumption`).
  - Click `"Copy Public Link"` or `"Edit Workloads"`, or act on the Meterline CTA.
- **Required Displayed Data**:
  - `currentMonthlyUsd`, `optimizedMonthlyUsd`, `monthlySavingsUsd`, `annualSavingsUsd` (`12 × monthly`), `savingsPct`, and separate disclosure of the fictional Meterline 20% committed-capacity assumption.
  - **Visible & Editable `EngineAssumptions` Panel**: Engine receives `assumptions: EngineAssumptions` explicitly (never global state) and must display all four values with labels and categories:
    - `routingEasySharePct = 40%` (**estimate**)
    - `cacheReadHitPct = 90%` (**estimate**)
    - `cacheWritePct = 10%` (**estimate**)
    - `commitmentDiscountPct = 20%` (**Meterline assumption (fixed)**)
  - If any evaluated model has `runDate > validUntil`, show a visible `"Pricing may have changed since last verification"` notice.
  - **Single CTA with simple threshold message**:
    - If `monthlySavingsUsd >= 1000`: *"High-impact savings ($X/mo): talk to Meterline about committed capacity & automated routing."*
    - If `monthlySavingsUsd < 50`: *"Your stack is already lean ($X/mo potential)—save your report or review the assumptions below."*
    - Otherwise (`$50–$999.99/mo`): *"Save this report link or request a Meterline architecture review."*
- **Validation**: All numbers recomputed server-side in micro-dollars on `POST /api/reports`; zero-baseline lines never divide by zero.
- **States**:
  - *Empty*: Prompts user to confirm at least 1 workload.
  - *Loading*: Skeleton placeholders while `POST /api/reports` runs.
  - *Error*: Clear retry message if save fails.
  - *Success*: Displays full reconciled breakdown (`sum(levers) === current - optimized`) + persistent `/report/[id]` link.
- **Mobile Behavior**: Stacked KPI summary cards, responsive lever bars, card-stacked top-3 comparison on `<640px`.
- **Accessibility**: Text/table numeric equivalents alongside lever chart bars, proper heading hierarchy (`h2`/`h3`), color + text labels.
- **Acceptance Criteria**:
  - Headline savings, per-line totals, and lever chart sum reconcile to the exact cent.

### 5. Public Shareable Report (`/report/[id]`)
- **Purpose**: Provide an immutable, login-free public URL that preserves calculation reproducibility and strips all private/free-text user data.
- **User Actions**:
  - Open `/report/[id]` in any clean browser.
  - Copy share URL or click `"Analyze your own stack"` (`/`).
- **Required Projection Fields (Strict Allowlist)**:
  - `id` (UUID v4), `createdAt`, `catalogVersion`, `pricingCheckedDate`.
  - `sanitizedWorkloads`: **generic labels only** (`"Workload 1"`, `"Workload 2"`, or task type—**never** user-entered free-text labels, raw descriptions, emails, company names, or roles), provider/model ID, volumes, token counts, task type, quality tier, prefix%, batch%.
  - `engineResult`: deterministic totals, per-line recommendations, top-3 options, lever breakdown, source URLs, **visible `EngineAssumptions` snapshot** (`routingEasySharePct` [estimate], `cacheReadHitPct` [estimate], `cacheWritePct` [estimate], `commitmentDiscountPct` [Meterline assumption (fixed)]), and `"Pricing may have changed"` warning if any entry exceeded `validUntil`.
- **Metadata**: Static `<title>`, description, Open Graph, and Twitter/X card meta tags (no dynamic OG image generation in P0); `robots: { index: false, follow: false }`.
- **Validation**: Non-UUID or unknown `id` returns HTTP `404`.
- **States**: *Loading* (SSR), *404* (clean not-found state with `/` link), *Error* (500 message), *Success* (immutable report render).
- **Mobile Behavior**: Identical responsive layout to Results Dashboard.
- **Accessibility**: Same WCAG 2.1 AA landmarks, headings, chart text equivalents, and `aria-live="polite"` `"Copied"` announcement.
- **Acceptance Criteria**:
  - Opening `/report/[id]` in incognito requires no login and leaks zero emails, company names, roles, free-text labels, or raw intake descriptions in HTML or JSON.

### 6. Lead Capture (`POST /api/leads`)
- **Purpose**: Let users email their `/report/[id]` link via Resend and optionally request a Meterline consultation.
- **User Actions**:
  - Fill email + optional company/role/spend band + check `consentTransactional`, then submit.
- **Required Fields**:
  - `reportId`: UUID v4 (required).
  - `email`: valid email string, max `254` chars (required; standard Zod email check, no disposable-domain blocklist in P0).
  - `consentTransactional`: boolean `true` (required).
  - `companyName`: optional string (`<=120` chars).
  - `role`: optional enum.
  - `monthlySpendBand`: optional enum.
- **Validation & Abuse Protection**:
  - Server-side Zod validation, Postgres per-IP rate limit, deduplication on `(reportId, email)` to prevent duplicate Resend sends.
  - Private `leads` table protected by RLS (server service role only).
- **States**:
  - *Empty*: Compact form beneath results.
  - *Loading*: Disabled submit (`"Sending..."`).
  - *Error*: Inline email/consent error, 429 rate-limit message, or graceful fallback showing the saved `/report/[id]` link directly if Resend fails.
  - *Success*: Confirmation (`"Report emailed to ..."`) + clickable report link.
- **Mobile Behavior**: Single-column inputs with `type="email"` and `autocomplete="email"`, `>=44px` controls.
- **Accessibility**: Explicit `<label>`, `aria-invalid` + `aria-describedby`, `aria-live="polite"` submission feedback.
- **Acceptance Criteria**:
  - Valid submission writes 1 private row in Supabase `leads`, sends 1 transactional email via Resend containing `/report/[id]`, and blocks rapid duplicate spam.
