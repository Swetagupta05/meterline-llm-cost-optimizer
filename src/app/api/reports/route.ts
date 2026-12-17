import { NextResponse } from "next/server";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import { serializeEngineReport } from "@/lib/workloads/serialize";
import {
  buildEngineAssumptions,
  createCalculateReportSchema,
  toEngineWorkloads,
} from "@/lib/workloads/validation";

const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: Request) {
  try {
    const contentLength = request.headers.get("content-length");
    if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: "Request payload exceeds 64 KB limit." },
        { status: 413 }
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: "Request payload exceeds 64 KB limit." },
        { status: 413 }
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Malformed JSON request body." },
        { status: 400 }
      );
    }

    const catalog = await loadVerifiedCatalog();
    const allowedIds = new Set(catalog.models.map((m) => m.id));
    const schema = createCalculateReportSchema(allowedIds);
    const parsed = schema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Workload or assumptions validation failed.",
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 }
      );
    }

    const runDate = new Date().toISOString().slice(0, 10);
    const engineAssumptions = buildEngineAssumptions(parsed.data.assumptions);
    const engineWorkloads = toEngineWorkloads(parsed.data.workloads);

    const report = computeReport(
      catalog.models,
      engineWorkloads,
      engineAssumptions,
      runDate
    );

    return NextResponse.json(
      {
        runDate,
        report: serializeEngineReport(report),
        sanitizedWorkloads: engineWorkloads.map((w) => ({
          id: w.id,
          label: w.label,
          taskType: w.taskType,
          currentModelId: w.currentModelId,
          requestsPerMonth: w.requestsPerMonth,
          avgInputTokens: w.avgInputTokens,
          avgOutputTokens: w.avgOutputTokens,
          qualityRequirement: w.qualityRequirement,
          repeatedPrefixPct: w.repeatedPrefixPct,
          batchEligiblePct: w.batchEligiblePct,
        })),
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("POST /api/reports error:", err);
    return NextResponse.json(
      { error: "Failed to calculate cost optimization report." },
      { status: 500 }
    );
  }
}
