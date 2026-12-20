import type { ExtractedFieldSources, FieldSource } from "@/lib/intake/schema";
import type { VerifiedCatalogEntry } from "@/lib/pricing/verified-schema";
import {
  MAX_WORKLOADS,
  QualityRequirementSchema,
  TaskTypeSchema,
  type ManualWorkloadFormValues,
  type QualityRequirement,
  type TaskType,
} from "./validation";

export const MAX_USAGE_CSV_BYTES = 256 * 1024;
export const MAX_USAGE_CSV_ROWS = 2_000;

export interface CsvImportResult {
  workloads: ManualWorkloadFormValues[];
  fieldSources: ExtractedFieldSources[];
  detectedFormat: "openai_console" | "anthropic_console" | "generic_usage";
  rowCount: number;
  unmatchedModels: string[];
  truncatedGroupCount: number;
  summaryNotes: string[];
}

export class CsvImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CsvImportError";
  }
}

export const SAMPLE_USAGE_CSV = [
  "provider,model,requests_per_month,avg_input_tokens,avg_output_tokens,task_type,repeated_prefix_pct,batch_eligible_pct",
  "anthropic,claude-opus-5-5,180000,2400,450,rag_qa,65,20",
  "openai,gpt-6.3-astra,300000,1500,220,classification_extraction,50,80",
].join("\n");

/**
 * Parses RFC-4180 CSV text cleanly without executing formulas or external evals.
 */
function parseCsvRows(rawText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const text = rawText.replace(/^\uFEFF/, "");

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") {
        i += 1;
      }
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }

    if (rows.length > MAX_USAGE_CSV_ROWS + 1) {
      throw new CsvImportError(
        `CSV exceeds maximum supported row limit (${MAX_USAGE_CSV_ROWS} data rows). Aggregate rows by model or split the export.`
      );
    }
  }

  if (inQuotes) {
    throw new CsvImportError("Malformed CSV: unclosed quoted field.");
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows;
}

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseNonNegativeNumber(raw: string | undefined): number | null {
  if (!raw || raw.trim() === "") return null;
  const cleaned = raw.replaceAll(",", "").trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function clampInt(value: number, min: number, max: number): number {
  const rounded = Math.round(value);
  return Math.max(min, Math.min(max, rounded));
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 100) / 100));
}

/**
 * Resolves a CSV model string against the verified catalog only (exact ID, exact modelId,
 * or dated-snapshot prefix match). Never guesses an uncatalogued model.
 */
function resolveCatalogOfferingId(
  rawModel: string,
  rawProvider: string,
  catalog: readonly VerifiedCatalogEntry[]
): { offeringId: string; source: FieldSource } {
  const modelClean = rawModel.trim().toLowerCase();
  const provClean = rawProvider.trim().toLowerCase();
  if (!modelClean) {
    return { offeringId: "", source: "unknown" };
  }

  // 1. Exact composite catalog ID match (`openai::gpt-6.2-sol`)
  const exactComposite = catalog.find((c) => c.id.toLowerCase() === modelClean);
  if (exactComposite) {
    return { offeringId: exactComposite.id, source: "explicit" };
  }

  // 2. Exact modelId match, preferring matching provider/host when specified
  const exactModelMatches = catalog.filter(
    (c) => c.modelId.toLowerCase() === modelClean
  );
  if (exactModelMatches.length === 1) {
    return { offeringId: exactModelMatches[0]!.id, source: "explicit" };
  }
  if (exactModelMatches.length > 1 && provClean) {
    const provMatch = exactModelMatches.find(
      (c) =>
        c.hostProvider.toLowerCase() === provClean ||
        c.creator.toLowerCase() === provClean
    );
    if (provMatch) {
      return { offeringId: provMatch.id, source: "explicit" };
    }
  }

  // 3. Version-suffix strip match (e.g. `claude-opus-5-5-20261101` -> `claude-opus-5-5`)
  const prefixMatches = catalog.filter((c) => {
    const base = c.modelId.toLowerCase();
    return (
      modelClean.startsWith(`${base}-`) ||
      modelClean.startsWith(`${base}@`) ||
      modelClean.startsWith(`${base}:`)
    );
  });
  if (prefixMatches.length === 1) {
    return { offeringId: prefixMatches[0]!.id, source: "inferred" };
  }
  if (prefixMatches.length > 1 && provClean) {
    const provMatch = prefixMatches.find(
      (c) =>
        c.hostProvider.toLowerCase() === provClean ||
        c.creator.toLowerCase() === provClean
    );
    if (provMatch) {
      return { offeringId: provMatch.id, source: "inferred" };
    }
  }

  return { offeringId: "", source: "unknown" };
}

