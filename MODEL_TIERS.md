# Model Quality Tiers & Benchmark Evidence

Recommendations in Meterline are gated by task type, hard endpoint capabilities (`toolCalling`, `structuredOutput`, `inputModalities`, `outputModalities`, `contextWindow`), and traceable benchmark evidence. Models are grouped per task type into `high`, `adequate`, and `basic` tiers rather than a single universal score.

> **Stage 01 Status:** Domain schemas (`BenchmarkEvidenceSchema`, `PromptGuidelineSchema`), Supabase tables (`benchmark_results`, `prompt_guidelines`), and tri-state capability tracking (`true | false | unknown`) are implemented. Individual model tier placements and benchmark scores remain `pending_verification` / `unknown` until verified directly from permitted public leaderboards and official model cards. No scores or tiers are fabricated.

## Benchmark Evidence Sources & Provenance Rules

| Benchmark / Source | Primary Task Relevance | Source URL | Reuse / Comparison Notes |
|---|---|---|---|
| **BFCL (Berkeley Function Calling Leaderboard)** | `agentic/multi-step`, tool calling | https://gorilla.cs.berkeley.edu/leaderboard.html | Record exact benchmark release version and native vs. prompt-mediated tool support. |
| **tau-bench / tau2-bench** | `agentic/multi-step` | https://github.com/sierra-research/tau2-bench | Tool-agent-user workflows; do not mix scores across incompatible release versions. |
| **SWE-bench Verified** | `code generation` | Official SWE-bench Verified leaderboard | Compare only compatible harness versions and pinned scaffolds. |
| **LiveCodeBench** | `code generation` | Official LiveCodeBench leaderboard | Pin benchmark window/version. |
| **IFEval / LiveBench** | `chat`, `classification/extraction`, general instruction following | Official IFEval / LiveBench releases | Pin suite and version; separate provider-reported vs. independent leaderboard origin. |
| **LongBench v2** | `RAG/Q&A`, `summarisation` | Official LongBench v2 release | Context & retrieval evidence; record context length conditions. |
| **GDPval** | Supplementary business automation evidence | Official GDPval source | Source-reported and scope-limited; supplementary only, not a universal proxy. |

> **Restricted Dataset Rule:** External APIs with internal-use-only terms (e.g., Artificial Analysis free tier) must never be republished in public catalogues or reports.

## Task-Specific Tier Registry (Stage 01 — Catalogue Coverage Verified, Tiers Pending Verification)

| Provider / Creator Family | OpenRouter Catalogue Coverage | Hosted Open-Weight Coverage | Quality Tiers by Task | Verification Status |
|---|---|---|---|---|
| `openai` | Present via OpenRouter discovery (`npm run catalog:import`) | N/A (proprietary) | `unknown` | `pending_verification` |
| `anthropic` | Present via OpenRouter discovery | N/A (proprietary) | `unknown` | `pending_verification` |
| `google` | Present via OpenRouter discovery | N/A (proprietary) | `unknown` | `pending_verification` |
| `mistralai` | Present via OpenRouter discovery | Verified endpoint metadata (`mistral` / hosted endpoints where `is_open_weight=true`) | `unknown` | `pending_verification` |
| `deepseek` | Present via OpenRouter discovery | Verified hosted offerings (`deepinfra`, `together`, etc.) | `unknown` | `pending_verification` |
| `meta-llama` | Present via OpenRouter discovery | Verified hosted offerings (`groq`, `deepinfra`) | `unknown` | `pending_verification` |

> `TODO(user):` Populate task-specific `high` / `adequate` / `basic` tier placements and cited public benchmark scores (BFCL, SWE-bench Verified, tau-bench, IFEval/LiveBench) before finalizing Day 4 engine recommendations. Document any judgment calls per placement.
