# Project Retrospective — Meterline LLM Cost Optimizer

**Evidence standard:** This draft is based on the repository and retained project history. It separates verified implementation facts from personal details that are not preserved. Do not claim the evidence gaps below as completed experiments.

## 1. The hardest bug you hit, and how you found it

One of the hardest documented issues was in the PostgreSQL budget-settlement logic. Meterline reserves part of a fixed daily AI allowance before calling the provider, then settles the reservation using reported usage or keeps it conservatively when the outcome is uncertain. A subtle bug arose from PostgreSQL's three-valued logic: a validation condition checking whether an outcome was outside the permitted values did not reject `NULL` as ordinary JavaScript reasoning might suggest. A null outcome could bypass the intended validation.

The fix was to reject `NULL` explicitly before checking the allowed outcome values, tighten the RPC permission boundary, and add TypeScript/runtime and SQL-level tests for the invalid case. This mattered because the budget ledger is a financial safety boundary: retries, failed provider calls and concurrent requests must not create an inaccurate spend total or release money that should remain reserved.

The lesson was that database validation must independently enforce critical invariants. Application-level checks are not enough when multiple requests share state. I learned to review SQL constraints, RPC validation, transaction locking and idempotency as part of the product's financial logic—not as secondary backend details.

## 2. A decision you reversed during the week, and what changed your mind

The clearest documented scope decision was narrowing the P0 specification rather than continuing to add features. Earlier plans included optional work such as voice transcription, custom price overrides and dynamic Open Graph image work. The scope was tightened around the essential journey: enter workloads manually, through CSV or plain-English intake; review extracted values; calculate deterministic savings; understand model exclusions; and optionally save and share a report.

The rationale was risk and prioritisation. Every additional feature introduces more states to test and more ways for the core experience to fail. For a cost-optimization product, a polished demo is not valuable if pricing provenance, calculation correctness or report persistence cannot be trusted. Protecting the deterministic engine and a usable manual fallback was more important than expanding the number of input modes.

The principle I took from this is that features should earn their place in the critical path by solving a user problem and having a verification plan. A smaller reliable product is more credible than a broader product whose central promise is not proven.

**Personal confirmation required:** the repository records the scope cut, but not the exact moment or personal evidence that changed my mind. Confirm that this was the decision I personally reversed before submitting this answer as a first-person reflection.

## 3. How your intake prompt evolved

The intake system was designed so the language model extracts workload facts but never calculates costs, invents prices, ranks models or makes the final optimization decision. The current system prompt treats text inside `<user_workload_description>` as untrusted data, requires JSON-only output, limits extraction to one to five workloads, and records each field's provenance as `explicit`, `inferred` or `unknown`. Ambiguous values remain null instead of being silently guessed. Strict Zod schemas validate the response, model IDs are reconciled against the verified catalogue, and failures return users to manual entry without discarding their description.

This makes the model's response an untrusted draft rather than financial truth. The deterministic TypeScript engine remains responsible for pricing and savings.

The retained repository does not contain a verified real input that broke an early live OpenRouter run or an exact before-and-after prompt fix tied to that input. I will not invent one. The assignment specifically asks for a real failure example, so this answer is technically accurate but not yet complete as evidence. The actual input, observed output and corresponding prompt/schema change must be recovered from the test history or reproduced and recorded.

## 4. How you used AI coding tools

Antigravity was the primary AI-assisted coding environment. It helped implement and refine the Supabase integration, backend hardening and security work, and UI redesign. PowerShell and npm were used for local commands and verification; GitHub was used for version control and repository review; GitHub Actions ran automated CI; Vercel was used for deployment; and the Supabase CLI was part of the database workflow.

AI assistance did not replace verification of high-risk areas. Pricing needed checking against provider sources, financial calculations needed deterministic tests and reference calculations, and database permissions and budget invariants needed explicit review. The architecture also keeps LLM extraction separate from the calculation engine so generated text cannot directly become a financial result.

The retained history confirms the tools and broad tasks, but does not identify one specific mistake Antigravity made that I personally caught. I will not invent a tool failure or misrepresent an ordinary code bug as an AI mistake. To finish this answer, I need one concrete example from the actual session: what Antigravity proposed, what made me question it, how I verified the problem, and what correction I made. That is the strongest way to demonstrate responsible AI-assisted development.

## 5. Self-ratings (1–10 with one sentence of reasoning each)

These are proposed ratings for personal review, not objective measurements. Change any rating that does not reflect my own assessment.

- **Discipline: 7/10** — I sustained implementation, testing, documentation, repository updates and deployment work, but incomplete production checks and submission evidence show that I need to close verification tasks more consistently.
- **Code quality: 7/10** — I built a modular TypeScript application with strict schemas, deterministic calculations, automated tests and security boundaries, while recognising that live integration and operational validation remain part of quality.
- **Design sense: 7/10** — I worked to make a complex cost-analysis workflow clearer through the landing page, workload editor, assumptions and results, but still need user feedback and measured mobile accessibility evidence.
- **Problem-solving: 8/10** — I broke difficult catalogue, financial arithmetic and database issues into testable rules and regression coverage rather than relying on superficial fixes.
- **Product thinking: 7/10** — I prioritised an explainable end-to-end optimization journey, but customer interviews and validated demand are still needed to prove the product solves an important problem.

## Evidence required before final submission

1. Confirm the personal trigger behind the P0 scope reversal in Question 2.
2. Provide one real early intake input, the failure or ambiguity it produced, and the exact prompt/schema fix for Question 3.
3. Provide one specific Antigravity mistake personally caught, and how it was verified and corrected, for Question 4.
4. Personally approve or revise the proposed ratings in Question 5.

Do not replace these evidence requirements with invented anecdotes. A candid retrospective is stronger than a polished but unverifiable one.
