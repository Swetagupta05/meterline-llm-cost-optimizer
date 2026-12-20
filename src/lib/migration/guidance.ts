import type { WorkloadReport } from "@/lib/engine/types";
import type { TaskType } from "@/lib/workloads/validation";

export interface MigrationChecklistItem {
  category:
    | "Prompt structure"
    | "API parameters"
    | "Tool use / schema"
    | "Caching & batch"
    | "Evaluation";
  check: string;
  sourceLabel: string;
  sourceUrl: string;
}

export interface EvalTemplateRow {
  caseId: string;
  workloadLabel: string;
  taskType: string;
  currentModelId: string;
  targetModelId: string;
  focusCheck: string;
  inputSample: string;
  expectedCriteria: string;
  currentOutput: string;
  candidateOutput: string;
  latencyMs: string;
  passFail: string;
}

export interface WorkloadMigrationPlan {
  workloadId: string;
  workloadLabel: string;
  currentModelId: string;
  targetModelId: string;
  routedModelId: string | null;
  retainNotes: string[];
  changeNotes: string[];
  checks: MigrationChecklistItem[];
  evalSteps: string[];
  evalRows: EvalTemplateRow[];
}

interface ProviderDocRef {
  label: string;
  url: string;
}

function getProviderDocRef(modelId: string): ProviderDocRef {
  const host = modelId.split("::")[0]?.toLowerCase() ?? "";
  switch (host) {
    case "openai":
      return {
        label: "OpenAI Prompting & Reasoning Docs",
        url: "https://developers.openai.com/api/docs/guides/prompt-caching",
      };
    case "anthropic":
      return {
        label: "Anthropic Claude Prompt & Batch Docs",
        url: "https://platform.claude.com/docs/en/about-claude/pricing",
      };
    case "google":
      return {
        label: "Google Gemini Caching & Prompting Docs",
        url: "https://ai.google.dev/gemini-api/docs/caching",
      };
    case "deepseek":
      return {
        label: "DeepSeek API Docs & Rate Card",
        url: "https://api-docs.deepseek.com/quick_start/pricing/",
      };
    case "mistral":
      return {
        label: "Mistral Prompting & Caching Docs",
        url: "https://docs.mistral.ai/inference/conversations/advanced/prompt-caching",
      };
    case "groq":
      return {
        label: "Groq Prompt Caching & Batch Docs",
        url: "https://console.groq.com/docs/prompt-caching",
      };
    case "together":
      return {
        label: "Together AI Pricing & Serverless Docs",
        url: "https://www.together.ai/pricing",
      };
    default:
      return {
        label: "Verified Catalog Sources",
        url: "https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties",
      };
  }
}

function inferTaskTypeFromLabel(label: string): TaskType {
  const normalized = label.toLowerCase();
  if (normalized.includes("classification") || normalized.includes("extraction")) {
    return "classification_extraction";
  }
  if (normalized.includes("summari")) return "summarisation";
  if (normalized.includes("code")) return "code_generation";
  if (normalized.includes("rag") || normalized.includes("q&a")) return "rag_qa";
  if (normalized.includes("agent")) return "agentic_multi_step";
  return "chat";
}

