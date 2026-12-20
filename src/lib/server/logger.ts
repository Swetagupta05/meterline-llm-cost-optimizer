import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

export type LogLevel = "info" | "warn" | "error";

export interface StructuredServerLog {
  ts: string;
  level: LogLevel;
  requestId: string;
  route: string;
  operation: string;
  status?: number;
  durationMs?: number;
  errorCategory?: string;
  providerCategory?: string;
  reservationId?: string;
}

export function createRequestId(): string {
  return randomUUID();
}

export function logServerEvent(
  event: Omit<StructuredServerLog, "ts">
): StructuredServerLog {
  const payload: StructuredServerLog = {
    ts: new Date().toISOString(),
    level: event.level,
    requestId: event.requestId,
    route: event.route,
    operation: event.operation,
    ...(event.status !== undefined ? { status: event.status } : {}),
    ...(event.durationMs !== undefined
      ? { durationMs: Math.round(event.durationMs) }
      : {}),
    ...(event.errorCategory ? { errorCategory: event.errorCategory } : {}),
    ...(event.providerCategory
      ? { providerCategory: event.providerCategory }
      : {}),
    ...(event.reservationId ? { reservationId: event.reservationId } : {}),
  };

  const serialized = JSON.stringify(payload);
  if (event.level === "error") {
    console.error(serialized);
  } else if (event.level === "warn") {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
  return payload;
}

export function attachRequestId<T extends NextResponse>(
  response: T,
  requestId: string
): T {
  response.headers.set("X-Request-Id", requestId);
  return response;
}
