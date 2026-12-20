# Launch Post — Meterline: An LLM Cost Optimizer That Doesn't Double-Count Caching and Batching

*Bonus Launch Asset (`LAUNCH_POST.md`) — Drafted for Show HN, technical blog, and X thread. Replace `[LIVE_URL]` with the verified Vercel production URL once `docs/LIVE_CHECKLIST.md` passes.*

---

## Option 1: Short Technical Blog / Show HN Post

**Title:** Show HN: Meterline – Deterministic LLM cost optimizer that separates caching, batching, and model gating

Most teams pick a frontier model on launch day and never revisit it. Even simple classification or extraction pipelines stay pinned to expensive models without prompt caching or batch queues—and generic "cost calculators" usually mislead teams by summing independent percentage discounts on top of unverified model swaps.

We built **Meterline** (`[LIVE_URL]`) to audit production LLM workloads cleanly in under 60 seconds, with no login wall:

1. **Describe workloads in plain English—or upload a usage CSV or enter manually:** Optional OpenRouter extraction turns free-form descriptions into structured workload drafts with `"AI-drafted, please check"` badges and never auto-calculates until you review. You can also import OpenAI/Anthropic Console usage CSV exports or fill up to 5 workloads directly offline.
2. **Deterministic `BigInt` optimization engine (zero LLMs in pricing math):** Costs and savings calculate in pure TypeScript (`10^-48 USD` rational scaling) across a fixed non-double-counting order:
   `Baseline (preserving existing cache/batch discounts) -> Routing Split -> Model Downgrade -> Prompt Caching -> Batch Pricing -> Meterline 20% Assumption (fixed & separated)`
3. **Hard capability gates before price ranking:** Cheap models lacking native tool calling, strict JSON support, verified context limits, or valid short-context pricing (`shortContextMaxInputTokens`) are excluded with explicit reason codes instead of optimistic guesses.
4. **Top-3 qualified options + deterministic migration & eval plan:** Every workload lists its top three compatible models with monthly price, quality tier, capability/stacking trade-offs, official `PRICING_SOURCES.md` links, and an exportable Markdown/CSV evaluation checklist.
5. **Immutable, sanitized `/report/[id]` links:** Shareable links lock assumptions and snapshots (`noindex`, zero PII, zero free-text labels, dynamic Open Graph cards) so engineering leads can share breakdowns with finance or teammates cleanly.

Try it free: `[LIVE_URL]` | Pricing provenance & code: `https://github.com/Swetagupta05/meterline-llm-cost-optimizer`

---

## Option 2: Short X / Twitter Thread

**1/** Most AI teams lose thousands a month on LLM bills for one boring reason: they leave classification, extraction, and RAG workloads pinned to frontier list pricing without caching, batching, or routing.

We built **Meterline** (`[LIVE_URL]`) — zero login, deterministic math, and full pricing provenance. 🧵

**2/** Why generic LLM calculators lie:
- They add caching %, batch %, and downgrade % independently (double-counting savings you can't capture together)
- They forget existing discounts you already use
- They recommend ultra-cheap models that break tool calling or strict JSON

**3/** How Meterline avoids fake savings:
- Computes strictly in `BigInt` TypeScript (never an LLM guessing prices)
- Keeps routing, downgrade, caching, batch & stacking policies in strict non-overlapping order
- Excludes models with missing capabilities or expired promotional pricing (`PRICING_SOURCES.md`)

**4/** How to try it in 60 seconds:
- Describe your workloads in plain English (optional AI pre-fill, review before calculating) OR drop in an OpenAI/Anthropic Console usage CSV
- Inspect top-3 compatible options with explicit quality & stacking trade-offs
- Export a deterministic migration & eval checklist (CSV / Markdown) or share an immutable PII-free `/report/[id]` link

Try it: `[LIVE_URL]`
Repo & `PRICING_SOURCES.md`: `https://github.com/Swetagupta05/meterline-llm-cost-optimizer`
