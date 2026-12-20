import { afterEach, describe, expect, it, vi } from "vitest";
import { computeReport } from "@/lib/engine";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";
import {
  BudgetReservationConflictError,
  BudgetSettlementConflictError,
  BudgetValidationError,
  DEFAULT_DAILY_BUDGET_CAP_MICRO_USD,
  MAX_PER_CALL_INTAKE_RESERVE_MICRO_USD,
  MAX_RESERVE_RETRY_ATTEMPTS,
  MAX_SETTLE_RETRY_ATTEMPTS,
  reserveDailyLlmBudget,
  setBudgetLedgerForTests,
  settleOrReleaseDailyBudget,
} from "@/lib/server/budget-ledger";
import {
  IntakeModelConfigError,
  resolveVerifiedIntakeModelPolicy,
} from "@/lib/server/openrouter-intake";
import { pingSupabaseHealth, setHealthDbPingForTests } from "@/lib/server/health";
import {
  findExistingLead,
  setLeadsStoreForTests,
  updateLeadEmailStatus,
  upsertLeadRecord,
  type LeadRowRecord,
} from "@/lib/server/leads-store";
import {
  enforceKeyedRateLimit,
  enforcePerIpRateLimit,
  setRateLimiterForTests,
} from "@/lib/server/rate-limit";
import {
  buildSanitizedWorkloadSnapshots,
  buildSnapshotInsertRow,
  getPublicReportById,
  saveReportSnapshot,
  setReportsStoreForTests,
  type ReportSnapshotRecord,
} from "@/lib/server/reports-store";
import {
  setSupabaseAdminClientForTests,
  type SupabaseAdminClientFactory,
} from "@/lib/supabase/admin";
import { serializeEngineReport } from "@/lib/workloads/serialize";
import {
  buildEngineAssumptions,
  DEFAULT_EDITABLE_ASSUMPTIONS,
  toEngineWorkloads,
  type ManualWorkloadFormValues,
} from "@/lib/workloads/validation";

/**
 * In-memory Postgres transaction simulator matching `0005_budget_idempotency.sql`
 * (`reserve_daily_llm_budget_v2` & `settle_or_release_daily_budget`) including
 * row-level serialization, duplicate reservation/settlement ID barriers, overrun accounting,
 * and optional transient transport ACK-drop injection after DB commit.
 */
