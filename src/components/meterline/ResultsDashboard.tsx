"use client";

import React, { useMemo } from "react";
import { formatMicroUsd } from "@/lib/engine/money";
import type { EngineReport } from "@/lib/engine/types";
import {
  buildMigrationPlans,
  exportMigrationPlansCsv,
  exportMigrationPlansMarkdown,
} from "@/lib/migration/guidance";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import { buildAlternativeDisplayDetails } from "@/lib/workloads/alternatives";
import { mapExclusionReasonToMessage } from "@/lib/workloads/validation";
import { formatCatalogIdentifier } from "./BrandMark";

interface ResultsDashboardProps {
  report: EngineReport;
  catalog: readonly VerifiedCatalogEntry[];
  isSnapshotView?: boolean;
  onThresholdAction?: () => void;
}

function getCtaBannerText(monthlySavingsMicroUsd: bigint): string {
  // $1,000 = 1_000_000_000 microUSD, $50 = 50_000_000 microUSD
  if (monthlySavingsMicroUsd >= 1_000_000_000n) {
    return `High-impact savings (${formatMicroUsd(monthlySavingsMicroUsd)}/mo): talk to Meterline about committed capacity & automated routing.`;
  }
  if (monthlySavingsMicroUsd < 50_000_000n) {
    return `Your stack is already lean (${formatMicroUsd(monthlySavingsMicroUsd)}/mo potential)—review the assumptions below or refine your workload parameters.`;
  }
  return `Estimated ${formatMicroUsd(monthlySavingsMicroUsd)}/mo potential—review per-workload levers and assumptions below before committing changes.`;
}

function computeBarWidthPct(part: bigint, total: bigint): number {
  if (total <= 0n || part <= 0n) return 0;
  const pct = Number((part * 1000n) / total) / 10;
  return Math.max(2, Math.min(100, pct));
}

function formatSharePct(part: bigint, total: bigint): string {
  if (total <= 0n || part <= 0n) return "0.0%";
  const tenths = (part * 1000n + total / 2n) / total;
  const whole = tenths / 10n;
  const frac = tenths % 10n;
  return `${whole}.${frac}%`;
}

function formatCapabilityLabel(
  status: "supported" | "not_supported" | "unknown"
): string {
  if (status === "supported") return "Supported";
  if (status === "not_supported") return "Not supported";
  return "Unknown";
}

function formatHumanModelName(
  rawId: string,
  hostProvider?: string
): { primary: string; detail: string | null } {
  const { provider, model } = formatCatalogIdentifier(rawId);
  if (!provider) {
    return {
      primary: model,
      detail: hostProvider ? hostProvider : null,
    };
  }
  if (hostProvider && hostProvider !== provider) {
    return { primary: model, detail: `${provider} via ${hostProvider}` };
  }
  return { primary: model, detail: provider };
}

