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
