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

function computeBarWidthPct(part: bigint, totalSavings: bigint): number {
  if (totalSavings <= 0n || part <= 0n) return 0;
  const pct = Number((part * 100n) / totalSavings);
  return Math.max(2, Math.min(100, pct));
}

export function ResultsDashboard({
  report,
  catalog,
  isSnapshotView = false,
  onThresholdAction,
}: ResultsDashboardProps) {
  const catalogById = new Map(catalog.map((m) => [m.id, m]));
  const { totals } = report;

  const leverRows = [
    {
      key: "routing",
      step: "1. Routing Partition",
      amount: totals.leversMicroUsd.routing,
      note: `Splits ${report.assumptions.routingEasySharePct}% easy traffic to qualified small model (estimate).`,
    },
    {
      key: "downgrade",
      step: "2. Model Downgrade",
      amount: totals.leversMicroUsd.downgrade,
      note: "estimate based on model tier, not a quality benchmark.",
    },
    {
      key: "caching",
      step: "3. Prompt Caching",
      amount: totals.leversMicroUsd.caching,
      note: `${report.assumptions.cacheReadHitPct}% hit / ${report.assumptions.cacheWritePct}% write ratio on remaining spend (estimate).`,
    },
    {
      key: "batch",
      step: "4. Batch Pricing",
      amount: totals.leversMicroUsd.batch,
      note: "Applied strictly to remaining post-cache cost; non-stacking unless verified.",
    },
    {
      key: "meterline20Pct",
      step: "5. Meterline 20% Commitment",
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

  return (
    <section aria-labelledby="results-heading" className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2
            id="results-heading"
            className="text-2xl font-bold tracking-tight text-white"
          >
            Cost Optimization Report
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Deterministic calculation using verified catalog rates (run date:{" "}
            <code>{report.runDate}</code>).
          </p>
        </div>
      </div>

      {/* Headline KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Current Spend
          </p>
          <p
            data-testid="kpi-current-monthly"
            className="mt-2 text-2xl font-bold text-white"
          >
            {totals.display.currentMonthlyUsd}
            <span className="text-sm font-normal text-slate-400">/mo</span>
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {currentAnnualUsd}/yr baseline
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Independent Optimized
          </p>
          <p
            data-testid="kpi-independent-monthly"
            className="mt-2 text-2xl font-bold text-sky-300"
          >
            {totals.display.independentOptimizedMonthlyUsd}
            <span className="text-sm font-normal text-slate-400">/mo</span>
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {independentAnnualUsd}/yr (before Meterline 20%)
          </p>
        </div>

        <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-300">
            Final Optimized Spend
          </p>
          <p
            data-testid="kpi-final-monthly"
            className="mt-2 text-2xl font-bold text-emerald-200"
          >
            {totals.display.finalMonthlyUsd}
            <span className="text-sm font-normal text-emerald-300/70">/mo</span>
          </p>
          <p className="mt-1 text-xs text-emerald-200/80">
            {finalAnnualUsd}/yr (includes fixed 20% assumption)
          </p>
        </div>

        <div className="rounded-xl border border-emerald-500/50 bg-emerald-950/40 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-300">
            Projected Savings ({totals.display.savingsPct})
          </p>
          <p
            data-testid="kpi-savings-monthly"
            className="mt-2 text-2xl font-bold text-white"
          >
            {totals.display.monthlySavingsUsd}
            <span className="text-sm font-normal text-emerald-200/80">/mo</span>
          </p>
          <p
            data-testid="kpi-savings-annual"
            className="mt-1 text-xs font-medium text-emerald-200"
          >
            {totals.display.annualSavingsUsd}/yr saved (12 × monthly)
          </p>
        </div>
      </div>

      {existingBaselineSavingsMicro > 0n ? (
        <div
          data-testid="existing-optimizations-note"
          className="rounded-xl border border-sky-500/40 bg-sky-950/30 px-4 py-3 text-xs text-sky-100"
        >
          <strong>Existing discounts retained cleanly:</strong> Unoptimized list
          price is {formatMicroUsd(totals.listReferenceMicroUsd)}/mo, while your
          current cache/batch usage already lowers baseline spend by{" "}
          {formatMicroUsd(existingBaselineSavingsMicro)}/mo to{" "}
          {totals.display.currentMonthlyUsd}/mo. New lever savings are measured
          strictly against your {totals.display.currentMonthlyUsd}/mo baseline so
          existing optimizations are never double-counted.
        </div>
      ) : null}

      {/* Threshold-Aware CTA / Honest No-Savings & Price-Alert Card */}
      {(() => {
        const monthly = totals.monthlySavingsMicroUsd;
        const isHighSavings = monthly >= 1_000_000_000n;
        const isLowOrZero = monthly < 50_000_000n;
        const boxClass = isHighSavings
          ? "rounded-xl border border-emerald-500/60 bg-emerald-950/40 px-5 py-4 text-sm text-emerald-100"
          : "rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-sm text-slate-200";
        return (
          <div data-testid="threshold-cta-banner" className={boxClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className={isHighSavings ? "font-semibold text-white" : ""}>
                  {getCtaBannerText(monthly)}
                </p>
                {isLowOrZero ? (
                  <p className="mt-1 text-xs text-slate-400">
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
                      ? "min-h-[44px] rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                      : "min-h-[44px] rounded-lg border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-semibold text-slate-100 hover:border-slate-500"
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

      {/* Per-Lever Fixed-Order Marginal Attribution */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6">
        <h3 className="text-lg font-semibold text-white">
          Savings Breakdown by Optimization Lever (Fixed Order)
        </h3>
        <p className="mt-1 text-xs text-slate-400">
          Each lever acts only on the cost remaining after prior levers: sum of
          levers ({totals.display.monthlySavingsUsd}/mo) equals Current (
          {totals.display.currentMonthlyUsd}) minus Final (
          {totals.display.finalMonthlyUsd}).
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">
              Per-lever monthly and annual savings breakdown
            </caption>
            <thead>
              <tr className="border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400">
                <th scope="col" className="py-2 pr-4">
                  Lever
                </th>
                <th scope="col" className="py-2 pr-4">
                  Monthly Savings
                </th>
                <th scope="col" className="py-2 pr-4">
                  Annual Savings
                </th>
                <th scope="col" className="py-2">
                  Basis / Disclosure
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {leverRows.map((row) => {
                const widthPct = computeBarWidthPct(
                  row.amount,
                  totals.monthlySavingsMicroUsd
                );
                return (
                  <tr key={row.key} data-testid={`lever-row-${row.key}`}>
                    <td className="py-3 pr-4 font-medium text-white">
                      <div>{row.step}</div>
                      <div
                        aria-hidden="true"
                        className="mt-1.5 h-1.5 w-36 overflow-hidden rounded bg-slate-800"
                      >
                        <div
                          className="h-full bg-emerald-400"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 pr-4 font-mono text-emerald-300">
                      {formatMicroUsd(row.amount)}/mo
                    </td>
                    <td className="py-3 pr-4 font-mono text-slate-300">
                      {formatMicroUsd(row.amount * 12n)}/yr
                    </td>
                    <td className="py-3 text-xs text-slate-300">{row.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-Workload Breakdown & Excluded Models */}
      <div className="space-y-4">
        <h3 className="text-lg font-semibold text-white">
          Per-Workload Breakdown &amp; Model Exclusions
        </h3>

        {report.workloads.map((w) => {
          const currentEntry = catalogById.get(w.currentModelId);
          const primaryEntry = w.recommendedPrimaryModelId
            ? catalogById.get(w.recommendedPrimaryModelId)
            : undefined;

          return (
            <article
              key={w.id}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <h4 className="text-base font-semibold text-white">
                    {w.label}
                  </h4>
                  <p className="mt-1 text-sm text-slate-300">
                    Current: <code>{w.currentModelId}</code>
                    {currentEntry
                      ? ` (checked ${currentEntry.checkedAt})`
                      : ""}{" "}
                    &rarr; Primary:{" "}
                    <code>{w.recommendedPrimaryModelId ?? "N/A"}</code>
                    {w.recommendedRoutedModelId ? (
                      <>
                        {" "}
                        + {report.assumptions.routingEasySharePct}% routed to{" "}
                        <code>{w.recommendedRoutedModelId}</code>
                      </>
                    ) : null}
                  </p>
                </div>

                <div className="text-left sm:text-right">
                  <p className="text-sm font-semibold text-emerald-300">
                    {w.display.currentMonthlyUsd} &rarr;{" "}
                    {w.display.finalMonthlyUsd}/mo
                  </p>
                  <p className="text-xs text-slate-400">
                    Saves {w.display.monthlySavingsUsd}/mo (
                    {w.display.annualSavingsUsd}/yr)
                  </p>
                </div>
              </div>

              {w.reasons.length > 0 ? (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-300">
                  {w.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-slate-300">
                  {w.recommendedPrimaryModelId === w.currentModelId &&
                  w.leversMicroUsd.caching === 0n &&
                  w.leversMicroUsd.batch === 0n
                    ? "Retained current model — already the lowest-cost qualified option for your quality and capability requirements."
                    : "Retained current primary model while applying compatible caching/batch optimizations above."}
                </p>
              )}

              {primaryEntry ? (
                <p className="mt-2 text-xs text-slate-400">
                  Primary recommendation source:{" "}
                  <a
                    href={primaryEntry.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline hover:text-slate-200"
                  >
                    {primaryEntry.sourceUrl}
                  </a>{" "}
                  (checked {primaryEntry.checkedAt})
                </p>
              ) : null}

              {w.qualifiedAlternatives.length > 0 ? (
                <div className="mt-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Top Qualified Alternatives — Price, Quality Tier &amp; Trade-Off (List Baseline)
                  </p>
                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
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
                      return (
                        <div
                          key={alt.modelId}
                          data-testid={`alt-card-${w.id}-${alt.modelId}`}
                          className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
                        >
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <p className="font-mono font-semibold text-white">
                                {alt.modelId}
                              </p>
                              {details.isRecommendedPrimary ? (
                                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200">
                                  Recommended
                                </span>
                              ) : details.isCurrentBaseline ? (
                                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-200">
                                  Current
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1 font-medium text-emerald-300">
                              {alt.displayPrimaryMonthlyUsd}/mo{" "}
                              <span className="font-normal text-slate-400">
                                ({details.deltaLabel})
                              </span>
                            </p>
                            <p className="mt-0.5 text-slate-300">
                              {details.tierLabel} • {alt.verificationStatus}
                            </p>
                            <p className="mt-2 leading-relaxed text-slate-300">
                              <strong>Trade-off:</strong> {details.tradeOffSummary}
                            </p>
                          </div>
                          {details.sourceUrl ? (
                            <p className="mt-2 truncate text-[11px] text-slate-400">
                              <a
                                href={details.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="underline hover:text-slate-200"
                              >
                                Pricing source
                              </a>
                              {details.checkedAt
                                ? ` (checked ${details.checkedAt})`
                                : ""}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {w.excludedModels.length > 0 ? (
                <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Excluded Models ({w.excludedModels.length})
                  </p>
                  <ul className="mt-2 space-y-2 text-xs text-slate-300">
                    {w.excludedModels.map((ex) => (
                      <li key={ex.modelId}>
                        <span className="font-mono font-semibold text-amber-200">
                          {ex.modelId}
                        </span>{" "}
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-200">
                          {ex.reasonCode}
                        </span>
                        : {mapExclusionReasonToMessage(ex.reasonCode, ex.detail)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {/* Stage 08 Deterministic Migration & Evaluation Guidance */}
      {migrationPlans.length > 0 ? (
        <details
          data-testid="migration-guidance-panel"
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"
        >
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 text-base font-semibold text-white">
            <span>
              Deterministic Migration &amp; Evaluation Checklist (
              {migrationPlans.length} workload
              {migrationPlans.length === 1 ? "" : "s"})
            </span>
            <span className="text-xs font-normal text-slate-400">
              Rule-based guidance (zero AI calls) • Expand to review &amp; export
            </span>
          </summary>

          <div className="mt-4 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
              <span>
                Export sanitized evaluation templates populated with generic
                workload labels and target model checks (no prompts or PII).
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
                  className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-white hover:border-slate-500"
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
                  className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-white hover:border-slate-500"
                >
                  Export Checklist (.md)
                </button>
              </div>
            </div>

            {migrationPlans.map((plan) => (
              <div
                key={plan.workloadId}
                className="rounded-lg border border-slate-800 bg-slate-950/50 p-4 text-xs"
              >
                <h4 className="text-sm font-semibold text-white">
                  {plan.workloadLabel}: <code>{plan.currentModelId}</code>{" "}
                  &rarr; <code>{plan.targetModelId}</code>
                  {plan.routedModelId ? (
                    <>
                      {" "}
                      + routed <code>{plan.routedModelId}</code>
                    </>
                  ) : null}
                </h4>

                <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-300">
                  {plan.changeNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {plan.checks.map((item) => (
                    <div
                      key={item.category}
                      className="rounded border border-slate-800 bg-slate-900/60 p-2.5"
                    >
                      <p className="font-semibold text-emerald-300">
                        {item.category}
                      </p>
                      <p className="mt-1 text-slate-300">{item.check}</p>
                      <p className="mt-1">
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-slate-400 underline hover:text-slate-200"
                        >
                          {item.sourceLabel}
                        </a>
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-3">
                  <p className="font-semibold text-slate-200">
                    Recommended Evaluation Sequence:
                  </p>
                  <ol className="mt-1 list-decimal space-y-1 pl-5 text-slate-300">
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
