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
      className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5"
    >
      <h3
        id="lead-capture-heading"
        className="text-base font-semibold text-zinc-100"
      >
        Email This Report Link
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-zinc-400">
        Sends only your link to{" "}
        <code className="break-all text-blue-300">{reportUrl}</code> (plus an
        optional review request). Raw inputs are never emailed.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="lead-email"
              className="block text-xs font-medium text-zinc-300"
            >
              Work Email <span aria-hidden="true" className="text-blue-400">*</span>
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
              className="mt-1 min-h-[40px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm text-zinc-100"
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
              className="block text-xs font-medium text-zinc-300"
            >
              Company Name{" "}
              <span className="font-normal text-zinc-500">(optional)</span>
            </label>
            <input
              id="lead-company"
              type="text"
              maxLength={120}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm text-zinc-100"
            />
          </div>

          <div>
            <label
              htmlFor="lead-role"
              className="block text-xs font-medium text-zinc-300"
            >
              Role{" "}
              <span className="font-normal text-zinc-500">(optional)</span>
            </label>
            <select
              id="lead-role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm text-zinc-100"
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
              className="block text-xs font-medium text-zinc-300"
            >
              Monthly LLM Spend{" "}
              <span className="font-normal text-zinc-500">(optional)</span>
            </label>
            <select
              id="lead-spendBand"
              value={monthlySpendBand}
              onChange={(e) => setMonthlySpendBand(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-white/[0.1] bg-[#09090b] px-3 py-1.5 text-sm text-zinc-100"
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
          <legend className="text-xs font-medium text-zinc-300">
            Request type
          </legend>
          <div className="flex flex-wrap gap-4 text-xs text-zinc-200">
            <label className="flex min-h-[36px] items-center gap-2">
              <input
                type="radio"
                name="purpose"
                value="save_report"
                checked={purpose === "save_report"}
                onChange={() => setPurpose("save_report")}
                className="accent-blue-500"
              />
              Email me this report link
            </label>
            <label className="flex min-h-[36px] items-center gap-2">
              <input
                type="radio"
                name="purpose"
                value="book_consultation"
                checked={purpose === "book_consultation"}
                onChange={() => setPurpose("book_consultation")}
                className="accent-blue-500"
              />
              Email link + request architecture review
            </label>
          </div>
        </fieldset>

        <div>
          <label className="flex min-h-[40px] items-start gap-2.5 text-xs text-zinc-300">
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
              className="mt-0.5 h-4 w-4 accent-blue-500"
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
                ? "rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs text-emerald-200"
                : statusMessage.kind === "partial_failure"
                  ? "rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200"
                  : "rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
            }
          >
            {statusMessage.text}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-[42px] rounded-lg bg-blue-500 px-5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? "Sending..." : "Email Report Link"}
        </button>
      </form>
    </section>
  );
}
