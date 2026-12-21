"use client";

import Link from "next/link";
import React, { useState } from "react";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import type { PublicReportProjection } from "@/lib/workloads/snapshot-types";
import { MeterlineLogo } from "./BrandMark";
import { LeadCaptureForm } from "./LeadCaptureForm";
import { ResultsDashboard } from "./ResultsDashboard";

interface PublicReportViewProps {
  projection: PublicReportProjection;
}

/**
 * Reconstructs read-only catalog display stubs strictly from the stored snapshot's
 * `sourceReferences` and `pricingCheckedAtDates`, never reading the live catalog or defaults.
 */
function buildStoredCatalogStubs(
  projection: PublicReportProjection
): VerifiedCatalogEntry[] {
  return projection.sourceReferences.map((ref) => ({
    id: ref.modelId,
    creator: ref.creator,
    hostProvider: ref.hostProvider,
    modelId: ref.modelId.split("::")[1] ?? ref.modelId,
    tierSlot: "mid_tier",
    isOpenWeight: false,
    inputUsdPer1m: null,
    outputUsdPer1m: null,
    cachedInputUsdPer1m: { status: "unknown", value: null },
    cacheWriteUsdPer1m: { status: "unknown", value: null },
    cacheStorageUsdPer1mPerHour: { status: "unknown", value: null },
    cacheTtl: null,
    batchInputUsdPer1m: { status: "unknown", value: null },
    batchOutputUsdPer1m: { status: "unknown", value: null },
    batchCachedInputUsdPer1m: { status: "unknown", value: null },
    cacheBatchStacking: "non_stacking",
    shortContextMaxInputTokens: null,
    contextWindow: { status: "unknown", value: null },
    maxOutputTokens: { status: "unknown", value: null },
    toolCalling: "unknown",
    structuredOutput: "unknown",
    verificationStatus: ref.verificationStatus,
    sourceUrl: ref.sourceUrl,
    checkedAt: ref.checkedAt,
    validUntil: null,
    validUntilAppliesTo: [],
    notes: "Stored snapshot source reference",
  }));
}

export function PublicReportView({ projection }: PublicReportViewProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "fallback">("idle");

  const storedCatalogStubs = buildStoredCatalogStubs(projection);
  const { assumptions, report } = projection;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 3000);
    } catch {
      setCopyState("fallback");
    }
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <header className="border-b border-white/[0.08] bg-[#09090b] py-5">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <MeterlineLogo size={20} />
              <span className="text-xs font-semibold text-zinc-300">
                Meterline
              </span>
              <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                Saved Snapshot
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-50">
              LLM Spend Optimization Report
            </h1>
            <p className="mt-1 break-all text-xs text-zinc-400">
              ID: <code>{projection.id}</code> · Run date{" "}
              <code>{projection.runDate}</code> · Pricing checked{" "}
              <code>{projection.pricingCheckedAt}</code>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[40px] rounded-lg border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/[0.08]"
            >
              {copyState === "copied" ? "Copied" : "Copy Public Link"}
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center rounded-lg bg-blue-500 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-400"
            >
              Analyze your own stack
            </Link>
          </div>
          <span aria-live="polite" className="sr-only">
            {copyState === "copied"
              ? "Public report URL copied to clipboard."
              : copyState === "fallback"
                ? "Clipboard unavailable. Copy the URL from your browser address bar."
                : ""}
          </span>
        </div>
        {copyState === "fallback" ? (
          <div className="mx-auto mt-3 max-w-6xl px-4 sm:px-6">
            <p className="rounded-lg border border-blue-500/30 bg-blue-950/30 px-3 py-2 text-xs text-blue-200">
              Clipboard access unavailable—copy this URL directly from your browser address bar or share <code>/report/{projection.id}</code>.
            </p>
          </div>
        ) : null}
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        {report.pricingMayHaveChanged ? (
          <div
            role="status"
            className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-100"
          >
            <p className="font-semibold">
              Pricing may have changed since last verification.
            </p>
            <p className="mt-1 text-amber-200">
              At snapshot run date <code>{projection.runDate}</code>, one or
              more catalog models had passed their <code>validUntil</code>{" "}
              dates and expired fields were treated as unknown.
            </p>
          </div>
        ) : null}

        {/* Stored Immutable Assumptions Snapshot (Read-Only) */}
        <section
          aria-labelledby="snapshot-assumptions-heading"
          className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
        >
          <h2
            id="snapshot-assumptions-heading"
            className="text-base font-semibold text-zinc-100"
          >
            Stored Assumptions Snapshot (Immutable)
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Renders strictly from frozen snapshot parameters rather than live defaults.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {assumptions.metadata.map((item) => (
              <div
                key={item.key}
                className="rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-zinc-100">{item.label}</span>
                  <span
                    className={
                      item.category === "Meterline assumption (fixed)"
                        ? "rounded bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-300"
                        : "rounded bg-blue-500/15 px-2 py-0.5 font-medium text-blue-300"
                    }
                  >
                    {item.category}
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-semibold tabular-nums text-emerald-400">
                  {item.value}
                  {item.key.endsWith("Pct") ? "%" : ""}
                </p>
                <p className="mt-1 text-zinc-500">{item.rationale}</p>
              </div>
            ))}
          </div>

          <p className="mt-4 rounded-lg border border-white/[0.06] bg-[#0c0c0f] px-3.5 py-2 text-xs text-zinc-400">
            <span className="font-medium text-zinc-300">Modeling limitation:</span>{" "}
            cache writes are charged on the full repeated prefix, so expansion savings are understated.
          </p>
        </section>

        {/* Sanitized Workloads Input Table */}
        <section
          aria-labelledby="sanitized-inputs-heading"
          className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
        >
          <h2
            id="sanitized-inputs-heading"
            className="text-base font-semibold text-zinc-100"
          >
            Workload Inputs
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-zinc-400">
                  <th className="py-2 pr-3 font-medium">Label</th>
                  <th className="py-2 pr-3 font-medium">Current Model</th>
                  <th className="py-2 pr-3 font-medium">Requests / Mo</th>
                  <th className="py-2 pr-3 font-medium">Avg In / Out</th>
                  <th className="py-2 pr-3 font-medium">Prefix %</th>
                  <th className="py-2 pr-3 font-medium">Batch %</th>
                  <th className="py-2 font-medium">Quality</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-zinc-200">
                {projection.sanitizedWorkloads.map((w) => (
                  <tr key={w.id}>
                    <td className="py-2.5 pr-3 font-medium">{w.label}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">{w.offeringId}</td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {w.requestsPerMonth.toLocaleString("en-US")}
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {w.avgInputTokens.toLocaleString("en-US")} /{" "}
                      {w.avgOutputTokens.toLocaleString("en-US")}
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">{w.repeatedPrefixPct}%</td>
                    <td className="py-2.5 pr-3 tabular-nums">{w.batchEligiblePct}%</td>
                    <td className="py-2.5">{w.qualityRequirement}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <ResultsDashboard
          report={report}
          catalog={storedCatalogStubs}
          isSnapshotView={true}
        />

        <LeadCaptureForm
          reportId={projection.id}
          reportUrl={`/report/${projection.id}`}
          defaultPurpose={
            report.totals.monthlySavingsMicroUsd >= 1_000_000_000n
              ? "book_consultation"
              : "save_report"
          }
        />
      </main>
    </div>
  );
}
