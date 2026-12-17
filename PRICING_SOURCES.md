# Pricing Sources

All prices in Meterline's deterministic cost engine must trace to an official provider pricing page with a verification date (`checkedAt`). OpenRouter discovery rates (`candidate_router`) are kept separate from direct-provider rates (`verified_official`) and are never promoted automatically.

Verified machine-readable dataset: [data/pricing/verified-catalog.json](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/data/pricing/verified-catalog.json)  
Remaining unverified fields for manual check: [docs/PRICING_GAPS.md](file:///c:/Users/Admin/Documents/meterline-llm-cost-optimizer/docs/PRICING_GAPS.md)

---

## OpenAI (`verified_stacking` for Cache + Batch)
- `gpt-6.3-astra`: input $8.00 / output $40.00 per 1M tokens (<=272K context) — https://developers.openai.com/api/docs/pricing — checked `2026-12-17`
- Prompt caching (`gpt-6.3-astra`): write 30m $10.00 (12h $20.00) / read $0.40 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked `2026-12-17`
- Batch (`gpt-6.3-astra`): input $4.00 / output $20.00 / cached input $0.20 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked `2026-12-17`
- `gpt-6.2-sol`: input $2.00 / output $10.00 per 1M tokens (<=272K context) — https://developers.openai.com/api/docs/pricing — checked `2026-12-17`
- Prompt caching (`gpt-6.2-sol`): write 30m $2.50 (12h $5.00) / read $0.10 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked `2026-12-17`
- Batch (`gpt-6.2-sol`): input $1.00 / output $5.00 / cached input $0.05 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked `2026-12-17`
- `gpt-6-luna`: input $0.10 / output $0.50 per 1M tokens (<=272K context) — https://developers.openai.com/api/docs/pricing — checked `2026-12-17`
- Prompt caching (`gpt-6-luna`): write 30m $0.125 (12h $0.25) / read $0.01 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked `2026-12-17`
- Batch (`gpt-6-luna`): input $0.05 / output $0.25 / cached input $0.005 per 1M tokens — https://developers.openai.com/api/docs/pricing — checked `2026-12-17`
- **Cache + Batch rule:** OpenAI's official Batch pricing table publishes discounted cached-input rates (`$0.20`, `$0.05`, `$0.005`), confirming cache + batch stacking (`verified_stacking`).

## Anthropic (`verified_stacking` for Cache + Batch)
- `claude-opus-5-5`: input $4.00 / output $20.00 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked `2026-12-17`
- Prompt caching (`claude-opus-5-5`): write 5m $5.00 (1h $8.00) / read $0.20 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked `2026-12-17`
- Batch (`claude-opus-5-5`): input $2.00 / output $10.00 per 1M tokens (50% off) — https://platform.claude.com/docs/en/build-with-claude/batch-processing — checked `2026-12-17`
- `claude-sonnet-5-5`: input $2.00 / output $10.00 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked `2026-12-17`
- Prompt caching (`claude-sonnet-5-5`): write 5m $2.50 (1h $4.00) / read $0.10 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked `2026-12-17`
- Batch (`claude-sonnet-5-5`): input $1.00 / output $5.00 per 1M tokens — https://platform.claude.com/docs/en/build-with-claude/batch-processing — checked `2026-12-17`
- `claude-haiku-5-5` (<=100K prompts): input $0.10 / output $0.50 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked `2026-12-17`
- Prompt caching (`claude-haiku-5-5`, <=100K): write 5m $0.125 (1h $0.20) / read $0.01 per 1M tokens — https://platform.claude.com/docs/en/about-claude/pricing — checked `2026-12-17`
- Batch (`claude-haiku-5-5`, <=100K): input $0.05 / output $0.25 per 1M tokens — https://platform.claude.com/docs/en/build-with-claude/batch-processing — checked `2026-12-17`
- **Cache + Batch rule:** Anthropic's Batch Processing docs explicitly confirm Message Batches and Prompt Caching discounts can stack (`verified_stacking`), though async batch cache hits are best-effort.

## Google Gemini (`verified_stacking` for Cache + Batch)
- `gemini-4-carbon`: input $4.00 / output $20.00 per 1M tokens — https://ai.google.dev/gemini-api/docs/pricing — checked `2026-12-17`
- Context caching (`gemini-4-carbon`): write 1.0x ($4.00/1M through `2027-01-12`, rises to 1.25x from `2027-01-12`, tracked per-field via `validUntilAppliesTo: ["cacheWriteUsdPer1m"]`), read $0.20 per 1M tokens — https://ai.google.dev/gemini-api/docs/pricing — checked `2026-12-17`
- Batch (`gemini-4-carbon`): input $2.00 / output $10.00 / cached $0.10 per 1M tokens — https://ai.google.dev/gemini-api/docs/pricing — checked `2026-12-17`
- `gemini-4-hydrogen`: input $1.50 / output $7.50 per 1M tokens — https://ai.google.dev/gemini-api/docs/pricing — checked `2026-12-17`
- Context caching (`gemini-4-hydrogen`): write 1.0x ($1.50/1M through `2027-01-12`, rises to 1.25x from `2027-01-12`, tracked per-field via `validUntilAppliesTo: ["cacheWriteUsdPer1m"]`), read $0.075 per 1M tokens — https://ai.google.dev/gemini-api/docs/pricing — checked `2026-12-17`
- Batch (`gemini-4-hydrogen`): input $0.75 / output $3.75 / cached $0.0375 per 1M tokens — https://ai.google.dev/gemini-api/docs/pricing — checked `2026-12-17`
- `gemini-3.5-flash-lite`: input $0.30 / output $2.50 per 1M tokens — https://ai.google.dev/gemini-api/docs/pricing — checked `2026-12-17`
- Context caching (`gemini-3.5-flash-lite`): read $0.03 per 1M tokens + `cacheStorageUsdPer1mPerHour` $1.00/1M tokens/hour (explicit caching excluded in deterministic engine with `EXCLUDED_EXPLICIT_CACHE_STORAGE_FEE` unless duration is modelled) — https://ai.google.dev/gemini-api/docs/pricing — checked `2026-12-17`
- Batch (`gemini-3.5-flash-lite`): input $0.15 / output $1.25 / cached $0.015 per 1M tokens — https://ai.google.dev/gemini-api/docs/pricing — checked `2026-12-17`
- **Cache + Batch rule:** https://ai.google.dev/gemini-api/docs/caching confirms Gemini 4 and Gemini 3.x Flash apply full cache discounts on Batch tier (`verified_stacking`). Note: `1.25x` cache write pricing on Gemini 4 takes effect starting `2027-01-12`.

## Mistral (`stacking_unverified` — treated as non-stacking)
- `mistral-large-4`: input $0.70 / output $2.10 / cached input $0.07 per 1M tokens — https://docs.mistral.ai/inference/pricing — checked `2026-12-17`
- `mistral-small-4`: input $0.15 / output $0.60 per 1M tokens (cached listed as `-`) — https://docs.mistral.ai/inference/pricing — checked `2026-12-17`
- `ministral-3-3b`: input $0.10 / output $0.10 per 1M tokens (cached listed as `-`) — https://docs.mistral.ai/inference/pricing — checked `2026-12-17`
- **Gaps & Stacking rule:** Batch tab rates, cache TTL/write fees, and model context/capability flags were JS-rendered or omitted (`unverified` in `docs/PRICING_GAPS.md`); Cache + Batch stacking is `stacking_unverified` and treated as **non-stacking**.

## DeepSeek (`non_stacking` — no Batch API)
- `deepseek-flash` (`DeepSeek-V4.1-Flash-1214`): peak input $0.30 / output $1.20 / cache hit $0.006 per 1M tokens (off-peak 50% off: $0.15 / $0.60 / $0.003) — https://api-docs.deepseek.com/quick_start/pricing/ — checked `2026-12-17`
- `deepseek-v4-pro` (`DeepSeek-V4-Pro-0813`): peak input $1.32 / output $3.96 / cache hit $0.044 per 1M tokens (off-peak: $0.66 / $1.98 / $0.022) — https://api-docs.deepseek.com/quick_start/pricing/ — checked `2026-12-17`
- **Cache + Batch rule:** Official rate card lists two direct model IDs and no Batch API (`non_stacking`).

## Hosted Open-Weight Providers (Groq & Together AI)
- **Groq (`non_stacking` — explicitly verified)** — https://console.groq.com/docs/models, https://console.groq.com/docs/prompt-caching, https://console.groq.com/docs/batch — checked `2026-12-17`:
  - `openai/gpt-oss-120b` (creator `openai`, host `groq`): input $0.33 / output $0.71 / cached $0.165 (2h volatile TTL, $0 write fee) / batch $0.165 in / $0.355 out
  - `openai/gpt-oss-20b` (creator `openai`, host `groq`): input $0.17 / output $0.36 / cached $0.085 (2h volatile TTL, $0 write fee) / batch $0.085 in / $0.18 out
  - `llama-3.3-70b-versatile` (creator `meta-llama`, host `groq`): listed as `"Contact Sales"` on Groq's Developer Plan docs -> `null` / `unverified` (`docs/PRICING_GAPS.md`)
  - **Cache + Batch rule:** Groq's Batch docs explicitly state: *"The batch discount does not stack with prompt caching discounts."* (`non_stacking`).
- **Together AI (`stacking_unverified` — treated as non-stacking)** — https://www.together.ai/pricing — checked `2026-12-17`:
  - `deepseek-ai/DeepSeek-V4.1-Flash-1214` (creator `deepseek`, host `together`): serverless input $0.24 / cached $0.0048 / output $0.96 per 1M tokens
  - `GLM-5.3-Flash` (creator `zai-org`, host `together`): serverless input $0.15 / cached $0.03 / output $0.50 per 1M tokens
  - **Gaps & Stacking rule:** Batch tab rates and cache TTL/limits are listed in `docs/PRICING_GAPS.md`; stacking is `stacking_unverified` (treated as **non-stacking**).

## Discovery & Cross-Check Sources (Non-Authoritative for Direct Rates)
- OpenRouter Models API (`GET https://openrouter.ai/api/v1/models` and `/api/v1/models/:id/endpoints`): https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties — checked `2026-12-17`
- LiteLLM Cost Map (cross-check only): https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json — registered `2026-12-16`
