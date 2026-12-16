# Meterline — LLM Cost Optimizer

Meterline is an evidence-driven LLM cost optimization web application for engineering leads and technical founders running production AI workloads. It maps real workloads onto verified model pricing, caching, batch, and routing levers to produce auditable savings reports and practical migration plans.

## Current Development Status

**Stage 01 — Data Foundation (Day 1)** is in progress:
- Next.js App Router + strict TypeScript + Tailwind CSS project skeleton
- Supabase-ready Postgres migration schema for canonical models, model offerings, pricing rules, benchmark results, prompt guidelines, and immutable snapshots
- GitHub Actions CI workflow (lint, type-check, tests, build)
- Provenance documentation (`ARCHITECTURE.md`, `PRICING_SOURCES.md`, `MODEL_TIERS.md`, `BUILD_LOG.md`)

> Not yet implemented (planned for Stages 02–12): deterministic cost engine, manual onboarding UI, OpenRouter AI workload intake, results dashboard, Supabase report persistence, and Resend email delivery.

## Architecture Overview

1. **Catalogue & Ingestion (Stage 01)**: Separates *canonical models* (identity/version) from *model offerings* (host/endpoint/capabilities/pricing). Imports public OpenRouter router metadata into a staging store without conflating router rates with direct-provider rates.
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
npm run dev
```

### Environment Variables

See `.env.example` for all required variables. Stage 01's public catalogue importer requires **no API keys**. Server-only secrets (`OPENROUTER_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`) must never be exposed to client bundles.

## Screenshots & Demo Video

- Live deployed URL: *Pending Stage 11 deployment*
- Screenshots & demo video: *Pending UI stages (Stages 03–07)*

## Decisions

Five key architectural trade-offs will be recorded here as the build progresses through Stages 01–12. Initial Day 1 foundation decisions:
1. **Next.js App Router + strict TypeScript over plain JavaScript**: Chosen to satisfy the assignment's TypeScript preference, strict CI `typecheck`, and pure-module engine safety.
2. **Canonical model vs. offering separation**: Prevents treating an OpenRouter router rate or endpoint limit as a universal direct-provider guarantee.
3. **Explicit `unknown` over `0` or `false`**: Missing prices and unverified capabilities stay `unknown` so the engine never invents free tiers or false compatibility.
4. *(Additional decisions to be documented across Days 2–6.)*
5. *(Additional decisions to be documented across Days 2–6.)*
