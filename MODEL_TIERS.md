# Model Quality Tiers & Benchmark Evidence (`MODEL_TIERS.md`)

Recommendations in Meterline are gated by task type, hard endpoint capabilities (`toolCalling`, `structuredOutput`, `inputModalities`, `outputModalities`, `contextWindow`), and quality-tier eligibility (`must_stay_frontier` -> `high`; `good_enough` -> `high | adequate`; `cheapest_that_works` -> `high | adequate | basic`).

> **Verification & Honesty Status:** Operational tier assignments (`high` / `adequate` / `basic`) are enforced deterministically by `src/lib/engine/catalog-adapter.ts` from each verified model's `tierSlot` in `data/pricing/verified-catalog.json`, with conservative provider-page provenance (`checkedAt: 2026-12-17`). Individual numerical external leaderboard scores (BFCL, SWE-bench Verified, tau-bench, IFEval/LiveBench) remain **`pending_verification` / unverified** until cited directly from external leaderboard snapshots—no scores are invented.

---

## Deterministic Tier Mapping Rules (`src/lib/engine/catalog-adapter.ts`)

| Catalog `tierSlot` | Engine `QualityTier` | Eligible User Setting | Downgrade UI Disclosure |
|---|---|---|---|
| `flagship` | `high` | `must_stay_frontier`, `good_enough`, `cheapest_that_works` | "estimate based on model tier, not a quality benchmark." |
| `mid_tier`, `direct`, `hosted_open_weight` | `adequate` | `good_enough`, `cheapest_that_works` | "estimate based on model tier, not a quality benchmark." |
| `smallest` | `basic` | `cheapest_that_works` (plus `routingEasySharePct` easy traffic in `good_enough`) | "estimate based on model tier, not a quality benchmark." |

---

## Current Catalog Tier Placements (19 Entries in `data/pricing/verified-catalog.json`)

| Provider / Host | Model ID | `tierSlot` -> `QualityTier` | Provenance & Capability Basis | External Benchmark Scores |
|---|---|---|---|---|
| `openai` (direct) | `gpt-6.3-astra` | `flagship` -> `high` | Official OpenAI pricing/tier docs (`2026-12-17`), tool/JSON supported | `unverified / pending` |
| `openai` (direct) | `gpt-6.2-sol` | `mid_tier` -> `adequate` | Official OpenAI mid-tier placement (`2026-12-17`), tool/JSON supported | `unverified / pending` |
| `openai` (direct) | `gpt-6-luna` | `smallest` -> `basic` | Official OpenAI mini/small tier (`2026-12-17`), tool/JSON supported | `unverified / pending` |
| `anthropic` (direct) | `claude-opus-5-5` | `flagship` -> `high` | Official Anthropic Opus tier (`2026-12-17`), tool/JSON supported | `unverified / pending` |
| `anthropic` (direct) | `claude-sonnet-5-5` | `mid_tier` -> `adequate` | Official Anthropic Sonnet tier (`2026-12-17`), tool/JSON supported | `unverified / pending` |
| `anthropic` (direct) | `claude-haiku-5-5` | `smallest` -> `basic` | Official Anthropic Haiku tier (`2026-12-17`), tool/JSON supported | `unverified / pending` |
| `google` (direct) | `gemini-4-carbon` | `flagship` -> `high` | Official Gemini Pro/flagship tier (`2026-12-17`), tool/JSON supported | `unverified / pending` |
| `google` (direct) | `gemini-4-hydrogen` | `mid_tier` -> `adequate` | Official Gemini mid tier (`2026-12-17`), tool/JSON supported | `unverified / pending` |
| `google` (direct) | `gemini-3.5-flash-lite` | `smallest` -> `basic` | Official Gemini Flash-Lite tier (`2026-12-17`), tool/JSON supported | `unverified / pending` |
| `mistral` (direct) | `mistral-large-4` | `flagship` -> `high` | Official Mistral pricing card (`2026-12-17`); capabilities `unknown` | `unverified / pending` |
| `mistral` (direct) | `mistral-small-4` | `mid_tier` -> `adequate` | Official Mistral pricing card (`2026-12-17`); capabilities `unknown` | `unverified / pending` |
| `mistral` (direct) | `ministral-3-3b` | `smallest` -> `basic` | Official Mistral pricing card (`2026-12-17`); capabilities `unknown` | `unverified / pending` |
| `deepseek` (direct) | `deepseek-v4-pro` | `direct` -> `adequate` | Conservative default (`adequate`, not `high`) pending verified agentic/SWE scores | `unverified / pending` |
| `deepseek` (direct) | `deepseek-flash` | `direct` -> `adequate` | Conservative default (`adequate`), verified tool/JSON (`2026-12-17`) | `unverified / pending` |
| `openai` on `groq` | `openai/gpt-oss-120b` | `hosted_open_weight` -> `adequate` | Open-weight hosted endpoint (`groq`); `toolCalling`/`structuredOutput` `unknown` | `unverified / pending` |
| `openai` on `groq` | `openai/gpt-oss-20b` | `hosted_open_weight` -> `adequate` | Open-weight hosted endpoint (`groq`); `toolCalling`/`structuredOutput` `unknown` | `unverified / pending` |
| `meta-llama` on `groq` | `llama-3.3-70b-versatile` | `hosted_open_weight` -> `adequate` | Pricing `null` (`unverified`); gated cleanly by pricing check | `unverified / pending` |
| `deepseek` on `together` | `deepseek-ai/DeepSeek-V4.1-Flash-1214` | `hosted_open_weight` -> `adequate` | Open-weight hosted endpoint (`together`); capabilities `unknown` | `unverified / pending` |
| `zai-org` on `together` | `GLM-5.3-Flash` | `hosted_open_weight` -> `adequate` | Open-weight hosted endpoint (`together`); capabilities `unknown` | `unverified / pending` |

---

## Judgment & Uncertainty Notes

1. **Conservative Open-Weight & Direct Placement (`adequate` instead of `high`):** Hosted open-weight and non-flagship direct models are placed in `adequate` rather than `high` unless explicit frontier leaderboard parity is established, ensuring `must_stay_frontier` never silently downgrades to an unbenchmarked model.
2. **UI Disclosure Requirement:** Both interactive results (`ResultsDashboard`) and public snapshots (`/report/[id]`) disclose `"estimate based on model tier, not a quality benchmark."` next to downgrade savings.
3. **Hard Capability Priority:** Even within an eligible quality tier, a model whose `toolCalling`, `structuredOutput`, or `contextWindow` is `"unknown"` or `"not_supported"` is automatically excluded with an explicit reason code (`EXCLUDED_UNKNOWN_*` / `EXCLUDED_MISSING_*`).

## Benchmark Evidence Sources Tracked (Pending Population)

- **BFCL:** https://gorilla.cs.berkeley.edu/leaderboard.html (`agentic_multi_step`, tool calling)
- **tau-bench / tau2-bench:** https://github.com/sierra-research/tau2-bench (`agentic_multi_step`)
- **SWE-bench Verified / LiveCodeBench:** (`code_generation`)
- **IFEval / LiveBench / LongBench v2:** (`chat`, `classification_extraction`, `rag_qa`, `summarisation`)

> `TODO(user):` Optionally record fetched public leaderboard scores (BFCL, SWE-bench Verified, tau-bench, IFEval/LiveBench) with pinned harness versions before replacing `"estimate based on model tier"` language.
