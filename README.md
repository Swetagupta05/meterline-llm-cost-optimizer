# Meterline — LLM Cost Optimizer

Meterline is an evidence-driven LLM cost optimization web application for engineering leads and technical founders running production AI workloads. It maps real workloads onto provenance-backed model pricing, caching, batch, and routing levers to produce auditable savings reports and practical migration plans.

## Current Development Status

**Stage 01 — Data Foundation (Day 3)** is complete:
- Next.js App Router + strict TypeScript + Tailwind CSS skeleton
- Provenance-backed catalogue domain (`CanonicalModel`, `ModelOffering`, `PricingRule`, `BenchmarkEvidence`, `PromptGuideline`, `CatalogSnapshot`) with Zod schemas
- Decimal-safe per-token-to-1M normalization (`shiftDecimalString`) with bounded exponents, underflow protection, explicit `unknown` preservation, and separated non-token charges (`request`, `image`, `web_search`)
- Public OpenRouter importer (`GET https://openrouter.ai/api/v1/models` + selective endpoint-level `links.details` retrieval, no API key required)
- Staging diff, duplicate/anomaly detection, repeat-import idempotency, and verified-snapshot preservation
- Source-derived offline fixture fallback (`data/fixtures/openrouter-sample.json`)
- CLI commands (`npm run catalog:import`, `npm run catalog:inspect`)
- Supabase-ready Postgres migrations (`0001_stage01_catalog.sql`, `0002_catalog_schema_alignment.sql`)
- GitHub Actions CI workflow (lint, type-check, tests, production build)

> Not yet implemented (planned for Stages 02–12): deterministic cost engine, manual onboarding UI, AI workload intake, results dashboard, Supabase report persistence, and Resend email delivery.

## Architecture Overview

1. **Catalogue & Ingestion (Stage 01)**: Strictly separates *canonical models* (model creator, identity, aliases, open-weight flag) from *model offerings* (hosting provider, API surface, endpoint name/tag/tier/quantization, tri-state capabilities) and *pricing rules* (original raw units + normalized USD per 1M tokens + flat non-token charges). Router-derived OpenRouter rates remain labelled `candidate_router` and are never treated as verified direct-provider rates.
2. **Deterministic Cost Engine (Stages 02 & 04)**: Pure TypeScript calculation library (no LLM calls in pricing math or model ranking).
3. **AI Workload Intake (Stage 05)**: Optional server-side OpenRouter structured JSON extraction with Zod validation, manual review/edit, and graceful manual fallback.
4. **Persistence & Sharing (Stages 09–10)**: Supabase immutable report snapshots, privacy-safe public URLs, dynamic Open Graph previews, and Resend email delivery.

## Quick Start

```bash
npm install
cp .env.example .env
npm run lint
npm run typecheck
npm test
npm run build
```

### Catalogue CLI (No API Key Required)

```bash
# Live public OpenRouter import (falls back to offline fixture on network failure)
npm run catalog:import

# Offline development fixture import
npm run catalog:import -- --offline

# Inspect staged catalogue (supports --family, --host, --surface, --suspicious, --limit)
npm run catalog:inspect
npm run catalog:inspect -- --family meta-llama --host groq
```

### Environment Variables

See `.env.example` for all required variables. Stage 01's public catalogue importer requires **no API keys**. Server-only secrets (`OPENROUTER_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`) must never be exposed to client bundles.

## Screenshots & Demo Video

- Live deployed URL: `TODO(user): Add live Vercel URL after Day 4/6 deployment`
- Screenshots (3+): `TODO(user): Add 3+ screenshots after UI stages`
- Demo video link: `TODO(user): Add demo video link on Day 6`

## Decisions

1. **Next.js App Router + strict TypeScript over plain JavaScript**: Chosen to satisfy the assignment's TypeScript preference, strict CI `typecheck`, and pure-module engine safety.
2. **Canonical model vs. offering & creator vs. host separation**: OpenRouter model IDs identify creators (`meta-llama`, `deepseek`), not hosts (`groq`, `deepinfra`, `together`). Separating them preserves distinct endpoint tags, service tiers, and quantizations.
3. **String decimal shifting & explicit `unknown` over `0` or `false`**: `shiftDecimalString` prevents IEEE-754 float drift while bounding exponents and flagging underflow; missing prices and unverified capabilities stay `unknown`/`null`.
4. **Non-token charges kept out of token rates**: Request (`request`), image (`image`), and web-search (`web_search`) fees are stored separately in `nonTokenCharges` so they are never scaled by `1,000,000`.
5. **Additive SQL alignment migration (`0002`)**: Added `0002_catalog_schema_alignment.sql` rather than rewriting `0001`, preserving applied-migration safety while fixing multi-tier offering uniqueness and non-token pricing columns.
