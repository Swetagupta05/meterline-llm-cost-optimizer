# Pricing & Capability Verification Gaps (`docs/PRICING_GAPS.md`)

Every item below was either not present in the static/Markdown official provider page fetched on `2026-12-17` or returned `"Contact Sales"` / interactive tab UI, so it was left `null` / `"unknown"` with `verificationStatus: "unverified"` in [verified-catalog.json](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/data/pricing/verified-catalog.json). Verify manually in a browser before promoting these offerings to `"verified"` for engine recommendations.

## 1. Mistral (`mistral-large-4`, `mistral-small-4`, `ministral-3-3b`)
- **Official source:** https://docs.mistral.ai/inference/pricing and https://docs.mistral.ai/inference/batch
- **What is verified:** Standard token prices (`mistral-large-4` `$0.70 / $2.10`, cached `$0.07`; `mistral-small-4` `$0.15 / $0.60`; `ministral-3-3b` `$0.10 / $0.10`).
- **What needs manual browser check:**
  - Click the **Batch** tab on https://docs.mistral.ai/inference/pricing to verify exact Batch input/output rates per model.
  - Confirm cache write fee/TTL (if any) and whether Batch + Prompt Caching stack (`stacking_unverified`).
  - Confirm exact `contextWindow`, `maxOutputTokens`, `toolCalling`, and `structuredOutput` on each Mistral model card.

## 2. Groq (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `llama-3.3-70b-versatile`)
- **Official source:** https://console.groq.com/docs/models, https://console.groq.com/docs/prompt-caching, https://console.groq.com/docs/batch
- **What is verified:**
  - `gpt-oss-120b` (`$0.33 / $0.71`) and `gpt-oss-20b` (`$0.17 / $0.36`), automatic 50% cache read (`2h` TTL), 50% Batch discount, and **non-stacking** rule (`"The batch discount does not stack with prompt caching discounts"`).
  - Context/max-output limits (`131,072` / `65,536` for GPT-OSS; `131,072` / `32,768` for Llama 3.3 70B).
- **What needs manual browser check:**
  - `llama-3.3-70b-versatile` (and `llama-3.1-8b-instant`) say `"Contact Sales"` for Developer Plan direct pricing on Groq's docs page — confirm whether Groq publishes Pay-as-you-go rates on `https://groq.com/pricing` in a live browser, or continue treating Groq Llama as unverified direct / OpenRouter `candidate_router` only.
  - Confirm `toolCalling` and `structuredOutput` support flags for `openai/gpt-oss-120b` and `openai/gpt-oss-20b` on Groq's tool-use & structured-outputs docs.

## 3. Together AI (`deepseek-ai/DeepSeek-V4.1-Flash-1214`, `zai-org/GLM-5.3-Flash`)
- **Official source:** https://www.together.ai/pricing and Together model library
- **What is verified:** Serverless prices (`DeepSeek V4.1 Flash 1214`: `$0.24 / $0.0048 cached / $0.96`; `GLM-5.3-Flash`: `$0.15 / $0.03 cached / $0.50`).
- **What needs manual browser check:**
  - Toggle the **Batch API price** column on https://www.together.ai/pricing to record exact Batch input/output rates.
  - Confirm cache write / TTL behavior and whether Batch + Prompt Caching stack (`stacking_unverified`).
  - Confirm `contextWindow`, `maxOutputTokens`, `toolCalling`, and `structuredOutput` for each model in Together's model library.

## 4. DeepSeek (`deepseek-flash`, `deepseek-v4-pro`)
- **Official source:** https://api-docs.deepseek.com/quick_start/pricing/
- **Note:** Official page documents peak vs. off-peak (50% off during non-peak UTC hours). `verified-catalog.json` conservatively stores **peak** rates; confirm if you want an explicit time-band assumption or keep peak conservative. `cacheTtl` duration is not published on the pricing page (`null`).

## 5. Expiring Promotional / Scheduled Rate Changes (Within 30 Days of `checkedAt`)
- **`google::gemini-4-carbon`** (`validUntil: 2027-01-12` — 26 days from `checkedAt: 2026-12-17`)
- **`google::gemini-4-hydrogen`** (`validUntil: 2027-01-12` — 26 days from `checkedAt: 2026-12-17`)
- **Official source:** https://ai.google.dev/gemini-api/docs/pricing and https://ai.google.dev/gemini-api/docs/caching
- **Why flagged:** Official Google Gemini docs warn that starting **January 12, 2027**, cache writes on all Gemini 4 models will change to `1.25x` the service tier's base input rate with a default minimum 5-minute TTL. Refresh `verified-catalog.json` on or before `2027-01-12`.
