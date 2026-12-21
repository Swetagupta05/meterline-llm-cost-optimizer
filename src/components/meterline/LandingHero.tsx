"use client";

import React from "react";
import { MeterlineLogo } from "./BrandMark";

interface LandingHeroProps {
  onAnalyzeClick: () => void;
  onLoadSampleClick: () => void;
}

const PROVIDERS = [
  { name: "OpenAI", models: "GPT-6.3 · 6.2 · Luna" },
  { name: "Anthropic", models: "Opus · Sonnet · Haiku 5.5" },
  { name: "Google Gemini", models: "Gemini 4 · Flash-Lite" },
  { name: "Mistral", models: "Large · Small · Ministral" },
  { name: "DeepSeek", models: "V4 Pro · DeepSeek Flash" },
  { name: "Groq & Together", models: "Hosted Open-Weight" },
] as const;

const SAMPLE_LEVERS = [
  { label: "Model downgrade", amount: "$6087.51", share: "68.7%", pct: 68.7, color: "bg-blue-400" },
  { label: "Traffic routing", amount: "$2654.40", share: "30.0%", pct: 30.0, color: "bg-sky-400" },
  { label: "Prompt caching", amount: "$63.89", share: "0.7%", pct: 0.7, color: "bg-indigo-400" },
  { label: "Batch API", amount: "$22.50", share: "0.3%", pct: 0.3, color: "bg-teal-400" },
  { label: "20% commit", amount: "$28.34", share: "0.3%", pct: 0.3, color: "bg-emerald-400" },
] as const;

const FAQS = [
  {
    q: "Is my workload data stored?",
    a: "Draft inputs stay in browser storage until you explicitly create a shareable link. Saved snapshots store generic workload labels, model IDs, token averages, assumptions, and calculated totals—never emails, company names, or free-text descriptions.",
  },
  {
    q: "How are prices and model limits verified?",
    a: "All rate cards come from tracked official provider pricing documentation with recorded verification dates and runtime expiry checks. Unverified capabilities or missing prices remain unknown and are excluded from recommendations.",
  },
  {
    q: "Why does Meterline exclude cheaper models?",
    a: "Models lacking required tool calling, strict JSON support, context length, or verified short-context rates fail compatibility checks before ranking, preventing cost estimates based on incompatible switches.",
  },
  {
    q: "How are overlapping discounts prevented?",
    a: "Existing cache and batch usage stays inside your baseline. New optimizations execute in a fixed sequence (routing, downgrade, caching, batching), applying each step only to remaining spend.",
  },
  {
    q: "How is the 20% discount modeled?",
    a: "Independent provider optimizations are calculated first. Meterline's fixed 20% committed-capacity assumption applies last to eligible remaining spend and is broken out separately in every report.",
  },
] as const;

