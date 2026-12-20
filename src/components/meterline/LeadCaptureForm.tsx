"use client";

import React, { useState } from "react";
import {
  LeadCaptureSchema,
  type LeadCaptureInput,
} from "@/lib/workloads/leads-schema";

interface LeadCaptureFormProps {
  reportId: string;
  reportUrl: string;
  defaultPurpose?: LeadCaptureInput["purpose"];
}

export function LeadCaptureForm({
  reportId,
  reportUrl,
  defaultPurpose = "save_report",
}: LeadCaptureFormProps) {
  const [email, setEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [role, setRole] = useState<string>("");
  const [monthlySpendBand, setMonthlySpendBand] = useState<string>("");
  const [purpose, setPurpose] =
    useState<LeadCaptureInput["purpose"]>(defaultPurpose);
  const [consentTransactional, setConsentTransactional] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<{
    kind: "success" | "partial_failure" | "error";
    text: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStatusMessage(null);

    const payload = {
      reportId,
      email: email.trim(),
      consentTransactional,
      companyName: companyName.trim() ? companyName.trim() : undefined,
      role: role || undefined,
      monthlySpendBand: monthlySpendBand || undefined,
      purpose,
    };

    const parsed = LeadCaptureSchema.safeParse(payload);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".") || "form";
        if (!errs[key]) errs[key] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const body = (await res.json()) as {
        saved?: boolean;
        emailSent?: boolean;
        message?: string;
        error?: string;
      };

      if (res.ok && body.emailSent) {
        setStatusMessage({
          kind: "success",
          text: body.message ?? `Report link emailed to ${parsed.data.email}.`,
        });
        return;
      }

      if (body.saved && body.emailSent === false) {
        setStatusMessage({
          kind: "partial_failure",
          text:
            body.error ??
            "Your details were saved, but sending the email failed. Please copy your report link directly.",
        });
        return;
      }

      setStatusMessage({
        kind: "error",
        text: body.error ?? "Unable to submit your request. Please try again.",
      });
    } catch {
      setStatusMessage({
        kind: "error",
        text: "Network error while sending report link. Use your saved link above directly.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="lead-capture-heading"
      className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6"
    >
      <h3
        id="lead-capture-heading"
        className="text-lg font-semibold text-white"
      >
        Email This Report Link
      </h3>
      <p className="mt-1 text-xs text-slate-300">
        Receive a copy of <code>{reportUrl}</code> in your inbox. Only the
        report link is emailed—raw workload inputs and prompts are never
        included.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="lead-email"
              className="block text-sm font-medium text-slate-200"
            >
              Work Email
            </label>
            <input
              id="lead-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={
                fieldErrors.email ? "lead-email-error" : undefined
              }
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@company.com"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            {fieldErrors.email ? (
              <p id="lead-email-error" className="mt-1 text-xs text-rose-300">
                {fieldErrors.email}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="lead-company"
              className="block text-sm font-medium text-slate-200"
            >
              Company Name{" "}
              <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              id="lead-company"
              type="text"
              maxLength={120}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <label
              htmlFor="lead-role"
              className="block text-sm font-medium text-slate-200"
            >
              Role{" "}
              <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <select
              id="lead-role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="">Select role...</option>
              <option value="engineering_lead">Engineering Lead</option>
              <option value="founder_cto">Founder / CTO</option>
              <option value="ml_ai_engineer">ML / AI Engineer</option>
              <option value="product_ops">Product / Ops</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="lead-spendBand"
              className="block text-sm font-medium text-slate-200"
            >
              Monthly LLM Spend{" "}
              <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <select
              id="lead-spendBand"
              value={monthlySpendBand}
              onChange={(e) => setMonthlySpendBand(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="">Select range...</option>
              <option value="under_1k">Under $1,000 / mo</option>
              <option value="1k_10k">$1,000 – $10,000 / mo</option>
              <option value="10k_50k">$10,000 – $50,000 / mo</option>
              <option value="over_50k">Over $50,000 / mo</option>
            </select>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-slate-300">
            Request type
          </legend>
          <div className="flex flex-wrap gap-4 text-sm text-slate-200">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="purpose"
                value="save_report"
                checked={purpose === "save_report"}
                onChange={() => setPurpose("save_report")}
                className="accent-emerald-400"
              />
              Email me this report link
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="purpose"
                value="book_consultation"
                checked={purpose === "book_consultation"}
                onChange={() => setPurpose("book_consultation")}
                className="accent-emerald-400"
              />
              Email link + request architecture review
            </label>
          </div>
        </fieldset>

        <div>
          <label className="flex min-h-[44px] items-start gap-2.5 text-xs text-slate-200">
            <input
              id="lead-consent"
              type="checkbox"
              checked={consentTransactional}
              aria-invalid={Boolean(fieldErrors.consentTransactional)}
              aria-describedby={
                fieldErrors.consentTransactional
                  ? "lead-consent-error"
                  : undefined
              }
              onChange={(e) => setConsentTransactional(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-emerald-400"
            />
            <span>
              Send me this transactional report link email (no marketing spam;
              private lead details are never exposed on public report URLs).
            </span>
          </label>
          {fieldErrors.consentTransactional ? (
            <p id="lead-consent-error" className="mt-1 text-xs text-rose-300">
              {fieldErrors.consentTransactional}
            </p>
          ) : null}
        </div>

        {statusMessage ? (
          <div
            role={statusMessage.kind === "success" ? "status" : "alert"}
            className={
              statusMessage.kind === "success"
                ? "rounded-lg border border-emerald-500/50 bg-emerald-950/40 p-3 text-xs text-emerald-200"
                : statusMessage.kind === "partial_failure"
                  ? "rounded-lg border border-amber-500/60 bg-amber-950/40 p-3 text-xs text-amber-200"
                  : "rounded-lg border border-rose-500/60 bg-rose-950/40 p-3 text-xs text-rose-200"
            }
          >
            {statusMessage.text}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-[44px] rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? "Sending..." : "Email Report Link"}
        </button>
      </form>
    </section>
  );
}