export function ResultsDashboard({
  report,
  catalog,
  isSnapshotView = false,
  onThresholdAction,
}: ResultsDashboardProps) {
  const catalogById = useMemo(
    () => new Map(catalog.map((m) => [m.id, m])),
    [catalog]
  );
  const { totals } = report;

  const independentSavingsMicro =
    totals.currentMonthlyMicroUsd > totals.independentOptimizedMonthlyMicroUsd
      ? totals.currentMonthlyMicroUsd - totals.independentOptimizedMonthlyMicroUsd
      : 0n;

  const leverRows = [
    {
      key: "routing",
      step: "1. Routing Partition",
      shortLabel: "Routing",
      barColor: "bg-sky-400",
      dotColor: "bg-sky-400",
      amount: totals.leversMicroUsd.routing,
      note: `Splits ${report.assumptions.routingEasySharePct}% easy traffic to qualified small model (estimate).`,
    },
    {
      key: "downgrade",
      step: "2. Model Downgrade",
      shortLabel: "Downgrade",
      barColor: "bg-blue-400",
      dotColor: "bg-blue-400",
      amount: totals.leversMicroUsd.downgrade,
      note: "Estimate based on model tier, not a quality benchmark.",
    },
    {
      key: "caching",
      step: "3. Prompt Caching",
      shortLabel: "Caching",
      barColor: "bg-indigo-400",
      dotColor: "bg-indigo-400",
      amount: totals.leversMicroUsd.caching,
      note: `${report.assumptions.cacheReadHitPct}% hit / ${report.assumptions.cacheWritePct}% write ratio on remaining spend (estimate).`,
    },
    {
      key: "batch",
      step: "4. Batch Pricing",
      shortLabel: "Batch",
      barColor: "bg-teal-400",
      dotColor: "bg-teal-400",
      amount: totals.leversMicroUsd.batch,
      note: "Applied strictly to remaining post-cache cost; non-stacking unless verified.",
    },
    {
      key: "meterline20Pct",
      step: "5. Meterline 20% Commitment",
      shortLabel: "Meterline 20%",
      barColor: "bg-emerald-400",
      dotColor: "bg-emerald-400",
      amount: totals.leversMicroUsd.meterline20Pct,
      note: "Meterline assumption (fixed) applied last on eligible post-optimization spend.",
    },
  ] as const;

  const currentAnnualUsd = formatMicroUsd(totals.currentMonthlyMicroUsd * 12n);
  const independentAnnualUsd = formatMicroUsd(
    totals.independentOptimizedMonthlyMicroUsd * 12n
  );
  const finalAnnualUsd = formatMicroUsd(totals.finalMonthlyMicroUsd * 12n);
  const existingBaselineSavingsMicro =
    totals.listReferenceMicroUsd > totals.currentMonthlyMicroUsd
      ? totals.listReferenceMicroUsd - totals.currentMonthlyMicroUsd
      : 0n;

  const migrationPlans = useMemo(
    () => buildMigrationPlans(report.workloads),
    [report.workloads]
  );

  const handleDownloadTextFile = (
    filename: string,
    mimeType: string,
    content: string
  ) => {
    try {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      // Ignore download blocked in headless test environments cleanly
    }
  };

  const spendComparisonRows = [
    {
      label: "Current Baseline",
      amount: totals.display.currentMonthlyUsd,
      micro: totals.currentMonthlyMicroUsd,
      barColor: "bg-zinc-500",
    },
    {
      label: "Independent Optimized (before 20%)",
      amount: totals.display.independentOptimizedMonthlyUsd,
      micro: totals.independentOptimizedMonthlyMicroUsd,
      barColor: "bg-blue-400",
    },
    {
      label: "Final Modeled Spend",
      amount: totals.display.finalMonthlyUsd,
      micro: totals.finalMonthlyMicroUsd,
      barColor: "bg-emerald-400",
    },
  ] as const;

  return (
    <section aria-labelledby="results-heading" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
        <div>
          <h2
            id="results-heading"
            className="text-xl font-semibold tracking-tight text-zinc-50"
          >
            Cost Optimization Report
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Reconciled savings projection across {report.workloads.length}{" "}
            {report.workloads.length === 1 ? "workload" : "workloads"} · Run date{" "}
            <span className="font-mono text-zinc-300">{report.runDate}</span>
          </p>
        </div>
      </div>

      {/* Main Financial KPI Band */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Dominant Savings Card */}
        <div className="flex flex-col justify-between rounded-xl border border-emerald-500/35 bg-emerald-950/15 p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-emerald-300">
                Total Modeled Savings
              </p>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-300">
                {totals.display.savingsPct} saved
              </span>
            </div>
            <p
              data-testid="kpi-savings-monthly"
              className="mt-2 text-3xl font-semibold tracking-tight tabular-nums text-zinc-50 sm:text-4xl"
            >
              {totals.display.monthlySavingsUsd}
              <span className="text-base font-normal text-zinc-400">/mo</span>
            </p>
            <p
              data-testid="kpi-savings-annual"
              className="mt-1 text-sm font-medium tabular-nums text-emerald-300"
            >
              {totals.display.annualSavingsUsd}/yr (12 × monthly)
            </p>
          </div>

          <div className="mt-4 space-y-1.5 border-t border-emerald-500/20 pt-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-300">Independent levers (est.)</span>
              <span className="font-medium tabular-nums text-blue-300">
                {formatMicroUsd(independentSavingsMicro)}/mo
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">Meterline 20% assumption (fixed)</span>
              <span className="font-medium tabular-nums text-emerald-300">
                {formatMicroUsd(totals.leversMicroUsd.meterline20Pct)}/mo
              </span>
            </div>
          </div>
        </div>

        {/* Supporting Spend Trajectory Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-7">
          <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111114] p-4">
            <div>
              <p className="text-xs font-medium text-zinc-400">
                Current Monthly Spend
              </p>
              <p
                data-testid="kpi-current-monthly"
                className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-zinc-100"
              >
                {totals.display.currentMonthlyUsd}
                <span className="text-xs font-normal text-zinc-500">/mo</span>
              </p>
            </div>
            <p className="mt-2 text-xs tabular-nums text-zinc-500">
              {currentAnnualUsd}/yr baseline
            </p>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111114] p-4">
            <div>
              <p className="text-xs font-medium text-blue-300">
                Independent Optimized
              </p>
              <p
                data-testid="kpi-independent-monthly"
                className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-blue-200"
              >
                {totals.display.independentOptimizedMonthlyUsd}
                <span className="text-xs font-normal text-zinc-500">/mo</span>
              </p>
            </div>
            <p className="mt-2 text-xs tabular-nums text-zinc-400">
              {independentAnnualUsd}/yr (before 20%)
            </p>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111114] p-4">
            <div>
              <p className="text-xs font-medium text-emerald-300">
                Final Modeled Spend
              </p>
              <p
                data-testid="kpi-final-monthly"
                className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-emerald-200"
              >
                {totals.display.finalMonthlyUsd}
                <span className="text-xs font-normal text-zinc-500">/mo</span>
              </p>
            </div>
            <p className="mt-2 text-xs tabular-nums text-zinc-400">
              {finalAnnualUsd}/yr (incl. fixed 20%)
            </p>
          </div>
        </div>
      </div>

      {existingBaselineSavingsMicro > 0n ? (
        <div
          data-testid="existing-optimizations-note"
          className="rounded-xl border border-blue-500/30 bg-blue-950/20 px-4 py-3 text-xs text-blue-100"
        >
          <strong>Existing discounts retained:</strong> List baseline is{" "}
          {formatMicroUsd(totals.listReferenceMicroUsd)}/mo, while existing
          cache/batch usage lowers your starting spend by{" "}
          {formatMicroUsd(existingBaselineSavingsMicro)}/mo to{" "}
          {totals.display.currentMonthlyUsd}/mo. New savings are measured strictly
          from {totals.display.currentMonthlyUsd}/mo so existing discounts are never double-counted.
        </div>
      ) : null}

      {/* Threshold CTA / Efficiency Notice */}
      {(() => {
        const monthly = totals.monthlySavingsMicroUsd;
        const isHighSavings = monthly >= 1_000_000_000n;
        const isLowOrZero = monthly < 50_000_000n;
        return (
          <div
            data-testid="threshold-cta-banner"
            className={`rounded-xl border px-4 py-3.5 text-xs sm:text-sm ${
              isHighSavings
                ? "border-emerald-500/40 bg-emerald-950/20 text-zinc-100"
                : "border-white/[0.08] bg-[#111114] text-zinc-200"
            }`}
          >
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className={isHighSavings ? "font-medium text-white" : ""}>
                  {getCtaBannerText(monthly)}
                </p>
                {isLowOrZero ? (
                  <p className="mt-1 text-xs text-zinc-400">
                    Your current configuration is already cost-efficient under verified quality constraints. Save your snapshot to receive price-drop alerts when verified model rates change.
                  </p>
                ) : null}
              </div>
              {onThresholdAction && (isHighSavings || isLowOrZero) ? (
                <button
                  type="button"
                  onClick={onThresholdAction}
                  className={
                    isHighSavings
                      ? "min-h-[40px] shrink-0 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                      : "min-h-[40px] shrink-0 rounded-lg border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-white/[0.08]"
                  }
                >
                  {isHighSavings
                    ? "Save Snapshot & Book Consultation"
                    : "Sign Up for Price Alerts"}
                </button>
              ) : null}
            </div>
          </div>
        );
      })()}

      {/* Data Visualizations Row: Current vs Optimized + Spend by Workload */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Current vs Optimized Spend Comparison */}
        <div
          role="region"
          aria-label="Current versus optimized monthly spending comparison"
          className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
        >
          <h3 className="text-sm font-semibold text-zinc-100">
            Current vs. Optimized Monthly Spend
          </h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            Progressive monthly run-rate reduction
          </p>
          <div className="mt-4 space-y-3.5">
            {spendComparisonRows.map((row) => {
              const barPct =
                totals.currentMonthlyMicroUsd > 0n
                  ? computeBarWidthPct(row.micro, totals.currentMonthlyMicroUsd)
                  : 0;
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-zinc-300">{row.label}</span>
                    <span className="font-semibold tabular-nums text-zinc-100">
                      {row.amount}/mo
                    </span>
                  </div>
                  <div
                    aria-hidden="true"
                    className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800/90"
                  >
                    <div
                      className={`h-full rounded-full ${row.barColor}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Spend Distribution Across Workloads */}
        <div
          role="region"
          aria-label="Spending distribution across workloads"
          className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
        >
          <h3 className="text-sm font-semibold text-zinc-100">
            Spend Distribution by Workload
          </h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            Share of current monthly spend and post-optimization footprint
          </p>
          <div className="mt-4 space-y-3.5">
            {report.workloads.map((w) => {
              const shareText = formatSharePct(
                w.currentMonthlyMicroUsd,
                totals.currentMonthlyMicroUsd
              );
              const currPct = computeBarWidthPct(
                w.currentMonthlyMicroUsd,
                totals.currentMonthlyMicroUsd
              );
              const optPct = computeBarWidthPct(
                w.finalMonthlyMicroUsd,
                totals.currentMonthlyMicroUsd
              );
              return (
                <div key={w.id} className="space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-zinc-200">
                      {w.label}
                    </span>
                    <span className="shrink-0 tabular-nums text-zinc-400">
                      {w.display.currentMonthlyUsd} &rarr;{" "}
                      <span className="font-semibold text-emerald-300">
                        {w.display.finalMonthlyUsd}
                      </span>{" "}
                      ({shareText} of baseline)
                    </span>
                  </div>
                  <div
                    aria-hidden="true"
                    className="relative h-2.5 w-full overflow-hidden rounded-full bg-zinc-800/90"
                  >
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-zinc-600/80"
                      style={{ width: `${currPct}%` }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-emerald-400"
                      style={{ width: `${optPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Lever Attribution Breakdown (Chart + Responsive Mobile Cards / Desktop Table) */}
      <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Savings Breakdown by Optimization Lever (Fixed Order)
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              Sequential attribution: sum of levers ({totals.display.monthlySavingsUsd}/mo)
              equals Current ({totals.display.currentMonthlyUsd}) minus Final (
              {totals.display.finalMonthlyUsd}).
            </p>
          </div>
        </div>

        {/* Stacked Proportional Bar */}
        <div
          role="region"
          aria-label="Savings contribution chart across five sequential levers"
          className="mt-4 rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3.5"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Proportional contribution</span>
            <span className="font-semibold tabular-nums text-zinc-100">
              {totals.display.monthlySavingsUsd}/mo (100%)
            </span>
          </div>

          <div
            aria-hidden="true"
            className="mt-2.5 flex h-3 w-full overflow-hidden rounded-full bg-zinc-800"
          >
            {totals.monthlySavingsMicroUsd > 0n ? (
              leverRows.map((row) => {
                if (row.amount <= 0n) return null;
                const widthPct = computeBarWidthPct(
                  row.amount,
                  totals.monthlySavingsMicroUsd
                );
                return (
                  <div
                    key={row.key}
                    className={`h-full ${row.barColor} border-r border-zinc-950/70 last:border-r-0`}
                    style={{ width: `${widthPct}%` }}
                  />
                );
              })
            ) : (
              <div className="h-full w-full bg-zinc-800" />
            )}
          </div>

          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
            {leverRows.map((row) => (
              <li key={row.key} className="flex items-center gap-1.5 text-zinc-300">
                <span
                  aria-hidden="true"
                  className={`inline-block h-2 w-2 rounded-full ${
                    row.amount > 0n ? row.dotColor : "bg-zinc-700"
                  }`}
                />
                <span>{row.shortLabel}:</span>
                <span className="font-medium tabular-nums text-zinc-100">
                  {formatMicroUsd(row.amount)}/mo
                </span>
                <span className="text-zinc-500">
                  ({formatSharePct(row.amount, totals.monthlySavingsMicroUsd)})
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Single Responsive Ledger (Mobile stacked, Desktop 12-col table; zero horizontal overflow) */}
        <div className="mt-4 divide-y divide-white/[0.06] border-t border-white/[0.06]">
          <div className="hidden py-2 text-xs font-medium text-zinc-400 sm:grid sm:grid-cols-12 sm:gap-4">
            <div className="sm:col-span-3">Lever</div>
            <div className="sm:col-span-2">Monthly</div>
            <div className="sm:col-span-2">Annual</div>
            <div className="sm:col-span-1">Share</div>
            <div className="sm:col-span-4">Basis / Disclosure</div>
          </div>

          {leverRows.map((row) => {
            const widthPct = computeBarWidthPct(
              row.amount,
              totals.monthlySavingsMicroUsd
            );
            const isInactive = row.amount === 0n;
            return (
              <div
                key={row.key}
                data-testid={`lever-row-${row.key}`}
                className={`grid grid-cols-1 gap-2 py-3 text-xs sm:grid-cols-12 sm:items-center sm:gap-4 ${
                  isInactive ? "opacity-65" : ""
                }`}
              >
                <div className="sm:col-span-3">
                  <div className="flex items-baseline justify-between gap-2 sm:block">
                    <span className="font-medium text-zinc-100">{row.step}</span>
                    <span className="font-semibold tabular-nums text-emerald-400 sm:hidden">
                      {formatMicroUsd(row.amount)}/mo
                    </span>
                  </div>
                  <div
                    aria-hidden="true"
                    className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800 sm:h-1 sm:w-24"
                  >
                    <div
                      className={`h-full ${row.barColor}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>

                <div className="hidden font-semibold tabular-nums text-emerald-400 sm:col-span-2 sm:block">
                  {formatMicroUsd(row.amount)}/mo
                </div>

                <div className="flex items-center justify-between text-[11px] text-zinc-400 sm:col-span-3 sm:grid sm:grid-cols-3 sm:gap-2 sm:text-xs">
                  <span className="tabular-nums text-zinc-300 sm:col-span-2">
                    {formatMicroUsd(row.amount * 12n)}/yr
                  </span>
                  <span className="tabular-nums text-zinc-400 sm:col-span-1">
                    {formatSharePct(row.amount, totals.monthlySavingsMicroUsd)}
                  </span>
                </div>

                <div className="text-[11px] text-zinc-400 sm:col-span-4 sm:text-xs">
                  {row.note}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Per-Workload Breakdown & Qualified Alternatives */}
      <div className="space-y-4">
        <h3 className="text-base font-semibold text-zinc-100">
          Workload Breakdown &amp; Model Comparison
        </h3>

        {report.workloads.map((w) => {
          const currentEntry = catalogById.get(w.currentModelId);
          const primaryEntry = w.recommendedPrimaryModelId
            ? catalogById.get(w.recommendedPrimaryModelId)
            : undefined;
          const routedEntry = w.recommendedRoutedModelId
            ? catalogById.get(w.recommendedRoutedModelId)
            : undefined;

          const currDisplay = formatHumanModelName(
            w.currentModelId,
            currentEntry?.hostProvider
          );
          const recDisplay = w.recommendedPrimaryModelId
            ? formatHumanModelName(
                w.recommendedPrimaryModelId,
                primaryEntry?.hostProvider
              )
            : null;
          const routedDisplay = w.recommendedRoutedModelId
            ? formatHumanModelName(
                w.recommendedRoutedModelId,
                routedEntry?.hostProvider
              )
            : null;

          return (
            <article
              key={w.id}
              className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
            >
              {/* Responsive Non-Colliding Header */}
              <div className="flex flex-col gap-3 border-b border-white/[0.06] pb-3.5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold text-zinc-50">
                    {w.label}
                  </h4>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-300">
                    <span>
                      <span className="text-zinc-500">Current:</span>{" "}
                      <span className="font-mono text-zinc-200">
                        {currDisplay.primary}
                      </span>
                      {currDisplay.detail ? (
                        <span className="text-zinc-500"> ({currDisplay.detail})</span>
                      ) : null}
                    </span>
                    <span aria-hidden="true" className="text-zinc-600">
                      &rarr;
                    </span>
                    <span>
                      <span className="text-zinc-500">Primary:</span>{" "}
                      <span className="font-mono font-medium text-blue-300">
                        {recDisplay ? recDisplay.primary : "N/A"}
                      </span>
                      {recDisplay?.detail ? (
                        <span className="text-zinc-500"> ({recDisplay.detail})</span>
                      ) : null}
                    </span>
                    {routedDisplay ? (
                      <span className="rounded bg-blue-500/15 px-2 py-0.5 text-[11px] text-blue-300">
                        +{report.assumptions.routingEasySharePct}% routed:{" "}
                        <span className="font-mono">{routedDisplay.primary}</span>
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="shrink-0 sm:text-right">
                  <p className="text-sm font-semibold tabular-nums text-emerald-400">
                    {w.display.currentMonthlyUsd} &rarr; {w.display.finalMonthlyUsd}/mo
                  </p>
                  <p className="text-xs tabular-nums text-zinc-400">
                    Saves {w.display.monthlySavingsUsd}/mo ({w.display.annualSavingsUsd}/yr ·{" "}
                    {w.display.savingsPct})
                  </p>
                </div>
              </div>

              {/* Recommendation Rationale */}
              {w.reasons.length > 0 ? (
                <ul className="mt-3 list-disc space-y-1 pl-4 text-xs leading-relaxed text-zinc-300">
                  {w.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-xs leading-relaxed text-zinc-300">
                  {w.recommendedPrimaryModelId === w.currentModelId &&
                  w.leversMicroUsd.caching === 0n &&
                  w.leversMicroUsd.batch === 0n
                    ? "Retained current model — already the lowest-cost qualified option for your quality and capability requirements."
                    : "Retained current primary model while applying compatible caching and batch optimizations."}
                </p>
              )}

              {/* Compact Capabilities & Source Strip */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#0c0c0f] px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-300">
                  {!isSnapshotView && primaryEntry ? (
                    <>
                      <span className="rounded bg-white/[0.05] px-2 py-0.5">
                        Tools: {formatCapabilityLabel(primaryEntry.toolCalling)}
                      </span>
                      <span className="rounded bg-white/[0.05] px-2 py-0.5">
                        JSON: {formatCapabilityLabel(primaryEntry.structuredOutput)}
                      </span>
                      {primaryEntry.contextWindow.status === "offered" &&
                      primaryEntry.contextWindow.value !== null ? (
                        <span className="rounded bg-white/[0.05] px-2 py-0.5 tabular-nums">
                          Context:{" "}
                          {primaryEntry.contextWindow.value.toLocaleString("en-US")}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-zinc-400">
                      Passed workload capability &amp; context checks at snapshot capture.
                    </span>
                  )}
                </div>

                {primaryEntry ? (
                  <a
                    href={primaryEntry.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-medium text-blue-400 underline hover:text-blue-300"
                  >
                    Official pricing (checked {primaryEntry.checkedAt})
                  </a>
                ) : null}
              </div>

              {/* Top Qualified Model Comparison (Up to 3) */}
              {w.qualifiedAlternatives.length > 0 ? (
                <div className="mt-4">
                  <p className="text-xs font-medium text-zinc-400">
                    Top Qualified Options ({w.qualifiedAlternatives.slice(0, 3).length})
                  </p>
                  <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
                    {w.qualifiedAlternatives.slice(0, 3).map((alt) => {
                      const entry = catalogById.get(alt.modelId);
                      const details = buildAlternativeDisplayDetails({
                        alternative: alt,
                        currentModelId: w.currentModelId,
                        recommendedPrimaryModelId: w.recommendedPrimaryModelId,
                        currentMonthlyMicroUsd: w.currentMonthlyMicroUsd,
                        catalogEntry: entry,
                        isSnapshotStub: isSnapshotView,
                      });
                      const altDisplay = formatHumanModelName(
                        alt.modelId,
                        alt.hostProvider
                      );
                      const evidenceText =
                        alt.verificationStatus === "verified"
                          ? "Official pricing verified"
                          : "Partial verification";

                      return (
                        <div
                          key={alt.modelId}
                          data-testid={`alt-card-${w.id}-${alt.modelId}`}
                          className={`flex min-w-0 flex-col justify-between rounded-lg border p-3.5 text-xs ${
                            details.isRecommendedPrimary
                              ? "border-emerald-500/40 bg-emerald-950/15"
                              : "border-white/[0.06] bg-[#0c0c0f]"
                          }`}
                        >
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <p className="break-all font-mono font-semibold text-zinc-100">
                                {altDisplay.primary}
                              </p>
                              {details.isRecommendedPrimary ? (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                  Recommended
                                </span>
                              ) : details.isCurrentBaseline ? (
                                <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                                  Current
                                </span>
                              ) : null}
                            </div>

                            <p className="mt-1.5 text-sm font-semibold tabular-nums text-emerald-400">
                              {alt.displayPrimaryMonthlyUsd}/mo{" "}
                              <span className="text-xs font-normal text-zinc-400">
                                ({details.deltaLabel})
                              </span>
                            </p>

                            <dl className="mt-2.5 space-y-1 border-t border-white/[0.06] pt-2 text-[11px]">
                              <div className="flex justify-between gap-2">
                                <dt className="text-zinc-500">Creator / Host</dt>
                                <dd className="text-zinc-300">
                                  {alt.creator} / {alt.hostProvider}
                                </dd>
                              </div>
                              <div className="flex justify-between gap-2">
                                <dt className="text-zinc-500">Tier</dt>
                                <dd className="text-zinc-300">{details.tierLabel}</dd>
                              </div>
                              <div className="flex justify-between gap-2">
                                <dt className="text-zinc-500">Evidence</dt>
                                <dd className="text-zinc-300">
                                  {evidenceText}
                                </dd>
                              </div>
                              {!isSnapshotView && entry ? (
                                <div className="flex justify-between gap-2">
                                  <dt className="text-zinc-500">Capabilities</dt>
                                  <dd className="text-right text-zinc-300">
                                    Tools: {formatCapabilityLabel(entry.toolCalling)} · JSON:{" "}
                                    {formatCapabilityLabel(entry.structuredOutput)}
                                  </dd>
                                </div>
                              ) : null}
                            </dl>

                            <p className="mt-2.5 text-[11px] leading-relaxed text-zinc-400">
                              <span className="font-medium text-zinc-300">
                                Trade-off:
                              </span>{" "}
                              {details.tradeOffSummary}
                            </p>
                          </div>

                          {details.sourceUrl ? (
                            <p className="mt-2.5 border-t border-white/[0.06] pt-2 text-[11px] text-zinc-500">
                              <a
                                href={details.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-blue-400 underline hover:text-blue-300"
                              >
                                Pricing source
                              </a>
                              {details.checkedAt
                                ? ` · ${details.checkedAt}`
                                : ""}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Collapsible Excluded Models */}
              {w.excludedModels.length > 0 ? (
                <details className="group mt-4 rounded-lg border border-white/[0.06] bg-[#0c0c0f] px-3.5 py-2.5">
                  <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-zinc-300 hover:text-zinc-100">
                    <span>Excluded Models ({w.excludedModels.length})</span>
                    <span aria-hidden="true" className="text-[11px] text-blue-400">
                      <span className="group-open:hidden">Show reasons</span>
                      <span className="hidden group-open:inline">Hide</span>
                    </span>
                  </summary>
                  <ul className="mt-2.5 space-y-2 border-t border-white/[0.06] pt-2.5 text-xs text-zinc-400">
                    {w.excludedModels.map((ex) => (
                      <li key={ex.modelId} className="leading-relaxed">
                        <span className="font-mono font-medium text-amber-300">
                          {ex.modelId}
                        </span>{" "}
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                          {ex.reasonCode}
                        </span>
                        : {mapExclusionReasonToMessage(ex.reasonCode, ex.detail)}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </article>
          );
        })}
      </div>

      {/* Collapsible Migration & Evaluation Checklist */}
      {migrationPlans.length > 0 ? (
        <details
          data-testid="migration-guidance-panel"
          className="group rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
        >
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-semibold text-zinc-100">
            <span>
              {`Deterministic Migration & Evaluation Checklist (${migrationPlans.length} ${migrationPlans.length === 1 ? "workload" : "workloads"})`}
            </span>
            <span className="text-xs font-normal text-blue-400">
              <span className="group-open:hidden">Expand &amp; export</span>
              <span className="hidden group-open:inline">Collapse</span>
            </span>
          </summary>

          <div className="mt-4 space-y-4 border-t border-white/[0.06] pt-4">
            <div className="flex flex-col gap-3 rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3 text-xs text-zinc-300 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Export sanitized evaluation templates and pre-cutover checks.
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadTextFile(
                      "meterline-eval-template.csv",
                      "text/csv;charset=utf-8",
                      exportMigrationPlansCsv(migrationPlans)
                    )
                  }
                  className="min-h-[36px] rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 py-1.5 font-medium text-zinc-100 hover:bg-white/[0.08]"
                >
                  Export Eval CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadTextFile(
                      "meterline-migration-checklist.md",
                      "text/markdown;charset=utf-8",
                      exportMigrationPlansMarkdown(migrationPlans)
                    )
                  }
                  className="min-h-[36px] rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 py-1.5 font-medium text-zinc-100 hover:bg-white/[0.08]"
                >
                  Export Checklist (.md)
                </button>
              </div>
            </div>

            {migrationPlans.map((plan) => (
              <div
                key={plan.workloadId}
                className="rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-4 text-xs"
              >
                <h4 className="text-sm font-semibold text-zinc-100">
                  {plan.workloadLabel}: <code>{plan.currentModelId}</code>{" "}
                  &rarr; <code>{plan.targetModelId}</code>
                  {plan.routedModelId ? (
                    <>
                      {" "}
                      + routed <code>{plan.routedModelId}</code>
                    </>
                  ) : null}
                </h4>

                <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-300">
                  {plan.changeNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {plan.checks.map((item) => (
                    <div
                      key={item.category}
                      className="rounded border border-white/[0.06] bg-[#111114] p-2.5"
                    >
                      <p className="font-semibold text-emerald-300">
                        {item.category}
                      </p>
                      <p className="mt-1 text-zinc-300">{item.check}</p>
                      <p className="mt-1">
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-blue-400 underline hover:text-blue-300"
                        >
                          {item.sourceLabel}
                        </a>
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-3">
                  <p className="font-semibold text-zinc-200">
                    Recommended Evaluation Sequence:
                  </p>
                  <ol className="mt-1 list-decimal space-y-1 pl-5 text-zinc-300">
                    {plan.evalSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}
