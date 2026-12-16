# Build Log

## Day 1 — 2026-12-16
**Hours worked:** 0.5
**Shipped today:** Initialized Next.js App Router + strict TypeScript + Tailwind CSS project skeleton, Supabase Stage 01 catalog migration, `.env.example`, GitHub Actions CI workflow, and Stage 01 architecture/provenance docs (`ARCHITECTURE.md`, `PRICING_SOURCES.md`, `MODEL_TIERS.md`). *(Will update at end of Day 1 sprint after Phases 2–3 complete.)*
**Learned:** Separating canonical models from offerings early prevents conflating OpenRouter router pricing/capabilities with direct-provider guarantees; TypeScript `noUncheckedIndexedAccess` and explicit `unknown` union states keep missing prices from silently turning into `0`.
**Stuck on:** None so far; direct-provider prices and benchmark scores remain `pending_verification` until live official source checks are executed.
**Tomorrow:** Complete Stage 02 deterministic baseline cost engine and hand-checked arithmetic fixtures.

## 2026-12-16 � OpenRouter Catalogue Research

### Completed
- Successfully fetched the public OpenRouter model catalogue without an API key.
- Inspected 473 model records.
- Identified the required model namespaces: OpenAI, Anthropic, Google, Mistral, DeepSeek and Meta.
- Inspected model endpoint details and identified hosting-provider differences.
- Verified example hosted offerings from Groq, Together and DeepInfra.
- Inspected multiple DeepInfra service tiers and preserved their distinct pricing and endpoint tags.
- Confirmed that model creator and hosting provider must be represented separately.

### Important findings
- OpenRouter model IDs do not reliably identify hosting providers.
- Endpoint-level records contain provider, tag, service tier, quantization and pricing information.
- Request-based pricing must not be confused with token-based pricing.
- Original pricing values and source provenance must be preserved.

### Pending
- Implement normalized catalogue schemas.
- Implement reusable OpenRouter importer and staging diff.
- Add offline fixtures and automated validation tests.
- Verify direct-provider pricing and benchmark evidence.

### Status
Research and API inspection completed. Importer implementation not yet completed.
