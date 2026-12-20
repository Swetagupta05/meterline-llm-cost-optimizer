import { randomUUID } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Financial Safety Constants (all amounts in integer micro-USD, 1 USD = 1_000_000 micro-USD)
 *
 * - DAILY_BUDGET_CAP_MICRO_USD: $5.00 hard daily exposure cap (`spent + reserved <= cap`).
 * - MAX_PER_CALL_INTAKE_RESERVE_MICRO_USD: $0.10 maximum estimated single intake call reserve.
 * - MAX_SINGLE_SETTLEMENT_MICRO_USD: $50.00 upper sanity bound enforced in both TS and Postgres.
 */
export const DEFAULT_DAILY_BUDGET_CAP_MICRO_USD = 5_000_000; // $5.00 USD
export const MAX_PER_CALL_INTAKE_RESERVE_MICRO_USD = 100_000; // $0.10 USD
export const MAX_SINGLE_SETTLEMENT_MICRO_USD = 50_000_000; // $50.00 USD
export const MAX_RESERVE_RETRY_ATTEMPTS = 5;
export const MAX_SETTLE_RETRY_ATTEMPTS = 5;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UTC_DAY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const RETRYABLE_PG_CODES = new Set(["40001", "40P01", "55P03"]);

export class BudgetValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BudgetValidationError";
  }
}

export class BudgetReservationConflictError extends Error {
  readonly attempts: number;

  constructor(attempts: number) {
    super(
      `Postgres budget_ledger reservation failed after ${attempts} retryable attempt(s).`
    );
    this.name = "BudgetReservationConflictError";
    this.attempts = attempts;
  }
}

export class BudgetSettlementConflictError extends Error {
  readonly attempts: number;

  constructor(attempts: number) {
    super(
      `Postgres budget_ledger settlement failed or conflicted after ${attempts} attempt(s); conservative reservation kept intact.`
    );
    this.name = "BudgetSettlementConflictError";
    this.attempts = attempts;
  }
}

export interface BudgetReservationResult {
  reservationId: string;
  reserved: boolean;
  alreadyExists: boolean;
  totalReservedMicroUsd: number;
  totalSpentMicroUsd: number;
  capMicroUsd: number;
}

export interface SettlementResult {
  applied: boolean;
  alreadyProcessed: boolean;
  status: "settled" | "released" | "kept_conservative" | "not_found";
  overrunMicroUsd: number;
  totalReservedMicroUsd: number;
  totalSpentMicroUsd: number;
}

export interface BudgetLedgerAdapter {
  reserveDailyBudget: (params: {
    reservationId: string;
    utcDay: string;
    reserveMicroUsd: number;
    capMicroUsd: number;
  }) => Promise<
    Omit<BudgetReservationResult, "reservationId" | "alreadyExists" | "totalSpentMicroUsd"> & {
      reservationId?: string;
      alreadyExists?: boolean;
      totalSpentMicroUsd?: number;
    }
  >;
  settleOrReleaseBudget: (params: {
    reservationId: string;
    utcDay: string;
    reservedMicroUsd: number;
    outcome: "settled" | "released" | "kept_conservative";
    actualSpentMicroUsd?: number;
  }) => Promise<SettlementResult | void>;
}

let customBudgetLedgerForTests: BudgetLedgerAdapter | null = null;

export function setBudgetLedgerForTests(adapter: BudgetLedgerAdapter | null): void {
  customBudgetLedgerForTests = adapter;
}

function assertValidUtcDay(utcDay: string): void {
  if (typeof utcDay !== "string" || !UTC_DAY_REGEX.test(utcDay)) {
    throw new BudgetValidationError(
      "Invalid utcDay format: expected YYYY-MM-DD."
    );
  }
  const [y, m, d] = utcDay.split("-").map(Number);
  const parsed = new Date(Date.UTC(y!, m! - 1, d!));
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() + 1 !== m ||
    parsed.getUTCDate() !== d
  ) {
    throw new BudgetValidationError("Invalid calendar date for utcDay.");
  }
}

function assertValidReservationId(reservationId: unknown): string {
  if (typeof reservationId !== "string" || !reservationId.trim()) {
    throw new BudgetValidationError(
      "Missing or empty reservationId: a stable UUID is required."
    );
  }
  const trimmed = reservationId.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new BudgetValidationError(
      "Invalid reservationId: expected a valid UUID."
    );
  }
  return trimmed;
}

function assertValidMicroUsdInt(
  value: unknown,
  fieldName: string,
  options: { allowZero: boolean; max: number }
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new BudgetValidationError(
      `Invalid ${fieldName}: expected a finite integer micro-USD amount.`
    );
  }
  if (!Number.isInteger(value)) {
    throw new BudgetValidationError(
      `Invalid ${fieldName}: fractional micro-USD amounts are not allowed.`
    );
  }
  if (value < 0 || (!options.allowZero && value === 0)) {
    throw new BudgetValidationError(
      `Invalid ${fieldName}: amount must be ${options.allowZero ? "non-negative (>= 0)" : "positive (> 0)"}.`
    );
  }
  if (value > options.max) {
    throw new BudgetValidationError(
      `Invalid ${fieldName}: amount exceeds safe ceiling (${options.max} micro-USD).`
    );
  }
  return value;
}

