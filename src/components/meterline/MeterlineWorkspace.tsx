"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { computeReport } from "@/lib/engine";
import type { EngineReport } from "@/lib/engine/types";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import {
  toEditableDraftsFromIntake,
  type ExtractedFieldSources,
  type ExtractedWorkload,
} from "@/lib/intake/schema";
import {
  CsvImportError,
  parseUsageCsvToWorkloads,
} from "@/lib/workloads/csv-import";
import {
  buildEngineAssumptions,
  buildSampleStack,
  createCalculateReportSchema,
  createEmptyWorkload,
  DEFAULT_EDITABLE_ASSUMPTIONS,
  DRAFT_STORAGE_KEY,
  EditableAssumptionsSchema,
  MAX_WORKLOADS,
  toEngineWorkloads,
  type EditableAssumptions,
  type ManualWorkloadFormValues,
} from "@/lib/workloads/validation";
import { AssumptionsPanel } from "./AssumptionsPanel";
import { IntakeExtractor } from "./IntakeExtractor";
import { LandingHero } from "./LandingHero";
import { LeadCaptureForm } from "./LeadCaptureForm";
import { ResultsDashboard } from "./ResultsDashboard";
import { type FieldErrorMap, WorkloadEditor } from "./WorkloadEditor";

interface MeterlineWorkspaceProps {
  catalog: readonly VerifiedCatalogEntry[];
  initialRunDate: string;
}

const INPUT_ID_MAP = {
  offeringId: (i: number) => `w-${i}-offeringId`,
  requestsPerMonth: (i: number) => `w-${i}-requests`,
  avgInputTokens: (i: number) => `w-${i}-avgInputTokens`,
  avgOutputTokens: (i: number) => `w-${i}-avgOutputTokens`,
  repeatedPrefixPct: (i: number) => `w-${i}-repeatedPrefixPct`,
  batchEligiblePct: (i: number) => `w-${i}-batchEligiblePct`,
  existingCacheHitPct: (i: number) => `w-${i}-existingCacheHitPct`,
  existingBatchPct: (i: number) => `w-${i}-existingBatchPct`,
};

