"use client";

import React, { useState } from "react";
import {
  INTAKE_DESCRIPTION_MAX_CHARS,
  INTAKE_DESCRIPTION_MIN_CHARS,
} from "@/lib/intake/prompt";
import {
  IntakeRequestSchema,
  type ExtractedWorkload,
} from "@/lib/intake/schema";

interface IntakeExtractorProps {
  onExtracted: (
    workloads: ExtractedWorkload[],
    meta: { remappedCount: number; unknownIdsDropped: string[] }
  ) => void;
  onSkipManual: () => void;
}

const EXAMPLE_DESCRIPTION =
  "1) Customer support triage bot using Claude Sonnet 5.5 on Anthropic direct: 450,000 calls/month, ~2,800 input tokens (75% repeated system prompt) and 350 output tokens, requires tool calling and strict JSON output.\n2) Nightly document summary batch pipeline using GPT-6.2 Sol on OpenAI: 120,000 calls/month, 4,000 input tokens and 600 output tokens, 90% batch-eligible.";

interface IntakeApiResponse {
  ok?: boolean;
  fallbackToManual?: boolean;
  reasonCode?: string;
  error?: string;
  workloads?: ExtractedWorkload[];
  remappedCount?: number;
  unknownIdsDropped?: string[];
}

export function IntakeExtractor({
  onExtracted,
  onSkipManual,
}: IntakeExtractorProps) {
  const [description, setDescription] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const trimmedLength = description.trim().length;
  const charCount = description.length;

  const handleLoadExample = () => {
    setDescription(EXAMPLE_DESCRIPTION);
    setErrorMessage(null);
    setStatusMessage("Example stack loaded. Review or click Extract Workloads.");
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const parsed = IntakeRequestSchema.safeParse({ description });
    if (!parsed.success) {
      const msg =
        parsed.error.issues[0]?.message ??
        `Please enter between ${INTAKE_DESCRIPTION_MIN_CHARS} and ${INTAKE_DESCRIPTION_MAX_CHARS} characters.`;
      setErrorMessage(msg);
      setStatusMessage(null);
      return;
    }

    setIsLoading(true);
    setStatusMessage("Parsing structured workloads...");

    try {
      const response = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: parsed.data.description }),
      });

      let payload: IntakeApiResponse | null = null;
      try {
        payload = (await response.json()) as IntakeApiResponse;
      } catch {
        payload = null;
      }

      if (!response.ok || !payload?.ok || !Array.isArray(payload.workloads)) {
        setStatusMessage(null);
        setErrorMessage(
          payload?.error ??
            `AI extraction unavailable (HTTP ${response.status}). Your text was preserved—enter or adjust workloads below.`
        );
        return;
      }

      const remappedCount = payload.remappedCount ?? 0;
      const unknownIdsDropped = Array.isArray(payload.unknownIdsDropped)
        ? payload.unknownIdsDropped
        : [];

      onExtracted(payload.workloads, {
        remappedCount,
        unknownIdsDropped,
      });

      const unknownNote =
        unknownIdsDropped.length > 0
          ? ` ${unknownIdsDropped.length} unmapped model(s) require manual selection.`
          : "";
      setStatusMessage(
        `Drafted ${payload.workloads.length} workload(s) below. Review highlighted fields before calculating.${unknownNote}`
      );
    } catch {
      setStatusMessage(null);
      setErrorMessage(
        "Network error contacting AI extraction. Your text is preserved—continue manually below."
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section
      aria-labelledby="intake-heading"
      className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 id="intake-heading" className="text-sm font-semibold text-zinc-100">
              Plain-English Quick Fill
            </h2>
            <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-zinc-400">
              Optional AI
            </span>
          </div>
          <p id="intake-help" className="mt-0.5 text-xs text-zinc-400">
            Paste workload specs to pre-fill drafts below, or configure manually.{" "}
            <span className="sr-only">
              AI-drafted fields are tagged AI-drafted, please check and never auto-calculate until you confirm.
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onSkipManual}
          className="min-h-[38px] shrink-0 self-start rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.07] sm:self-center"
        >
          Skip and enter manually
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="mt-3.5 space-y-3">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="intake-description"
              className="text-xs font-medium text-zinc-300"
            >
              Workload Description
            </label>
            <span
              id="intake-char-count"
              className="text-[11px] tabular-nums text-zinc-500"
            >
              {charCount.toLocaleString()} /{" "}
              {INTAKE_DESCRIPTION_MAX_CHARS.toLocaleString()} characters
              {trimmedLength > 0 && trimmedLength < INTAKE_DESCRIPTION_MIN_CHARS
                ? ` (min ${INTAKE_DESCRIPTION_MIN_CHARS})`
                : ""}
            </span>
          </div>

          <textarea
            id="intake-description"
            rows={3}
            maxLength={INTAKE_DESCRIPTION_MAX_CHARS}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="e.g., Support triage bot on Claude Sonnet 5.5 — 450k calls/mo, 2,800 input tokens (75% cached prefix), 350 output tokens, tool calling + JSON."
            aria-describedby="intake-help intake-char-count"
            aria-invalid={Boolean(errorMessage)}
            className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="submit"
            disabled={isLoading}
            className="min-h-[40px] rounded-lg bg-blue-500 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? "Extracting..." : "Extract Workloads"}
          </button>

          <button
            type="button"
            onClick={handleLoadExample}
            disabled={isLoading}
            className="min-h-[40px] rounded-lg border border-white/[0.1] bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] disabled:opacity-60"
          >
            Try example description
          </button>
        </div>

        <div aria-live="polite" className="space-y-2">
          {statusMessage ? (
            <p
              role="status"
              className="rounded-lg border border-blue-500/30 bg-blue-950/30 px-3 py-2 text-xs text-blue-200"
            >
              {statusMessage}
            </p>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200"
            >
              <p>{errorMessage}</p>
              <button
                type="button"
                onClick={onSkipManual}
                className="mt-2 min-h-[34px] rounded border border-amber-400/40 bg-[#09090b] px-3 py-1 text-xs font-medium text-amber-200 hover:bg-zinc-900"
              >
                Continue with manual form below
              </button>
            </div>
          ) : null}
        </div>
      </form>
    </section>
  );
}
