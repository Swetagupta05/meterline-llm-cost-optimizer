"use client";

import React, { useRef } from "react";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import type { ExtractedFieldSources, FieldSource } from "@/lib/intake/schema";
import { MAX_USAGE_CSV_BYTES, SAMPLE_USAGE_CSV } from "@/lib/workloads/csv-import";
import {
  MAX_WORKLOADS,
  QUALITY_REQUIREMENT_OPTIONS,
  TASK_TYPE_OPTIONS,
  type ManualWorkloadFormValues,
  type QualityRequirement,
  type TaskType,
} from "@/lib/workloads/validation";

export type FieldErrorMap = Record<string, string>;

interface WorkloadEditorProps {
  catalog: readonly VerifiedCatalogEntry[];
  workloads: readonly ManualWorkloadFormValues[];
  draftSources?: ReadonlyArray<ExtractedFieldSources | undefined>;
  draftOrigin?: "ai" | "csv";
  errors: FieldErrorMap;
  maxLimitNotice: string | null;
  csvStatus?: { kind: "info" | "error"; text: string } | null;
  isSubmitting: boolean;
  hasRestoredDraft: boolean;
  onAddWorkload: () => void;
  onDuplicateWorkload?: (index: number) => void;
  onRemoveWorkload: (index: number) => void;
  onUpdateWorkload: <K extends keyof ManualWorkloadFormValues>(
    index: number,
    field: K,
    value: ManualWorkloadFormValues[K]
  ) => void;
  onCsvTextImport?: (csvText: string) => void;
  onCsvImportError?: (message: string) => void;
  onClearDraft: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}

function formatModelOptionLabel(model: VerifiedCatalogEntry): string {
  const priceLabel =
    model.inputUsdPer1m !== null && model.outputUsdPer1m !== null
      ? `$${model.inputUsdPer1m} in / $${model.outputUsdPer1m} out per 1M`
      : "Pricing pending";
  const hostNote =
    model.creator !== model.hostProvider ? ` (via ${model.hostProvider})` : "";
  const statusTag =
    model.verificationStatus === "verified" ? "" : " · partial";
  return `${model.creator} · ${model.modelId}${hostNote} — ${priceLabel}${statusTag}`;
}

function formatCompactSource(source: FieldSource): string {
  switch (source) {
    case "explicit":
      return "Explicit";
    case "inferred":
      return "Inferred";
    case "unknown":
      return "Needs input";
  }
}

