# Remaining 3-Day Execution Plan (`docs/PLAN.md`)

**Window:** Dec 18–20, 2026 (Days 4–6 of 6-day assignment)  
**Hard Constraints:**
- Preserve all Stage 01 code (`src/lib/catalog/*`, `tests/catalog/*`).
- At least **one real commit per calendar day** (`Dec 18`, `Dec 19`, `Dec 20` -> 5 total distinct commit dates with `Dec 16` + `Dec 17`).
- Never fabricate prices, benchmarks, interviews, or build-log hours.

---

## Day 4 — Friday, Dec 18, 2026
**Goal:** Verified data + Deterministic Engine + Manual Form + Results UI + First Live Deploy.

1. **Apply Migrations `0001`–`0003` & Run DB/Key Setup (see `docs/DEPLOY.md`):**
   - Apply `0001`, `0002`, and `0003_reports_leads_security.sql` on Supabase; run the `check_and_increment_rate_limit` and 10-concurrent-call `reserve_daily_llm_budget` smoke tests; set a hard `$5.00` credit limit on the dedicated OpenRouter key.
2. **Resolve Pricing Gaps** (`docs/PRICING_GAPS.md` -> `data/pricing/verified-catalog.json`):
   - Manually verify Mistral batch/specs, Groq Llama/tool flags, and Together batch/limits in browser, or keep unverified entries excluded cleanly.
   - Populate verified benchmark tiers (`MODEL_TIERS.md`).
3. **Deterministic Cost Engine** (`src/lib/engine/`):
   - Implement `bigint` micro-dollar engine matching `docs/ENGINE_SPEC.md` (`routing -> downgrade -> caching -> batch -> Meterline 20%`).
   - Add `tests/engine/engine.test.ts` validating all 14 scenarios in `tests/engine/fixtures.json`.
4. **Landing + Manual Multi-Workload Form (max 5) + Results Dashboard**:
   - Build `/` landing + manual workload editor (`localStorage`, zero-AI fallback, sliders + numeric inputs) + Results dashboard (headline savings, per-line 1-sentence reason, top-3 options, lever chart, single CTA with threshold message).
5. **End-of-Day Checkpoint & Commit:**
   - Run `lint`, `typecheck`, `test`, `build`. Deploy initial manual MVP to Vercel.
   - Commit & push to `main` (distinct date #3).
   - *Parallel user task:* Conduct Customer Interview #1 (and #2 if possible).

**Day 4 Cut Line (if behind):** Skip expandable top-3 trade-off drawer polish and ship a clean flat table for top-3 options; keep `Mistral`/`Together` gaps marked `unverified` rather than spending >45m hunting JS tabs.

---

## Day 5 — Saturday, Dec 19, 2026
**Goal:** Immutable Public Reports + Lead Email + Bounded AI Intake.

1. **Verify Environment & Pre-Populated DB Schema (`0003` applied on Day 4):**
   - Confirm Vercel `.env` variables match `docs/DEPLOY.md` and Supabase RLS is active.
2. **Public Report Snapshot (`POST /api/reports` & `/report/[id]`)**:
   - Server-side engine recomputation, UUID v4 snapshot, generic workload labels (`Workload 1`), 404 handling, static OG/X meta tags.
   - Add public-projection privacy test (no PII or free-text labels).
3. **Lead Capture & Resend (`POST /api/leads`)**:
   - Validate `consentTransactional`, Postgres IP rate limit, dedupe on `(reportId, email)`, send email via Resend.
4. **Natural-Language Intake (`POST /api/intake`) — LAST (only after #1–#3 work)**:
   - OpenRouter structured JSON extraction, Zod validation, `offeringId` allowlist check, Postgres `$5/day` atomic reservation, `"Inferred"` badges, manual fallback.
   - Add `>= 2` LLM schema/fallback tests + `$5/day` concurrency test; update `PROMPTS.md`.
5. **End-of-Day Checkpoint & Commit:**
   - Run `lint`, `typecheck`, `test`, `build`; deploy & smoke-test on Vercel.
   - Commit & push to `main` (distinct date #4).
   - *Parallel user task:* Finish Customer Interview #3; populate `CUSTOMER_CONVERSATIONS.md`.

**Day 5 Cut Line (if behind):** If time runs short before AI intake is stable, disable live `/api/intake` behind a clean fallback message (`"AI extraction temporarily disabled — enter workloads manually"`) while still writing and testing `IntakeExtractionResponseSchema` validation + fallback tests, so `/report/[id]` and `/api/leads` ship rock-solid!

---

## Day 6 — Sunday, Dec 20, 2026
**Goal:** Security Verification, Complete All 13 Docs, Demo Media, Final Deploy & Submit.

1. **Security & E2E Smoke Pass** (`docs/SECURITY.md`):
   - Test incognito `/report/[id]` (zero PII/free-text leaks), 404 on invalid UUID, `$5/day` cap exhaustion fallback, rate limit 429s, and Resend email delivery.
2. **Complete All 13 Root Markdown Docs**:
   - Finalize `README.md` (with live URL, **3+ screenshots**, **demo video link**, 5 trade-offs), `ARCHITECTURE.md`, `TESTS.md`, `RETRO.md` (5 answers, 150–400w each), `BUILD_LOG.md` (Day 6 entry + fill in real hours), `GTM.md`, `UNIT_ECONOMICS.md`, `CUSTOMER_CONVERSATIONS.md`, `LANDING_COPY.md`, `METRICS.md`, `PRICING_SOURCES.md`, `MODEL_TIERS.md`, `PROMPTS.md`.
3. **Final Verification & Submission**:
   - Run pre-submission TODO guard (`npm run check:todos` or `./scripts/check-todos.sh`) and confirm zero unresolved `TODO(user)` markers remain anywhere in the repo (excluding `scripts/` and check-todos documentation lines).
   - Verify `git log --pretty=format:"%ad" --date=short | sort -u | wc -l >= 5`.
   - Commit & push final changes to `main` (distinct date #5); confirm green GitHub Actions CI.
   - Submit **one** Google Form response before **11:59 PM IST**.

**Day 6 Cut Line (if behind):** Cut all P1/P2 extras (migration card, voice, alerts, custom prices) completely; protect 2 hours of buffer for screenshots, demo video, green CI verification, and Google Form submission.
