/**
 * Pure BigInt integer money math at fixed scale (`1 USD = 10^48` internal sub-units).
 *
 * ZERO floating-point operations occur inside any monetary calculation.
 * Intermediate lever calculations preserve full exact integer precision at 10^-48 USD,
 * convert half-up to integer micro-dollars (`1 USD = 1_000_000n`) for reporting,
 * and round to USD cents (`$0.01`) ONLY at final display formatting.
 */

export const MICRO_PER_USD = 1_000_000n;
export const PARTS_PER_MILLION = 1_000_000n;
export const PARTS_PER_TRILLION = 1_000_000_000_000n;
export const SUB_UNITS_PER_MICRO = 10n ** 42n; // 10^48 / 10^6
export const ZERO_SUB_UNITS = 0n;

/**
 * Parses a decimal number or string (without scientific float arithmetic on money)
 * scaled by `10^decimals` into an exact `bigint`.
 */
export function parseDecimalToScaledBigInt(
  input: number | string,
  decimals: number
): bigint {
  const raw = typeof input === "number" ? String(input) : input.trim();
  if (!Number.isFinite(typeof input === "number" ? input : Number(raw))) {
    throw new RangeError(`Non-finite decimal value: ${raw}`);
  }

  let str = raw;
  let negative = false;
  if (str.startsWith("-")) {
    negative = true;
    str = str.slice(1);
  } else if (str.startsWith("+")) {
    str = str.slice(1);
  }

  const expMatch = /^([^eE]+)[eE]([+-]?\d+)$/.exec(str);
  const coeff = expMatch ? expMatch[1]! : str;
  const exp = expMatch ? Number.parseInt(expMatch[2]!, 10) : 0;

  if (Math.abs(exp) > 64) {
    throw new RangeError(`Exponent out of bounds: ${raw}`);
  }

  const parts = coeff.split(".");
  if (parts.length > 2) {
    throw new RangeError(`Malformed decimal string: ${raw}`);
  }

  const intPart = parts[0] ?? "0";
  const fracPart = parts[1] ?? "";
  let digits = `${intPart}${fracPart}`.replace(/^0+/, "") || "0";
  const decimalShift = exp - fracPart.length + decimals;

  if (decimalShift < 0) {
    const trim = -decimalShift;
    if (trim >= digits.length) {
      return 0n;
    }
    const kept = digits.slice(0, digits.length - trim);
    const nextDigit = Number(digits[digits.length - trim] ?? "0");
    let res = BigInt(kept);
    if (nextDigit >= 5) res += 1n;
    return negative ? -res : res;
  }

  digits = digits + "0".repeat(decimalShift);
  const res = BigInt(digits);
  return negative ? -res : res;
}

/**
 * Converts a USD-per-1M-tokens price into integer pico-USD per 1M tokens (`10^-12 USD / 1M`),
 * which equals exact `10^-18 USD` per single token.
 */
export function usdPer1mToPicoPerToken(usdPer1m: number): bigint {
  if (usdPer1m < 0) {
    throw new RangeError(`Price cannot be negative: ${usdPer1m}`);
  }
  return parseDecimalToScaledBigInt(usdPer1m, 12);
}

/**
 * Converts a percentage `[0, 100]` to integer parts per million (`100% = 1_000_000n`).
 */
export function pctToPartsPerMillion(pct: number): bigint {
  if (pct < 0 || pct > 100) {
    throw new RangeError(`Percentage out of bounds [0, 100]: ${pct}`);
  }
  return parseDecimalToScaledBigInt(pct, 4); // pct * 10_000n
}

export function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new RangeError("Denominator must be positive");
  }
  if (numerator >= 0n) {
    return (numerator + denominator / 2n) / denominator;
  }
  return -((-numerator + denominator / 2n) / denominator);
}

/**
 * Converts exact `10^-48 USD` sub-units half-up to integer micro-USD (`10^-6 USD`).
 */
export function subUnitsToMicroUsd(subUnits: bigint): bigint {
  return roundHalfUpDiv(subUnits, SUB_UNITS_PER_MICRO);
}

/**
 * Converts integer micro-USD half-up to integer USD cents (`$0.01`).
 * Used strictly at final display formatting.
 */
export function microUsdToCents(microUsd: bigint): bigint {
  return roundHalfUpDiv(microUsd, 10_000n);
}

export function formatMicroUsd(microUsd: bigint): string {
  const cents = microUsdToCents(microUsd);
  const sign = cents < 0n ? "-" : "";
  const abs = cents < 0n ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${sign}$${whole.toString()}.${frac}`;
}

export function formatSavingsPct(
  currentMicroUsd: bigint,
  savingsMicroUsd: bigint
): string {
  if (currentMicroUsd <= 0n || savingsMicroUsd <= 0n) {
    return "0.0%";
  }
  // Compute tenths of a percent half-up without floats
  const tenths = roundHalfUpDiv(savingsMicroUsd * 1_000n, currentMicroUsd);
  const whole = tenths / 10n;
  const tenth = tenths % 10n;
  return `${whole.toString()}.${tenth.toString()}%`;
}

export function minBigInt(a: bigint, b: bigint): bigint {
  return a <= b ? a : b;
}

export function assertRunDateFormat(runDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(runDate)) {
    throw new RangeError(
      `Invalid runDate '${runDate}': expected ISO date YYYY-MM-DD (no Date.now() allowed in engine)`
    );
  }
  const ms = Date.parse(`${runDate}T00:00:00.000Z`);
  if (Number.isNaN(ms)) {
    throw new RangeError(`Invalid calendar date '${runDate}'`);
  }
  return runDate;
}
