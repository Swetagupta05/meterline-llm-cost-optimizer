# Go-To-Market Plan (`GTM.md`)

**Target length:** 300–700 words.  
*All numerical projections below are explicit working assumptions—refine with real findings from `CUSTOMER_CONVERSATIONS.md`.*

---

## Exact Target User
- **Role & stage:** **VP of Engineering, CTO, or Staff/Lead AI Engineer at a Seed to Series B B2B SaaS company (10–60 employees)** running 2+ production LLM features (e.g., customer-facing copilot + background classification/extraction) with **$2,000–$25,000/month** in recurring LLM API spend.
- *(Not "AI startups" in general: pre-revenue hobbyists rarely convert for committed capacity, while mega-enterprises already have direct multi-year provider commits.)*
- `TODO(user): Validate/adjust target persona & spend range based on your 3 real interviews in CUSTOMER_CONVERSATIONS.md.`

## The Trigger Moment
1. Monthly OpenAI/Anthropic/Gemini invoice jumps 2x after onboarding a new enterprise customer or launching an agentic background job.
2. Finance/CEO asks *"Why did our AI COGS hit $8k this month?"* and the engineering lead searches: `"reduce OpenAI API bill"`, `"GPT vs Claude vs Gemini cost comparison"`, `"prompt caching calculator"`, or `"LLM model routing cost savings"`.

## Where They Spend Time Online
- **Newsletters:** *Latent Space*, *TLDR AI*, *Simon Willison's Weblog*, *Pragmatic Engineer*.
- **Communities & Discords:** Latent Space Discord, LangChain / LlamaIndex community Discords, LocalLLaMA / AI Engineering subreddits, Hacker News (`Show HN`), and focused X lists of AI infrastructure builders.
- `TODO(user): Confirm 2–3 exact communities mentioned by your interviewees.`

## First 100 Users in 30 Days ($0 Paid Budget)
*Assumptions: 0 paid ad spend; conversion relies on high-signal technical artifacts.*
1. **Show HN + Indie Launch (Target assumption: ~45–55 users):** Publish a concise technical post titled *"Show HN: We built a deterministic LLM cost optimizer that doesn't double-count caching + batching"* linking directly to the zero-login analyzer and open pricing table.
2. **Worked Cost Tear-Downs on X & Dev Blogs (Target assumption: ~25–30 users):** Publish 3 public `/report/[id]` links for realistic synthetic workloads (support bot, ticket classifier, RAG assistant) showing exact token math and why incompatible models were excluded.
3. **Targeted Community Help (Target assumption: ~20–25 users):** Answer real API-bill threads in AI engineering Discords/Slack/Reddit with a personalized `/report/[id]` breakdown instead of generic advice.

## One Distribution Channel Only Meterline Could Use
- **Anonymized Customer Optimization Benchmarks + Live Gateway Telemetry:** Because Meterline operates a committed-capacity routing gateway, it observes real production failure rates, schema compliance, and cache hit ratios across workloads. Publishing quarterly anonymized *"Real Cache Hit & Downgrade Benchmarks by Workload Type"* gives Meterline proprietary empirical data that a generic static calculator cannot replicate.

## Good Week-1 Numbers (Explicit Assumptions)
- **Assumed unique visitors:** `400`
- **Assumed completed reports (`35%`):** `140`
- **Assumed email saves / consultation requests (`15%` of reports):** `21`
- **Assumed qualified high-savings leads (`>$1,000/mo` potential savings, `25%` of saves):** `5`
- `TODO(user): Review Week-1 targets after running initial user conversations.`
