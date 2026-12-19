"use client";

import React from "react";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import type { ExtractedFieldSources, FieldSource } from "@/lib/intake/schema";
import {
  MAX_WORKLOADS,
  QUALITY_REQUIREMENT_OPTIONS,
  TASK_TYPE_OPTIONS,
  type ManualWorkloadFormValues,
  type QualityRequirementSchema,
  type TaskType,
} from "@/lib/workloads/validation";

export type FieldErrorMap = Record<string, string>;

interface WorkloadEditorProps {
  catalog: readonly VerifiedCatalogEntry[];
  workloads: readonly ManualWorkloadFormValues[];
  draftSources?: ReadonlyArray<ExtractedFieldSources | undefined>;
  errors: FieldErrorMap;
  maxLimitNotice: string | null;
  isSubmitting: boolean;
  hasRestoredDraft: boolean;
  onAddWorkload: () => void;
  onRemoveWorkload: (index: number) => void;
  onUpdateWorkload: <K extends keyof ManualWorkloadFormValues>(
    index: number,
    field: K,
    value: ManualWorkloadFormValues[K]
  ) => void;
  onClearDraft: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}

function formatModelOptionLabel(model: VerifiedCatalogEntry): string {
  const priceLabel =
    model.inputUsdPer1m !== null && model.outputUsdPer1m !== null
      ? `$${model.inputUsdPer1m}/$${model.outputUsdPer1m} per 1M`
      : "pricing unknown";
  const hostNote =
    model.creator !== model.hostProvider ? ` hosted on ${model.hostProvider}` : "";
  const statusTag =
    model.verificationStatus === "verified" ? "verified" : "unverified fields";
  return `${model.creator} / ${model.modelId}${hostNote} — ${priceLabel} (${statusTag})`;
}

function formatFieldSourceLabel(source: FieldSource): string {
  switch (source) {
    case "explicit":
      return "Explicit";
    case "inferred":
      return "Inferred";
    case "unknown":
      return "Unknown — fill manually";
  }
}

function DraftFieldBadge({ source }: { source?: FieldSource }) {
  if (!source) return null;
  const toneClass =
    source === "unknown"
      ? "border-rose-500/60 bg-rose-950/60 text-rose-200"
      : source === "inferred"
        ? "border-amber-500/60 bg-amber-950/60 text-amber-200"
        : "border-sky-500/60 bg-sky-950/60 text-sky-200";
  return (
    <span
      className={`ml-2 inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${toneClass}`}
    >
      AI-drafted, please check ({formatFieldSourceLabel(source)})
    </span>
  );
}

