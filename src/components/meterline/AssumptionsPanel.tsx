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
      aria-labelledby="assumptions-heading"
      className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="assumptions-heading"
            className="text-lg font-semibold text-white"
          >
            Engine Assumptions &amp; Pricing Provenance
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Pricing last verified: <strong>{checkedAtDisplay}</strong> (run
            date: <code>{runDate}</code>). Adjusting estimates recomputes results
            live.
          </p>
        </div>
        <button
          type="button"
          onClick={onResetDefaults}
          className="min-h-[44px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200 hover:border-slate-500"
        >
          Reset estimates
        </button>
      </div>

      {pricingMayHaveChanged ? (
        <div
          role="status"
          className="mt-4 rounded-lg border border-amber-500/60 bg-amber-950/40 p-4 text-sm text-amber-100"
        >
          <p className="font-semibold">
            Pricing may have changed since last verification.
          </p>
          <p className="mt-1 text-xs text-amber-200">
            One or more catalog entries passed their <code>validUntil</code>{" "}
            date on {runDate}. Expired fields are treated as unknown in the
            engine until re-verified:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-200">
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
          className="mt-4 rounded-lg border border-rose-500/60 bg-rose-950/40 p-3 text-xs text-rose-100"
        >
          {assumptionErrors.map(([k, msg]) => (
            <p key={k}>{msg}</p>
          ))}
        </div>
      ) : null}

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Editable Estimate 1: Routing Easy Share */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="assumption-routingEasySharePct"
              className="text-sm font-medium text-white"
            >
              Routable Easy-Request Share (%)
            </label>
            <span className="rounded bg-sky-500/20 px-2 py-0.5 text-xs font-medium text-sky-200">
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
                ? "assumption-routingEasySharePct-error assumption-routingEasySharePct-help"
                : "assumption-routingEasySharePct-help"
            }
            onChange={(e) =>
              onChangeAssumption("routingEasySharePct", parseNum(e.target.value))
            }
            className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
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
            className="mt-2 text-xs text-slate-400"
          >
            {ASSUMPTIONS.routingEasySharePct.rationale}
          </p>
        </div>

        {/* Editable Estimate 2: Cache Read Hit Rate */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="assumption-cacheReadHitPct"
              className="text-sm font-medium text-white"
            >
              Cache Read Hit Rate (%)
            </label>
            <span className="rounded bg-sky-500/20 px-2 py-0.5 text-xs font-medium text-sky-200">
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
                ? "assumption-cacheReadHitPct-error assumption-cacheReadHitPct-help"
                : "assumption-cacheReadHitPct-help"
            }
            onChange={(e) =>
              onChangeAssumption("cacheReadHitPct", parseNum(e.target.value))
            }
            className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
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
            className="mt-2 text-xs text-slate-400"
          >
            {ASSUMPTIONS.cacheReadHitPct.rationale}
          </p>
        </div>

        {/* Editable Estimate 3: Cache Write Share */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="assumption-cacheWritePct"
              className="text-sm font-medium text-white"
            >
              Cache Write Share (%)
            </label>
            <span className="rounded bg-sky-500/20 px-2 py-0.5 text-xs font-medium text-sky-200">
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
                ? "assumption-cacheWritePct-error assumption-cacheWritePct-help"
                : "assumption-cacheWritePct-help"
            }
            onChange={(e) =>
              onChangeAssumption("cacheWritePct", parseNum(e.target.value))
            }
            className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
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
            className="mt-2 text-xs text-slate-400"
          >
            {ASSUMPTIONS.cacheWritePct.rationale}
          </p>
        </div>

        {/* Editable Estimate 4: Low-traffic minimum requests */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="assumption-lowTrafficMinRequests"
              className="text-sm font-medium text-white"
            >
              Min Cache Requests / Mo
            </label>
            <span className="rounded bg-sky-500/20 px-2 py-0.5 text-xs font-medium text-sky-200">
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
            className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
          />
          <p
            id="assumption-lowTrafficMinRequests-help"
            className="mt-2 text-xs text-slate-400"
          >
            Below this monthly call count, prompt caching savings are treated as
            $0 to avoid overstating cold-cache ROI.
          </p>
        </div>

        {/* Editable Estimate 5: Low-traffic minimum prefix tokens */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="assumption-lowTrafficMinPrefixTokens"
              className="text-sm font-medium text-white"
            >
              Min Cache Prefix Tokens
            </label>
            <span className="rounded bg-sky-500/20 px-2 py-0.5 text-xs font-medium text-sky-200">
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
            className="mt-2 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
          />
          <p
            id="assumption-lowTrafficMinPrefixTokens-help"
            className="mt-2 text-xs text-slate-400"
          >
            Minimum repeated prefix size required before prompt caching is
            modeled as active.
          </p>
        </div>

        {/* Read-only Meterline Assumption (Fixed) */}
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="assumption-commitmentDiscountPct"
              className="text-sm font-medium text-white"
            >
              Committed-Capacity Discount (%)
            </label>
            <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-xs font-medium text-emerald-200">
              Meterline assumption (fixed)
            </span>
          </div>
          <input
            id="assumption-commitmentDiscountPct"
            type="number"
            value={ASSUMPTIONS.commitmentDiscountPct.defaultValue}
            readOnly
            aria-readonly="true"
            aria-describedby="assumption-commitmentDiscountPct-help"
            className="mt-2 min-h-[44px] w-full cursor-not-allowed rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-2 text-sm text-slate-300"
          />
          <p
            id="assumption-commitmentDiscountPct-help"
            className="mt-2 text-xs text-slate-300"
          >
            {ASSUMPTIONS.commitmentDiscountPct.rationale}
          </p>
        </div>
      </div>

      <p className="mt-4 rounded-lg border border-slate-800 bg-slate-950/50 px-3.5 py-2.5 text-xs text-slate-300">
        <strong>Modeling limitation:</strong> cache writes are charged on the full repeated prefix, so expansion savings are understated.
      </p>
    </section>
  );
}