function getTaskEvalCriteria(taskType: TaskType): {
  focusCheck: string;
  expectedCriteria: string;
  evalSteps: string[];
} {
  switch (taskType) {
    case "classification_extraction":
      return {
        focusCheck: "Field-level exact accuracy & strict JSON schema conformance",
        expectedCriteria: "100% valid JSON matching schema; >= 98% label parity vs baseline",
        evalSteps: [
          "Export 100–200 sanitized classification/extraction examples covering rare classes.",
          "Measure schema parse failure rate, required enum validity, and label agreement.",
          "Verify whether routed/downgraded output length matches strict downstream parsers.",
        ],
      };
    case "code_generation":
      return {
        focusCheck: "Unit test pass rate & compile/lint cleanliness",
        expectedCriteria: "Existing test suite passes; zero hallucinated imports or truncated diffs",
        evalSteps: [
          "Run existing repository/unit test suite on 30+ representative coding prompts.",
          "Compare tool call/edit reliability and max-output completion without truncation.",
          "Shadow or canary 5–10% of PRs/tasks before full cutover.",
        ],
      };
    case "rag_qa":
      return {
        focusCheck: "Groundedness, citation fidelity & abstention on missing context",
        expectedCriteria: "Citations map verbatim to retrieved chunks; zero unsupported claims",
        evalSteps: [
          "Test 50+ retrieved-context queries including negative controls where answer is absent.",
          "Verify long-context pricing thresholds and grounding fidelity vs baseline.",
          "Confirm stable system+context prefix placement if prompt caching is enabled.",
        ],
      };
    case "agentic_multi_step":
      return {
        focusCheck: "End-to-end task completion, tool call syntax & retry rate",
        expectedCriteria: "Valid tool arguments & completion rate within agreed latency/retry budget",
        evalSteps: [
          "Replay 30–50 multi-turn traces checking tool argument schemas and stop reasons.",
          "Compare retry/fallback rate and total tokens per successful completion (not per call).",
          "Gate cutover on zero regression in critical safety or tool-selection steps.",
        ],
      };
    case "summarisation":
      return {
        focusCheck: "Factual retention, key-point coverage & length compliance",
        expectedCriteria: "All critical facts preserved; zero fabricated numbers or cutoff summaries",
        evalSteps: [
          "Evaluate 50 representative long documents across min/max context sizes.",
          "Check factual consistency and output length bounds across target vs current.",
          "Route batch-eligible summarisation jobs to async 24h queues separately from live traffic.",
        ],
      };
    case "chat":
    default:
      return {
        focusCheck: "Instruction following, tone consistency & safety refusals",
        expectedCriteria: "Maintains product voice, format constraints, and P95 latency SLA",
        evalSteps: [
          "Replay 50+ anonymized conversation turns comparing instruction adherence.",
          "Check streaming behavior, role formatting, and cache prefix hit rate.",
          "Roll out to 10% canary traffic with automated rollback on user feedback dips.",
        ],
      };
  }
}

/**
 * Deterministically builds Stage 08 migration guidance and eval checklist rows
 * strictly from sanitized report workloads (no raw prompts, no PII, no LLM calls).
 */
