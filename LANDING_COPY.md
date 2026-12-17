# Landing Page Copy (`LANDING_COPY.md`)

---

## Hero Headline *(<= 10 words; current count: 7)*
**Cut your LLM bill without breaking quality.**

## Subheadline *(<= 25 words; current count: 21)*
Audit your workloads across six major providers using verified pricing, caching, batching, and capability gates—no login or spreadsheets required.

## Primary CTA Copy
**Analyze Your LLM Spend**

---

## Social Proof Block *(MOCKED — explicitly labelled for assignment compliance)*
> **[MOCKED EXAMPLE — REPLACE WITH REAL TESTIMONIALS POST-LAUNCH]**  
> *"We were routing 200k nightly classification jobs to a frontier model. Meterline showed us an exact capability-compatible switch and caching plan in 60 seconds."* — Engineering Lead, Series A B2B SaaS (Mocked)

---

## FAQ (5 Real Questions)

1. **Is my data stored?**
   Your draft form inputs stay in your browser (`localStorage`). When you generate a shareable report link, we store only sanitized workload parameters (model IDs, volumes, token averages, generic workload labels) and calculated savings. We never publish your email, company name, or raw plain-English descriptions on public URLs.

2. **How accurate is this?**
   Every calculation runs in deterministic code—never an LLM—using official provider pricing pages tracked in `PRICING_SOURCES.md` and task-specific capability/benchmark evidence in `MODEL_TIERS.md`. Savings depend on your real traffic mix and cache reuse; unverified models and missing prices are excluded rather than guessed.

3. **Do I need an account or API key?**
   No. You can analyze up to 5 workloads and view your full savings report with zero login and zero API keys. We only ask for your email if you want a copy of your report link sent to your inbox.

4. **Why not just sort models from cheapest to most expensive?**
   A cheap model that lacks strict JSON output, native tool calling, or sufficient context length will break production workloads. Meterline filters out incompatible models first and explains every exclusion.

5. **How does the 20% Meterline savings work?**
   Independent levers (routing, model downgrade, prompt caching, and batching) are calculated first without double-counting. Meterline's 20% committed-capacity discount is shown separately as a fictional assumption on eligible post-optimization spend.

`TODO(user): Refine copy once real objections emerge from CUSTOMER_CONVERSATIONS.md.`
