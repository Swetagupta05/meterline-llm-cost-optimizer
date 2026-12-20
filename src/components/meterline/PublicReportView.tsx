"use client";

import Link from "next/link";
import React, { useState } from "react";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import type { PublicReportProjection } from "@/lib/workloads/snapshot-types";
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
  const [copied, setCopied] = useState(false);

  const storedCatalogStubs = buildStoredCatalogStubs(projection);
  const { assumptions, report } = projection;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950 py-6">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              Meterline Public Report Snapshot
            </p>
            <h1 className="mt-1 text-2xl font-bold text-white">
              Saved LLM Optimization Report
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Report ID: <code>{projection.id}</code> • Engine{" "}
              <code>v{projection.engineVersion}</code> • Catalog{" "}
              <code>{projection.catalogVersion}</code> • Run date{" "}
              <code>{projection.runDate}</code> • Pricing checked{" "}
              <code>{projection.pricingCheckedAt}</code>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[44px] rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:border-slate-500"
            >
              {copied ? "Copied" : "Copy Public Link"}
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Analyze your own stack
            </Link>
          </div>
          <span aria-live="polite" className="sr-only">
            {copied ? "Public report URL copied to clipboard." : ""}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
        {report.pricingMayHaveChanged ? (
          <div
            role="status"
            className="rounded-lg border border-amber-500/60 bg-amber-950/40 p-4 text-sm text-amber-100"
          >
            <p className="font-semibold">
              Pricing may have changed since last verification.
            </p>
            <p className="mt-1 text-xs text-amber-200">
              At snapshot run date <code>{projection.runDate}</code>, one or
              more catalog models had passed their <code>validUntil</code>{" "}
              dates and expired fields were treated as unknown.
            </p>
          </div>
        ) : null}

        {/* Stored Immutable Assumptions Snapshot (Read-Only) */}
        <section
          aria-labelledby="snapshot-assumptions-heading"
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"
        >
          <h2
            id="snapshot-assumptions-heading"
            className="text-lg font-semibold text-white"
          >
            Stored Assumptions Snapshot (Immutable)
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            This public report renders strictly from stored snapshot data and
            never recalculates when future defaults change.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {assumptions.metadata.map((item) => (
              <div
                key={item.key}
                className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-white">{item.label}</span>
                  <span
                    className={
                      item.category === "Meterline assumption (fixed)"
                        ? "rounded bg-emerald-500/20 px-2 py-0.5 font-medium text-emerald-200"
                        : "rounded bg-sky-500/20 px-2 py-0.5 font-medium text-sky-200"
                    }
                  >
                    {item.category}
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-sm font-bold text-emerald-300">
                  {item.value}
                  {item.key.endsWith("Pct") ? "%" : ""}
                </p>
                <p className="mt-1 text-slate-400">{item.rationale}</p>
              </div>
            ))}
          </div>

          <p className="mt-4 rounded-lg border border-slate-800 bg-slate-950/50 px-3.5 py-2.5 text-xs text-slate-300">
            <strong>Modeling limitation:</strong> cache writes are charged on the full repeated prefix, so expansion savings are understated.
          </p>
        </section>

        {/* Sanitized Workloads Input Table */}
        <section
          aria-labelledby="sanitized-inputs-heading"
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"
        >
          <h2
            id="sanitized-inputs-heading"
            className="text-lg font-semibold text-white"
          >
            Sanitized Workload Inputs
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3">Label</th>
                  <th className="py-2 pr-3">Current Model</th>
                  <th className="py-2 pr-3">Requests / Mo</th>
                  <th className="py-2 pr-3">Avg In / Out</th>
                  <th className="py-2 pr-3">Prefix %</th>
                  <th className="py-2 pr-3">Batch %</th>
                  <th className="py-2">Quality</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-slate-200">
                {projection.sanitizedWorkloads.map((w) => (
                  <tr key={w.id}>
                    <td className="py-2 pr-3 font-medium">{w.label}</td>
                    <td className="py-2 pr-3 font-mono">{w.offeringId}</td>
                    <td className="py-2 pr-3">
                      {w.requestsPerMonth.toLocaleString("en-US")}
                    </td>
                    <td className="py-2 pr-3">
                      {w.avgInputTokens.toLocaleString("en-US")} /{" "}
                      {w.avgOutputTokens.toLocaleString("en-US")}
                    </td>
                    <td className="py-2 pr-3">{w.repeatedPrefixPct}%</td>
                    <td className="py-2 pr-3">{w.batchEligiblePct}%</td>
                    <td className="py-2">{w.qualityRequirement}</td>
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
