# Pricing Sources

All prices used by the deterministic cost engine must trace to an official provider pricing page or documented offering source with a verification date. Router-wide rates (e.g., OpenRouter) are tracked as `candidate_router` separately from direct-provider rates (`verified_official`) and are never assumed to guarantee direct endpoint pricing.

> **Stage 01 Status:** Official source URLs are registered below and OpenRouter public router/endpoint discovery is active (`npm run catalog:import`). Direct-provider token, cache, and batch rates remain `pending_verification` until verified against each official provider page. No direct prices are invented or estimated.

## Normalization & Provenance Rules
- Every OpenRouter price is normalized from raw per-token strings via `shiftDecimalString` into USD per 1M tokens while preserving `originalValues` and `originalBillingUnit`.
- Missing prices remain `unknown` (`null`), explicit `"0"` (e.g. `:free` or audio/request models) stays `0`, and sentinel negative values (e.g. `"-1"` on `openrouter/auto`) are marked `suspicious`.
- Request (`request`), image (`image`), and web-search (`web_search`) charges are stored separately under `nonTokenCharges` and never scaled by `1,000,000`.
- OpenRouter pricing `overrides` (e.g. time-band discounts) are recorded in `notes` and left unverified for Stage 04 billing-band modeling.

## OpenAI
- Official pricing & prompt caching docs: https://developers.openai.com/api/docs/pricing — https://developers.openai.com/api/docs/guides/prompt-caching — registered `2026-12-16`
- Direct-provider rates: `pending_verification` (OpenRouter candidate offerings present for discovery under `openai/*`)

## Anthropic
- Official pricing & batch docs: https://platform.claude.com/docs/en/about-claude/pricing — https://platform.claude.com/docs/en/build-with-claude/batch-processing — registered `2026-12-16`
- Direct-provider rates: `pending_verification` (OpenRouter candidate offerings present for discovery under `anthropic/*`)

## Google (Gemini)
- Official pricing & context caching docs: https://ai.google.dev/gemini-api/docs/pricing — https://ai.google.dev/gemini-api/docs/caching — registered `2026-12-16`
- Direct-provider rates: `pending_verification` (OpenRouter candidate offerings present for discovery under `google/*`, including request-based models like `google/lyria-4`)

## Mistral
- Official pricing & prompt caching docs: https://docs.mistral.ai/inference/pricing — https://docs.mistral.ai/inference/conversations/advanced/prompt-caching — registered `2026-12-16`
- Direct-provider rates: `pending_verification` (OpenRouter candidate offerings present for discovery under `mistralai/*`)

## DeepSeek
- Official direct pricing docs: https://api-docs.deepseek.com/quick_start/pricing/ — registered `2026-12-16`
- Note: Official direct rate card documents two main direct model IDs with cache hit/miss and time bands; hosted open-weight variants (e.g. DeepInfra, Together via OpenRouter endpoint discovery) are recorded with their distinct `hostProvider`, `endpointTag`, `serviceTier`, and `quantization`.
- Direct-provider rates: `pending_verification`

## Hosted Open-Weight Providers (Groq / Together AI / DeepInfra)
- Groq pricing & caching docs: https://groq.com/pricing — https://console.groq.com/docs/prompt-caching — registered `2026-12-16`
- Together AI pricing docs: https://www.together.ai/pricing — registered `2026-12-16`
- Direct-provider rates: `pending_verification` (OpenRouter endpoint-level discovery verifies live hosted offerings from `groq`, `together`, and `deepinfra` as `candidate_router` / `hosted_inference`)

## Discovery & Cross-Check Sources (Non-Authoritative for Direct Rates)
- OpenRouter Models API (`GET https://openrouter.ai/api/v1/models` and `/api/v1/models/:id/endpoints`): https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties — active Stage 01 discovery source (`2026-12-17`)
- LiteLLM Cost Map (cross-check only, never direct authority): https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json — registered `2026-12-16`
