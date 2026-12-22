# DEVLOG.md

## Meterline — Engineering Development Log

This log is reconstructed from the repository's Git commit history and committed project documentation. Dates below indicate when work was committed, not a claim that every listed task was completed in a single uninterrupted session. Working hours were not tracked in the available Git history and are therefore not reported.

## 16 December 2026 — Project foundation and catalogue research

**Committed work**
- Initialized the Meterline project repository and application foundation.
- Recorded research into the public OpenRouter model catalogue.
- Began documenting the provider/model catalogue and the project direction.

**Engineering notes**
- The catalogue research examined 473 model records.
- Research distinguished model creators from endpoint/hosting providers rather than treating them as the same entity.

**Verification**
- Repository initialization and research documentation are recorded in Git history.

## 17 December 2026 — Pricing catalogue, deterministic engine, and MVP reporting

**Committed work**
- Implemented the OpenRouter catalogue importer, staging diff, CLI, and validation tests.
- Added a verified six-provider pricing snapshot, schema checks, and explicit pricing gaps.
- Implemented a deterministic BigInt-based `computeReport` engine.
- Added rational-reference calculations, fixtures, invariants, and engine tests.
- Built the manual workload onboarding form, assumptions panel, and results dashboard.
- Added workload validation and report API routes.
- Added calculation, report snapshot, and lead-capture routes with supporting stores and Resend client integration.
- Implemented immutable public report pages and lead-capture UI.
- Expanded report, engine, API, and UI test coverage.
- Scaffolded the submission documentation and customer-interview template.

**Engineering notes**
- Pricing metadata was refined to represent unknown values explicitly and to capture cache, batch, and expiry semantics.
- Public reports were designed around snapshots and allowlisted data rather than trusting client-supplied totals.

**Verification**
- Test and fixture additions are visible in the commit history. Refer to `TESTS.md` for the currently documented test commands and verified results.

## 18 December 2026 — AI intake, security controls, and operational checklist

**Committed work**
- Added the AI intake API and OpenRouter client.
- Added prompt-injection-aware instructions, strict Zod schemas, and catalogue ID reconciliation.
- Added rate limiting and daily budget reservation for intake requests.
- Added the AI intake UI with editable review markers and manual fallback.
- Added lead-send caps and failed-email retry handling.
- Added health endpoint behavior, shared rate-limit handling, and deployment tracing configuration.
- Expanded intake, security, budget, fallback, and UI tests.
- Updated architecture, security, prompt, test, and operational documentation.
- Added `docs/LIVE_CHECKLIST.md` for Supabase, Resend, OpenRouter, and Vercel verification.

**Engineering notes**
- The intake path was designed to keep model-generated extraction separate from deterministic calculation and schema validation.
- Live service verification was tracked separately from local automated tests.

## 19 December 2026 — Validation, report integrity, and deployment configuration

**Committed work**
- Added a server-only Supabase admin client, health booleans, and environment-safety tests.
- Added a fail-closed report projection and nested-assumption allowlist.
- Added tests to verify that report creation does not trust tampered client totals or precomputed results.
- Tightened batch-eligibility validation.
- Fixed intake budget reservation and settlement paths, with additional tests.
- Documented all deployment environment variables and secret-handling requirements.

**Engineering notes**
- The committed changes emphasize server-side recomputation, explicit validation, and preventing budget leaks.
- The deployment documentation identifies `SUPABASE_URL` as a required server-side setting.

## 20 December 2026 — MVP hardening and launch documentation

**Committed work**
- Finalized a set of MVP hardening changes around the budget ledger and security.
- Added alternative trade-offs, migration guidance, CSV usage import, and a launch post.
- Continued documentation of implementation decisions and operational constraints.

**Verification**
- Refer to the commit history and the relevant engineering/test documents for the exact scope of each change.

## 21 December 2026 — Final UI redesign and SQL smoke-test adjustment

**Committed work**
- Redesigned the Meterline FinOps interface.
- Updated the Part A4 rate-limit smoke test to run sequentially and synchronized its checklist.

**Verification at the time**
- The application commit passed CI when checked for the assignment form.
- A successful CI run does not establish that all external production integrations are healthy. See `docs/LIVE_CHECKLIST.md` for live checks.

## Work still requiring human verification

The following items must not be represented as complete without evidence:
- Three genuine customer conversations with people who pay for LLM APIs; see `CUSTOMER_CONVERSATIONS.md`.
- Exact verbatim early intake prompt/output pair is not preserved; the retrospective records the observed ambiguity and implemented safeguards without inventing a transcript.
- Production database connectivity and end-to-end checks.
- OpenRouter and Resend production configuration and successful live requests.
- Browser-based report sharing, email, mobile, and performance checks where not supported by recorded test evidence.
- Screenshots and a demo recording, to be added after the user supplies the afternoon capture.

## Time tracking

Daily working hours were not captured in the available commit metadata. No hours are inferred from commit timestamps or commit counts.


## 22 December 2026 — Submission documentation and retrospective verification

**Committed work**
- Updated `RETRO.md` with the user's confirmed P0 scope reversal, conversational-intake challenge, approved self-ratings, and a Meterline-specific deployment verification example.
- Added a clear index of all 14 required root documents to `README.md`.
- Replaced machine-specific `file:///c:/...` references in `PRICING_SOURCES.md` with repository-relative links.
- Added an independent decimal-arithmetic cross-check of the four flagged engine fixtures to `TESTS.md`, documenting the calculations and expected results without claiming human sign-off.
- Updated build chronology and current evidence gates.

**Verification**
- GitHub Actions CI run [#47](https://github.com/Swetagupta05/meterline-llm-cost-optimizer/actions/runs/50943207281) passed on commit `b0f4bb9`, including lint, type-check, 17 test files / 103 tests, and production build.
- Production service checks, customer interviews, manual calculation checks, Lighthouse results, screenshots and demo recording remain separate evidence gates.