export function LandingHero({
  onAnalyzeClick,
  onLoadSampleClick,
}: LandingHeroProps) {
  return (
    <header className="border-b border-white/[0.08] bg-[#09090b]">
      {/* Slim Single-Row Navigation */}
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 border-b border-white/[0.06] px-4 sm:px-6"
      >
        <div className="flex shrink-0 items-center gap-2.5">
          <MeterlineLogo size={22} />
          <span className="text-sm font-semibold tracking-tight text-zinc-50">
            Meterline
          </span>
        </div>

        <div className="flex items-center gap-4 text-xs font-medium text-zinc-400 sm:gap-6">
          <a href="#providers" className="whitespace-nowrap hover:text-zinc-100">
            Providers
          </a>
          <a href="#faq" className="whitespace-nowrap hover:text-zinc-100">
            Methodology
          </a>
          <button
            type="button"
            onClick={onAnalyzeClick}
            className="hidden min-h-[32px] whitespace-nowrap rounded-md border border-white/[0.12] bg-white/[0.04] px-3 py-1 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/[0.08] sm:inline-flex sm:items-center"
          >
            Workspace
          </button>
        </div>
      </nav>

      {/* Compact Above-the-Fold Hero + Console Preview */}
      <div className="mx-auto max-w-6xl px-4 pb-8 pt-7 sm:px-6 lg:pb-10 lg:pt-10">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left Column */}
          <div className="min-w-0 lg:col-span-6">
            <h1 className="text-3xl font-semibold leading-[1.08] tracking-[-0.03em] text-zinc-50 sm:text-5xl">
              Make every LLM dollar work harder.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-zinc-400">
              Audit production AI spend across six model families using verified
              provider rate cards, capability gates, and non-overlapping optimization levers.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onAnalyzeClick}
                className="min-h-[44px] rounded-lg bg-blue-500 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-400"
              >
                Analyze Your LLM Spend
              </button>
              <button
                type="button"
                onClick={onLoadSampleClick}
                className="min-h-[44px] rounded-lg border border-white/[0.12] bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-zinc-200 transition-colors hover:border-white/[0.2] hover:bg-white/[0.07]"
              >
                Load Sample Stack
              </button>
            </div>

            {/* Concise Mechanics Line */}
            <ol className="mt-7 grid grid-cols-1 gap-2 border-t border-white/[0.07] pt-5 text-xs text-zinc-400 sm:grid-cols-3 sm:gap-4">
              <li>
                <span className="font-medium text-zinc-200">1. Configure</span>
                <p className="mt-0.5 text-zinc-500">
                  Manual, CSV usage, or plain text
                </p>
              </li>
              <li>
                <span className="font-medium text-zinc-200">2. Qualify</span>
                <p className="mt-0.5 text-zinc-500">
                  Gate by tools, JSON &amp; context
                </p>
              </li>
              <li>
                <span className="font-medium text-zinc-200">3. Attribute</span>
                <p className="mt-0.5 text-zinc-500">
                  5 sequential cost levers
                </p>
              </li>
            </ol>
          </div>

          {/* Right Column: Console UI Preview */}
          <aside
            aria-label="Illustrative optimization report preview"
            className="min-w-0 overflow-hidden rounded-xl border border-white/[0.1] bg-[#111114] shadow-2xl shadow-black/60 lg:col-span-6"
          >
            {/* App Window Chrome */}
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-[#151519] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                <span className="text-xs font-medium text-zinc-200">
                  Optimization Summary
                </span>
              </div>
              <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-zinc-400">
                Sample data
              </span>
            </div>

            <div className="space-y-4 p-4 sm:p-5">
              {/* Top Metric Row */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3">
                  <p className="text-[11px] font-medium text-zinc-500">Current</p>
                  <p className="mt-1 text-base font-semibold tabular-nums text-zinc-100 sm:text-lg">
                    $8970.00
                    <span className="text-[11px] font-normal text-zinc-500">/mo</span>
                  </p>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3">
                  <p className="text-[11px] font-medium text-zinc-500">Optimized</p>
                  <p className="mt-1 text-base font-semibold tabular-nums text-blue-400 sm:text-lg">
                    $113.36
                    <span className="text-[11px] font-normal text-zinc-500">/mo</span>
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-3">
                  <p className="text-[11px] font-medium text-emerald-400">Savings (98.7%)</p>
                  <p className="mt-1 text-base font-semibold tabular-nums text-emerald-300 sm:text-lg">
                    $8856.64
                    <span className="text-[11px] font-normal text-emerald-400/70">/mo</span>
                  </p>
                </div>
              </div>

              {/* Compact Spending Comparison + Lever Bar */}
              <div className="rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="text-zinc-400">
                    Lever attribution (before 20% commit: $141.70/mo)
                  </span>
                  <span className="font-medium tabular-nums text-emerald-400">
                    $106279.72/yr
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-zinc-800"
                >
                  {SAMPLE_LEVERS.map((item) => (
                    <div
                      key={item.label}
                      className={`h-full ${item.color}`}
                      style={{ width: `${Math.max(item.pct, 1.5)}%` }}
                    />
                  ))}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                  {SAMPLE_LEVERS.slice(0, 3).map((item) => (
                    <span key={item.label} className="inline-flex items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 rounded-full ${item.color}`} />
                      {item.label}: <span className="tabular-nums text-zinc-200">{item.amount}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Compact Recommendation Table */}
              <div className="overflow-hidden rounded-lg border border-white/[0.06] bg-[#0c0c0f]">
                <div className="grid grid-cols-12 border-b border-white/[0.06] px-3 py-2 text-[11px] font-medium text-zinc-500">
                  <span className="col-span-5">Workload</span>
                  <span className="col-span-4">Recommended</span>
                  <span className="col-span-3 text-right">Monthly</span>
                </div>
                <div className="divide-y divide-white/[0.05] text-xs">
                  <div className="grid grid-cols-12 items-center px-3 py-2">
                    <span className="col-span-5 truncate font-medium text-zinc-200">
                      Classification
                    </span>
                    <span className="col-span-4 truncate font-mono text-[11px] text-blue-300">
                      gpt-6-luna
                    </span>
                    <span className="col-span-3 text-right tabular-nums text-emerald-400">
                      $27.00
                    </span>
                  </div>
                  <div className="grid grid-cols-12 items-center px-3 py-2">
                    <span className="col-span-5 truncate font-medium text-zinc-200">
                      RAG / Q&amp;A
                    </span>
                    <span className="col-span-4 truncate font-mono text-[11px] text-blue-300">
                      deepseek-flash
                    </span>
                    <span className="col-span-3 text-right tabular-nums text-emerald-400">
                      $86.36
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>

        {/* Supported Providers Strip + Compact Methodology */}
        <div
          id="providers"
          className="mt-8 grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-6 sm:grid-cols-3 lg:grid-cols-6"
        >
          {PROVIDERS.map((p) => (
            <div
              key={p.name}
              className="rounded-lg border border-white/[0.06] bg-[#111114] px-3 py-2"
            >
              <p className="text-xs font-medium text-zinc-200">{p.name}</p>
              <p className="mt-0.5 truncate text-[11px] text-zinc-500">{p.models}</p>
            </div>
          ))}
        </div>

        <details
          id="faq"
          className="group mt-4 rounded-lg border border-white/[0.06] bg-[#111114] px-4 py-3"
        >
          <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-zinc-300 hover:text-zinc-100">
            <span>Methodology, pricing provenance &amp; assumptions (5 FAQs)</span>
            <span aria-hidden="true" className="text-blue-400">
              <span className="group-open:hidden">Show</span>
              <span className="hidden group-open:inline">Hide</span>
            </span>
          </summary>
          <dl className="mt-3 grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-3 sm:grid-cols-2">
            {FAQS.map((faq) => (
              <div key={faq.q}>
                <dt className="text-xs font-semibold text-zinc-100">{faq.q}</dt>
                <dd className="mt-1 text-xs leading-relaxed text-zinc-400">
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
