// @vitest-environment jsdom

import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeterlineWorkspace } from "@/components/meterline/MeterlineWorkspace";
import verifiedCatalogJson from "../../data/pricing/verified-catalog.json";
import { VerifiedCatalogFileSchema } from "@/lib/pricing/verified-schema";

const parsedCatalog = VerifiedCatalogFileSchema.parse(verifiedCatalogJson).models;

describe("AI Intake UI — counter, manual fallback, error text preservation, and draft confirmation", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("updates character counter, loads example text, and lets user skip straight to manual form", () => {
    render(
      <MeterlineWorkspace catalog={parsedCatalog} initialRunDate="2026-12-18" />
    );

    const textarea = screen.getByLabelText("Workload Description") as HTMLTextAreaElement;
    expect(screen.getByText("0 / 2,000 characters")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Try example description" }));
    expect(textarea.value.length).toBeGreaterThan(50);

    fireEvent.click(screen.getByRole("button", { name: "Skip and enter manually" }));
    expect(document.activeElement?.id).toBe("w-0-taskType");
  });

  it("preserves user description in textarea and shows manual fallback banner when /api/intake fails", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: false,
          fallbackToManual: true,
          reasonCode: "BUDGET_EXHAUSTED",
          error: "Daily $5.00 AI extraction safety cap reached. Enter manually below.",
        }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <MeterlineWorkspace catalog={parsedCatalog} initialRunDate="2026-12-18" />
    );

    const userText = "We send 200k monthly support prompts to Claude Sonnet 4.6.";
    const textarea = screen.getByLabelText("Workload Description") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: userText } });
    fireEvent.click(screen.getByRole("button", { name: "Extract Workloads" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Daily $5.00 AI extraction safety cap reached"
      );
    });

    expect(textarea.value).toBe(userText);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Cost Optimization Report")).toBeNull();
  });

  it("pre-fills form with visible 'AI-drafted, please check' badges without calculating until user confirms", async () => {
    const firstModelId = parsedCatalog[0]!.id;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          fallbackToManual: false,
          remappedCount: 0,
          unknownIdsDropped: ["custom-internal-model"],
          workloads: [
            {
              offeringId: null,
              taskType: "chat",
              qualityRequirement: "good_enough",
              requestsPerMonth: 180_000,
              avgInputTokens: 2_200,
              avgOutputTokens: 400,
              repeatedPrefixPct: 65,
              batchEligiblePct: 0,
              requiresToolCalling: true,
              requiresStrictJson: false,
              fieldSources: {
                offeringId: "unknown",
                taskType: "explicit",
                qualityRequirement: "inferred",
                requestsPerMonth: "explicit",
                avgInputTokens: "explicit",
                avgOutputTokens: "explicit",
                repeatedPrefixPct: "explicit",
                batchEligiblePct: "unknown",
                requiresToolCalling: "explicit",
                requiresStrictJson: "unknown",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(
      <MeterlineWorkspace catalog={parsedCatalog} initialRunDate="2026-12-18" />
    );

    const textarea = screen.getByLabelText("Workload Description");
    fireEvent.change(textarea, {
      target: {
        value:
          "Support bot doing 180k calls/mo with 2200 input tokens and 400 output tokens on custom-internal-model.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Extract Workloads" }));

    await waitFor(() => {
      const badges = screen.getAllByText(/AI-drafted, please check/i);
      expect(badges.length).toBeGreaterThanOrEqual(8);
    });

    // Nothing auto-calculated yet
    expect(screen.queryByText("Cost Optimization Report")).toBeNull();

    // Unknown model prompt requires manual selection first
    const modelSelect = document.getElementById("w-0-offeringId") as HTMLSelectElement;
    expect(modelSelect.value).toBe("");

    // Clicking Calculate Savings blocks while offeringId is unknown/empty
    fireEvent.click(screen.getByRole("button", { name: "Calculate Savings" }));
    expect(screen.getByRole("alert").textContent).toMatch(/verified|offering|select/i);

    // Selecting a verified model clears its field badge and enables explicit calculation
    fireEvent.change(modelSelect, { target: { value: firstModelId } });
    fireEvent.click(screen.getByRole("button", { name: "Calculate Savings" }));

    await waitFor(() => {
      expect(screen.getByText("Cost Optimization Report")).toBeTruthy();
    });
  });
});
