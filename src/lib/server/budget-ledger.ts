export const DEFAULT_DAILY_BUDGET_CAP_MICRO_USD = 5_000_000; // $5.00 USD
export const DEFAULT_INTAKE_RESERVE_MICRO_USD = 50_000; // conservative $0.05/call reservation

export interface BudgetReservationResult {
  reserved: boolean;
  totalReservedMicroUsd: number;
  capMicroUsd: number;
}

export interface BudgetLedgerAdapter {
  reserveDailyBudget: (params: {
    utcDay: string;
    reserveMicroUsd: number;
    capMicroUsd: number;
  }) => Promise<BudgetReservationResult>;
  settleOrReleaseBudget: (params: {
    utcDay: string;
    reservedMicroUsd: number;
    outcome: "settled" | "released" | "kept_conservative";
    actualSpentMicroUsd?: number;
  }) => Promise<void>;
}

let customBudgetLedgerForTests: BudgetLedgerAdapter | null = null;

export function setBudgetLedgerForTests(adapter: BudgetLedgerAdapter | null): void {
  customBudgetLedgerForTests = adapter;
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
  return Math.floor(boundedUsd * 1_000_000);
}

function getSupabaseServerConfig(): { url: string; serviceKey: string } {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    throw new Error(
      "Budget ledger database unavailable: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing."
    );
  }
  return { url: url.replace(/\/+$/, ""), serviceKey };
}

export async function reserveDailyLlmBudget(params: {
  utcDay: string;
  reserveMicroUsd?: number;
  capMicroUsd?: number;
}): Promise<BudgetReservationResult> {
  const reserveMicroUsd =
    params.reserveMicroUsd ?? DEFAULT_INTAKE_RESERVE_MICRO_USD;
  const capMicroUsd = params.capMicroUsd ?? getDailyBudgetCapMicroUsd();

  if (customBudgetLedgerForTests) {
    return customBudgetLedgerForTests.reserveDailyBudget({
      utcDay: params.utcDay,
      reserveMicroUsd,
      capMicroUsd,
    });
  }

  const { url, serviceKey } = getSupabaseServerConfig();
  const response = await fetch(
    `${url}/rest/v1/rpc/reserve_daily_llm_budget`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        p_utc_day: params.utcDay,
        p_reserve_micro_usd: reserveMicroUsd,
        p_cap_micro_usd: capMicroUsd,
      }),
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error(
      `Postgres reserve_daily_llm_budget RPC failed with HTTP ${response.status}`
    );
  }

  const rows = (await response.json()) as Array<{
    reserved: boolean;
    total_reserved_micro_usd: number;
    cap_micro_usd: number;
  }>;
  const row = rows[0];
  if (!row) {
    throw new Error("Postgres reserve_daily_llm_budget returned empty result.");
  }

  return {
    reserved: row.reserved,
    totalReservedMicroUsd: Number(row.total_reserved_micro_usd),
    capMicroUsd: Number(row.cap_micro_usd),
  };
}

export async function settleOrReleaseDailyBudget(params: {
  utcDay: string;
  reservedMicroUsd: number;
  outcome: "settled" | "released" | "kept_conservative";
  actualSpentMicroUsd?: number;
}): Promise<void> {
  if (customBudgetLedgerForTests) {
    return customBudgetLedgerForTests.settleOrReleaseBudget(params);
  }

  // On timeout / ambiguous 5xx failure, keep full conservative reservation untouched per docs/SECURITY.md.
  if (params.outcome === "kept_conservative") {
    return;
  }

  const { url, serviceKey } = getSupabaseServerConfig();
  const currentRes = await fetch(
    `${url}/rest/v1/budget_ledger?utc_day=eq.${encodeURIComponent(params.utcDay)}&select=reserved_micro_usd,spent_micro_usd`,
    {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      cache: "no-store",
    }
  );
  if (!currentRes.ok) return;
  const rows = (await currentRes.json()) as Array<{
    reserved_micro_usd: number;
    spent_micro_usd: number;
  }>;
  const row = rows[0];
  if (!row) return;

  const currentReserved = Number(row.reserved_micro_usd);
  const currentSpent = Number(row.spent_micro_usd);
  const spentDelta =
    params.outcome === "settled"
      ? Math.max(0, Math.min(params.actualSpentMicroUsd ?? params.reservedMicroUsd, params.reservedMicroUsd))
      : 0;
  const unusedToRelease =
    params.outcome === "released"
      ? params.reservedMicroUsd
      : Math.max(0, params.reservedMicroUsd - spentDelta);

  const patchRes = await fetch(
    `${url}/rest/v1/budget_ledger?utc_day=eq.${encodeURIComponent(params.utcDay)}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        reserved_micro_usd: Math.max(0, currentReserved - unusedToRelease),
        spent_micro_usd: currentSpent + spentDelta,
        updated_at: new Date().toISOString(),
      }),
      cache: "no-store",
    }
  );
  if (!patchRes.ok) {
    throw new Error(
      `Postgres budget_ledger settle/release failed with HTTP ${patchRes.status}`
    );
  }
}
