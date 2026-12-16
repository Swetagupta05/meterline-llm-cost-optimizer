# Model Quality Tiers & Benchmark Evidence

Recommendations in Meterline are gated by task type, hard endpoint capabilities (`tool_calling`, `structured_output`, `modalities`, `context_window`), and traceable benchmark evidence. Models are grouped per task type into `high`, `adequate`, and `basic` tiers rather than a single universal score.

> **Stage 01 Status:** Evidence schema and permissible source register are established below. Individual model tier placements and benchmark scores are marked `pending_verification` / `unknown` until verified directly from permitted public leaderboards and official model cards. No scores or tiers are fabricated.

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

## Task-Specific Tier Registry (Stage 01 — Pending Verification)

| Provider Family | Model Tier Slot | Canonical Model ID | Quality Tiers by Task | Verification Status |
|---|---|---|---|---|
| OpenAI | Flagship / Mid / Smallest | `pending_verification` | `unknown` | `pending_verification` |
| Anthropic | Flagship / Mid / Smallest | `pending_verification` | `unknown` | `pending_verification` |
| Google Gemini | Flagship / Mid / Smallest | `pending_verification` | `unknown` | `pending_verification` |
| Mistral | Flagship / Mid / Smallest | `pending_verification` | `unknown` | `pending_verification` |
| DeepSeek | Direct + Hosted Open-Weight | `pending_verification` | `unknown` | `pending_verification` |
| Hosted Open-Weight (Groq / Together) | Flagship / Mid / Smallest | `pending_verification` | `unknown` | `pending_verification` |