function formatTokenScale(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000_000) return `${(tokens / 1_000_000_000).toFixed(1)}B`;
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}K`;
  return String(Math.round(tokens));
}

function DraftFieldBadge({
  source,
  origin = "ai",
}: {
  source?: FieldSource;
  origin?: "ai" | "csv";
}) {
  if (!source) return null;
  const toneClass =
    source === "unknown"
      ? "border-rose-500/40 bg-rose-950/50 text-rose-200"
      : source === "inferred"
        ? "border-amber-500/40 bg-amber-950/50 text-amber-200"
        : "border-blue-500/40 bg-blue-950/50 text-blue-200";
  const srPrefix =
    origin === "csv" ? "Imported from CSV, please check" : "AI-drafted, please check";
  const visualTag = origin === "csv" ? "CSV" : "AI";
  return (
    <span
      title={`${srPrefix} (${formatCompactSource(source)})`}
      className={`ml-1.5 inline-flex items-center rounded border px-1.5 py-0.2 text-[10px] font-medium ${toneClass}`}
    >
      <span className="sr-only">{srPrefix} </span>
      {visualTag} · {formatCompactSource(source)}
    </span>
  );
}

function RequiredMark() {
  return (
    <span aria-hidden="true" className="ml-0.5 text-blue-400">
      *
    </span>
  );
}

export function WorkloadEditor({
  catalog,
  workloads,
  draftSources,
  draftOrigin = "ai",
  errors,
  maxLimitNotice,
  csvStatus,
  isSubmitting,
  hasRestoredDraft,
  onAddWorkload,
  onDuplicateWorkload,
  onRemoveWorkload,
  onUpdateWorkload,
  onCsvTextImport,
  onCsvImportError,
  onClearDraft,
  onSubmit,
}: WorkloadEditorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const errorEntries = Object.entries(errors);

  const handleCsvFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onCsvTextImport) return;
    if (file.size > MAX_USAGE_CSV_BYTES) {
      onCsvImportError?.(
        `CSV file exceeds maximum ${Math.round(MAX_USAGE_CSV_BYTES / 1024)} KB size limit.`
      );
      return;
    }
    try {
      const text = await file.text();
      onCsvTextImport(text);
    } catch {
      onCsvImportError?.("Unable to read uploaded CSV file.");
    }
  };

  const handleDownloadSampleCsv = () => {
    try {
      const blob = new Blob([SAMPLE_USAGE_CSV], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "meterline-sample-usage.csv";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      // Ignore in headless environment
    }
  };

  const parseNumericInput = (raw: string): number => {
    if (raw.trim() === "") return Number.NaN;
    const num = Number(raw);
    return Number.isFinite(num) ? num : Number.NaN;
  };

  return (
    <form id="workloads-section" onSubmit={onSubmit} noValidate className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-zinc-50">
            Your LLM Workloads ({workloads.length} / {MAX_WORKLOADS})
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Configure monthly traffic, token averages, and optimization eligibility.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onCsvTextImport ? (
            <>
              <input
                ref={fileInputRef}
                id="usage-csv-upload"
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileChange}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[38px] rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.07]"
              >
                Import Usage CSV
              </button>
              <button
                type="button"
                onClick={handleDownloadSampleCsv}
                className="min-h-[38px] rounded-lg border border-white/[0.08] bg-transparent px-3 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:border-white/[0.15] hover:text-zinc-200"
              >
                Sample CSV
              </button>
            </>
          ) : null}
          {hasRestoredDraft ? (
            <button
              type="button"
              onClick={onClearDraft}
              className="min-h-[38px] rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.07]"
            >
              Clear draft
            </button>
          ) : null}
          <button
            type="button"
            onClick={onAddWorkload}
            className="min-h-[38px] rounded-lg border border-blue-500/40 bg-blue-500/10 px-3.5 py-1.5 text-xs font-medium text-blue-300 transition-colors hover:bg-blue-500/20"
          >
            + Add Workload
          </button>
        </div>
      </div>

      {csvStatus ? (
        <div
          role={csvStatus.kind === "error" ? "alert" : "status"}
          className={
            csvStatus.kind === "error"
              ? "rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200"
              : "rounded-lg border border-blue-500/30 bg-blue-950/30 px-3.5 py-2.5 text-xs text-blue-200"
          }
        >
          {csvStatus.text}
        </div>
      ) : null}

      {maxLimitNotice ? (
        <p
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200"
        >
          {maxLimitNotice}
        </p>
      ) : null}

      {errorEntries.length > 0 ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-xs text-rose-200"
        >
          <p className="font-semibold">
            Fix {errorEntries.length} validation issue
            {errorEntries.length === 1 ? "" : "s"} before calculating:
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            {errorEntries.map(([pathKey, message]) => (
              <li key={pathKey}>{message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-4">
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

          const hasValidScale =
            Number.isFinite(workload.requestsPerMonth) &&
            workload.requestsPerMonth > 0 &&
            Number.isFinite(workload.avgInputTokens) &&
            workload.avgInputTokens > 0 &&
            Number.isFinite(workload.avgOutputTokens) &&
            workload.avgOutputTokens > 0;

          const monthlyInTokens = hasValidScale
            ? workload.requestsPerMonth * workload.avgInputTokens
            : 0;
          const monthlyOutTokens = hasValidScale
            ? workload.requestsPerMonth * workload.avgOutputTokens
            : 0;

          return (
            <section
              key={index}
              aria-labelledby={`workload-heading-${index}`}
              className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
            >
              {/* Card Header */}
              <div className="flex flex-col gap-2.5 border-b border-white/[0.06] pb-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3
                    id={`workload-heading-${index}`}
                    className="text-sm font-semibold text-zinc-100"
                  >
                    Workload {index + 1}
                  </h3>
                  {hasValidScale ? (
                    <span className="rounded bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-400">
                      {formatTokenScale(monthlyInTokens)} in ·{" "}
                      {formatTokenScale(monthlyOutTokens)} out / mo
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {onDuplicateWorkload ? (
                    <button
                      type="button"
                      onClick={() => onDuplicateWorkload(index)}
                      aria-label={`Duplicate Workload ${index + 1}`}
                      className="min-h-[34px] rounded-md border border-white/[0.08] bg-white/[0.02] px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-zinc-100"
                    >
                      Duplicate
                    </button>
                  ) : null}
                  {workloads.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => onRemoveWorkload(index)}
                      aria-label={`Remove Workload ${index + 1}`}
                      className="min-h-[34px] rounded-md border border-white/[0.08] bg-white/[0.02] px-2.5 py-1 text-xs font-medium text-zinc-400 transition-colors hover:border-rose-500/40 hover:text-rose-200"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="mt-4 space-y-4">
                {/* Row 1: Identity & Model */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-12">
                  <div className="min-w-0 lg:col-span-4">
                    <label
                      htmlFor={`w-${index}-taskType`}
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Task Type
                      <RequiredMark />
                      <DraftFieldBadge source={sources?.taskType} origin={draftOrigin} />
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
                      className="mt-1.5 min-h-[40px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-2 text-sm text-zinc-100"
                    >
                      {TASK_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0 lg:col-span-5">
                    <label
                      htmlFor={`w-${index}-offeringId`}
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Current Model Offering
                      <RequiredMark />
                      <DraftFieldBadge source={sources?.offeringId} origin={draftOrigin} />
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
                      className={`mt-1.5 min-h-[40px] w-full rounded-lg border bg-[#09090b] px-3 py-2 text-sm text-zinc-100 ${
                        errOffering ? "border-rose-500/80" : "border-white/[0.1]"
                      }`}
                    >
                      {workload.offeringId === "" ? (
                        <option value="" disabled>
                          Select a verified model...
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

                  <div className="min-w-0 sm:col-span-2 lg:col-span-3">
                    <label
                      htmlFor={`w-${index}-quality`}
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Quality Requirement
                      <RequiredMark />
                      <DraftFieldBadge
                        source={sources?.qualityRequirement}
                        origin={draftOrigin}
                      />
                    </label>
                    <select
                      id={`w-${index}-quality`}
                      value={workload.qualityRequirement}
                      onChange={(e) =>
                        onUpdateWorkload(
                          index,
                          "qualityRequirement",
                          e.target.value as QualityRequirement
                        )
                      }
                      className="mt-1.5 min-h-[40px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-2 text-sm text-zinc-100"
                    >
                      {QUALITY_REQUIREMENT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Row 2: Monthly Volume & Tokens */}
                <div className="grid grid-cols-1 gap-3.5 border-t border-white/[0.05] pt-3.5 sm:grid-cols-3">
                  <div className="min-w-0">
                    <label
                      htmlFor={`w-${index}-requests`}
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Requests / Month{" "}
                      <span className="font-normal text-zinc-500">(calls/mo)</span>
                      <RequiredMark />
                      <DraftFieldBadge
                        source={sources?.requestsPerMonth}
                        origin={draftOrigin}
                      />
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
                      className={`mt-1.5 min-h-[40px] w-full rounded-lg border bg-[#09090b] px-3 py-2 text-sm tabular-nums text-zinc-100 ${
                        errReq ? "border-rose-500/80" : "border-white/[0.1]"
                      }`}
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

                  <div className="min-w-0">
                    <label
                      htmlFor={`w-${index}-avgInputTokens`}
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Avg Input Tokens{" "}
                      <span className="font-normal text-zinc-500">(tok/call)</span>
                      <RequiredMark />
                      <DraftFieldBadge
                        source={sources?.avgInputTokens}
                        origin={draftOrigin}
                      />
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
                      className={`mt-1.5 min-h-[40px] w-full rounded-lg border bg-[#09090b] px-3 py-2 text-sm tabular-nums text-zinc-100 ${
                        errIn ? "border-rose-500/80" : "border-white/[0.1]"
                      }`}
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

                  <div className="min-w-0">
                    <label
                      htmlFor={`w-${index}-avgOutputTokens`}
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Avg Output Tokens{" "}
                      <span className="font-normal text-zinc-500">(tok/call)</span>
                      <RequiredMark />
                      <DraftFieldBadge
                        source={sources?.avgOutputTokens}
                        origin={draftOrigin}
                      />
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
                      className={`mt-1.5 min-h-[40px] w-full rounded-lg border bg-[#09090b] px-3 py-2 text-sm tabular-nums text-zinc-100 ${
                        errOut ? "border-rose-500/80" : "border-white/[0.1]"
                      }`}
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
                </div>

                {/* Row 3: Cache & Batch Sliders */}
                <div className="grid grid-cols-1 gap-4 border-t border-white/[0.05] pt-3.5 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label
                      htmlFor={`w-${index}-repeatedPrefixPct`}
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Repeated Prefix Share{" "}
                      <span className="font-normal text-zinc-500">(% cacheable input)</span>
                      <DraftFieldBadge
                        source={sources?.repeatedPrefixPct}
                        origin={draftOrigin}
                      />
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
                        className="min-w-0 flex-1 accent-blue-500"
                      />
                      <div className="flex shrink-0 items-center gap-1">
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
                          className="min-h-[38px] w-16 rounded-lg border border-white/[0.1] bg-[#09090b] px-2 py-1.5 text-sm tabular-nums text-zinc-100"
                        />
                        <span className="text-xs text-zinc-500">%</span>
                      </div>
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

                  <div className="min-w-0">
                    <label
                      htmlFor={`w-${index}-batchEligiblePct`}
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Batch-Eligible Share{" "}
                      <span className="font-normal text-zinc-500">(% async calls)</span>
                      <DraftFieldBadge
                        source={sources?.batchEligiblePct}
                        origin={draftOrigin}
                      />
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
                        className="min-w-0 flex-1 accent-blue-500"
                      />
                      <div className="flex shrink-0 items-center gap-1">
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
                          className="min-h-[38px] w-16 rounded-lg border border-white/[0.1] bg-[#09090b] px-2 py-1.5 text-sm tabular-nums text-zinc-100"
                        />
                        <span className="text-xs text-zinc-500">%</span>
                      </div>
                    </div>
                    {errBatchPct || batchBelowExisting ? (
                      <div
                        id={`w-${index}-batchEligiblePct-error`}
                        className="mt-1.5 space-y-1.5 text-xs text-rose-300"
                      >
                        <p>
                          {errBatchPct ??
                            `Batch-eligible share (${workload.batchEligiblePct}%) cannot be lower than existing batch usage (${workload.existingBatchPct}%).`}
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
                            className="min-h-[34px] rounded border border-amber-400/50 bg-amber-950/40 px-2.5 py-1 text-xs font-medium text-amber-100 hover:bg-amber-900/50"
                          >
                            Raise batch-eligible share to {workload.existingBatchPct}%
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Collapsed Capabilities & Existing Baseline Discounts */}
              <details className="group mt-4 rounded-lg border border-white/[0.06] bg-[#0c0c0f] px-3.5 py-2.5">
                <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-zinc-300 hover:text-zinc-100">
                  <span>Required capabilities &amp; existing discounts</span>
                  <span className="text-[11px] text-zinc-500">
                    {workload.requiresToolCalling ||
                    workload.requiresStrictJson ||
                    workload.existingCacheHitPct > 0 ||
                    workload.existingBatchPct > 0
                      ? "Active constraints"
                      : "Optional"}
                  </span>
                </summary>
                <div className="mt-3 grid grid-cols-1 gap-3.5 border-t border-white/[0.06] pt-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="flex min-h-[38px] items-center gap-2 text-xs text-zinc-200">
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
                      className="h-4 w-4 accent-blue-500"
                    />
                    <span>
                      Requires tool calling
                      <DraftFieldBadge
                        source={sources?.requiresToolCalling}
                        origin={draftOrigin}
                      />
                    </span>
                  </label>

                  <label className="flex min-h-[38px] items-center gap-2 text-xs text-zinc-200">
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
                      className="h-4 w-4 accent-blue-500"
                    />
                    <span>
                      Requires strict JSON output
                      <DraftFieldBadge
                        source={sources?.requiresStrictJson}
                        origin={draftOrigin}
                      />
                    </span>
                  </label>

                  <div>
                    <label
                      htmlFor={`w-${index}-existingCacheHitPct`}
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Existing Cache Hit %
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
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm tabular-nums text-zinc-100"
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
                      className="block text-xs font-medium text-zinc-300"
                    >
                      Existing Batch Usage %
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
                      className="mt-1 min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm tabular-nums text-zinc-100"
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

      {/* Submit Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-zinc-400">
          Computes deterministic savings locally from verified provider pricing.
        </p>
        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-[42px] shrink-0 rounded-lg bg-emerald-500 px-5 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? "Calculating..." : "Calculate Savings"}
        </button>
      </div>
    </form>
  );
}
