# Pricing & Capability Verification Gaps (`docs/PRICING_GAPS.md`)

Fields below use tri-state status (`"offered"` | `"not_offered"` | `"unknown"` for prices/limits; `"supported"` | `"not_supported"` | `"unknown"` for capabilities) in [verified-catalog.json](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/data/pricing/verified-catalog.json). Only items explicitly marked unsupported/absent on official pages are `"not_offered"`; unfetched or unconfirmed fields are `"unknown"` and require manual browser verification if needed by a workload.

## 1. Mistral (`mistral-large-4`, `mistral-small-4`, `ministral-3-3b`)
- **Official source:** https://docs.mistral.ai/inference/pricing and https://docs.mistral.ai/inference/batch
- **What is verified:** Standard token prices (`mistral-large-4` `$0.70 / $2.10`, cached `"offered"` `$0.07`; `mistral-small-4` `$0.15 / $0.60`, cached `"not_offered"`; `ministral-3-3b` `$0.10 / $0.10`, cached `"not_offered"`).
- **Fields currently `"unknown"` (need manual browser check):**
  - Click the **Batch** tab on https://docs.mistral.ai/inference/pricing to verify `batchInputUsdPer1m` and `batchOutputUsdPer1m`.
  - Confirm `cacheWriteUsdPer1m` / `cacheTtl` on `mistral-large-4` and whether Batch + Prompt Caching stack (`stacking_unverified`).
  - Confirm `contextWindow`, `maxOutputTokens`, `toolCalling`, and `structuredOutput` on each Mistral model card.

## 2. Groq (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `llama-3.3-70b-versatile`)
- **Official source:** https://console.groq.com/docs/models, https://console.groq.com/docs/prompt-caching, https://console.groq.com/docs/batch
- **What is verified:**
  - `gpt-oss-120b` (`$0.33 / $0.71`) and `gpt-oss-20b` (`$0.17 / $0.36`): `cachedInputUsdPer1m` `"offered"` (`$0.165` / `$0.085`), `cacheWriteUsdPer1m` `"not_offered"` (no extra fee), `batchInputUsdPer1m` / `batchOutputUsdPer1m` `"offered"` (`50%` off), `batchCachedInputUsdPer1m` `"not_offered"` (non-stacking), `contextWindow` (`131,072`) and `maxOutputTokens` (`65,536`) `"offered"`.
  - `llama-3.3-70b-versatile`: `contextWindow` (`131,072`) and `maxOutputTokens` (`32,768`) `"offered"`; `cachedInputUsdPer1m` `"not_offered"` (excluded from Groq prompt-caching supported models); `batchCachedInputUsdPer1m` `"not_offered"`.
- **Fields currently `"unknown"` (need manual browser check):**
  - `llama-3.3-70b-versatile`: standard `inputUsdPer1m` / `outputUsdPer1m` (`"Contact Sales"` on docs) and derived `batchInputUsdPer1m` / `batchOutputUsdPer1m` (`"unknown"`).
  - `toolCalling` and `structuredOutput` (`"unknown"`) across all three Groq entries.

## 3. Together AI (`deepseek-ai/DeepSeek-V4.1-Flash-1214`, `zai-org/GLM-5.3-Flash`)
- **Official source:** https://www.together.ai/pricing and Together model library
- **What is verified:** Serverless standard & `cachedInputUsdPer1m` `"offered"` (`DeepSeek V4.1 Flash 1214`: `$0.24 / $0.0048 cached / $0.96`; `GLM-5.3-Flash`: `$0.15 / $0.03 cached / $0.50`).
- **Fields currently `"unknown"` (need manual browser check):**
  - Toggle the **Batch API price** column on https://www.together.ai/pricing for `batchInputUsdPer1m` / `batchOutputUsdPer1m` and check `cacheWriteUsdPer1m` / `cacheTtl` / stacking.
  - Confirm `contextWindow`, `maxOutputTokens`, `toolCalling`, and `structuredOutput` in Together's model library.

## 4. DeepSeek (`deepseek-flash`, `deepseek-v4-pro`) & Google `gemini-3.5-flash-lite`
- **DeepSeek** (`https://api-docs.deepseek.com/quick_start/pricing/`): Batch API, separate cache-write fees, and hourly cache storage fees are `"not_offered"`. `verified-catalog.json` conservatively stores peak UTC rates.
- **Google `gemini-3.5-flash-lite`** (`https://ai.google.dev/gemini-api/docs/pricing`): `cacheStorageUsdPer1mPerHour` is `"offered"` at `$1.00/1M tokens/hour`, while per-token `cacheWriteUsdPer1m` is `"unknown"`. Because hourly cache residency is not specified by per-request workload inputs, the engine excludes explicit prompt caching savings for `gemini-3.5-flash-lite` with reason code `EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE`.

## 5. Expiring Promotional / Scheduled Rate Changes (Within 30 Days of `checkedAt`)
- **`google::gemini-4-carbon`** (`validUntil: 2027-01-12`, `validUntilAppliesTo: ["cacheWriteUsdPer1m"]` — 26 days from `checkedAt: 2026-12-17`; currently `"offered"` at `$4.00/1M`, `1.0x` input rate)
- **`google::gemini-4-hydrogen`** (`validUntil: 2027-01-12`, `validUntilAppliesTo: ["cacheWriteUsdPer1m"]` — 26 days from `checkedAt: 2026-12-17`; currently `"offered"` at `$1.50/1M`, `1.0x` input rate)
- **Official source:** https://ai.google.dev/gemini-api/docs/pricing and https://ai.google.dev/gemini-api/docs/caching
- **Why flagged:** Google's official docs warn that starting **January 12, 2027**, cache writes on all Gemini 4 models change from `1.0x` to `1.25x` base input rate with a 5-minute default TTL. When `runDate > validUntil`, runtime expiry downgrades **only** the fields listed in `validUntilAppliesTo` (`cacheWriteUsdPer1m`) to `"unknown"` and surfaces `"Pricing may have changed"` in the UI until refreshed.
