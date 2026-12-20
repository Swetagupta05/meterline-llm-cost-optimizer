"use client";

import React from "react";

interface LandingHeroProps {
  onAnalyzeClick: () => void;
  onLoadSampleClick: () => void;
}

const PROVIDERS = [
  "OpenAI",
  "Anthropic",
  "Google Gemini",
  "Mistral",
  "DeepSeek",
  "Groq & Together (Open-Weight)",
];

const FAQS = [
  {
    q: "Is my data stored?",
    a: "Your draft form inputs stay in your browser (localStorage). When reports are generated, Meterline uses generic workload labels (e.g., Workload 1 — Code Generation), model IDs, volumes, and calculated savings—never free-text labels, company names, or emails.",
  },
  {
    q: "How accurate is this?",
    a: "Every calculation runs in deterministic code—never an LLM—using official provider pricing pages tracked in PRICING_SOURCES.md. Unverified capabilities or missing prices are explicitly excluded rather than guessed.",
  },
  {
    q: "Do I need an account or API key?",
    a: "No. You can analyze up to 5 workloads and inspect full optimization savings with zero login and zero API keys.",
  },
  {
    q: "Why not just sort models from cheapest to most expensive?",
    a: "A cheap model lacking tool calling, strict JSON output, or sufficient context length breaks production workloads. Meterline enforces requirement gates first and lists every exclusion reason.",
  },
  {
    q: "How does the 20% Meterline savings work?",
    a: "Independent levers (routing, model downgrade, prompt caching, batching) are calculated first on remaining spend without double-counting. Meterline's 20% committed-capacity assumption is shown separately as a fixed fictional assumption.",
  },
];

export function LandingHero({
  onAnalyzeClick,
  onLoadSampleClick,
}: LandingHeroProps) {
  return (
    <header className="border-b border-slate-800 bg-slate-950 pb-10 pt-8">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <span className="text-sm font-bold tracking-wider text-emerald-400">
            METERLINE
          </span>
          <span className="rounded-full border border-slate-800 bg-slate-900 px-3 py-1 text-xs text-slate-300">
            Deterministic Cost Engine • Zero Login Required
          </span>
        </div>

        <div className="mt-8 max-w-3xl">
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Cut your LLM bill without breaking quality.
          </h1>
          <p className="mt-3 text-base leading-relaxed text-slate-300">
            Audit your workloads across six major providers using verified
            pricing, caching, batching, and capability gates—no login or
            spreadsheets required.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onAnalyzeClick}
              className="min-h-[44px] rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Analyze Your LLM Spend
            </button>
            <button
              type="button"
              onClick={onLoadSampleClick}
              className="min-h-[44px] rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-100 hover:border-slate-500 hover:bg-slate-800"
            >
              Load Sample Stack
            </button>
          </div>
        </div>

        <div className="mt-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Six Provider Families Tracked
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {PROVIDERS.map((provider) => (
              <li
                key={provider}
                className="rounded-md border border-slate-800 bg-slate-900/70 px-3 py-1 text-xs text-slate-300"
              >
                {provider}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-6 rounded-xl border border-slate-800/80 bg-slate-900/40 px-4 py-3 text-xs text-slate-300">
          <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber-300">
            Mocked Example
          </span>
          <span>
            &ldquo;We were routing 200k nightly classification jobs to a frontier model.
            Meterline showed us an exact capability-compatible switch and caching plan in 60 seconds.&rdquo;
            — Engineering Lead, Series A B2B SaaS (Mocked illustrative quote)
          </span>
        </div>

        <details className="mt-6 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
          <summary className="cursor-pointer text-sm font-medium text-slate-200">
            How Meterline calculates savings (FAQ)
          </summary>
          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {FAQS.map((faq) => (
              <div key={faq.q}>
                <dt className="text-sm font-semibold text-white">{faq.q}</dt>
                <dd className="mt-1 text-xs leading-relaxed text-slate-300">
                  {faq.a}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      </div>
    </header>
  );
}