export function MeterlineWorkspace({
  catalog,
  initialRunDate,
}: MeterlineWorkspaceProps) {
  const defaultOfferingId = catalog[0]?.id ?? "";
  const allowedIds = useMemo(
    () => new Set(catalog.map((m) => m.id)),
    [catalog]
  );
  const requestSchema = useMemo(
    () => createCalculateReportSchema(allowedIds),
    [allowedIds]
  );

  const [workloads, setWorkloads] = useState<ManualWorkloadFormValues[]>(() => [
    createEmptyWorkload(defaultOfferingId),
  ]);
  const [draftSourcesList, setDraftSourcesList] = useState<
    Array<ExtractedFieldSources | undefined>
  >([]);
  const [draftOrigin, setDraftOrigin] = useState<"ai" | "csv">("ai");
  const [csvStatus, setCsvStatus] = useState<{
    kind: "info" | "error";
    text: string;
  } | null>(null);
  const [assumptions, setAssumptions] = useState<EditableAssumptions>(
    DEFAULT_EDITABLE_ASSUMPTIONS
  );
  const [confirmedWorkloads, setConfirmedWorkloads] = useState<
    ManualWorkloadFormValues[] | null
  >(null);
  const [report, setReport] = useState<EngineReport | null>(null);
  const [runDate] = useState<string>(initialRunDate);
  const [errors, setErrors] = useState<FieldErrorMap>({});
  const [maxLimitNotice, setMaxLimitNotice] = useState<string | null>(null);
  const [hasRestoredDraft, setHasRestoredDraft] = useState<boolean>(false);
  const [hasStartedStepTwo, setHasStartedStepTwo] = useState<boolean>(false);
  const [isSavingSnapshot, setIsSavingSnapshot] = useState<boolean>(false);
  const [publicAckChecked, setPublicAckChecked] = useState<boolean>(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<{
    reportId: string;
    reportUrl: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const shareSectionRef = useRef<HTMLElement | null>(null);
  const didInitPersistRef = useRef<boolean>(false);

  const catalogDateBounds = useMemo(() => {
    const dates = catalog.map((m) => m.checkedAt).sort();
    return {
      oldest: dates[0] ?? null,
      newest: dates.length > 0 ? dates[dates.length - 1]! : null,
      expired: catalog
        .filter((m) => m.validUntil !== null && runDate > m.validUntil)
        .map((m) => ({
          modelId: m.id,
          validUntil: m.validUntil!,
          expiredFields: m.validUntilAppliesTo,
          sourceUrl: m.sourceUrl,
        })),
    };
  }, [catalog, runDate]);

  // Restore structured draft from localStorage cleanly on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = requestSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          setWorkloads(parsed.data.workloads);
          setAssumptions(parsed.data.assumptions);
          setHasRestoredDraft(true);
          setHasStartedStepTwo(true);
        }
      }
    } catch {
      // Ignore corrupt localStorage drafts safely
    }
  }, [requestSchema]);

  // Persist structured draft fields only after initial mount pass (prevents clobbering restored state)
  useEffect(() => {
    if (!didInitPersistRef.current) {
      didInitPersistRef.current = true;
      return;
    }
    try {
      const payload = { workloads, assumptions };
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues safely
    }
  }, [workloads, assumptions]);

  const handleAnalyzeClick = () => {
    setHasStartedStepTwo(true);
    workspaceRef.current?.scrollIntoView?.({ behavior: "smooth" });
    const firstSelect = document.getElementById("w-0-taskType");
    firstSelect?.focus();
  };

  const handleLoadSample = () => {
    const sample = buildSampleStack(catalog);
    setHasStartedStepTwo(true);
    setWorkloads(sample);
    setDraftSourcesList([]);
    setDraftOrigin("ai");
    setCsvStatus(null);
    setErrors({});
    setMaxLimitNotice(null);
    setConfirmedWorkloads(null);
    setReport(null);
    setSavedSnapshot(null);
    setSnapshotError(null);
    workspaceRef.current?.scrollIntoView?.({ behavior: "smooth" });
  };

  const handleIntakeExtracted = (extracted: ExtractedWorkload[]) => {
    const { drafts, sources } = toEditableDraftsFromIntake(extracted);
    setHasStartedStepTwo(true);
    setWorkloads(drafts);
    setDraftSourcesList(sources);
    setDraftOrigin("ai");
    setCsvStatus(null);
    setErrors({});
    setMaxLimitNotice(null);
    setConfirmedWorkloads(null);
    setReport(null);
    setSavedSnapshot(null);
    setSnapshotError(null);
  };

  const handleDuplicateWorkload = (index: number) => {
    if (workloads.length >= MAX_WORKLOADS) {
      setMaxLimitNotice(
        `Maximum of ${MAX_WORKLOADS} workloads reached. Remove one before adding another.`
      );
      return;
    }
    const target = workloads[index];
    if (!target) return;
    setMaxLimitNotice(null);
    setSavedSnapshot(null);
    setWorkloads((prev) => [
      ...prev.slice(0, index + 1),
      { ...target, id: undefined },
      ...prev.slice(index + 1),
    ]);
    setDraftSourcesList((prev) => [
      ...prev.slice(0, index + 1),
      prev[index],
      ...prev.slice(index + 1),
    ]);
  };

  const handleCsvImport = (csvText: string) => {
    try {
      const parsed = parseUsageCsvToWorkloads(csvText, catalog);
      setHasStartedStepTwo(true);
      setWorkloads(parsed.workloads);
      setDraftSourcesList(parsed.fieldSources);
      setDraftOrigin("csv");
      setErrors({});
      setMaxLimitNotice(null);
      setConfirmedWorkloads(null);
      setReport(null);
      setSavedSnapshot(null);
      setSnapshotError(null);
      const extraNotes =
        parsed.summaryNotes.length > 0 ? ` ${parsed.summaryNotes.join(" ")}` : "";
      setCsvStatus({
        kind: "info",
        text: `Imported ${parsed.workloads.length} workload(s) from ${parsed.rowCount} CSV row(s) (${parsed.detectedFormat.replace("_", " ")}). Review marked fields and click Calculate Savings.${extraNotes}`,
      });
    } catch (err) {
      setCsvStatus({
        kind: "error",
        text:
          err instanceof CsvImportError
            ? err.message
            : "Unable to parse usage CSV file (expected OpenAI, Anthropic, or Meterline columns under 256 KB).",
      });
    }
  };

  const handleSkipManual = () => {
    setHasStartedStepTwo(true);
    const firstField = document.getElementById("w-0-taskType");
    firstField?.scrollIntoView?.({ behavior: "smooth" });
    firstField?.focus();
  };

  const handleAddWorkload = () => {
    setHasStartedStepTwo(true);
    if (workloads.length >= MAX_WORKLOADS) {
      setMaxLimitNotice(
        `Maximum of ${MAX_WORKLOADS} workloads reached. Remove one before adding another.`
      );
      return;
    }
    setMaxLimitNotice(null);
    setSavedSnapshot(null);
    setWorkloads((prev) => [...prev, createEmptyWorkload(defaultOfferingId)]);
    setDraftSourcesList((prev) => [...prev, undefined]);
  };

  const handleRemoveWorkload = (index: number) => {
    setMaxLimitNotice(null);
    setSavedSnapshot(null);
    setWorkloads((prev) => prev.filter((_, idx) => idx !== index));
    setDraftSourcesList((prev) => prev.filter((_, idx) => idx !== index));
    setErrors({});
  };

  const handleUpdateWorkload = <K extends keyof ManualWorkloadFormValues>(
    index: number,
    field: K,
    value: ManualWorkloadFormValues[K]
  ) => {
    setHasStartedStepTwo(true);
    setSavedSnapshot(null);
    setWorkloads((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
    setDraftSourcesList((prev) =>
      prev.map((sources, idx) => {
        if (idx !== index || !sources) return sources;
        if (!(field in sources)) return sources;
        const nextSources: Partial<ExtractedFieldSources> = { ...sources };
        delete nextSources[field as keyof ExtractedFieldSources];
        return Object.keys(nextSources).length > 0
          ? (nextSources as ExtractedFieldSources)
          : undefined;
      })
    );
    const key = `workloads.${index}.${String(field)}`;
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleClearDraft = () => {
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setWorkloads([createEmptyWorkload(defaultOfferingId)]);
    setDraftSourcesList([]);
    setDraftOrigin("ai");
    setCsvStatus(null);
    setAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS);
    setConfirmedWorkloads(null);
    setReport(null);
    setSavedSnapshot(null);
    setSnapshotError(null);
    setErrors({});
    setMaxLimitNotice(null);
    setHasRestoredDraft(false);
    setHasStartedStepTwo(false);
  };

  const recomputeLive = (
    activeWorkloads: ManualWorkloadFormValues[],
    nextAssumptions: EditableAssumptions,
    activeRunDate: string
  ) => {
    const parsed = requestSchema.safeParse({
      workloads: activeWorkloads,
      assumptions: nextAssumptions,
    });
    if (!parsed.success) {
      const nextErrs: FieldErrorMap = {};
      for (const issue of parsed.error.issues) {
        nextErrs[issue.path.join(".")] = issue.message;
      }
      setErrors(nextErrs);
      return;
    }
    setErrors({});
    const computed = computeReport(
      catalog,
      toEngineWorkloads(parsed.data.workloads),
      buildEngineAssumptions(parsed.data.assumptions),
      activeRunDate
    );
    setReport(computed);
  };

  const handleChangeAssumption = <K extends keyof EditableAssumptions>(
    field: K,
    value: number
  ) => {
    const next = { ...assumptions, [field]: value };
    setAssumptions(next);
    setSavedSnapshot(null);

    const parsedAssumptions = EditableAssumptionsSchema.safeParse(next);
    if (!parsedAssumptions.success) {
      const nextErrors: FieldErrorMap = {};
      for (const [k, v] of Object.entries(errors)) {
        if (!k.startsWith("assumptions.")) nextErrors[k] = v;
      }
      for (const issue of parsedAssumptions.error.issues) {
        const key = `assumptions.${issue.path.join(".")}`;
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    setErrors((prev) => {
      const cleaned: FieldErrorMap = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith("assumptions.")) cleaned[k] = v;
      }
      return cleaned;
    });

    if (confirmedWorkloads) {
      recomputeLive(confirmedWorkloads, parsedAssumptions.data, runDate);
    }
  };

  const handleResetAssumptions = () => {
    setAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS);
    setSavedSnapshot(null);
    setErrors((prev) => {
      const cleaned: FieldErrorMap = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith("assumptions.")) cleaned[k] = v;
      }
      return cleaned;
    });
    if (confirmedWorkloads) {
      recomputeLive(confirmedWorkloads, DEFAULT_EDITABLE_ASSUMPTIONS, runDate);
    }
  };

  const focusFirstError = (fieldErrors: FieldErrorMap) => {
    const firstKey = Object.keys(fieldErrors)[0];
    if (!firstKey) return;
    const match = /^workloads\.(\d+)\.([a-zA-Z0-9_]+)$/.exec(firstKey);
    if (match) {
      const idx = Number(match[1]);
      const fieldName = match[2] as keyof typeof INPUT_ID_MAP;
      const fn = INPUT_ID_MAP[fieldName];
      if (fn) {
        document.getElementById(fn(idx))?.focus();
      }
    }
  };

  /**
   * Computes strictly locally in-process via `computeReport` (no network or DB required).
   */
  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = requestSchema.safeParse({ workloads, assumptions });
    if (!parsed.success) {
      const nextErrors: FieldErrorMap = {};
      for (const issue of parsed.error.issues) {
        const pathKey = issue.path.join(".") || "form";
        if (!nextErrors[pathKey]) {
          nextErrors[pathKey] = issue.message;
        }
      }
      setErrors(nextErrors);
      focusFirstError(nextErrors);
      return;
    }

    setErrors({});
    setSavedSnapshot(null);
    setSnapshotError(null);
    setConfirmedWorkloads(parsed.data.workloads);
    setReport(
      computeReport(
        catalog,
        toEngineWorkloads(parsed.data.workloads),
        buildEngineAssumptions(parsed.data.assumptions),
        runDate
      )
    );
  };

  const handleSaveSnapshot = async () => {
    if (!publicAckChecked) {
      setSnapshotError(
        "Please check the acknowledgment box confirming that anyone with the public link can view models, volumes, and savings."
      );
      return;
    }

    const activeWorkloads = confirmedWorkloads ?? workloads;
    const parsed = requestSchema.safeParse({
      workloads: activeWorkloads,
      assumptions,
    });
    if (!parsed.success) {
      setSnapshotError(
        "Fix validation errors on your workloads or assumptions before saving a snapshot."
      );
      return;
    }

    setSnapshotError(null);
    setIsSavingSnapshot(true);

    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await res.json()) as {
        reportId?: string;
        reportUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.reportId || !data.reportUrl) {
        setSnapshotError(
          data.error ??
            `Unable to save snapshot (HTTP ${res.status}). Public link was not created.`
        );
        return;
      }
      setSavedSnapshot({
        reportId: data.reportId,
        reportUrl: data.reportUrl,
      });
    } catch {
      setSnapshotError(
        "Database/rate-limiter request failed. No public report snapshot was created."
      );
    } finally {
      setIsSavingSnapshot(false);
    }
  };

  const handleCopySavedLink = async () => {
    if (!savedSnapshot) return;
    try {
      const fullUrl = `${window.location.origin}${savedSnapshot.reportUrl}`;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      setCopiedLink(false);
    }
  };

  const activeStep = report
    ? 4
    : confirmedWorkloads
      ? 3
      : hasStartedStepTwo
        ? 2
        : 1;

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <LandingHero
        onAnalyzeClick={handleAnalyzeClick}
        onLoadSampleClick={handleLoadSample}
      />

      <main
        id="workspace"
        ref={workspaceRef}
        className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10"
      >
        {/* Application Shell Container */}
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c0c0f] shadow-2xl shadow-black/50">
          {/* App Shell Header & Section Navigation */}
          <div
            id="workflow"
            className="flex flex-col gap-3 border-b border-white/[0.07] bg-[#111114] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold tracking-tight text-zinc-100">
                Spend Optimizer
              </span>
              <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-400">
                {workloads.length} / {MAX_WORKLOADS} workloads
              </span>
              <span className="hidden text-xs text-zinc-500 md:inline">
                {activeStep === 4
                  ? "Report ready"
                  : hasStartedStepTwo
                    ? "Editing stack"
                    : "Ready for input"}
              </span>
            </div>

            <nav
              aria-label="Workspace sections"
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              <a
                href="#workloads-section"
                className="rounded-md px-2.5 py-1.5 font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                Workloads
              </a>
              <a
                href="#assumptions-section"
                className="rounded-md px-2.5 py-1.5 font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                Assumptions
              </a>
              {report ? (
                <a
                  href="#results-heading"
                  className="rounded-md bg-emerald-500/15 px-2.5 py-1.5 font-medium text-emerald-300 transition-colors hover:bg-emerald-500/25"
                >
                  Report
                </a>
              ) : null}
            </nav>
          </div>

          <div className="space-y-6 p-4 sm:p-6">
        <IntakeExtractor
          onExtracted={handleIntakeExtracted}
          onSkipManual={handleSkipManual}
        />

        <WorkloadEditor
          catalog={catalog}
          workloads={workloads}
          draftSources={draftSourcesList}
          draftOrigin={draftOrigin}
          errors={errors}
          maxLimitNotice={maxLimitNotice}
          csvStatus={csvStatus}
          isSubmitting={false}
          hasRestoredDraft={hasRestoredDraft}
          onAddWorkload={handleAddWorkload}
          onDuplicateWorkload={handleDuplicateWorkload}
          onRemoveWorkload={handleRemoveWorkload}
          onUpdateWorkload={handleUpdateWorkload}
          onCsvTextImport={handleCsvImport}
          onCsvImportError={(message) =>
            setCsvStatus({ kind: "error", text: message })
          }
          onClearDraft={handleClearDraft}
          onSubmit={handleSubmit}
        />

        <AssumptionsPanel
          assumptions={assumptions}
          errors={errors}
          oldestCheckedAt={
            report?.oldestPricingCheckedAt ?? catalogDateBounds.oldest
          }
          newestCheckedAt={
            report?.newestPricingCheckedAt ?? catalogDateBounds.newest
          }
          pricingMayHaveChanged={
            report?.pricingMayHaveChanged ?? catalogDateBounds.expired.length > 0
          }
          expiredPricingModels={
            report?.expiredPricingModels ?? catalogDateBounds.expired
          }
          runDate={runDate}
          onChangeAssumption={handleChangeAssumption}
          onResetDefaults={handleResetAssumptions}
        />

        {report ? (
          <>
            <ResultsDashboard
              report={report}
              catalog={catalog}
              onThresholdAction={() => {
                shareSectionRef.current?.scrollIntoView?.({ behavior: "smooth" });
                document.getElementById("save-public-ack")?.focus();
              }}
            />

            <section
              ref={shareSectionRef}
              aria-labelledby="share-snapshot-heading"
              className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
            >
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h3
                      id="share-snapshot-heading"
                      className="text-base font-semibold text-zinc-100"
                    >
                      Save Shareable Snapshot
                    </h3>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Generates a permanent link with generic workload labels and frozen assumptions.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveSnapshot}
                    disabled={isSavingSnapshot}
                    className="min-h-[40px] shrink-0 self-start rounded-lg bg-blue-500 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-400 disabled:opacity-60 sm:self-center"
                  >
                    {isSavingSnapshot
                      ? "Saving Snapshot..."
                      : "Save Public Report Link"}
                  </button>
                </div>

                <label className="flex min-h-[40px] items-start gap-2.5 rounded-lg border border-white/[0.08] bg-[#0c0c0f] p-3 text-xs text-zinc-300">
                  <input
                    id="save-public-ack"
                    type="checkbox"
                    checked={publicAckChecked}
                    onChange={(e) => {
                      setPublicAckChecked(e.target.checked);
                      if (e.target.checked) setSnapshotError(null);
                    }}
                    className="mt-0.5 h-4 w-4 accent-blue-500"
                  />
                  <span>
                    Confirm: anyone with the <code>/report/[id]</code> link can
                    view model choices, volumes, token averages, assumptions, and
                    savings (never emails, company names, or free-text labels).
                  </span>
                </label>
              </div>

              {snapshotError ? (
                <div
                  role="alert"
                  className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
                >
                  {snapshotError}
                </div>
              ) : null}

              {savedSnapshot ? (
                <div className="mt-4 space-y-5">
                  <div className="flex flex-col gap-3 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 break-all text-xs text-emerald-200">
                      Saved link:{" "}
                      <Link
                        href={savedSnapshot.reportUrl}
                        className="font-mono underline hover:text-white"
                      >
                        {savedSnapshot.reportUrl}
                      </Link>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopySavedLink}
                      className="min-h-[38px] shrink-0 self-start rounded-lg border border-white/[0.12] bg-[#09090b] px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-900 sm:self-center"
                    >
                      {copiedLink ? "Copied" : "Copy Public Link"}
                    </button>
                  </div>

                  <LeadCaptureForm
                    reportId={savedSnapshot.reportId}
                    reportUrl={savedSnapshot.reportUrl}
                    defaultPurpose={
                      report.totals.monthlySavingsMicroUsd >= 1_000_000_000n
                        ? "book_consultation"
                        : "save_report"
                    }
                  />
                </div>
              ) : null}
            </section>
          </>
        ) : null}
          </div>
        </div>
      </main>

      <footer className="border-t border-white/[0.06] py-6 text-center text-xs text-zinc-500">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          Meterline — Deterministic LLM Cost Optimizer
        </div>
      </footer>
    </div>
  );
}
