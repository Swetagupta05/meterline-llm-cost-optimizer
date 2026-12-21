"use client";

import React from "react";
import { ASSUMPTIONS } from "@/lib/engine/assumptions";
import type { ExpiredPricingWarning } from "@/lib/engine/types";
import type { EditableAssumptions } from "@/lib/workloads/validation";
import type { FieldErrorMap } from "./WorkloadEditor";

interface AssumptionsPanelProps {
  assumptions: EditableAssumptions;
  errors: FieldErrorMap;
  oldestCheckedAt: string | null;
  newestCheckedAt: string | null;
  pricingMayHaveChanged: boolean;
  expiredPricingModels: readonly ExpiredPricingWarning[];
  runDate: string;
  onChangeAssumption: <K extends keyof EditableAssumptions>(
    field: K,
    value: number
  ) => void;
  onResetDefaults: () => void;
}

export function AssumptionsPanel({
  assumptions,
  errors,
  oldestCheckedAt,
  newestCheckedAt,
  pricingMayHaveChanged,
  expiredPricingModels,
  runDate,
  onChangeAssumption,
  onResetDefaults,
}: AssumptionsPanelProps) {
  const checkedAtDisplay =
    oldestCheckedAt && newestCheckedAt
      ? oldestCheckedAt === newestCheckedAt
        ? oldestCheckedAt
        : `${oldestCheckedAt} to ${newestCheckedAt}`
      : "Unknown";

  const parseNum = (raw: string): number => {
    if (raw.trim() === "") return Number.NaN;
    const n = Number(raw);
    return Number.isFinite(n) ? n : Number.NaN;
  };

  const assumptionErrors = Object.entries(errors).filter(([k]) =>
    k.startsWith("assumptions.")
  );

  return (
    <section
      id="assumptions-section"
      aria-labelledby="assumptions-heading"
      className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 border-b border-white/[0.06] pb-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="assumptions-heading"
            className="text-base font-semibold text-zinc-50"
          >
            Optimization Assumptions &amp; Pricing Provenance
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Catalog verified: <span className="font-medium text-zinc-200">{checkedAtDisplay}</span> ·
            Run date: <span className="font-mono text-zinc-300">{runDate}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onResetDefaults}
          className="min-h-[36px] shrink-0 self-start rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.07] sm:self-center"
        >
          Reset estimates
        </button>
      </div>

      {pricingMayHaveChanged ? (
        <div
          role="status"
          className="mt-4 rounded-lg border border-amber-500/40 bg-amber-950/30 p-3.5 text-xs text-amber-100"
        >
          <p className="font-semibold">
            Pricing may have changed since last verification.
          </p>
          <p className="mt-1 text-amber-200/90">
            Expired pricing fields on {runDate} are treated as unknown until re-verified:
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-amber-200">
            {expiredPricingModels.map((item) => (
              <li key={item.modelId}>
                <code>{item.modelId}</code> (expired {item.validUntil} on{" "}
                {item.expiredFields.join(", ")})
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {assumptionErrors.length > 0 ? (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
        >
          {assumptionErrors.map(([k, msg]) => (
            <p key={k}>{msg}</p>
          ))}
        </div>
      ) : null}

      <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
        {/* Editable Estimate 1 */}
        <div className="flex flex-col rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3.5">
          <div className="flex min-h-[36px] items-start justify-between gap-2">
            <label
              htmlFor="assumption-routingEasySharePct"
              className="text-xs font-medium text-zinc-200"
            >
              Routable Easy-Request Share (%)
            </label>
            <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
              estimate
            </span>
          </div>
          <input
            id="assumption-routingEasySharePct"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={
              Number.isNaN(assumptions.routingEasySharePct)
                ? ""
                : assumptions.routingEasySharePct
            }
            aria-invalid={Boolean(errors["assumptions.routingEasySharePct"])}
            aria-describedby={
              errors["assumptions.routingEasySharePct"]
                ? "assumption-routingEasySharePct-error"
                : "assumption-routingEasySharePct-help"
            }
            onChange={(e) =>
              onChangeAssumption("routingEasySharePct", parseNum(e.target.value))
            }
            className="mt-2 min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm tabular-nums text-zinc-100"
          />
          {errors["assumptions.routingEasySharePct"] ? (
            <p
              id="assumption-routingEasySharePct-error"
              className="mt-1 text-xs text-rose-300"
            >
              {errors["assumptions.routingEasySharePct"]}
            </p>
          ) : null}
          <p
            id="assumption-routingEasySharePct-help"
            className="mt-2 text-[11px] leading-relaxed text-zinc-500"
          >
            {ASSUMPTIONS.routingEasySharePct.rationale}
          </p>
        </div>

        {/* Editable Estimate 2 */}
        <div className="flex flex-col rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3.5">
          <div className="flex min-h-[36px] items-start justify-between gap-2">
            <label
              htmlFor="assumption-cacheReadHitPct"
              className="text-xs font-medium text-zinc-200"
            >
              Cache Read Hit Rate (%)
            </label>
            <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
              estimate
            </span>
          </div>
          <input
            id="assumption-cacheReadHitPct"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={
              Number.isNaN(assumptions.cacheReadHitPct)
                ? ""
                : assumptions.cacheReadHitPct
            }
            aria-invalid={Boolean(errors["assumptions.cacheReadHitPct"])}
            aria-describedby={
              errors["assumptions.cacheReadHitPct"]
                ? "assumption-cacheReadHitPct-error"
                : "assumption-cacheReadHitPct-help"
            }
            onChange={(e) =>
              onChangeAssumption("cacheReadHitPct", parseNum(e.target.value))
            }
            className="mt-2 min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm tabular-nums text-zinc-100"
          />
          {errors["assumptions.cacheReadHitPct"] ? (
            <p
              id="assumption-cacheReadHitPct-error"
              className="mt-1 text-xs text-rose-300"
            >
              {errors["assumptions.cacheReadHitPct"]}
            </p>
          ) : null}
          <p
            id="assumption-cacheReadHitPct-help"
            className="mt-2 text-[11px] leading-relaxed text-zinc-500"
          >
            {ASSUMPTIONS.cacheReadHitPct.rationale}
          </p>
        </div>

        {/* Editable Estimate 3 */}
        <div className="flex flex-col rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3.5">
          <div className="flex min-h-[36px] items-start justify-between gap-2">
            <label
              htmlFor="assumption-cacheWritePct"
              className="text-xs font-medium text-zinc-200"
            >
              Cache Write Share (%)
            </label>
            <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
              estimate
            </span>
          </div>
          <input
            id="assumption-cacheWritePct"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={
              Number.isNaN(assumptions.cacheWritePct)
                ? ""
                : assumptions.cacheWritePct
            }
            aria-invalid={Boolean(errors["assumptions.cacheWritePct"])}
            aria-describedby={
              errors["assumptions.cacheWritePct"]
                ? "assumption-cacheWritePct-error"
                : "assumption-cacheWritePct-help"
            }
            onChange={(e) =>
              onChangeAssumption("cacheWritePct", parseNum(e.target.value))
            }
            className="mt-2 min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm tabular-nums text-zinc-100"
          />
          {errors["assumptions.cacheWritePct"] ? (
            <p
              id="assumption-cacheWritePct-error"
              className="mt-1 text-xs text-rose-300"
            >
              {errors["assumptions.cacheWritePct"]}
            </p>
          ) : null}
          <p
            id="assumption-cacheWritePct-help"
            className="mt-2 text-[11px] leading-relaxed text-zinc-500"
          >
            {ASSUMPTIONS.cacheWritePct.rationale}
          </p>
        </div>

        {/* Editable Estimate 4 */}
        <div className="flex flex-col rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3.5">
          <div className="flex min-h-[36px] items-start justify-between gap-2">
            <label
              htmlFor="assumption-lowTrafficMinRequests"
              className="text-xs font-medium text-zinc-200"
            >
              Min Cache Requests / Mo
            </label>
            <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
              estimate
            </span>
          </div>
          <input
            id="assumption-lowTrafficMinRequests"
            type="number"
            inputMode="numeric"
            min={0}
            max={1_000_000}
            value={assumptions.lowTrafficMinRequests}
            aria-describedby="assumption-lowTrafficMinRequests-help"
            onChange={(e) =>
              onChangeAssumption(
                "lowTrafficMinRequests",
                parseNum(e.target.value)
              )
            }
            className="mt-2 min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm tabular-nums text-zinc-100"
          />
          <p
            id="assumption-lowTrafficMinRequests-help"
            className="mt-2 text-[11px] leading-relaxed text-zinc-500"
          >
            Minimum monthly requests required before prompt caching is modeled as active.
          </p>
        </div>

        {/* Editable Estimate 5 */}
        <div className="flex flex-col rounded-lg border border-white/[0.06] bg-[#0c0c0f] p-3.5">
          <div className="flex min-h-[36px] items-start justify-between gap-2">
            <label
              htmlFor="assumption-lowTrafficMinPrefixTokens"
              className="text-xs font-medium text-zinc-200"
            >
              Min Cache Prefix Tokens
            </label>
            <span className="shrink-0 rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
              estimate
            </span>
          </div>
          <input
            id="assumption-lowTrafficMinPrefixTokens"
            type="number"
            inputMode="numeric"
            min={0}
            max={100_000}
            value={assumptions.lowTrafficMinPrefixTokens}
            aria-describedby="assumption-lowTrafficMinPrefixTokens-help"
            onChange={(e) =>
              onChangeAssumption(
                "lowTrafficMinPrefixTokens",
                parseNum(e.target.value)
              )
            }
            className="mt-2 min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm tabular-nums text-zinc-100"
          />
          <p
            id="assumption-lowTrafficMinPrefixTokens-help"
            className="mt-2 text-[11px] leading-relaxed text-zinc-500"
          >
            Minimum repeated prefix token length required before caching activates.
          </p>
        </div>

        {/* Read-only Meterline Assumption (Fixed) */}
        <div className="flex flex-col rounded-lg border border-emerald-500/25 bg-emerald-950/15 p-3.5">
          <div className="flex min-h-[36px] items-start justify-between gap-2">
            <label
              htmlFor="assumption-commitmentDiscountPct"
              className="text-xs font-medium text-zinc-200"
            >
              Committed-Capacity Discount (%)
            </label>
            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
              Fixed 20%
              <span className="sr-only"> Meterline assumption (fixed)</span>
            </span>
          </div>
          <input
            id="assumption-commitmentDiscountPct"
            type="number"
            value={ASSUMPTIONS.commitmentDiscountPct.defaultValue}
            readOnly
            aria-readonly="true"
            aria-describedby="assumption-commitmentDiscountPct-help"
            className="mt-2 min-h-[38px] w-full cursor-not-allowed rounded-lg border border-white/[0.08] bg-zinc-900/60 px-3 py-1.5 text-sm tabular-nums text-zinc-400"
          />
          <p
            id="assumption-commitmentDiscountPct-help"
            className="mt-2 text-[11px] leading-relaxed text-zinc-400"
          >
            Fixed committed-capacity rate applied last to eligible post-optimization spend.
          </p>
        </div>
      </div>

      <p className="mt-3.5 rounded-lg border border-white/[0.06] bg-[#0c0c0f] px-3 py-2 text-[11px] text-zinc-400">
        <span className="font-medium text-zinc-300">Methodology note:</span>{" "}
        cache writes are charged on the full repeated prefix, so expansion savings are understated.
      </p>
    </section>
  );
}