export function buildMigrationPlans(
  workloads: readonly WorkloadReport[]
): WorkloadMigrationPlan[] {
  return workloads.map((w) => {
    const targetModelId = w.recommendedPrimaryModelId ?? w.currentModelId;
    const targetDoc = getProviderDocRef(targetModelId);
    const currentDoc = getProviderDocRef(w.currentModelId);
    const taskType = inferTaskTypeFromLabel(w.label);
    const taskEval = getTaskEvalCriteria(taskType);

    const samePrimary = targetModelId === w.currentModelId;
    const crossProvider =
      w.currentModelId.split("::")[0] !== targetModelId.split("::")[0];

    const retainNotes = [
      "Keep existing domain prompt constraints, schema field names, and business validation rules unchanged during initial A/B comparison.",
      "Keep sanitized regression fixtures completely separate from production secrets and test identical inputs across both models.",
    ];

    const changeNotes: string[] = [];
    if (samePrimary && !w.recommendedRoutedModelId && w.leversMicroUsd.caching === 0n && w.leversMicroUsd.batch === 0n) {
      changeNotes.push(
        `Retain ${w.currentModelId}; establish a baseline regression dataset so future price drops can be evaluated cleanly.`
      );
    } else {
      if (!samePrimary) {
        changeNotes.push(
          `Test migrating primary traffic from ${w.currentModelId} to ${targetModelId}${crossProvider ? " (cross-provider SDK/API parameter verification required)" : ""}.`
        );
      }
      if (w.recommendedRoutedModelId) {
        changeNotes.push(
          `Introduce a deterministic lightweight classifier/router sending simple traffic to ${w.recommendedRoutedModelId} while keeping complex cases on ${targetModelId}.`
        );
      }
      if (w.leversMicroUsd.caching > 0n) {
        changeNotes.push(
          "Place static system instructions and shared few-shot/context blocks at the exact start of prompts before variable user turns to maximize cache prefix hits."
        );
      }
      if (w.leversMicroUsd.batch > 0n) {
        changeNotes.push(
          "Move asynchronous 24-hour-tolerant workloads onto the provider's official Batch API queue cleanly isolated from synchronous paths."
        );
      }
    }

    const checks: MigrationChecklistItem[] = [
      {
        category: "Prompt structure",
        check: crossProvider
          ? "Normalize system/developer roles, XML/Markdown delimiters, and explicit stop sequences for the target model family."
          : "Verify prompt delimiters and remove explicit step-by-step CoT instructions if switching onto a reasoning/direct model.",
        sourceLabel: targetDoc.label,
        sourceUrl: targetDoc.url,
      },
      {
        category: "API parameters",
        check:
          "Audit temperature, max_output_tokens, reasoning effort, and finish_reason handling across current vs target SDK payloads.",
        sourceLabel: currentDoc.label,
        sourceUrl: currentDoc.url,
      },
      {
        category: "Tool use / schema",
        check:
          "Validate strict JSON schema subset compatibility and function-calling argument types against verified endpoint capabilities.",
        sourceLabel: targetDoc.label,
        sourceUrl: targetDoc.url,
      },
      {
        category: "Caching & batch",
        check:
          w.leversMicroUsd.caching > 0n || w.leversMicroUsd.batch > 0n
            ? "Pin stable prompt prefix above model minimum cache threshold, track cache_read/cache_write tokens, and verify batch 24h SLA."
            : "Confirm uncached list billing limits and monitor token ratios per call.",
        sourceLabel: targetDoc.label,
        sourceUrl: targetDoc.url,
      },
      {
        category: "Evaluation",
        check: taskEval.focusCheck,
        sourceLabel: "Sanitized Replay Baseline",
        sourceUrl: targetDoc.url,
      },
    ];

    const evalRows: EvalTemplateRow[] = [
      {
        caseId: `${w.id}-case-01`,
        workloadLabel: w.label,
        taskType,
        currentModelId: w.currentModelId,
        targetModelId,
        focusCheck: taskEval.focusCheck,
        inputSample: "[Sanitized production input example #1]",
        expectedCriteria: taskEval.expectedCriteria,
        currentOutput: "",
        candidateOutput: "",
        latencyMs: "",
        passFail: "PENDING",
      },
      {
        caseId: `${w.id}-case-02`,
        workloadLabel: w.label,
        taskType,
        currentModelId: w.currentModelId,
        targetModelId,
        focusCheck: "Edge case / long-context / schema boundary verification",
        inputSample: "[Sanitized boundary or error-handling input #2]",
        expectedCriteria:
          "Graceful handling without schema error, truncation, or unsupported tool calls",
        currentOutput: "",
        candidateOutput: "",
        latencyMs: "",
        passFail: "PENDING",
      },
    ];

    return {
      workloadId: w.id,
      workloadLabel: w.label,
      currentModelId: w.currentModelId,
      targetModelId,
      routedModelId: w.recommendedRoutedModelId,
      retainNotes,
      changeNotes,
      checks,
      evalSteps: taskEval.evalSteps,
      evalRows,
    };
  });
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportMigrationPlansCsv(
  plans: readonly WorkloadMigrationPlan[]
): string {
  const headers = [
    "case_id",
    "workload",
    "task_type",
    "current_model",
    "target_model",
    "focus_check",
    "input_sample",
    "expected_criteria",
    "current_output",
    "candidate_output",
    "latency_ms",
    "pass_fail",
  ];
  const lines = [headers.join(",")];
  for (const plan of plans) {
    for (const row of plan.evalRows) {
      lines.push(
        [
          row.caseId,
          row.workloadLabel,
          row.taskType,
          row.currentModelId,
          row.targetModelId,
          row.focusCheck,
          row.inputSample,
          row.expectedCriteria,
          row.currentOutput,
          row.candidateOutput,
          row.latencyMs,
          row.passFail,
        ]
          .map(escapeCsvCell)
          .join(",")
      );
    }
  }
  return lines.join("\n");
}

export function exportMigrationPlansMarkdown(
  plans: readonly WorkloadMigrationPlan[]
): string {
  const sections: string[] = [
    "# Meterline Deterministic Migration & Evaluation Checklist",
    "",
    "_Generated from sanitized workload metadata only (no prompts, tool payloads, or PII)._",
    "",
  ];

  for (const plan of plans) {
    sections.push(`## ${plan.workloadLabel}`);
    sections.push(`- **Current Model:** \`${plan.currentModelId}\``);
    sections.push(`- **Target Primary Model:** \`${plan.targetModelId}\``);
    if (plan.routedModelId) {
      sections.push(`- **Routed Easy-Traffic Model:** \`${plan.routedModelId}\``);
    }
    sections.push("");
    sections.push("### Transition Checks");
    for (const item of plan.checks) {
      sections.push(
        `- **${item.category}:** ${item.check} ([${item.sourceLabel}](${item.sourceUrl}))`
      );
    }
    sections.push("");
    sections.push("### Recommended Evaluation Sequence");
    plan.evalSteps.forEach((step, idx) => {
      sections.push(`${idx + 1}. ${step}`);
    });
    sections.push("");
  }

  return sections.join("\n");
}