export function getDailyBudgetCapMicroUsd(): number {
  const raw = process.env.LLM_DAILY_BUDGET_USD?.trim();
  if (!raw) return DEFAULT_DAILY_BUDGET_CAP_MICRO_USD;
  const usd = Number(raw);
  if (!Number.isFinite(usd) || usd <= 0) {
    return DEFAULT_DAILY_BUDGET_CAP_MICRO_USD;
  }
  // Never exceed the $5.00/day safety ceiling even if misconfigured
  const boundedUsd = Math.min(usd, 5.0);
  const micro = Math.floor(boundedUsd * 1_000_000);
  return micro > 0 ? micro : DEFAULT_DAILY_BUDGET_CAP_MICRO_USD;
}

/**
 * Reserves a bounded daily LLM budget slice atomically and idempotently against
 * Postgres `reserve_daily_llm_budget_v2` keyed by a unique stable `reservationId`.
 * Retries transient transport/lock conflicts using the SAME `reservationId` so
 * lost acknowledgements cannot create duplicate reservations.
 */
export async function reserveDailyLlmBudget(params: {
  reservationId?: string;
  utcDay: string;
  reserveMicroUsd: number;
  capMicroUsd?: number;
}): Promise<BudgetReservationResult> {
  assertValidUtcDay(params.utcDay);

  const reservationId =
    params.reservationId !== undefined
      ? assertValidReservationId(params.reservationId)
      : randomUUID();

  const reserveMicroUsd = assertValidMicroUsdInt(
    params.reserveMicroUsd,
    "reserveMicroUsd",
    { allowZero: false, max: DEFAULT_DAILY_BUDGET_CAP_MICRO_USD }
  );

  const capMicroUsd = assertValidMicroUsdInt(
    params.capMicroUsd ?? getDailyBudgetCapMicroUsd(),
    "capMicroUsd",
    { allowZero: false, max: DEFAULT_DAILY_BUDGET_CAP_MICRO_USD }
  );

  if (customBudgetLedgerForTests) {
    const mockRes = await customBudgetLedgerForTests.reserveDailyBudget({
      reservationId,
      utcDay: params.utcDay,
      reserveMicroUsd,
      capMicroUsd,
    });
    return {
      reservationId: mockRes.reservationId ?? reservationId,
      reserved: Boolean(mockRes.reserved),
      alreadyExists: Boolean(mockRes.alreadyExists),
      totalReservedMicroUsd: Number(mockRes.totalReservedMicroUsd),
      totalSpentMicroUsd: Number(mockRes.totalSpentMicroUsd ?? 0),
      capMicroUsd: Number(mockRes.capMicroUsd),
    };
  }

  const supabase = createSupabaseAdminClient();

  for (let attempt = 1; attempt <= MAX_RESERVE_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const { data, error } = await supabase.rpc(
        "reserve_daily_llm_budget_v2",
        {
          p_reservation_id: reservationId,
          p_utc_day: params.utcDay,
          p_reserve_micro_usd: reserveMicroUsd,
          p_cap_micro_usd: capMicroUsd,
        }
      );

      if (error) {
        if (error.code && RETRYABLE_PG_CODES.has(error.code)) {
          if (attempt === MAX_RESERVE_RETRY_ATTEMPTS) {
            throw new BudgetReservationConflictError(
              MAX_RESERVE_RETRY_ATTEMPTS
            );
          }
          continue;
        }
        throw new Error(
          `Postgres reserve_daily_llm_budget_v2 RPC failed${error.code ? ` (${error.code})` : ""}.`
        );
      }

      const rows = data as Array<{
        reserved: boolean;
        reservation_id: string;
        already_exists: boolean;
        total_reserved_micro_usd: number;
        total_spent_micro_usd?: number;
        cap_micro_usd: number;
      }> | null;
      const row = rows?.[0];
      if (!row) {
        throw new Error(
          "Postgres reserve_daily_llm_budget_v2 returned empty result."
        );
      }

      return {
        reservationId: String(row.reservation_id ?? reservationId),
        reserved: Boolean(row.reserved),
        alreadyExists: Boolean(row.already_exists),
        totalReservedMicroUsd: Number(row.total_reserved_micro_usd),
        totalSpentMicroUsd: Number(row.total_spent_micro_usd ?? 0),
        capMicroUsd: Number(row.cap_micro_usd),
      };
    } catch (err) {
      if (
        err instanceof BudgetReservationConflictError ||
        (err instanceof Error &&
          (err.message.startsWith(
            "Postgres reserve_daily_llm_budget_v2 RPC failed"
          ) ||
            err.message ===
              "Postgres reserve_daily_llm_budget_v2 returned empty result."))
      ) {
        throw err;
      }
      // Transient transport/ACK drop: retry safely using identical reservationId
      if (attempt === MAX_RESERVE_RETRY_ATTEMPTS) {
        throw new BudgetReservationConflictError(MAX_RESERVE_RETRY_ATTEMPTS);
      }
    }
  }

  throw new BudgetReservationConflictError(MAX_RESERVE_RETRY_ATTEMPTS);
}