function createSimulatedBudgetPostgres(options?: {
  capMicroUsd?: number;
  failReserveAckAfterCommitCount?: number;
  failAckAfterCommitCount?: number;
}) {
  const cap = options?.capMicroUsd ?? DEFAULT_DAILY_BUDGET_CAP_MICRO_USD;
  let remainingReserveAckDrops = options?.failReserveAckAfterCommitCount ?? 0;
  let remainingAckDrops = options?.failAckAfterCommitCount ?? 0;

  const days = new Map<
    string,
    { reserved_micro_usd: number; spent_micro_usd: number; cap_micro_usd: number }
  >();
  const reservations = new Map<
    string,
    {
      utc_day: string;
      reserved_micro_usd: number;
      spent_micro_usd: number;
      status: "reserved" | "settled" | "released" | "kept_conservative";
    }
  >();

  // Mutex queue simulating Postgres FOR UPDATE serialization on budget_ledger
  let lockChain = Promise.resolve();
  const withDayLock = async <T>(fn: () => Promise<T> | T): Promise<T> => {
    const run = lockChain.then(() => fn());
    lockChain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  const clientFactory: SupabaseAdminClientFactory = () =>
    ({
      rpc: (fnName: string, params: Record<string, unknown>) =>
        withDayLock(async () => {
          if (fnName === "reserve_daily_llm_budget_v2") {
            if (params.p_utc_day == null) {
              return { data: null, error: { code: "22023" } };
            }
            const reservationId = String(params.p_reservation_id);
            const utcDay = String(params.p_utc_day);
            const reserveAmt = Number(params.p_reserve_micro_usd);
            const capAmt = Math.min(Number(params.p_cap_micro_usd), cap);

            const ledger = days.get(utcDay) ?? {
              reserved_micro_usd: 0,
              spent_micro_usd: 0,
              cap_micro_usd: capAmt,
            };
            days.set(utcDay, ledger);

            const existing = reservations.get(reservationId);
            if (existing) {
              if (existing.reserved_micro_usd !== reserveAmt) {
                return { data: null, error: { code: "22023" } };
              }
              return {
                data: [
                  {
                    reserved: existing.status === "reserved",
                    reservation_id: reservationId,
                    already_exists: true,
                    total_reserved_micro_usd: ledger.reserved_micro_usd,
                    total_spent_micro_usd: ledger.spent_micro_usd,
                    cap_micro_usd: ledger.cap_micro_usd,
                  },
                ],
                error: null,
              };
            }

            let responseRow;
            if (
              ledger.spent_micro_usd + ledger.reserved_micro_usd + reserveAmt <=
              ledger.cap_micro_usd
            ) {
              ledger.reserved_micro_usd += reserveAmt;
              reservations.set(reservationId, {
                utc_day: utcDay,
                reserved_micro_usd: reserveAmt,
                spent_micro_usd: 0,
                status: "reserved",
              });
              responseRow = {
                reserved: true,
                reservation_id: reservationId,
                already_exists: false,
                total_reserved_micro_usd: ledger.reserved_micro_usd,
                total_spent_micro_usd: ledger.spent_micro_usd,
                cap_micro_usd: ledger.cap_micro_usd,
              };
            } else {
              responseRow = {
                reserved: false,
                reservation_id: reservationId,
                already_exists: false,
                total_reserved_micro_usd: ledger.reserved_micro_usd,
                total_spent_micro_usd: ledger.spent_micro_usd,
                cap_micro_usd: ledger.cap_micro_usd,
              };
            }

            if (remainingReserveAckDrops > 0) {
              remainingReserveAckDrops -= 1;
              throw new Error("socket hang up after reserve commit");
            }

            return { data: [responseRow], error: null };
          }

          if (fnName === "settle_or_release_daily_budget") {
            if (params.p_utc_day == null) {
              return { data: null, error: { code: "22023" } };
            }
            const reservationId = String(params.p_reservation_id);
            const utcDay = String(params.p_utc_day);
            const outcome = params.p_outcome as
              | "settled"
              | "released"
              | "kept_conservative";
            const actualSpentParam =
              params.p_actual_spent_micro_usd === null
                ? null
                : Number(params.p_actual_spent_micro_usd);
            if (actualSpentParam !== null && actualSpentParam > 50_000_000) {
              return { data: null, error: { code: "22023" } };
            }

            const ledger = days.get(utcDay);
            const resRow = reservations.get(reservationId);
            if (!ledger || !resRow) {
              return {
                data: [
                  {
                    applied: false,
                    already_processed: false,
                    status: "not_found",
                    overrun_micro_usd: 0,
                    total_reserved_micro_usd: ledger?.reserved_micro_usd ?? 0,
                    total_spent_micro_usd: ledger?.spent_micro_usd ?? 0,
                  },
                ],
                error: null,
              };
            }

            let responseRow;
            if (resRow.status !== "reserved") {
              responseRow = {
                applied: false,
                already_processed: true,
                status: resRow.status,
                overrun_micro_usd: Math.max(
                  0,
                  resRow.spent_micro_usd - resRow.reserved_micro_usd
                ),
                total_reserved_micro_usd: ledger.reserved_micro_usd,
                total_spent_micro_usd: ledger.spent_micro_usd,
              };
            } else if (outcome === "kept_conservative") {
              resRow.status = "kept_conservative";
              responseRow = {
                applied: true,
                already_processed: false,
                status: "kept_conservative",
                overrun_micro_usd: 0,
                total_reserved_micro_usd: ledger.reserved_micro_usd,
                total_spent_micro_usd: ledger.spent_micro_usd,
              };
            } else if (outcome === "released") {
              resRow.status = "released";
              resRow.spent_micro_usd = 0;
              ledger.reserved_micro_usd = Math.max(
                0,
                ledger.reserved_micro_usd - resRow.reserved_micro_usd
              );
              responseRow = {
                applied: true,
                already_processed: false,
                status: "released",
                overrun_micro_usd: 0,
                total_reserved_micro_usd: ledger.reserved_micro_usd,
                total_spent_micro_usd: ledger.spent_micro_usd,
              };
            } else {
              const spent = actualSpentParam ?? resRow.reserved_micro_usd;
              const overrun = Math.max(0, spent - resRow.reserved_micro_usd);
              ledger.reserved_micro_usd = Math.max(
                0,
                ledger.reserved_micro_usd - resRow.reserved_micro_usd
              );
              ledger.spent_micro_usd += spent;
              resRow.status = "settled";
              resRow.spent_micro_usd = spent;
              responseRow = {
                applied: true,
                already_processed: false,
                status: "settled",
                overrun_micro_usd: overrun,
                total_reserved_micro_usd: ledger.reserved_micro_usd,
                total_spent_micro_usd: ledger.spent_micro_usd,
              };
            }

            // Simulate database commit succeeding while HTTP ACK is dropped
            if (remainingAckDrops > 0) {
              remainingAckDrops -= 1;
              throw new Error("socket hang up after commit");
            }

            return { data: [responseRow], error: null };
          }

          throw new Error(`Unexpected RPC ${fnName}`);
        }),
    }) as unknown as ReturnType<SupabaseAdminClientFactory>;

  return { clientFactory, days, reservations };
}

describe("Supabase-backed server stores — financial correctness, concurrency & error paths", () => {
  afterEach(() => {
    setSupabaseAdminClientForTests(null);
    setRateLimiterForTests(null);
    setReportsStoreForTests(null);
    setLeadsStoreForTests(null);
    setBudgetLedgerForTests(null);
    setHealthDbPingForTests(null);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("budget-ledger.ts rejects negative, zero, NaN, Infinity, fractional, and oversized amounts before calling DB", async () => {
    const neverCalledSpy = vi.fn();
    setSupabaseAdminClientForTests(
      () =>
        ({ rpc: neverCalledSpy }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );

    const invalidReserveCases = [-1, 0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 12.5, 5_000_001];
    for (const bad of invalidReserveCases) {
      await expect(
        reserveDailyLlmBudget({ utcDay: "2026-12-20", reserveMicroUsd: bad })
      ).rejects.toBeInstanceOf(BudgetValidationError);
    }

    await expect(
      reserveDailyLlmBudget({ utcDay: "not-a-date", reserveMicroUsd: 50_000 })
    ).rejects.toBeInstanceOf(BudgetValidationError);
    await expect(
      reserveDailyLlmBudget({
        reservationId: "not-a-uuid",
        utcDay: "2026-12-20",
        reserveMicroUsd: 50_000,
      })
    ).rejects.toBeInstanceOf(BudgetValidationError);

    const invalidSettleSpent = [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 99.9, 50_000_001];
    for (const badSpent of invalidSettleSpent) {
      await expect(
        settleOrReleaseDailyBudget({
          reservationId: "11111111-1111-4111-8111-111111111111",
          utcDay: "2026-12-20",
          reservedMicroUsd: 50_000,
          outcome: "settled",
          actualSpentMicroUsd: badSpent,
        })
      ).rejects.toBeInstanceOf(BudgetValidationError);
    }

    await expect(
      settleOrReleaseDailyBudget({
        reservationId: "11111111-1111-4111-8111-111111111111",
        utcDay: "2026-12-20",
        reservedMicroUsd: 0,
        outcome: "released",
      })
    ).rejects.toBeInstanceOf(BudgetValidationError);

    for (const badOutcome of [null, undefined, "unknown_outcome"]) {
      await expect(
        settleOrReleaseDailyBudget({
          reservationId: "11111111-1111-4111-8111-111111111111",
          utcDay: "2026-12-20",
          reservedMicroUsd: 50_000,
          outcome: badOutcome as unknown as "settled",
        })
      ).rejects.toBeInstanceOf(BudgetValidationError);
    }

    expect(neverCalledSpy).not.toHaveBeenCalled();
  });

  it("budget-ledger.ts handles actual spend exceeding reservation honestly (no under-reporting clamp) and enforces the $5 cap", async () => {
    const sim = createSimulatedBudgetPostgres();
    setSupabaseAdminClientForTests(sim.clientFactory);

    const r1 = await reserveDailyLlmBudget({
      reservationId: "11111111-1111-4111-8111-111111111101",
      utcDay: "2026-12-20",
      reserveMicroUsd: 50_000,
    });
    expect(r1.reserved).toBe(true);
    expect(r1.totalReservedMicroUsd).toBe(50_000);

    // Provider actually charged $0.08 (80,000 micro-USD) instead of $0.05 (50,000)
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const settled = await settleOrReleaseDailyBudget({
      reservationId: "11111111-1111-4111-8111-111111111101",
      utcDay: "2026-12-20",
      reservedMicroUsd: 50_000,
      outcome: "settled",
      actualSpentMicroUsd: 80_000,
    });

    expect(settled.applied).toBe(true);
    expect(settled.overrunMicroUsd).toBe(30_000);
    expect(settled.totalReservedMicroUsd).toBe(0);
    expect(settled.totalSpentMicroUsd).toBe(80_000);
    expect(sim.days.get("2026-12-20")).toMatchObject({
      reserved_micro_usd: 0,
      spent_micro_usd: 80_000,
    });
    expect(warnSpy).toHaveBeenCalled();

    // Reserve $4.92 cleanly (spent 80k + reserved 4.92M = 5.00M), then $0.05 exceeds $5.00 and is blocked
    const nearCap = await reserveDailyLlmBudget({
      reservationId: "11111111-1111-4111-8111-111111111102",
      utcDay: "2026-12-20",
      reserveMicroUsd: 4_920_000,
    });
    expect(nearCap.reserved).toBe(true);
    expect(nearCap.totalReservedMicroUsd).toBe(4_920_000);
    expect(nearCap.totalSpentMicroUsd).toBe(80_000);

    const rejected = await reserveDailyLlmBudget({
      reservationId: "11111111-1111-4111-8111-111111111103",
      utcDay: "2026-12-20",
      reserveMicroUsd: 50_000,
    });
    expect(rejected.reserved).toBe(false);
    expect(rejected.totalReservedMicroUsd).toBe(4_920_000);
    expect(rejected.totalSpentMicroUsd).toBe(80_000);
  });

  it("budget-ledger.ts guarantees exactly-once settlement on duplicate requests, lost HTTP ACK after commit, and simultaneous settlements", async () => {
    // 1. Lost HTTP ACK twice after Postgres commit, resolved idempotently on 3rd attempt
    const lostAckSim = createSimulatedBudgetPostgres({
      failAckAfterCommitCount: 2,
    });
    setSupabaseAdminClientForTests(lostAckSim.clientFactory);

    const resA = await reserveDailyLlmBudget({
      reservationId: "22222222-2222-4222-8222-222222222201",
      utcDay: "2026-12-20",
      reserveMicroUsd: 50_000,
    });
    expect(resA.reserved).toBe(true);

    const settledAckRecovered = await settleOrReleaseDailyBudget({
      reservationId: "22222222-2222-4222-8222-222222222201",
      utcDay: "2026-12-20",
      reservedMicroUsd: 50_000,
      outcome: "settled",
      actualSpentMicroUsd: 14_000,
    });

    // Attempt 1 committed 14,000 then threw; attempts 2 & 3 hit the idempotency barrier cleanly
    expect(settledAckRecovered.alreadyProcessed).toBe(true);
    expect(settledAckRecovered.applied).toBe(false);
    expect(lostAckSim.days.get("2026-12-20")).toMatchObject({
      reserved_micro_usd: 0,
      spent_micro_usd: 14_000,
    });

    // Explicit duplicate request after ACK still does nothing
    const explicitDup = await settleOrReleaseDailyBudget({
      reservationId: "22222222-2222-4222-8222-222222222201",
      utcDay: "2026-12-20",
      reservedMicroUsd: 50_000,
      outcome: "settled",
      actualSpentMicroUsd: 14_000,
    });
    expect(explicitDup.applied).toBe(false);
    expect(explicitDup.alreadyProcessed).toBe(true);
    expect(lostAckSim.days.get("2026-12-20")).toMatchObject({
      reserved_micro_usd: 0,
      spent_micro_usd: 14_000,
    });

    // 2. Simultaneous settlement attempts (same ID + two distinct IDs + kept_conservative lock)
    const concSim = createSimulatedBudgetPostgres();
    setSupabaseAdminClientForTests(concSim.clientFactory);

    const r1 = "33333333-3333-4333-8333-333333333301";
    const r2 = "33333333-3333-4333-8333-333333333302";
    const r3 = "33333333-3333-4333-8333-333333333303";

    await Promise.all([
      reserveDailyLlmBudget({ reservationId: r1, utcDay: "2026-12-20", reserveMicroUsd: 50_000 }),
      reserveDailyLlmBudget({ reservationId: r2, utcDay: "2026-12-20", reserveMicroUsd: 50_000 }),
      reserveDailyLlmBudget({ reservationId: r3, utcDay: "2026-12-20", reserveMicroUsd: 50_000 }),
    ]);
    expect(concSim.days.get("2026-12-20")?.reserved_micro_usd).toBe(150_000);

    const [s1a, s1b, s2, s3] = await Promise.all([
      // Duplicate simultaneous calls for r1: only 1 can apply
      settleOrReleaseDailyBudget({ reservationId: r1, utcDay: "2026-12-20", reservedMicroUsd: 50_000, outcome: "settled", actualSpentMicroUsd: 10_000 }),
      settleOrReleaseDailyBudget({ reservationId: r1, utcDay: "2026-12-20", reservedMicroUsd: 50_000, outcome: "settled", actualSpentMicroUsd: 10_000 }),
      // Concurrent release of r2
      settleOrReleaseDailyBudget({ reservationId: r2, utcDay: "2026-12-20", reservedMicroUsd: 50_000, outcome: "released" }),
      // Ambiguous timeout on r3 keeps full 50,000 conservative lock
      settleOrReleaseDailyBudget({ reservationId: r3, utcDay: "2026-12-20", reservedMicroUsd: 50_000, outcome: "kept_conservative" }),
    ]);

    expect([s1a.applied, s1b.applied].filter(Boolean)).toHaveLength(1);
    expect(s2.applied).toBe(true);
    expect(s3.applied).toBe(true);
    expect(concSim.days.get("2026-12-20")).toMatchObject({
      reserved_micro_usd: 50_000, // 0 (r1 settled) + 0 (r2 released) + 50_000 (r3 kept_conservative)
      spent_micro_usd: 10_000,
    });

    // Subsequent accidental release on kept_conservative r3 is blocked cleanly
    const illegalRelease = await settleOrReleaseDailyBudget({
      reservationId: r3,
      utcDay: "2026-12-20",
      reservedMicroUsd: 50_000,
      outcome: "released",
    });
    expect(illegalRelease.applied).toBe(false);
    expect(illegalRelease.status).toBe("kept_conservative");
    expect(concSim.days.get("2026-12-20")).toMatchObject({
      reserved_micro_usd: 50_000,
      spent_micro_usd: 10_000,
    });
  });

  it("budget-ledger.ts validates reservationId, retries reserve after lost ACK, rejects mismatched duplicate amounts, blocks terminal UUID reuse, and handles omitted actual spend", async () => {
    // 1. Missing/empty/malformed reservationId rejected before DB call
    const neverCalledSpy = vi.fn();
    setSupabaseAdminClientForTests(
      () =>
        ({ rpc: neverCalledSpy }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    for (const badId of ["", "   ", "not-a-uuid", undefined as unknown as string]) {
      await expect(
        settleOrReleaseDailyBudget({
          reservationId: badId,
          utcDay: "2026-12-20",
          reservedMicroUsd: 50_000,
          outcome: "released",
        })
      ).rejects.toBeInstanceOf(BudgetValidationError);
    }
    expect(neverCalledSpy).not.toHaveBeenCalled();

    // 2. Reserve retry after lost ACK uses SAME reservationId -> no double reserve
    const reserveLostAckSim = createSimulatedBudgetPostgres({
      failReserveAckAfterCommitCount: 2,
    });
    setSupabaseAdminClientForTests(reserveLostAckSim.clientFactory);
    const idLost = "55555555-5555-4555-8555-555555555501";
    const recoveredReserve = await reserveDailyLlmBudget({
      reservationId: idLost,
      utcDay: "2026-12-20",
      reserveMicroUsd: 50_000,
    });
    expect(recoveredReserve.reservationId).toBe(idLost);
    expect(recoveredReserve.reserved).toBe(true);
    expect(recoveredReserve.alreadyExists).toBe(true);
    expect(reserveLostAckSim.days.get("2026-12-20")).toMatchObject({
      reserved_micro_usd: 50_000,
      spent_micro_usd: 0,
    });

    // 3. Duplicate reservation with SAME amount while reserved succeeds idempotently
    const sameDup = await reserveDailyLlmBudget({
      reservationId: idLost,
      utcDay: "2026-12-20",
      reserveMicroUsd: 50_000,
    });
    expect(sameDup.reserved).toBe(true);
    expect(sameDup.alreadyExists).toBe(true);
    expect(sameDup.totalReservedMicroUsd).toBe(50_000);

    // 4. Duplicate reservation with DIFFERENT amount fails without changing ledger
    await expect(
      reserveDailyLlmBudget({
        reservationId: idLost,
        utcDay: "2026-12-20",
        reserveMicroUsd: 10_000,
      })
    ).rejects.toThrow("Postgres reserve_daily_llm_budget_v2 RPC failed (22023).");
    expect(reserveLostAckSim.days.get("2026-12-20")?.reserved_micro_usd).toBe(50_000);

    // 5. Omitted actualSpentMicroUsd settles conservatively to full reservedMicroUsd
    const omittedSettled = await settleOrReleaseDailyBudget({
      reservationId: idLost,
      utcDay: "2026-12-20",
      reservedMicroUsd: 50_000,
      outcome: "settled",
    });
    expect(omittedSettled.applied).toBe(true);
    expect(omittedSettled.status).toBe("settled");
    expect(omittedSettled.overrunMicroUsd).toBe(0);
    expect(omittedSettled.totalReservedMicroUsd).toBe(0);
    expect(omittedSettled.totalSpentMicroUsd).toBe(50_000);

    // 6. Reusing UUID after terminal states ('settled', 'released', 'kept_conservative')
    const afterSettled = await reserveDailyLlmBudget({
      reservationId: idLost,
      utcDay: "2026-12-20",
      reserveMicroUsd: 50_000,
    });
    expect(afterSettled.reserved).toBe(false);
    expect(afterSettled.alreadyExists).toBe(true);

    const idRel = "55555555-5555-4555-8555-555555555502";
    await reserveDailyLlmBudget({ reservationId: idRel, utcDay: "2026-12-20", reserveMicroUsd: 40_000 });
    await settleOrReleaseDailyBudget({ reservationId: idRel, utcDay: "2026-12-20", reservedMicroUsd: 40_000, outcome: "released" });
    const afterReleased = await reserveDailyLlmBudget({
      reservationId: idRel,
      utcDay: "2026-12-20",
      reserveMicroUsd: 40_000,
    });
    expect(afterReleased.reserved).toBe(false);
    expect(afterReleased.alreadyExists).toBe(true);

    const idKeep = "55555555-5555-4555-8555-555555555503";
    await reserveDailyLlmBudget({ reservationId: idKeep, utcDay: "2026-12-20", reserveMicroUsd: 30_000 });
    await settleOrReleaseDailyBudget({ reservationId: idKeep, utcDay: "2026-12-20", reservedMicroUsd: 30_000, outcome: "kept_conservative" });
    const afterKept = await reserveDailyLlmBudget({
      reservationId: idKeep,
      utcDay: "2026-12-20",
      reserveMicroUsd: 30_000,
    });
    expect(afterKept.reserved).toBe(false);
    expect(afterKept.alreadyExists).toBe(true);

    // Total state: spent 50k (idLost) + reserved 30k (idKeep) = 80k -> 4,920,000 remaining
    const exactCap = await reserveDailyLlmBudget({
      reservationId: "55555555-5555-4555-8555-555555555504",
      utcDay: "2026-12-20",
      reserveMicroUsd: 4_920_000,
    });
    expect(exactCap.reserved).toBe(true);
    const overCap = await reserveDailyLlmBudget({
      reservationId: "55555555-5555-4555-8555-555555555505",
      utcDay: "2026-12-20",
      reserveMicroUsd: 1,
    });
    expect(overCap.reserved).toBe(false);
  });

  it("openrouter-intake model policy enforces verified catalog allowlist, valid pricing, non-expiry, and per-call ceiling", async () => {
    const catalog = await loadVerifiedCatalog();

    // Permitted verified cheap model passes with exact worst-case reserve
    const luna = resolveVerifiedIntakeModelPolicy({
      configuredModel: "openai/gpt-6-luna",
      catalog: catalog.models,
      runDate: "2026-12-20",
    });
    expect(luna.catalogEntryId).toBe("openai::gpt-6-luna");
    expect(luna.conservativeReserveMicroUsd).toBe(1_350);
    expect(luna.conservativeReserveMicroUsd).toBeLessThanOrEqual(
      MAX_PER_CALL_INTAKE_RESERVE_MICRO_USD
    );

    // Unpermitted model rejected
    expect(() =>
      resolveVerifiedIntakeModelPolicy({
        configuredModel: "openai/gpt-4.1-mini",
        catalog: catalog.models,
        runDate: "2026-12-20",
      })
    ).toThrow(IntakeModelConfigError);

    // Verified expensive model exceeding $0.10 per-call ceiling rejected
    expect(() =>
      resolveVerifiedIntakeModelPolicy({
        configuredModel: "openai/gpt-6.3-astra",
        catalog: catalog.models,
        runDate: "2026-12-20",
      })
    ).toThrow(IntakeModelConfigError);

    // Unverified / null-priced offering rejected even if tested against custom allowlisted-style check
    expect(() =>
      resolveVerifiedIntakeModelPolicy({
        configuredModel: "groq/meta-llama/llama-3.3-70b-versatile",
        catalog: catalog.models,
        runDate: "2026-12-20",
      })
    ).toThrow(IntakeModelConfigError);

    // Expired catalog entry rejected when runDate > validUntil
    const expiredCatalog = structuredClone(catalog);
    const lunaEntry = expiredCatalog.models.find((m) => m.id === "openai::gpt-6-luna")!;
    lunaEntry.validUntil = "2026-12-01";
    lunaEntry.validUntilAppliesTo = ["inputUsdPer1m", "outputUsdPer1m"];
    expect(() =>
      resolveVerifiedIntakeModelPolicy({
        configuredModel: "openai/gpt-6-luna",
        catalog: expiredCatalog.models,
        runDate: "2026-12-20",
      })
    ).toThrow(IntakeModelConfigError);
  });

  it("budget-ledger.ts throws on RPC/network errors and fails conservatively with BudgetSettlementConflictError on retry exhaustion", async () => {
    // Reserve RPC error, empty result, and network rejection
    setSupabaseAdminClientForTests(
      () =>
        ({
          rpc: async () => ({ data: null, error: { code: "42501" } }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(
      reserveDailyLlmBudget({ utcDay: "2026-12-20", reserveMicroUsd: 50_000 })
    ).rejects.toThrow("Postgres reserve_daily_llm_budget_v2 RPC failed (42501).");

    setSupabaseAdminClientForTests(
      () =>
        ({
          rpc: async () => ({ data: [], error: null }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(
      reserveDailyLlmBudget({ utcDay: "2026-12-20", reserveMicroUsd: 50_000 })
    ).rejects.toThrow("Postgres reserve_daily_llm_budget_v2 returned empty result.");

    let reserveNetAttempts = 0;
    setSupabaseAdminClientForTests(
      () =>
        ({
          rpc: async () => {
            reserveNetAttempts += 1;
            throw new Error("ECONNRESET");
          },
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(
      reserveDailyLlmBudget({ utcDay: "2026-12-20", reserveMicroUsd: 50_000 })
    ).rejects.toBeInstanceOf(BudgetReservationConflictError);
    expect(reserveNetAttempts).toBe(MAX_RESERVE_RETRY_ATTEMPTS);

    // Exhausted retryable Postgres 40001 conflicts during settlement throws conservatively
    let attempts = 0;
    setSupabaseAdminClientForTests(
      () =>
        ({
          rpc: async () => {
            attempts += 1;
            return { data: null, error: { code: "40001" } };
          },
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(
      settleOrReleaseDailyBudget({
        reservationId: "44444444-4444-4444-8444-444444444401",
        utcDay: "2026-12-20",
        reservedMicroUsd: 50_000,
        outcome: "released",
      })
    ).rejects.toBeInstanceOf(BudgetSettlementConflictError);
    expect(attempts).toBe(MAX_SETTLE_RETRY_ATTEMPTS);

    // Exhausted transport drops during settlement also fail conservatively with BudgetSettlementConflictError
    let dropAttempts = 0;
    setSupabaseAdminClientForTests(
      () =>
        ({
          rpc: async () => {
            dropAttempts += 1;
            throw new Error("network timeout");
          },
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(
      settleOrReleaseDailyBudget({
        reservationId: "44444444-4444-4444-8444-444444444402",
        utcDay: "2026-12-20",
        reservedMicroUsd: 50_000,
        outcome: "settled",
        actualSpentMicroUsd: 10_000,
      })
    ).rejects.toBeInstanceOf(BudgetSettlementConflictError);
    expect(dropAttempts).toBe(MAX_SETTLE_RETRY_ATTEMPTS);
  });

  it("rate-limit.ts enforces RPC arguments, handles DB errors, network rejections, and missing env", async () => {
    vi.stubEnv("IP_HASH_SALT", "store-test-salt");

    const rpcSpy = vi.fn(async () => ({
      data: [
        {
          allowed: true,
          current_count: 2,
          reset_at: new Date(Date.now() + 45_000).toISOString(),
        },
      ],
      error: null,
    }));
    setSupabaseAdminClientForTests(
      () =>
        ({ rpc: rpcSpy }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );

    const res = await enforcePerIpRateLimit(
      new Request("http://localhost/api/intake", {
        headers: { "x-vercel-forwarded-for": "198.51.100.55" },
      }),
      {
        routeKey: "intake",
        windowSeconds: 60,
        maxRequests: 5,
      }
    );

    expect(res.allowed).toBe(true);
    expect(res.currentCount).toBe(2);
    expect(res.usedFallbackBucket).toBe(false);
    expect(rpcSpy).toHaveBeenCalledWith(
      "check_and_increment_rate_limit",
      expect.objectContaining({
        p_route_key: "intake",
        p_window_seconds: 60,
        p_max_requests: 5,
      })
    );

    setSupabaseAdminClientForTests(
      () =>
        ({
          rpc: async () => ({
            data: null,
            error: { code: "42501", message: "secret internal role detail" },
          }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(
      enforceKeyedRateLimit({
        key: "email:user@example.com",
        routeKey: "leads_email",
        windowSeconds: 3600,
        maxRequests: 3,
      })
    ).rejects.toThrow("Postgres rate-limit RPC failed (42501).");

    setSupabaseAdminClientForTests(
      () =>
        ({
          rpc: async () => {
            throw new Error("ECONNREFUSED");
          },
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(
      enforceKeyedRateLimit({
        key: "email:user@example.com",
        routeKey: "leads_email",
        windowSeconds: 3600,
        maxRequests: 3,
      })
    ).rejects.toThrow("ECONNREFUSED");

    setSupabaseAdminClientForTests(null);
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    await expect(
      enforceKeyedRateLimit({
        key: "k",
        routeKey: "r",
        windowSeconds: 60,
        maxRequests: 1,
      })
    ).rejects.toThrow(/SUPABASE_URL/);
  });

  it("reports-store.ts allowlists reads/inserts and rejects on DB errors, null rows, and network failures", async () => {
    const catalog = await loadVerifiedCatalog();
    const workload: ManualWorkloadFormValues = {
      offeringId: "anthropic::claude-opus-5-5",
      taskType: "rag_qa",
      qualityRequirement: "good_enough",
      requestsPerMonth: 50_000,
      avgInputTokens: 1_500,
      avgOutputTokens: 400,
      repeatedPrefixPct: 40,
      batchEligiblePct: 20,
      requiresToolCalling: false,
      requiresStrictJson: false,
      existingCacheHitPct: 0,
      existingBatchPct: 0,
    };
    const report = computeReport(
      catalog.models,
      toEngineWorkloads([workload]),
      buildEngineAssumptions(DEFAULT_EDITABLE_ASSUMPTIONS),
      "2026-12-19"
    );
    const insertRow = buildSnapshotInsertRow({
      catalog: catalog.models,
      sanitizedWorkloads: buildSanitizedWorkloadSnapshots([workload]),
      report,
      runDate: "2026-12-19",
    });
    const storedRecord: ReportSnapshotRecord = {
      ...insertRow,
      created_at: "2026-12-19T00:00:00.000Z",
    };

    const selectColsSeen: string[] = [];
    setSupabaseAdminClientForTests(
      () =>
        ({
          from: (table: string) => {
            expect(table).toBe("reports");
            return {
              insert: () => ({
                select: (cols: string) => {
                  selectColsSeen.push(cols);
                  return {
                    single: async () => ({ data: storedRecord, error: null }),
                  };
                },
              }),
              select: (cols: string) => {
                selectColsSeen.push(cols);
                return {
                  eq: (_col: string, idVal: string) => ({
                    maybeSingle: async () =>
                      idVal === storedRecord.id
                        ? {
                            data: {
                              ...storedRecord,
                              email: "hidden@private.io",
                              companyName: "HiddenCo",
                            },
                            error: null,
                          }
                        : { data: null, error: null },
                  }),
                };
              },
            };
          },
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );

    const saved = await saveReportSnapshot(insertRow);
    expect(saved.id).toBe(storedRecord.id);

    const found = await getPublicReportById(storedRecord.id);
    expect(found).not.toBeNull();
    const foundJson = JSON.stringify({
      ...found!,
      report: serializeEngineReport(found!.report),
    });
    expect(foundJson).not.toContain("hidden@private.io");
    expect(foundJson).not.toContain("HiddenCo");
    expect(
      await getPublicReportById("33333333-3333-4333-8333-333333333333")
    ).toBeNull();
    expect(await getPublicReportById("not-uuid")).toBeNull();

    for (const cols of selectColsSeen) {
      expect(cols).not.toContain("*");
      expect(cols).not.toContain("email");
    }

    // Insert error & null row error
    setSupabaseAdminClientForTests(
      () =>
        ({
          from: () => ({
            insert: () => ({
              select: () => ({
                single: async () => ({ data: null, error: { code: "23505" } }),
              }),
            }),
          }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(saveReportSnapshot(insertRow)).rejects.toThrow(
      "Supabase reports insert failed (23505)."
    );

    setSupabaseAdminClientForTests(
      () =>
        ({
          from: () => ({
            insert: () => ({
              select: () => ({
                single: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(saveReportSnapshot(insertRow)).rejects.toThrow(
      "Supabase reports insert returned empty representation."
    );

    // Network rejection on query
    setSupabaseAdminClientForTests(
      () =>
        ({
          from: () => ({
            select: () => ({
              eq: () => ({
                maybeSingle: async () => {
                  throw new Error("ETIMEDOUT");
                },
              }),
            }),
          }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    await expect(
      getPublicReportById("44444444-4444-4444-8444-444444444444")
    ).rejects.toThrow("ETIMEDOUT");
  });

  it("leads-store.ts queries, upserts, updates status, and fails closed on lookup/upsert/network errors", async () => {
    const sampleLead: LeadRowRecord = {
      id: "55555555-5555-4555-8555-555555555555",
      report_id: "11111111-1111-4111-8111-111111111111",
      email: "buyer@company.com",
      company_name: "Acme",
      role: "CTO",
      monthly_spend_band: "$1k–$10k/mo",
      purpose: "save_report",
      consent_transactional: true,
      email_status: "pending",
      email_error: null,
      created_at: "2026-12-19T00:00:00.000Z",
    };

    const upsertSpy = vi.fn((_row, opts) => {
      expect(opts).toEqual({ onConflict: "report_id,email" });
      return {
        select: () => ({
          single: async () => ({ data: sampleLead, error: null }),
        }),
      };
    });
    const updateSpy = vi.fn(() => ({
      eq: async () => ({ error: null }),
    }));

    setSupabaseAdminClientForTests(
      () =>
        ({
          from: (table: string) => {
            expect(table).toBe("leads");
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: sampleLead, error: null }),
                  }),
                }),
              }),
              upsert: upsertSpy,
              update: updateSpy,
            };
          },
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );

    expect(
      (await findExistingLead(sampleLead.report_id, sampleLead.email))?.email
    ).toBe("buyer@company.com");

    const upserted = await upsertLeadRecord({
      report_id: sampleLead.report_id,
      email: sampleLead.email,
      company_name: sampleLead.company_name,
      role: sampleLead.role,
      monthly_spend_band: sampleLead.monthly_spend_band,
      purpose: "save_report",
      consent_transactional: true,
      email_status: "pending",
      email_error: null,
    });
    expect(upserted.id).toBe(sampleLead.id);

    await updateLeadEmailStatus(sampleLead.id, "sent", null);
    expect(updateSpy).toHaveBeenCalledWith({
      email_status: "sent",
      email_error: null,
    });

    // Lookup error, upsert null row, upsert error, and network rejection
    setSupabaseAdminClientForTests(
      () =>
        ({
          from: () => ({
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: null,
                    error: { code: "42501" },
                  }),
                }),
              }),
            }),
            upsert: () => ({
              select: () => ({
                single: async () => ({ data: null, error: { code: "23503" } }),
              }),
            }),
            update: () => ({
              eq: async () => {
                throw new Error("socket closed");
              },
            }),
          }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );

    await expect(
      findExistingLead(sampleLead.report_id, sampleLead.email)
    ).rejects.toThrow("Supabase leads lookup failed (42501).");

    await expect(
      upsertLeadRecord({
        report_id: sampleLead.report_id,
        email: sampleLead.email,
        company_name: null,
        role: null,
        monthly_spend_band: null,
        purpose: "save_report",
        consent_transactional: true,
        email_status: "pending",
        email_error: null,
      })
    ).rejects.toThrow("Supabase leads upsert failed (23503).");

    await expect(
      updateLeadEmailStatus(sampleLead.id, "failed", "Resend error")
    ).rejects.toThrow("socket closed");
  });

  it("health.ts pings via admin client with abortSignal and returns false cleanly on errors, timeouts, or missing env", async () => {
    setSupabaseAdminClientForTests(
      () =>
        ({
          from: () => ({
            select: () => ({
              limit: () => ({
                abortSignal: async (signal: AbortSignal) => {
                  expect(signal).toBeInstanceOf(AbortSignal);
                  return { data: [{ id: "1" }], error: null };
                },
              }),
            }),
          }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    expect(await pingSupabaseHealth()).toBe(true);

    setSupabaseAdminClientForTests(
      () =>
        ({
          from: () => ({
            select: () => ({
              limit: () => ({
                abortSignal: async () => {
                  const err = new Error("Aborted");
                  err.name = "AbortError";
                  throw err;
                },
              }),
            }),
          }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    expect(await pingSupabaseHealth()).toBe(false);

    setSupabaseAdminClientForTests(
      () =>
        ({
          from: () => ({
            select: () => ({
              limit: () => ({
                abortSignal: async () => ({
                  data: null,
                  error: { code: "500" },
                }),
              }),
            }),
          }),
        }) as unknown as ReturnType<SupabaseAdminClientFactory>
    );
    expect(await pingSupabaseHealth()).toBe(false);

    setSupabaseAdminClientForTests(null);
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(await pingSupabaseHealth()).toBe(false);
  });
});
