"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { computeReport } from "@/lib/engine";
import type { EngineReport } from "@/lib/engine/types";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import {
  deserializeEngineReport,
  type SerializedEngineReport,
} from "@/lib/workloads/serialize";
import {
  buildEngineAssumptions,
  buildSampleStack,
  createCalculateReportSchema,
  createEmptyWorkload,
  DEFAULT_EDITABLE_ASSUMPTIONS,
  DRAFT_STORAGE_KEY,
  MAX_WORKLOADS,
  toEngineWorkloads,
  type EditableAssumptions,
  type ManualWorkloadFormValues,
} from "@/lib/workloads/validation";
import { AssumptionsPanel } from "./AssumptionsPanel";
import { LandingHero } from "./LandingHero";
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
  const [assumptions, setAssumptions] = useState<EditableAssumptions>(
    DEFAULT_EDITABLE_ASSUMPTIONS
  );
  const [confirmedWorkloads, setConfirmedWorkloads] = useState<
    ManualWorkloadFormValues[] | null
  >(null);
  const [report, setReport] = useState<EngineReport | null>(null);
  const [runDate, setRunDate] = useState<string>(initialRunDate);
  const [errors, setErrors] = useState<FieldErrorMap>({});
  const [maxLimitNotice, setMaxLimitNotice] = useState<string | null>(null);
  const [hasRestoredDraft, setHasRestoredDraft] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const workspaceRef = useRef<HTMLDivElement | null>(null);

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
      if (!raw) return;
      const parsed = requestSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        setWorkloads(parsed.data.workloads);
        setAssumptions(parsed.data.assumptions);
        setHasRestoredDraft(true);
      }
    } catch {
      // Ignore corrupt localStorage drafts safely
    }
  }, [requestSchema]);

  // Persist structured draft fields only (zero PII / zero free-text labels)
  useEffect(() => {
    try {
      const payload = { workloads, assumptions };
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues safely
    }
  }, [workloads, assumptions]);

  const handleAnalyzeClick = () => {
    workspaceRef.current?.scrollIntoView?.({ behavior: "smooth" });
    const firstSelect = document.getElementById("w-0-taskType");
    firstSelect?.focus();
  };

  const handleLoadSample = () => {
    const sample = buildSampleStack(catalog);
    setWorkloads(sample);
    setErrors({});
    setMaxLimitNotice(null);
    setConfirmedWorkloads(null);
    setReport(null);
    workspaceRef.current?.scrollIntoView?.({ behavior: "smooth" });
  };

  const handleAddWorkload = () => {
    if (workloads.length >= MAX_WORKLOADS) {
      setMaxLimitNotice(
        `Maximum of ${MAX_WORKLOADS} workloads reached. Remove one before adding another.`
      );
      return;
    }
    setMaxLimitNotice(null);
    setWorkloads((prev) => [...prev, createEmptyWorkload(defaultOfferingId)]);
  };

  const handleRemoveWorkload = (index: number) => {
    setMaxLimitNotice(null);
    setWorkloads((prev) => prev.filter((_, idx) => idx !== index));
    setErrors({});
  };

  const handleUpdateWorkload = <K extends keyof ManualWorkloadFormValues>(
    index: number,
    field: K,
    value: ManualWorkloadFormValues[K]
  ) => {
    setWorkloads((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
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
    setAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS);
    setConfirmedWorkloads(null);
    setReport(null);
    setErrors({});
    setMaxLimitNotice(null);
    setHasRestoredDraft(false);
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
    if (confirmedWorkloads) {
      recomputeLive(confirmedWorkloads, next, runDate);
    }
  };

  const handleResetAssumptions = () => {
    setAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS);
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

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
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
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      if (res.status === 400 || res.status === 413) {
        const errJson = (await res.json()) as {
          error?: string;
          issues?: Array<{ path: string; message: string }>;
        };
        const serverErrs: FieldErrorMap = {};
        for (const issue of errJson.issues ?? []) {
          serverErrs[issue.path || "form"] = issue.message;
        }
        if (Object.keys(serverErrs).length === 0) {
          serverErrs["form"] = errJson.error ?? "Server validation failed.";
        }
        setErrors(serverErrs);
        return;
      }

      if (res.ok) {
        const data = (await res.json()) as {
          runDate: string;
          report: SerializedEngineReport;
        };
        setRunDate(data.runDate);
        setConfirmedWorkloads(parsed.data.workloads);
        setReport(deserializeEngineReport(data.report));
        return;
      }
    } catch {
      // Fallback to pure local deterministic computeReport when no HTTP backend is reachable (e.g. unit DOM tests)
    } finally {
      setIsSubmitting(false);
    }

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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <LandingHero
        onAnalyzeClick={handleAnalyzeClick}
        onLoadSampleClick={handleLoadSample}
      />

      <main
        id="workspace"
        ref={workspaceRef}
        className="mx-auto max-w-5xl space-y-10 px-4 py-10 sm:px-6"
      >
        <WorkloadEditor
          catalog={catalog}
          workloads={workloads}
          errors={errors}
          maxLimitNotice={maxLimitNotice}
          isSubmitting={isSubmitting}
          hasRestoredDraft={hasRestoredDraft}
          onAddWorkload={handleAddWorkload}
          onRemoveWorkload={handleRemoveWorkload}
          onUpdateWorkload={handleUpdateWorkload}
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
          <ResultsDashboard report={report} catalog={catalog} />
        ) : null}
      </main>

      <footer className="border-t border-slate-800 py-8 text-center text-xs text-slate-400">
        Meterline — Deterministic LLM Cost Optimizer • Pricing checked against
        official provider pages.
      </footer>
    </div>
  );
}
