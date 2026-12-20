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
    setStatusMessage("Loaded example stack description. Edit it or click Extract Workloads.");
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
    setStatusMessage("Extracting structured workloads from your description...");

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
            `AI extraction unavailable (HTTP ${response.status}). Your text was preserved above—please adjust or enter workloads manually below.`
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
          ? ` ${unknownIdsDropped.length} unverified model reference(s) require manual selection.`
          : "";
      setStatusMessage(
        `Pre-filled ${payload.workloads.length} AI-drafted workload(s) below. Nothing has been calculated yet—review marked fields and click Calculate Savings.${unknownNote}`
      );
    } catch {
      setStatusMessage(null);
      setErrorMessage(
        "Network error while contacting AI extraction. Your text is preserved above—skip and enter workloads manually below."
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section
      aria-labelledby="intake-heading"
      className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="intake-heading" className="text-lg font-semibold text-white">
            Describe Your Stack in Plain English{" "}
            <span className="text-sm font-normal text-slate-400">
              (Optional AI Pre-fill)
            </span>
          </h2>
          <p id="intake-help" className="mt-1 text-sm text-slate-300">
            Draft up to 5 structured workloads automatically, or skip directly to
            the manual form. Extracted fields are tagged{" "}
            <span className="font-medium text-amber-200">
              AI-drafted, please check
            </span>{" "}
            and never auto-calculate until you confirm. Raw text is never saved.
          </p>
        </div>

        <button
          type="button"
          onClick={onSkipManual}
          className="min-h-[44px] shrink-0 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800"
        >
          Skip and enter manually
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="intake-description"
              className="block text-sm font-medium text-slate-200"
            >
              Workload Description
            </label>
            <span
              id="intake-char-count"
              className="text-xs text-slate-400"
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
            rows={4}
            maxLength={INTAKE_DESCRIPTION_MAX_CHARS}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="Example: Support bot on Claude Sonnet 5.5 handling 300k calls/month (~2,000 input tokens, 70% repeated system prompt, 300 output tokens, tool calling needed)..."
            aria-describedby="intake-help intake-char-count"
            aria-invalid={Boolean(errorMessage)}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={isLoading}
            className="min-h-[44px] rounded-lg bg-sky-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? "Extracting..." : "Extract Workloads"}
          </button>

          <button
            type="button"
            onClick={handleLoadExample}
            disabled={isLoading}
            className="min-h-[44px] rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 disabled:opacity-60"
          >
            Try example description
          </button>
        </div>

        <div aria-live="polite" className="space-y-2">
          {statusMessage ? (
            <p
              role="status"
              className="rounded-lg border border-sky-500/40 bg-sky-950/40 px-3.5 py-2.5 text-sm text-sky-100"
            >
              {statusMessage}
            </p>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-lg border border-amber-500/60 bg-amber-950/40 px-3.5 py-3 text-sm text-amber-100"
            >
              <p>{errorMessage}</p>
              <button
                type="button"
                onClick={onSkipManual}
                className="mt-2 min-h-[36px] rounded border border-amber-400/50 bg-slate-950 px-3 py-1 text-xs font-medium text-amber-200 hover:bg-slate-900"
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
