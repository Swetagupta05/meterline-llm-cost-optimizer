# Project Retrospective — Meterline LLM Cost Optimizer

**Evidence standard:** This retrospective distinguishes personal recollection from repository-verifiable implementation. It does not invent exact test inputs, outputs, customer feedback or production results that were not preserved.

## 1. The hardest bug you hit, and how you found it

One of the hardest documented issues was in the PostgreSQL budget-settlement logic. Meterline reserves part of a fixed daily AI allowance before calling the provider, then settles the reservation using reported usage or keeps it conservatively when the outcome is uncertain. A subtle bug arose from PostgreSQL's three-valued logic: a validation condition checking whether an outcome was outside the permitted values did not reject `NULL`. A null outcome could therefore bypass the intended validation.

The fix was to reject `NULL` explicitly before checking the allowed outcome values, tighten the RPC permission boundary, and add TypeScript/runtime and SQL-level tests for the invalid case. This mattered because the budget ledger is a financial safety boundary: retries, failed provider calls and concurrent requests must not create an inaccurate spend total or release money that should remain reserved.

The lesson was that database validation must independently enforce critical invariants. Application-level checks are not enough when multiple requests share state. I learned to review SQL constraints, RPC validation, transaction locking and idempotency as part of the product's financial logic—not as secondary backend details.

## 2. A decision you reversed during the week, and what changed your mind

I reversed the decision to keep expanding the P0 scope and chose to narrow it around the product's essential journey. Earlier plans included optional work such as voice transcription, custom price overrides and dynamic Open Graph image work. I cut these back so the core experience could be completed and verified: users can enter workloads manually, through CSV or plain-English intake; review extracted values; calculate deterministic savings; understand model exclusions; and optionally save and share a report.

The change came from recognising the risk of spreading effort across too many features before the central promise was dependable. Every additional feature introduces more states to test and more ways for the core experience to fail. For a cost-optimization product, a polished demo is not valuable if pricing provenance, calculation correctness or report persistence cannot be trusted. Protecting the deterministic engine and a usable manual fallback was more important than expanding the number of input modes.

The principle I took from this is that features should earn their place in the critical path by solving a user problem and having a verification plan. A smaller reliable product is more credible than a broader product whose central promise is not proven.

## 3. How your intake prompt evolved

I noticed that the intake AI could struggle when a request was written conversationally rather than as a clear, structured requirement. A user might explain what they wanted without specifying every detail needed to build a complete workload record. The risk was that the model could fill gaps with assumptions or return a structured response that looked complete but was missing important information.

That changed how I approached intake. I focused on separating what the user had explicitly said from what could only be inferred, and on making missing information visible instead of silently treating it as known. The current system prompt treats text inside `<user_workload_description>` as untrusted data, requires JSON-only output, limits extraction to one to five workloads, and records each field's provenance as `explicit`, `inferred` or `unknown`. Ambiguous values remain null rather than being silently guessed. Strict Zod schemas validate the response, model IDs are reconciled against the verified catalogue, and failures return users to manual entry without discarding their description.

The model is therefore used to produce an editable draft, not financial truth. The deterministic TypeScript engine remains responsible for pricing and savings, and users can review AI-drafted fields before calculation.

I have not preserved a specific verbatim early user prompt and its corresponding bad model output, so I am not presenting an invented example as a recorded test. The concrete lesson from the issue I observed was to make missing information and uncertainty explicit, then validate the structure before allowing the workflow to proceed.

## 4. How you used AI coding tools

Antigravity was my primary AI-assisted coding environment. I used it to help implement and refine the Supabase integration, backend hardening and security work, and UI redesign. I used PowerShell and npm for local commands and verification, GitHub for version control and repository review, GitHub Actions for automated CI, Vercel for deployment, and the Supabase CLI as part of the database workflow.

During deployment verification, I caught an important gap: the live homepage returned HTTP 200, but `/api/health` returned HTTP 503 with `degraded_config`, `appReady: true` and `dbReachable: false`. I then checked Vercel's Environment Variables settings and found that the deployment had no environment variables configured. The application process could serve the page, but its Supabase-backed functionality was not ready.

I investigated the discrepancy instead of treating a successful page load as proof of a working deployment. The health endpoint separated process availability from dependency readiness and exposed the missing configuration. The required next step was to configure the server-side Supabase values in Vercel, redeploy, and confirm that the health check reported the database as reachable. I did not mark the integration as operational based only on the homepage response.

This was a deployment-configuration issue I caught while independently verifying AI-assisted implementation; it was not a MongoDB/Mongoose defect and it was not evidence of a code bug generated by Antigravity. The useful lesson was to verify dependencies and production readiness independently of the code-generation workflow.

## 5. Self-ratings (1–10 with one sentence of reasoning each)

These are my approved self-ratings.

- **Discipline: 7/10** — I sustained implementation, testing, documentation, repository updates and deployment work, but incomplete production checks and submission evidence show that I need to close verification tasks more consistently.
- **Code quality: 7/10** — I built a modular TypeScript application with strict schemas, deterministic calculations, automated tests and security boundaries, while recognising that live integration and operational validation remain part of quality.
- **Design sense: 7/10** — I worked to make a complex cost-analysis workflow clearer through the landing page, workload editor, assumptions and results, but still need user feedback and measured mobile accessibility evidence.
- **Problem-solving: 8/10** — I broke difficult catalogue, financial arithmetic and database issues into testable rules and regression coverage rather than relying on superficial fixes.
- **Product thinking: 7/10** — I prioritised an explainable end-to-end optimization journey, but customer interviews and validated demand are still needed to prove the product solves an important problem.

## Remaining evidence note

The P0 scope reversal, conversational-intake challenge and self-ratings are based on my confirmations. Question 4 uses a Meterline-specific deployment-verification example: the live health endpoint exposed missing Supabase configuration. It demonstrates independent operational verification rather than claiming that Antigravity introduced a code defect. No exact verbatim early intake prompt/output pair has been preserved, so the intake reflection describes the observed problem and resulting design approach without inventing a test transcript.
