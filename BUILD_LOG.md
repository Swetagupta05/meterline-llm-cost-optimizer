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
**Hours worked:** 2.0
**Shipped today:** Fixed all Phase 1A review findings (`pricing.ts` bounded exponents, underflow-to-zero protection, `web_search`/`image`/extra-charge handling, exact decimal preservation; `normalize.ts` empty `canonical_slug` fallback, independent `endpointTag`/`serviceTier`/`quantization`, `endpointName` vs URL separation, `rawMetadata` and `isOpenWeight` preservation; `schemas.ts` `PromptGuidelineSchema` and `0`-limit tolerance). Added additive migration `supabase/migrations/0002_catalog_schema_alignment.sql`, staging/diff/idempotency module (`src/lib/catalog/staging.ts`), live + offline OpenRouter importer (`src/lib/catalog/openrouter.ts`), source-derived offline fixture (`data/fixtures/openrouter-sample.json`), CLI scripts (`scripts/import-openrouter.ts`, `scripts/inspect-catalog.ts`), and automated unit tests (`tests/catalog/`).
**Learned:** Live OpenRouter `/api/v1/models` responses include `links.details` for endpoint lookup, inline `endpoints` route strings, `pricing.overrides` arrays for time-band rules, `discount` metadata on endpoints, and explicit `is_open_weight` booleans — verifying live payloads prevented `[object Object]` coercion and missing tier distinctions.
**Stuck on:** Direct-provider official pricing pages and benchmark scores remain `pending_verification` / `unknown` for Stage 02/06 verification; Stage 01 importer keeps router-sourced rates cleanly separated as `candidate_router`.
**Tomorrow:** Implement Stage 02 deterministic baseline cost engine (`validateWorkload`, `calculateListCost`, `getEligibleCandidates`, `rankCandidates`, `aggregateReport`) with hand-checked fixtures and verified official pricing for the six provider families.

## Day 3 (Preparation) — 2026-12-17
**Hours worked:** TODO(user): fill in real hours
**Shipped today:** Prepared Day 4–6 execution blockers without modifying Stage 01 catalogue code: tightened P0 specification (`docs/P0_SPEC_V2.md`), resolved deterministic engine rules (`docs/ENGINE_SPEC.md`), fetched official provider pricing pages to produce `data/pricing/verified-catalog.json` (19 models) and `docs/PRICING_GAPS.md`, wrote independent BigInt rational reference calculator (`scripts/reference-calc.ts`) with 14 fixtures (`tests/engine/fixtures.json`) and invariant tests (`tests/engine/invariants.test.ts`), added security spec (`docs/SECURITY.md`), outreach/interview templates (`CUSTOMER_CONVERSATIONS.md`, `docs/OUTREACH.md`), root submission doc scaffolds (`RETRO.md`, `PROMPTS.md`, `GTM.md`, `UNIT_ECONOMICS.md`, `LANDING_COPY.md`, `METRICS.md`, `TESTS.md`), Vercel/Supabase infra prep (`vercel.json`, `docs/DEPLOY.md`, `supabase/migrations/0003_reports_leads_security.sql`, updated `.env.example`), and the 3-day execution plan (`docs/PLAN.md`).
**Learned:** Hand-checking the rational reference calculator caught that `cacheWriteUsdPer1m: 0` must remain `null` when a provider has no write surcharge (otherwise writes bill at `$0` instead of base input price).
**Stuck on:** Mistral batch/limits, Groq direct Llama pricing (`Contact Sales`), and Together batch rates remain `unverified` in `docs/PRICING_GAPS.md`; 3 real customer interviews still need to be scheduled and completed by the user.
**Tomorrow:** Verify pricing gaps, implement pure TS deterministic cost engine + tests, build manual workload form + results UI, and deploy initial build to Vercel.
