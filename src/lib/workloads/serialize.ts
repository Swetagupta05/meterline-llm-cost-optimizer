import type {
  EngineReport,
  EngineReportTotals,
  LeverBreakdownMicroUsd,
  WorkloadReport,
} from "@/lib/engine/types";

export interface SerializedLeverBreakdown {
  routing: string;
  downgrade: string;
  caching: string;
  batch: string;
  meterline20Pct: string;
}

export interface SerializedWorkloadReport
  extends Omit<
    WorkloadReport,
    | "listReferenceMicroUsd"
    | "currentMonthlyMicroUsd"
    | "afterRoutingMicroUsd"
    | "afterDowngradeMicroUsd"
    | "afterCachingMicroUsd"
    | "afterBatchMicroUsd"
    | "independentOptimizedMonthlyMicroUsd"
    | "finalMonthlyMicroUsd"
    | "monthlySavingsMicroUsd"
    | "annualSavingsMicroUsd"
    | "leversMicroUsd"
    | "qualifiedAlternatives"
  > {
  listReferenceMicroUsd: string;
  currentMonthlyMicroUsd: string;
  afterRoutingMicroUsd: string;
  afterDowngradeMicroUsd: string;
  afterCachingMicroUsd: string;
  afterBatchMicroUsd: string;
  independentOptimizedMonthlyMicroUsd: string;
  finalMonthlyMicroUsd: string;
  monthlySavingsMicroUsd: string;
  annualSavingsMicroUsd: string;
  leversMicroUsd: SerializedLeverBreakdown;
  qualifiedAlternatives: Array<
    Omit<WorkloadReport["qualifiedAlternatives"][number], "primaryMonthlyMicroUsd"> & {
      primaryMonthlyMicroUsd: string;
    }
  >;
}

export interface SerializedEngineTotals
  extends Omit<
    EngineReportTotals,
    | "listReferenceMicroUsd"
    | "currentMonthlyMicroUsd"
    | "afterRoutingMicroUsd"
    | "afterDowngradeMicroUsd"
    | "afterCachingMicroUsd"
    | "afterBatchMicroUsd"
    | "independentOptimizedMonthlyMicroUsd"
    | "finalMonthlyMicroUsd"
    | "monthlySavingsMicroUsd"
    | "annualSavingsMicroUsd"
    | "leversMicroUsd"
  > {
  listReferenceMicroUsd: string;
  currentMonthlyMicroUsd: string;
  afterRoutingMicroUsd: string;
  afterDowngradeMicroUsd: string;
  afterCachingMicroUsd: string;
  afterBatchMicroUsd: string;
  independentOptimizedMonthlyMicroUsd: string;
  finalMonthlyMicroUsd: string;
  monthlySavingsMicroUsd: string;
  annualSavingsMicroUsd: string;
  leversMicroUsd: SerializedLeverBreakdown;
}

export interface SerializedEngineReport
  extends Omit<EngineReport, "workloads" | "totals"> {
  workloads: SerializedWorkloadReport[];
  totals: SerializedEngineTotals;
}

function serializeLevers(levers: LeverBreakdownMicroUsd): SerializedLeverBreakdown {
  return {
    routing: levers.routing.toString(),
    downgrade: levers.downgrade.toString(),
    caching: levers.caching.toString(),
    batch: levers.batch.toString(),
    meterline20Pct: levers.meterline20Pct.toString(),
  };
}

function deserializeLevers(levers: SerializedLeverBreakdown): LeverBreakdownMicroUsd {
  return {
    routing: BigInt(levers.routing),
    downgrade: BigInt(levers.downgrade),
    caching: BigInt(levers.caching),
    batch: BigInt(levers.batch),
    meterline20Pct: BigInt(levers.meterline20Pct),
  };
}

