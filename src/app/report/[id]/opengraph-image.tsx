import { ImageResponse } from "next/og";
import { getPublicReportById } from "@/lib/server/reports-store";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function ReportOpenGraphImage(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  const projection = await getPublicReportById(id);

  if (!projection) {
    return new ImageResponse(
      (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: "100%",
            height: "100%",
            padding: "64px",
            backgroundColor: "#020617",
            color: "#f8fafc",
            fontFamily: "sans-serif",
          }}
        >
          <div style={{ display: "flex", fontSize: 24, fontWeight: 700, color: "#34d399" }}>
            {"METERLINE — LLM COST OPTIMIZER"}
          </div>
          <div style={{ display: "flex", fontSize: 52, fontWeight: 700 }}>
            {"Deterministic LLM Savings Report"}
          </div>
          <div style={{ display: "flex", fontSize: 24, color: "#94a3b8" }}>
            {"Verified pricing provenance • Routing • Caching • Batching"}
          </div>
        </div>
      ),
      size
    );
  }

  const { totals, workloads, runDate } = projection.report;
  const workloadCount = workloads.length;
  const {
    currentMonthlyUsd,
    finalMonthlyUsd,
    monthlySavingsUsd,
    annualSavingsUsd,
    savingsPct,
  } = totals.display;

  const workloadLabel = `${workloadCount} workload${workloadCount === 1 ? "" : "s"} • ${runDate}`;
  const headerSavings = `Projected Deterministic Savings (${savingsPct})`;
  const monthlyHeadline = `${monthlySavingsUsd}/mo`;
  const annualSubline = `${annualSavingsUsd}/yr (${currentMonthlyUsd} -> ${finalMonthlyUsd}/mo)`;

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: "100%",
          height: "100%",
          padding: "60px",
          backgroundColor: "#020617",
          color: "#f8fafc",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ display: "flex", fontSize: 24, fontWeight: 700, color: "#34d399" }}>
            {"METERLINE OPTIMIZATION SNAPSHOT"}
          </div>
          <div style={{ display: "flex", fontSize: 20, color: "#94a3b8" }}>
            {workloadLabel}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "flex", fontSize: 26, color: "#94a3b8" }}>
            {headerSavings}
          </div>
          <div style={{ display: "flex", fontSize: 78, fontWeight: 800, color: "#34d399" }}>
            {monthlyHeadline}
          </div>
          <div style={{ display: "flex", fontSize: 34, fontWeight: 600, color: "#e2e8f0" }}>
            {annualSubline}
          </div>
        </div>

        <div style={{ display: "flex", fontSize: 20, color: "#94a3b8" }}>
          {"Provenance-backed model pricing • Fixed 5-lever order • Zero private PII"}
        </div>
      </div>
    ),
    size
  );
}