/**
 * Settles, releases, or conservatively locks a prior reservation idempotently via
 * Postgres RPC `settle_or_release_daily_budget`.
 *
 * - `reservationId` is mandatory so a caller can never invent an unrelated UUID.
 * - `reserved_micro_usd` tracks outstanding reservations only; `spent_micro_usd` tracks
 *   settled actual spend only (never clamped downward below real provider expenditure).
 * - Duplicate calls or lost-ACK retries with the same `reservationId` exit cleanly
 *   without re-applying financial deltas.
 */
export async function settleOrReleaseDailyBudget(params: {
  reservationId: string;
  utcDay: string;
  reservedMicroUsd: number;
  outcome: "settled" | "released" | "kept_conservative";
  actualSpentMicroUsd?: number;
}): Promise<SettlementResult> {
  assertValidUtcDay(params.utcDay);
  const reservationId = assertValidReservationId(params.reservationId);

  if (
    params.outcome !== "settled" &&
    params.outcome !== "released" &&
    params.outcome !== "kept_conservative"
  ) {
    throw new BudgetValidationError(
      "Invalid outcome: expected 'settled', 'released', or 'kept_conservative'."
    );
  }

  const reservedMicroUsd = assertValidMicroUsdInt(
    params.reservedMicroUsd,
    "reservedMicroUsd",
    { allowZero: false, max: DEFAULT_DAILY_BUDGET_CAP_MICRO_USD }
  );

  let validatedActualSpent: number | undefined;
  if (params.actualSpentMicroUsd !== undefined) {
    validatedActualSpent = assertValidMicroUsdInt(
      params.actualSpentMicroUsd,
      "actualSpentMicroUsd",
      { allowZero: true, max: MAX_SINGLE_SETTLEMENT_MICRO_USD }
    );
  }

  if (
    params.outcome === "settled" &&
    validatedActualSpent !== undefined &&
    validatedActualSpent > reservedMicroUsd
  ) {
    console.warn("budget_ledger overrun settled", {
      overrunMicroUsd: validatedActualSpent - reservedMicroUsd,
    });
  }

  if (customBudgetLedgerForTests) {
    const mockRes = await customBudgetLedgerForTests.settleOrReleaseBudget({
      reservationId,
      utcDay: params.utcDay,
      reservedMicroUsd,
      outcome: params.outcome,
      actualSpentMicroUsd: validatedActualSpent,
    });
    if (mockRes) {
      return mockRes;
    }
    const spent =
      params.outcome === "settled"
        ? (validatedActualSpent ?? reservedMicroUsd)
        : 0;
    return {
      applied: true,
      alreadyProcessed: false,
      status: params.outcome,
      overrunMicroUsd: Math.max(0, spent - reservedMicroUsd),
      totalReservedMicroUsd:
        params.outcome === "kept_conservative" ? reservedMicroUsd : 0,
      totalSpentMicroUsd: spent,
    };
  }

  const supabase = createSupabaseAdminClient();
  const rpcActualSpent =
    params.outcome === "settled"
      ? (validatedActualSpent ?? reservedMicroUsd)
      : null;

  for (let attempt = 1; attempt <= MAX_SETTLE_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const { data, error } = await supabase.rpc(
        "settle_or_release_daily_budget",
        {
          p_reservation_id: reservationId,
          p_utc_day: params.utcDay,
          p_outcome: params.outcome,
          p_actual_spent_micro_usd: rpcActualSpent,
        }
      );

      if (error) {
        if (error.code && RETRYABLE_PG_CODES.has(error.code)) {
          continue;
        }
        throw new Error(
          `Postgres settle_or_release_daily_budget RPC failed${error.code ? ` (${error.code})` : ""}.`
        );
      }

      const rows = data as Array<{
        applied: boolean;
        already_processed: boolean;
        status: "settled" | "released" | "kept_conservative" | "not_found";
        overrun_micro_usd: number;
        total_reserved_micro_usd: number;
        total_spent_micro_usd: number;
      }> | null;
      const row = rows?.[0];
      if (!row) {
        throw new Error(
          "Postgres settle_or_release_daily_budget returned empty result."
        );
      }

      return {
        applied: Boolean(row.applied),
        alreadyProcessed: Boolean(row.already_processed),
        status: row.status,
        overrunMicroUsd: Number(row.overrun_micro_usd),
        totalReservedMicroUsd: Number(row.total_reserved_micro_usd),
        totalSpentMicroUsd: Number(row.total_spent_micro_usd),
      };
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.startsWith(
          "Postgres settle_or_release_daily_budget RPC failed"
        ) ||
          err.message ===
            "Postgres settle_or_release_daily_budget returned empty result.")
      ) {
        throw err;
      }
      if (attempt === MAX_SETTLE_RETRY_ATTEMPTS) {
        throw new BudgetSettlementConflictError(MAX_SETTLE_RETRY_ATTEMPTS);
      }
    }
  }

  throw new BudgetSettlementConflictError(MAX_SETTLE_RETRY_ATTEMPTS);
}