interface AggregatedBucket {
  rawModel: string;
  rawProvider: string;
  taskType: TaskType;
  taskSource: FieldSource;
  qualityRequirement: QualityRequirement;
  qualitySource: FieldSource;
  totalRequests: number;
  requestsSource: FieldSource;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCachedTokens: number;
  explicitPrefixPctSum: number;
  explicitPrefixCount: number;
  explicitBatchPctSum: number;
  explicitBatchCount: number;
  explicitExistingBatchPctSum: number;
  explicitExistingBatchCount: number;
  explicitToolsCount: number;
  explicitJsonCount: number;
}

/**
 * Deterministically parses OpenAI Console, Anthropic Console, or generic Meterline usage CSVs
 * into bounded editable workload drafts (`1..5`) ready for user confirmation.
 */
export function parseUsageCsvToWorkloads(
  csvText: string,
  catalog: readonly VerifiedCatalogEntry[]
): CsvImportResult {
  const byteLength = new TextEncoder().encode(csvText).byteLength;
  if (byteLength === 0 || csvText.trim().length === 0) {
    throw new CsvImportError("Uploaded CSV file is empty.");
  }
  if (byteLength > MAX_USAGE_CSV_BYTES) {
    throw new CsvImportError(
      `CSV file exceeds maximum ${Math.round(MAX_USAGE_CSV_BYTES / 1024)} KB size limit.`
    );
  }

  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new CsvImportError(
      "CSV must include a header row and at least one usage data row."
    );
  }

  const headers = rows[0]!.map(normalizeHeader);
  const colIndex = (candidates: string[]): number => {
    for (const c of candidates) {
      const idx = headers.indexOf(c);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxModel = colIndex(["model", "model_id", "model_name", "offering_id"]);
  if (idxModel === -1) {
    throw new CsvImportError(
      "Unsupported CSV header: missing a 'model' / 'model_id' column (expected OpenAI, Anthropic, or Meterline usage export)."
    );
  }

  const idxProvider = colIndex(["provider", "host_provider", "creator"]);
  const idxRequests = colIndex([
    "requests_per_month",
    "n_requests",
    "requests",
    "request_count",
    "num_requests",
    "calls",
  ]);
  const idxAvgIn = colIndex(["avg_input_tokens", "mean_input_tokens"]);
  const idxAvgOut = colIndex(["avg_output_tokens", "mean_output_tokens"]);
  const idxTotalIn = colIndex([
    "n_context_tokens_total",
    "input_tokens",
    "prompt_tokens",
    "context_tokens",
  ]);
  const idxTotalOut = colIndex([
    "n_generated_tokens_total",
    "output_tokens",
    "completion_tokens",
    "generated_tokens",
  ]);
  const idxCached = colIndex([
    "cache_read_input_tokens",
    "n_cached_context_tokens_total",
    "cached_tokens",
    "cached_input_tokens",
  ]);
  const idxCacheWrite = colIndex([
    "cache_creation_input_tokens",
    "cache_write_tokens",
  ]);
  const idxTaskType = colIndex(["task_type", "task"]);
  const idxQuality = colIndex(["quality_requirement", "quality"]);
  const idxPrefixPct = colIndex(["repeated_prefix_pct", "prefix_pct"]);
  const idxBatchPct = colIndex(["batch_eligible_pct", "batch_pct"]);
  const idxExistBatchPct = colIndex(["existing_batch_pct"]);
  const idxTools = colIndex(["requires_tool_calling", "tool_calling"]);
  const idxStrictJson = colIndex(["requires_strict_json", "strict_json"]);

  if (idxAvgIn === -1 && idxTotalIn === -1) {
    throw new CsvImportError(
      "CSV is missing input token columns (expected 'n_context_tokens_total', 'input_tokens', or 'avg_input_tokens')."
    );
  }
  if (idxAvgOut === -1 && idxTotalOut === -1) {
    throw new CsvImportError(
      "CSV is missing output token columns (expected 'n_generated_tokens_total', 'output_tokens', or 'avg_output_tokens')."
    );
  }

  let detectedFormat: CsvImportResult["detectedFormat"] = "generic_usage";
  if (headers.includes("n_context_tokens_total") || headers.includes("n_requests")) {
    detectedFormat = "openai_console";
  } else if (
    headers.includes("cache_read_input_tokens") ||
    headers.includes("cache_creation_input_tokens")
  ) {
    detectedFormat = "anthropic_console";
  }

  const buckets = new Map<string, AggregatedBucket>();
  let skippedZeroRows = 0;

  for (let r = 1; r < rows.length; r += 1) {
    const cells = rows[r]!;
    const rawModel = (cells[idxModel] ?? "")
      .replace(/[\u0000-\u001F\u007F]/g, "")
      .trim();
    if (!rawModel) {
      skippedZeroRows += 1;
      continue;
    }
    const rawProvider =
      idxProvider !== -1
        ? (cells[idxProvider] ?? "").replace(/[\u0000-\u001F\u007F]/g, "").trim()
        : "";

    const rawReqCell = idxRequests !== -1 ? (cells[idxRequests] ?? "").trim() : "";
    const rawReqVal =
      idxRequests !== -1 ? parseNonNegativeNumber(rawReqCell) : null;
    if (idxRequests !== -1 && rawReqCell !== "" && rawReqVal === null) {
      skippedZeroRows += 1;
      continue;
    }
    const reqCount = rawReqVal !== null ? Math.round(rawReqVal) : 1;
    const reqSource: FieldSource = rawReqVal !== null ? "explicit" : "inferred";

    const rowAvgIn = idxAvgIn !== -1 ? parseNonNegativeNumber(cells[idxAvgIn]) : null;
    const rowAvgOut = idxAvgOut !== -1 ? parseNonNegativeNumber(cells[idxAvgOut]) : null;
    const rowTotalIn = idxTotalIn !== -1 ? parseNonNegativeNumber(cells[idxTotalIn]) : null;
    const rowTotalOut = idxTotalOut !== -1 ? parseNonNegativeNumber(cells[idxTotalOut]) : null;

    const cachedRead = idxCached !== -1 ? (parseNonNegativeNumber(cells[idxCached]) ?? 0) : 0;
    const cacheWrite =
      idxCacheWrite !== -1 ? (parseNonNegativeNumber(cells[idxCacheWrite]) ?? 0) : 0;

    const inputTokensForRow =
      rowAvgIn !== null
        ? rowAvgIn * Math.max(1, reqCount)
        : (rowTotalIn ?? 0) + (detectedFormat === "anthropic_console" ? cachedRead + cacheWrite : 0);
    const outputTokensForRow =
      rowAvgOut !== null ? rowAvgOut * Math.max(1, reqCount) : rowTotalOut ?? 0;

    if (reqCount <= 0 || inputTokensForRow <= 0 || outputTokensForRow <= 0) {
      skippedZeroRows += 1;
      continue;
    }

    let taskType: TaskType = "chat";
    let taskSource: FieldSource = "inferred";
    if (idxTaskType !== -1 && cells[idxTaskType]) {
      const parsedTask = TaskTypeSchema.safeParse(cells[idxTaskType]!.trim().toLowerCase());
      if (parsedTask.success) {
        taskType = parsedTask.data;
        taskSource = "explicit";
      }
    }

    let qualityRequirement: QualityRequirement = "good_enough";
    let qualitySource: FieldSource = "inferred";
    if (idxQuality !== -1 && cells[idxQuality]) {
      const parsedQual = QualityRequirementSchema.safeParse(
        cells[idxQuality]!.trim().toLowerCase()
      );
      if (parsedQual.success) {
        qualityRequirement = parsedQual.data;
        qualitySource = "explicit";
      }
    }

    const bucketKey = `${rawProvider.toLowerCase()}::${rawModel.toLowerCase()}::${taskType}`;
    const existing = buckets.get(bucketKey);

    const prefixPct = idxPrefixPct !== -1 ? parseNonNegativeNumber(cells[idxPrefixPct]) : null;
    const batchPct = idxBatchPct !== -1 ? parseNonNegativeNumber(cells[idxBatchPct]) : null;
    const existBatchPct =
      idxExistBatchPct !== -1 ? parseNonNegativeNumber(cells[idxExistBatchPct]) : null;
    const reqTool =
      idxTools !== -1 && cells[idxTools]?.trim().toLowerCase() === "true" ? 1 : 0;
    const reqJson =
      idxStrictJson !== -1 && cells[idxStrictJson]?.trim().toLowerCase() === "true" ? 1 : 0;

    if (!existing) {
      buckets.set(bucketKey, {
        rawModel,
        rawProvider,
        taskType,
        taskSource,
        qualityRequirement,
        qualitySource,
        totalRequests: reqCount,
        requestsSource: reqSource,
        totalInputTokens: inputTokensForRow,
        totalOutputTokens: outputTokensForRow,
        totalCachedTokens: cachedRead,
        explicitPrefixPctSum: prefixPct ?? 0,
        explicitPrefixCount: prefixPct !== null ? 1 : 0,
        explicitBatchPctSum: batchPct ?? 0,
        explicitBatchCount: batchPct !== null ? 1 : 0,
        explicitExistingBatchPctSum: existBatchPct ?? 0,
        explicitExistingBatchCount: existBatchPct !== null ? 1 : 0,
        explicitToolsCount: reqTool,
        explicitJsonCount: reqJson,
      });
    } else {
      existing.totalRequests += reqCount;
      existing.totalInputTokens += inputTokensForRow;
      existing.totalOutputTokens += outputTokensForRow;
      existing.totalCachedTokens += cachedRead;
      if (prefixPct !== null) {
        existing.explicitPrefixPctSum += prefixPct;
        existing.explicitPrefixCount += 1;
      }
      if (batchPct !== null) {
        existing.explicitBatchPctSum += batchPct;
        existing.explicitBatchCount += 1;
      }
      if (existBatchPct !== null) {
        existing.explicitExistingBatchPctSum += existBatchPct;
        existing.explicitExistingBatchCount += 1;
      }
      existing.explicitToolsCount += reqTool;
      existing.explicitJsonCount += reqJson;
    }
  }

  if (buckets.size === 0) {
    throw new CsvImportError(
      "No valid positive-volume rows found in CSV (require positive requests and input/output tokens)."
    );
  }

  const sortedBuckets = Array.from(buckets.values()).sort(
    (a, b) =>
      b.totalInputTokens +
      b.totalOutputTokens -
      (a.totalInputTokens + a.totalOutputTokens)
  );

  const truncatedGroupCount = Math.max(0, sortedBuckets.length - MAX_WORKLOADS);
  const selectedBuckets = sortedBuckets.slice(0, MAX_WORKLOADS);

  const workloads: ManualWorkloadFormValues[] = [];
  const fieldSources: ExtractedFieldSources[] = [];
  const unmatchedModels: string[] = [];

  for (const bucket of selectedBuckets) {
    const { offeringId, source: modelSource } = resolveCatalogOfferingId(
      bucket.rawModel,
      bucket.rawProvider,
      catalog
    );
    if (!offeringId && !unmatchedModels.includes(bucket.rawModel)) {
      unmatchedModels.push(bucket.rawModel);
    }

    const req = clampInt(bucket.totalRequests, 1, 100_000_000);
    const avgIn = clampInt(bucket.totalInputTokens / bucket.totalRequests, 1, 2_000_000);
    const avgOut = clampInt(bucket.totalOutputTokens / bucket.totalRequests, 1, 200_000);

    const inferredCacheHitPct =
      bucket.totalCachedTokens > 0 && bucket.totalInputTokens > 0
        ? clampPct((bucket.totalCachedTokens / bucket.totalInputTokens) * 100)
        : 0;

    const repeatedPrefixPct =
      bucket.explicitPrefixCount > 0
        ? clampPct(bucket.explicitPrefixPctSum / bucket.explicitPrefixCount)
        : inferredCacheHitPct > 0
          ? inferredCacheHitPct
          : 0;

    const existingBatchPct =
      bucket.explicitExistingBatchCount > 0
        ? clampPct(
            bucket.explicitExistingBatchPctSum / bucket.explicitExistingBatchCount
          )
        : 0;

    const batchEligiblePctRaw =
      bucket.explicitBatchCount > 0
        ? clampPct(bucket.explicitBatchPctSum / bucket.explicitBatchCount)
        : 0;
    const batchEligiblePct = Math.max(batchEligiblePctRaw, existingBatchPct);

    workloads.push({
      offeringId,
      taskType: bucket.taskType,
      qualityRequirement: bucket.qualityRequirement,
      requestsPerMonth: req,
      avgInputTokens: avgIn,
      avgOutputTokens: avgOut,
      repeatedPrefixPct,
      batchEligiblePct,
      requiresToolCalling: bucket.explicitToolsCount > 0,
      requiresStrictJson: bucket.explicitJsonCount > 0,
      existingCacheHitPct: inferredCacheHitPct,
      existingBatchPct,
    });

    fieldSources.push({
      offeringId: modelSource,
      taskType: bucket.taskSource,
      qualityRequirement: bucket.qualitySource,
      requestsPerMonth: bucket.requestsSource,
      avgInputTokens: "explicit",
      avgOutputTokens: "explicit",
      repeatedPrefixPct:
        bucket.explicitPrefixCount > 0 || inferredCacheHitPct > 0
          ? "inferred"
          : "unknown",
      batchEligiblePct: bucket.explicitBatchCount > 0 ? "explicit" : "unknown",
      requiresToolCalling: idxTools !== -1 ? "explicit" : "unknown",
      requiresStrictJson: idxStrictJson !== -1 ? "explicit" : "unknown",
    });
  }

  const summaryNotes: string[] = [];
  if (skippedZeroRows > 0) {
    summaryNotes.push(`Skipped ${skippedZeroRows} zero-volume or empty CSV row(s).`);
  }
  if (truncatedGroupCount > 0) {
    summaryNotes.push(
      `Kept top ${MAX_WORKLOADS} model/task groups by token volume (${truncatedGroupCount} smaller group(s) omitted due to the ${MAX_WORKLOADS}-workload cap).`
    );
  }
  if (unmatchedModels.length > 0) {
    summaryNotes.push(
      `${unmatchedModels.length} CSV model(s) not in verified catalog (${unmatchedModels.join(", ")}) — choose a verified catalog model below before calculating.`
    );
  }

  return {
    workloads,
    fieldSources,
    detectedFormat,
    rowCount: rows.length - 1,
    unmatchedModels,
    truncatedGroupCount,
    summaryNotes,
  };
}