export function WorkloadEditor({
  catalog,
  workloads,
  draftSources,
  errors,
  maxLimitNotice,
  isSubmitting,
  hasRestoredDraft,
  onAddWorkload,
  onRemoveWorkload,
  onUpdateWorkload,
  onClearDraft,
  onSubmit,
}: WorkloadEditorProps) {
  const errorEntries = Object.entries(errors);

  const parseNumericInput = (raw: string): number => {
    if (raw.trim() === "") return Number.NaN;
    const num = Number(raw);
    return Number.isFinite(num) ? num : Number.NaN;
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">
            Your LLM Workloads ({workloads.length} / {MAX_WORKLOADS})
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Enter up to {MAX_WORKLOADS} production workloads using verified catalog
            models. Zero-request and zero-token lines are blocked so every estimate
            starts from real traffic.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasRestoredDraft ? (
            <button
              type="button"
              onClick={onClearDraft}
              className="min-h-[44px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800"
            >
              Clear draft
            </button>
          ) : null}
          <button
            type="button"
            onClick={onAddWorkload}
            className="min-h-[44px] rounded-lg border border-emerald-500/60 bg-emerald-950/50 px-4 py-2 text-sm font-medium text-emerald-200 hover:bg-emerald-900/60"
          >
            + Add Workload
          </button>
        </div>
      </div>

      {maxLimitNotice ? (
        <p
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-950/40 px-4 py-2.5 text-sm text-amber-200"
        >
          {maxLimitNotice}
        </p>
      ) : null}

      {errorEntries.length > 0 ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/60 bg-rose-950/40 p-4 text-sm text-rose-100"
        >
          <p className="font-semibold">
            Please fix {errorEntries.length} validation issue
            {errorEntries.length === 1 ? "" : "s"} before calculating:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {errorEntries.map(([pathKey, message]) => (
              <li key={pathKey}>{message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-5">
        {workloads.map((workload, index) => {
          const sources = draftSources?.[index];
          const prefix = `workloads.${index}`;
          const errOffering = errors[`${prefix}.offeringId`];
          const errReq = errors[`${prefix}.requestsPerMonth`];
          const errIn = errors[`${prefix}.avgInputTokens`];
          const errOut = errors[`${prefix}.avgOutputTokens`];
          const errPrefixPct = errors[`${prefix}.repeatedPrefixPct`];
          const errBatchPct = errors[`${prefix}.batchEligiblePct`];
          const errExistCache = errors[`${prefix}.existingCacheHitPct`];
          const errExistBatch = errors[`${prefix}.existingBatchPct`];
          const batchBelowExisting =
            Number.isFinite(workload.batchEligiblePct) &&
            Number.isFinite(workload.existingBatchPct) &&
            workload.batchEligiblePct < workload.existingBatchPct;

          return (
            <section
              key={index}
              aria-labelledby={`workload-heading-${index}`}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <h3
                  id={`workload-heading-${index}`}
                  className="text-base font-semibold text-white"
                >
                  Workload {index + 1}
                </h3>
                {workloads.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => onRemoveWorkload(index)}
                    aria-label={`Remove Workload ${index + 1}`}
                    className="min-h-[44px] rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:border-rose-500/60 hover:text-rose-200"
                  >
                    Remove
                  </button>
                ) : null}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label
                    htmlFor={`w-${index}-taskType`}
                    className="block text-sm font-medium text-slate-200"
                  >
                    Task Type
                    <DraftFieldBadge source={sources?.taskType} />
                  </label>
                  <select
                    id={`w-${index}-taskType`}
                    value={workload.taskType}
                    onChange={(e) =>
                      onUpdateWorkload(
                        index,
                        "taskType",
                        e.target.value as TaskType
                      )
                    }
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    {TASK_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor={`w-${index}-offeringId`}
                    className="block text-sm font-medium text-slate-200"
                  >
                    Current Model Offering
                    <DraftFieldBadge source={sources?.offeringId} />
                  </label>
                  <select
                    id={`w-${index}-offeringId`}
                    value={workload.offeringId}
                    aria-invalid={Boolean(errOffering)}
                    aria-describedby={
                      errOffering ? `w-${index}-offeringId-error` : undefined
                    }
                    onChange={(e) =>
                      onUpdateWorkload(index, "offeringId", e.target.value)
                    }
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    {workload.offeringId === "" ? (
                      <option value="" disabled>
                        Unknown model — pick manually from verified catalog...
                      </option>
                    ) : null}
                    {catalog.map((m) => (
                      <option key={m.id} value={m.id}>
                        {formatModelOptionLabel(m)}
                      </option>
                    ))}
                  </select>
                  {errOffering ? (
                    <p
                      id={`w-${index}-offeringId-error`}
                      className="mt-1 text-xs text-rose-300"
                    >
                      {errOffering}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor={`w-${index}-quality`}
                    className="block text-sm font-medium text-slate-200"
                  >
                    Quality Requirement
                    <DraftFieldBadge source={sources?.qualityRequirement} />
                  </label>
                  <select
                    id={`w-${index}-quality`}
                    value={workload.qualityRequirement}
                    onChange={(e) =>
                      onUpdateWorkload(
                        index,
                        "qualityRequirement",
                        e.target.value as typeof QualityRequirementSchema._type
                      )
                    }
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    {QUALITY_REQUIREMENT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`w-${index}-requests`}
                    className="block text-sm font-medium text-slate-200"
                  >
                    Requests / Month{" "}
                    <span className="font-normal text-slate-400">
                      (calls/month)
                    </span>
                    <DraftFieldBadge source={sources?.requestsPerMonth} />
                  </label>
                  <input
                    id={`w-${index}-requests`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100_000_000}
                    value={
                      Number.isNaN(workload.requestsPerMonth)
                        ? ""
                        : workload.requestsPerMonth
                    }
                    aria-invalid={Boolean(errReq)}
                    aria-describedby={
                      errReq ? `w-${index}-requests-error` : undefined
                    }
                    onChange={(e) =>
                      onUpdateWorkload(
                        index,
                        "requestsPerMonth",
                        parseNumericInput(e.target.value)
                      )
                    }
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                  {errReq ? (
                    <p
                      id={`w-${index}-requests-error`}
                      className="mt-1 text-xs text-rose-300"
                    >
                      {errReq}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor={`w-${index}-avgInputTokens`}
                    className="block text-sm font-medium text-slate-200"
                  >
                    Avg Input Tokens{" "}
                    <span className="font-normal text-slate-400">
                      (tokens/call)
                    </span>
                    <DraftFieldBadge source={sources?.avgInputTokens} />
                  </label>
                  <input
                    id={`w-${index}-avgInputTokens`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={2_000_000}
                    value={
                      Number.isNaN(workload.avgInputTokens)
                        ? ""
                        : workload.avgInputTokens
                    }
                    aria-invalid={Boolean(errIn)}
                    aria-describedby={
                      errIn ? `w-${index}-avgInputTokens-error` : undefined
                    }
                    onChange={(e) =>
                      onUpdateWorkload(
                        index,
                        "avgInputTokens",
                        parseNumericInput(e.target.value)
                      )
                    }
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                  {errIn ? (
                    <p
                      id={`w-${index}-avgInputTokens-error`}
                      className="mt-1 text-xs text-rose-300"
                    >
                      {errIn}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor={`w-${index}-avgOutputTokens`}
                    className="block text-sm font-medium text-slate-200"
                  >
                    Avg Output Tokens{" "}
                    <span className="font-normal text-slate-400">
                      (tokens/call)
                    </span>
                    <DraftFieldBadge source={sources?.avgOutputTokens} />
                  </label>
                  <input
                    id={`w-${index}-avgOutputTokens`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={200_000}
                    value={
                      Number.isNaN(workload.avgOutputTokens)
                        ? ""
                        : workload.avgOutputTokens
                    }
                    aria-invalid={Boolean(errOut)}
                    aria-describedby={
                      errOut ? `w-${index}-avgOutputTokens-error` : undefined
                    }
                    onChange={(e) =>
                      onUpdateWorkload(
                        index,
                        "avgOutputTokens",
                        parseNumericInput(e.target.value)
                      )
                    }
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                  {errOut ? (
                    <p
                      id={`w-${index}-avgOutputTokens-error`}
                      className="mt-1 text-xs text-rose-300"
                    >
                      {errOut}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor={`w-${index}-repeatedPrefixPct`}
                    className="block text-sm font-medium text-slate-200"
                  >
                    Repeated Prefix Share{" "}
                    <span className="font-normal text-slate-400">(%)</span>
                    <DraftFieldBadge source={sources?.repeatedPrefixPct} />
                  </label>
                  <div className="mt-1.5 flex items-center gap-3">
                    <input
                      aria-label={`Workload ${index + 1} Repeated Prefix slider`}
                      type="range"
                      min={0}
                      max={100}
                      value={
                        Number.isNaN(workload.repeatedPrefixPct)
                          ? 0
                          : workload.repeatedPrefixPct
                      }
                      onChange={(e) =>
                        onUpdateWorkload(
                          index,
                          "repeatedPrefixPct",
                          Number(e.target.value)
                        )
                      }
                      className="w-full accent-emerald-400"
                    />
                    <input
                      id={`w-${index}-repeatedPrefixPct`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100}
                      value={
                        Number.isNaN(workload.repeatedPrefixPct)
                          ? ""
                          : workload.repeatedPrefixPct
                      }
                      aria-invalid={Boolean(errPrefixPct)}
                      aria-describedby={
                        errPrefixPct
                          ? `w-${index}-repeatedPrefixPct-error`
                          : undefined
                      }
                      onChange={(e) =>
                        onUpdateWorkload(
                          index,
                          "repeatedPrefixPct",
                          parseNumericInput(e.target.value)
                        )
                      }
                      className="min-h-[44px] w-20 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
                    />
                  </div>
                  {errPrefixPct ? (
                    <p
                      id={`w-${index}-repeatedPrefixPct-error`}
                      className="mt-1 text-xs text-rose-300"
                    >
                      {errPrefixPct}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label
                    htmlFor={`w-${index}-batchEligiblePct`}
                    className="block text-sm font-medium text-slate-200"
                  >
                    Batch-Eligible Share{" "}
                    <span className="font-normal text-slate-400">(%)</span>
                    <DraftFieldBadge source={sources?.batchEligiblePct} />
                  </label>
                  <div className="mt-1.5 flex items-center gap-3">
                    <input
                      aria-label={`Workload ${index + 1} Batch Eligible slider`}
                      type="range"
                      min={0}
                      max={100}
                      value={
                        Number.isNaN(workload.batchEligiblePct)
                          ? 0
                          : workload.batchEligiblePct
                      }
                      onChange={(e) =>
                        onUpdateWorkload(
                          index,
                          "batchEligiblePct",
                          Number(e.target.value)
                        )
                      }
                      className="w-full accent-emerald-400"
                    />
                    <input
                      id={`w-${index}-batchEligiblePct`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100}
                      value={
                        Number.isNaN(workload.batchEligiblePct)
                          ? ""
                          : workload.batchEligiblePct
                      }
                      aria-invalid={Boolean(errBatchPct || batchBelowExisting)}
                      aria-describedby={
                        errBatchPct || batchBelowExisting
                          ? `w-${index}-batchEligiblePct-error`
                          : undefined
                      }
                      onChange={(e) =>
                        onUpdateWorkload(
                          index,
                          "batchEligiblePct",
                          parseNumericInput(e.target.value)
                        )
                      }
                      className="min-h-[44px] w-20 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
                    />
                  </div>
                  {errBatchPct || batchBelowExisting ? (
                    <div
                      id={`w-${index}-batchEligiblePct-error`}
                      className="mt-1.5 space-y-1.5 text-xs text-rose-300"
                    >
                      <p>
                        {errBatchPct ??
                          `Batch-eligible share (${workload.batchEligiblePct}%) cannot be lower than existing batch usage (${workload.existingBatchPct}%). Fix either field or raise batch-eligible share to match.`}
                      </p>
                      {batchBelowExisting ? (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWorkload(
                              index,
                              "batchEligiblePct",
                              workload.existingBatchPct
                            )
                          }
                          className="min-h-[36px] rounded border border-amber-400/60 bg-amber-950/50 px-2.5 py-1 text-xs font-medium text-amber-100 hover:bg-amber-900/60"
                        >
                          Raise batch-eligible share to {workload.existingBatchPct}%
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>

              <details className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <summary className="cursor-pointer text-sm font-medium text-slate-200">
                  Required capabilities &amp; existing discounts (optional)
                </summary>
                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="flex min-h-[44px] items-center gap-2 text-sm text-slate-200">
                    <input
                      type="checkbox"
                      checked={workload.requiresToolCalling}
                      onChange={(e) =>
                        onUpdateWorkload(
                          index,
                          "requiresToolCalling",
                          e.target.checked
                        )
                      }
                      className="h-4 w-4 accent-emerald-400"
                    />
                    <span>
                      Requires tool calling
                      <DraftFieldBadge source={sources?.requiresToolCalling} />
                    </span>
                  </label>

                  <label className="flex min-h-[44px] items-center gap-2 text-sm text-slate-200">
                    <input
                      type="checkbox"
                      checked={workload.requiresStrictJson}
                      onChange={(e) =>
                        onUpdateWorkload(
                          index,
                          "requiresStrictJson",
                          e.target.checked
                        )
                      }
                      className="h-4 w-4 accent-emerald-400"
                    />
                    <span>
                      Requires strict JSON output
                      <DraftFieldBadge source={sources?.requiresStrictJson} />
                    </span>
                  </label>

                  <div>
                    <label
                      htmlFor={`w-${index}-existingCacheHitPct`}
                      className="block text-sm font-medium text-slate-200"
                    >
                      Existing Cache Hit %{" "}
                      <span className="font-normal text-slate-400">(%)</span>
                    </label>
                    <input
                      id={`w-${index}-existingCacheHitPct`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100}
                      value={
                        Number.isNaN(workload.existingCacheHitPct)
                          ? ""
                          : workload.existingCacheHitPct
                      }
                      aria-invalid={Boolean(errExistCache)}
                      aria-describedby={
                        errExistCache
                          ? `w-${index}-existingCacheHitPct-error`
                          : undefined
                      }
                      onChange={(e) =>
                        onUpdateWorkload(
                          index,
                          "existingCacheHitPct",
                          parseNumericInput(e.target.value)
                        )
                      }
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                    />
                    {errExistCache ? (
                      <p
                        id={`w-${index}-existingCacheHitPct-error`}
                        className="mt-1 text-xs text-rose-300"
                      >
                        {errExistCache}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor={`w-${index}-existingBatchPct`}
                      className="block text-sm font-medium text-slate-200"
                    >
                      Existing Batch Usage %{" "}
                      <span className="font-normal text-slate-400">(%)</span>
                    </label>
                    <input
                      id={`w-${index}-existingBatchPct`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100}
                      value={
                        Number.isNaN(workload.existingBatchPct)
                          ? ""
                          : workload.existingBatchPct
                      }
                      aria-invalid={Boolean(errExistBatch)}
                      aria-describedby={
                        errExistBatch
                          ? `w-${index}-existingBatchPct-error`
                          : undefined
                      }
                      onChange={(e) =>
                        onUpdateWorkload(
                          index,
                          "existingBatchPct",
                          parseNumericInput(e.target.value)
                        )
                      }
                      className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                    />
                    {errExistBatch ? (
                      <p
                        id={`w-${index}-existingBatchPct-error`}
                        className="mt-1 text-xs text-rose-300"
                      >
                        {errExistBatch}
                      </p>
                    ) : null}
                  </div>
                </div>
              </details>
            </section>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-300">
          Privacy notice: report payloads store generic labels (
          <code>Workload 1 — Task Type</code>), model IDs, volumes, and savings
          only—never free-text labels, company names, or emails.
        </p>
        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-[44px] shrink-0 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? "Calculating..." : "Calculate Savings"}
        </button>
      </div>
    </form>
  );
}
