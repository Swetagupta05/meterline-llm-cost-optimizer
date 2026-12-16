# Pricing Sources

All prices used by the deterministic cost engine must trace to an official provider pricing page or documented offering source with a verification date. Router-wide rates (e.g., OpenRouter) are tracked separately from direct-provider rates and are never assumed to guarantee direct endpoint pricing.

> **Stage 01 Status:** Official source URLs are registered below. Individual direct-provider token, cache, and batch rates are marked `pending_verification` until directly inspected and verified against each official page. No prices are invented or estimated.

## OpenAI
- Official pricing & prompt caching docs: https://developers.openai.com/api/docs/pricing — https://developers.openai.com/api/docs/guides/prompt-caching — registered `2026-12-16`
- Flagship / Mid-tier / Smallest models: `pending_verification` (rates to be recorded per model card with exact effective unit and cache read/write/batch rules)

## Anthropic
- Official pricing & batch docs: https://platform.claude.com/docs/en/about-claude/pricing — https://platform.claude.com/docs/en/build-with-claude/batch-processing — registered `2026-12-16`
- Flagship / Mid-tier / Smallest models: `pending_verification` (must record cache write TTL/read rates and batch stacking rules separately)

## Google (Gemini)
- Official pricing & context caching docs: https://ai.google.dev/gemini-api/docs/pricing — https://ai.google.dev/gemini-api/docs/caching — registered `2026-12-16`
- Flagship / Mid-tier / Smallest models: `pending_verification` (must separate implicit vs. explicit caching and applicable storage charges)

## Mistral
- Official pricing & prompt caching docs: https://docs.mistral.ai/inference/pricing — https://docs.mistral.ai/inference/conversations/advanced/prompt-caching — registered `2026-12-16`
- Flagship / Mid-tier / Smallest models: `pending_verification`

## DeepSeek
- Official direct pricing docs: https://api-docs.deepseek.com/quick_start/pricing/ — registered `2026-12-16`
- Note: Official direct rate card documents two main direct model IDs with cache hit/miss and time bands; hosted open-weight variants (if used for third tier) must cite their specific host's pricing page rather than inventing a third direct DeepSeek ID.
- Direct & hosted models: `pending_verification`

## Hosted Open-Weight Providers (Groq / Together AI)
- Groq pricing & caching docs: https://groq.com/pricing — https://console.groq.com/docs/prompt-caching — registered `2026-12-16`
- Together AI pricing docs: https://www.together.ai/pricing — registered `2026-12-16`
- Hosted Llama / open-weight offerings: `pending_verification`

## Discovery & Cross-Check Sources (Non-Authoritative for Direct Rates)
- OpenRouter Models API (`GET https://openrouter.ai/api/v1/models`): https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties — registered `2026-12-16`
- LiteLLM Cost Map (cross-check only, never direct authority): https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json — registered `2026-12-16`