export function serializeEngineReport(
  report: EngineReport
): SerializedEngineReport {
  return {
    ...report,
    workloads: report.workloads.map((w) => ({
      ...w,
      listReferenceMicroUsd: w.listReferenceMicroUsd.toString(),
      currentMonthlyMicroUsd: w.currentMonthlyMicroUsd.toString(),
      afterRoutingMicroUsd: w.afterRoutingMicroUsd.toString(),
      afterDowngradeMicroUsd: w.afterDowngradeMicroUsd.toString(),
      afterCachingMicroUsd: w.afterCachingMicroUsd.toString(),
      afterBatchMicroUsd: w.afterBatchMicroUsd.toString(),
      independentOptimizedMonthlyMicroUsd:
        w.independentOptimizedMonthlyMicroUsd.toString(),
      finalMonthlyMicroUsd: w.finalMonthlyMicroUsd.toString(),
      monthlySavingsMicroUsd: w.monthlySavingsMicroUsd.toString(),
      annualSavingsMicroUsd: w.annualSavingsMicroUsd.toString(),
      leversMicroUsd: serializeLevers(w.leversMicroUsd),
      qualifiedAlternatives: w.qualifiedAlternatives.map((alt) => ({
        ...alt,
        primaryMonthlyMicroUsd: alt.primaryMonthlyMicroUsd.toString(),
      })),
    })),
    totals: {
      ...report.totals,
      listReferenceMicroUsd: report.totals.listReferenceMicroUsd.toString(),
      currentMonthlyMicroUsd: report.totals.currentMonthlyMicroUsd.toString(),
      afterRoutingMicroUsd: report.totals.afterRoutingMicroUsd.toString(),
      afterDowngradeMicroUsd: report.totals.afterDowngradeMicroUsd.toString(),
      afterCachingMicroUsd: report.totals.afterCachingMicroUsd.toString(),
      afterBatchMicroUsd: report.totals.afterBatchMicroUsd.toString(),
      independentOptimizedMonthlyMicroUsd:
        report.totals.independentOptimizedMonthlyMicroUsd.toString(),
      finalMonthlyMicroUsd: report.totals.finalMonthlyMicroUsd.toString(),
      monthlySavingsMicroUsd: report.totals.monthlySavingsMicroUsd.toString(),
      annualSavingsMicroUsd: report.totals.annualSavingsMicroUsd.toString(),
      leversMicroUsd: serializeLevers(report.totals.leversMicroUsd),
    },
  };
}

export function deserializeEngineReport(
  serialized: SerializedEngineReport
): EngineReport {
  return {
    ...serialized,
    workloads: serialized.workloads.map((w) => ({
      ...w,
      listReferenceMicroUsd: BigInt(w.listReferenceMicroUsd),
      currentMonthlyMicroUsd: BigInt(w.currentMonthlyMicroUsd),
      afterRoutingMicroUsd: BigInt(w.afterRoutingMicroUsd),
      afterDowngradeMicroUsd: BigInt(w.afterDowngradeMicroUsd),
      afterCachingMicroUsd: BigInt(w.afterCachingMicroUsd),
      afterBatchMicroUsd: BigInt(w.afterBatchMicroUsd),
      independentOptimizedMonthlyMicroUsd: BigInt(
        w.independentOptimizedMonthlyMicroUsd
      ),
      finalMonthlyMicroUsd: BigInt(w.finalMonthlyMicroUsd),
      monthlySavingsMicroUsd: BigInt(w.monthlySavingsMicroUsd),
      annualSavingsMicroUsd: BigInt(w.annualSavingsMicroUsd),
      leversMicroUsd: deserializeLevers(w.leversMicroUsd),
      qualifiedAlternatives: w.qualifiedAlternatives.map((alt) => ({
        ...alt,
        primaryMonthlyMicroUsd: BigInt(alt.primaryMonthlyMicroUsd),
      })),
    })),
    totals: {
      ...serialized.totals,
      listReferenceMicroUsd: BigInt(serialized.totals.listReferenceMicroUsd),
      currentMonthlyMicroUsd: BigInt(serialized.totals.currentMonthlyMicroUsd),
      afterRoutingMicroUsd: BigInt(serialized.totals.afterRoutingMicroUsd),
      afterDowngradeMicroUsd: BigInt(serialized.totals.afterDowngradeMicroUsd),
      afterCachingMicroUsd: BigInt(serialized.totals.afterCachingMicroUsd),
      afterBatchMicroUsd: BigInt(serialized.totals.afterBatchMicroUsd),
      independentOptimizedMonthlyMicroUsd: BigInt(
        serialized.totals.independentOptimizedMonthlyMicroUsd
      ),
      finalMonthlyMicroUsd: BigInt(serialized.totals.finalMonthlyMicroUsd),
      monthlySavingsMicroUsd: BigInt(serialized.totals.monthlySavingsMicroUsd),
      annualSavingsMicroUsd: BigInt(serialized.totals.annualSavingsMicroUsd),
      leversMicroUsd: deserializeLevers(serialized.totals.leversMicroUsd),
    },
  };
}
