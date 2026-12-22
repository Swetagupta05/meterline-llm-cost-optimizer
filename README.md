# Meterline — LLM Cost Optimizer

Meterline is an evidence-driven LLM API cost optimizer built for engineering leads and technical founders running production AI workloads. It maps real workload parameters onto provenance-backed pricing across six provider families (`OpenAI`, `Anthropic`, `Google Gemini`, `Mistral`, `DeepSeek`, plus hosted open-weight providers `Groq` and `Together AI`) using a strictly deterministic `BigInt` optimization engine rather than LLM guesses.

---

## Live Demo & Visual Assets

- **Live Deployed URL:** https://meterline-llm-cost-optimizer-sable.vercel.app/
- **Screenshots (3+):** Not yet captured. Add verified screenshots after completing the live browser checks.
- **Demo Video Link:** Not yet recorded.

---

## Engineering Verification

- **Recorded CI evidence:** [GitHub Actions run #52](https://github.com/Swetagupta05/meterline-llm-cost-optimizer/actions/runs/50943849970) passed on commit `d5511c6` (22 December 2026). It completed dependency installation, lint, TypeScript type-checking, all tests (**17 test files / 103 tests passed**), and the Next.js production build. CI validates the committed code; it does not replace live-service checks.
- **Engineering audit:** [ENGINEERING_AUDIT.md](ENGINEERING_AUDIT.md)
- **Hardening report:** [ENGINEERING_HARDENING_REPORT.md](ENGINEERING_HARDENING_REPORT.md)
- **Performance measurements and limitations:** [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md)
- **Security review:** [SECURITY_REVIEW.md](SECURITY_REVIEW.md)
- **Live deployment gates:** [docs/LIVE_CHECKLIST.md](docs/LIVE_CHECKLIST.md)

CI passing does not mean live external integrations are verified. Supabase migration/RLS checks, OpenRouter account-level spend cap, Resend delivery, Vercel production smoke tests, and mobile Lighthouse audits remain pending until completed against the real services.

---

## Required Submission Documentation (14 Files)

All 14 required root-level documents are present in the repository. Each document has a distinct purpose:

| File | What it covers |
|---|---|
| [README.md](README.md) | Product overview, setup, deployment, verification and demo entry point |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, data flow, security boundaries and scaling assumptions |
| [DEVLOG.md](DEVLOG.md) | Commit-history-based engineering chronology |
| [BUILD_LOG.md](BUILD_LOG.md) | Day-by-day build decisions, work completed and remaining verification |
| [RETRO.md](RETRO.md) | Technical lessons, scope decision, intake learning and self-assessment |
| [TESTS.md](TESTS.md) | Automated test inventory, engine fixtures and manual verification cases |
| [PRICING_SOURCES.md](PRICING_SOURCES.md) | Provider pricing references, dates and discount-stacking evidence |
| [MODEL_TIERS.md](MODEL_TIERS.md) | Model eligibility tiers, capability gates and benchmark limitations |
| [PROMPTS.md](PROMPTS.md) | Runtime intake prompt, schema and LLM safety boundary |
| [GTM.md](GTM.md) | Target customer, trigger events and first-user acquisition assumptions |
| [UNIT_ECONOMICS.md](UNIT_ECONOMICS.md) | Explicit financial assumptions, CAC, LTV and break-even arithmetic |
| [CUSTOMER_CONVERSATIONS.md](CUSTOMER_CONVERSATIONS.md) | Interview protocol and records to complete only after real conversations |
| [LANDING_COPY.md](LANDING_COPY.md) | Product messaging, FAQ and clearly labelled mock social proof |
| [METRICS.md](METRICS.md) | North Star metric, funnel measures and instrumentation plan |

## Quick Start (Local Development)

```bash
npm install
cp .env.example .env.local
npm run lint
npm run typecheck
npm test        # 17 test files, 103 automated tests passing
npm run build
npm run dev
```

- **Local UI without external keys:** The landing page, sample stack loader, OpenAI/Anthropic Console CSV usage importer (`Sample CSV` included), manual 1–5 workload editor (`localStorage` draft persistence + card duplication), live editable assumptions panel, deterministic `computeReport` engine, Stage 08 migration/eval CSV & Markdown export, and results dashboard all run completely locally with zero API keys or network calls.
- **Launch & technical announcement draft:** [`LAUNCH_POST.md`](LAUNCH_POST.md) holds the Show HN / technical blog and X thread announcing Meterline.
- **Stage 01 Catalogue CLI (no API key required):**
  ```bash
  npm run catalog:import          # Live public OpenRouter fetch (falls back to offline fixture on outage)
  npm run catalog:import -- --offline
  npm run catalog:inspect -- --family meta-llama --host groq
  ```
- **Pre-submission placeholder audit:** `npm run check:todos`

---

## Environment Variables (Names Only — Never Commit Secrets)

Full configuration guidance lives in [`.env.example`](.env.example) and [`docs/DEPLOY.md`](docs/DEPLOY.md):

- **Server-only (never `NEXT_PUBLIC_*`):** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `IP_HASH_SALT`, `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_DAILY_SEND_CAP`, `OPENROUTER_API_KEY`, `OPENROUTER_INTAKE_MODEL`, `LLM_DAILY_BUDGET_USD`
- **Client-safe public:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL`

---

## Deployment Instructions (Vercel + Supabase + Resend + OpenRouter)

1. Follow the ordered 8-step migration runbook in [`docs/DEPLOY.md`](docs/DEPLOY.md) to apply `supabase/migrations/0001_stage01_catalog.sql` through `0005_budget_idempotency.sql` in exact numeric order.
2. Verify RLS & `service_role` RPC permissions with [`scripts/concurrency-test.sql`](scripts/concurrency-test.sql).
3. Configure a hard `$5.00` credit cap on `OPENROUTER_API_KEY` and set `OPENROUTER_INTAKE_MODEL` to one verified allowlisted intake model (`openai/gpt-6-luna`, `anthropic/claude-haiku-5.5`, `deepseek/deepseek-v4.1-flash-1017`, or `google/gemini-3.5-flash-lite`).
4. Verify your Resend SPF/DKIM domain matching `EMAIL_FROM`.
5. Set all 12 environment variables in Vercel Project Settings (`vercel.json` is configured), deploy `main`, and complete [`docs/LIVE_CHECKLIST.md`](docs/LIVE_CHECKLIST.md) (including live HTTP smoke checks and mobile Lighthouse audits).

---

## 5 Real Engineering & Product Trade-Offs

1. **Deterministic `BigInt` Cost Engine Separated from AI Extraction:** LLM output (`POST /api/intake`) stops at structured `.strict()` Zod JSON extraction with field provenance (`explicit` / `inferred` / `unknown`). All pricing math (`10^-48 USD` `BigInt` rational scaling) runs purely in TypeScript (`src/lib/engine/`) so an LLM can never hallucinate prices or savings.
2. **Requirement-Based Gating & `unknown` Preservation Over Price-Only Sorting:** Rather than replacing missing prices with `$0` or ignoring capability flags, candidates are gated strictly on tool calling, strict JSON, context window, short-context pricing boundaries (`shortContextMaxInputTokens`), and `validUntil` expiry dates with explicit exclusion reason codes.
3. **Separated Outstanding Reservations vs. Settled Spend + Fail-Closed Model Cost Cap (`0005`):** Early rate-limit/budget checks risked retry collisions and unverified intake model costs. Migration `0005` separates `budget_ledger.reserved_micro_usd` from `budget_ledger.spent_micro_usd` with UUID idempotency and `$50.00` SQL bounds, while `resolveVerifiedIntakeModelPolicy` refuses unallowlisted or unverified intake models before calling OpenRouter.
4. **In-Process Client Compute + Snapshot Immutability:** Moving calculation in-process makes the workload editor and live assumptions panel work offline with zero DB roundtrips, while `POST /api/reports` independently recomputes server-side on save and freezes normalized assumptions/prices into immutable UUID v4 snapshots (`GET /report/[id]`) with strict field allowlisting (`noindex`, zero PII, zero free-text labels).
5. **Conservative Non-Stacking Default for Unverified Providers:** Cache and batch discounts stack only where official provider documentation explicitly confirms stacking (`OpenAI`, `Anthropic`, `Google Gemini`); `Groq` (explicit non-stacking), `Mistral`, and `Together AI` (`stacking_unverified`) default conservatively to non-stacking to avoid overstated savings.
