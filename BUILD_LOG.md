# Build Log

## Day 1 — 2026-12-15
**Hours worked:** 0
**Shipped today:** No code or repository work completed today; assignment brief received and reviewed.
**Learned:** Reviewed the six mandatory MVP features, required root documentation structure, and Stage 01 data-first architecture before initializing the repository.
**Stuck on:** Nothing; setup scheduled for Day 2.
**Tomorrow:** Initialize the GitHub repository, Next.js + strict TypeScript foundation, Supabase migrations, CI skeleton, and inspect the live public OpenRouter catalogue.

## Day 2 — 2026-12-16
**Hours worked:** 1.5
**Shipped today:** Initialized the Meterline Next.js App Router + strict TypeScript + Tailwind CSS project skeleton (`f2c5b6a`), Supabase Stage 01 SQL migration, `.env.example`, GitHub Actions CI workflow, initial documentation (`README.md`, `ARCHITECTURE.md`, `PRICING_SOURCES.md`, `MODEL_TIERS.md`), and completed live public OpenRouter catalogue research (`143a6ab`) inspecting 473 models and endpoint-level hosted offerings (Groq, Together, DeepInfra).
**Learned:** OpenRouter model IDs identify the model creator rather than the inference host; endpoint-level responses carry separate `provider_name`, `tag`, `service_tier`, `quantization`, and `supports_implicit_caching` metadata; and request-based fees (`request`) must never be scaled as token prices.
**Stuck on:** Stopped before building the normalized catalogue importer, staging diff, offline fixture, and CLI scripts.
**Tomorrow:** Fix Phase 1A schema/pricing edge cases, align SQL migration `0002`, and complete the Stage 01 OpenRouter importer, staging diff, offline fixture, CLI commands, and automated tests.

## Day 3 — 2026-12-17
**Hours worked:** TODO(user): combined real hours for Dec 17
**Shipped today:**
- **Stage 01 completion:** Fixed all Phase 1A review findings (`pricing.ts` bounded exponents, underflow-to-zero protection, `web_search`/`image`/extra-charge handling, exact decimal preservation; `normalize.ts` empty `canonical_slug` fallback, independent `endpointTag`/`serviceTier`/`quantization`, `endpointName` vs URL separation, `rawMetadata` and `isOpenWeight` preservation; `schemas.ts` `PromptGuidelineSchema` and `0`-limit tolerance). Added additive migration `supabase/migrations/0002_catalog_schema_alignment.sql`, staging/diff/idempotency module (`src/lib/catalog/staging.ts`), live + offline OpenRouter importer (`src/lib/catalog/openrouter.ts`), source-derived offline fixture (`data/fixtures/openrouter-sample.json`), CLI scripts (`scripts/import-openrouter.ts`, `scripts/inspect-catalog.ts` with outage snapshot preservation), and 22 passing Stage 01 unit tests (`tests/catalog/`).
- **Day 4–6 preparation:** Tightened P0 spec (`docs/P0_SPEC_V2.md`), resolved deterministic engine rules (`docs/ENGINE_SPEC.md`, `src/lib/engine/assumptions.ts`), fetched official provider pricing pages into `data/pricing/verified-catalog.json` (19 models) and `docs/PRICING_GAPS.md`, wrote independent BigInt rational reference calculator (`scripts/reference-calc.ts`) with 14 fixtures (`tests/engine/fixtures.json`) and test scaffolds (`TESTS.md`), added security spec (`docs/SECURITY.md`), outreach/interview templates (`CUSTOMER_CONVERSATIONS.md`, `docs/OUTREACH.md`), root submission doc scaffolds (`RETRO.md`, `PROMPTS.md`, `GTM.md`, `UNIT_ECONOMICS.md`, `LANDING_COPY.md`, `METRICS.md`), Vercel/Supabase infra prep (`vercel.json`, `docs/DEPLOY.md`, `supabase/migrations/0003_reports_leads_security.sql`, `.env.example`), `check:todos` script, and 3-day execution plan (`docs/PLAN.md`).
**Learned:** Live OpenRouter `/api/v1/models` responses include `links.details` for endpoint lookup, inline `endpoints` route strings, `pricing.overrides` arrays for time-band rules, `discount` metadata on endpoints, and explicit `is_open_weight` booleans; checking the rational reference calculator output against official provider docs also revealed that `cacheWriteUsdPer1m` must be `null` (billing writes at base input rate) when a provider has no separate write surcharge, and that OpenAI/Anthropic short-context thresholds and Gemini 4 cache-write effective dates (`2027-01-12`) must be explicitly modelled.
**Stuck on:** Mistral batch/limits, Groq direct Llama pricing (`Contact Sales`), and Together batch rates remain `unverified` in `docs/PRICING_GAPS.md`; benchmark tiers (`MODEL_TIERS.md`) and 3 real customer interviews remain pending user verification/execution.
**Tomorrow:** Dec 18 (Day 4) — Apply Supabase migrations `0001`–`0003` and smoke-test rate limits/budget RPCs, resolve priority pricing/benchmark gaps, implement pure TypeScript deterministic cost engine + tests, build manual multi-workload form + results UI, and deploy initial build to Vercel.
