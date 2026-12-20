import { NextResponse } from "next/server";
import { attachRequestId } from "./logger";

export type BoundedJsonResult =
  | { ok: true; data: unknown }
  | { ok: false; response: NextResponse; errorCategory: string };

/**
 * Validates Content-Type (allowing omitted header or application/json*), enforces byte limits,
 * and safely parses JSON without leaking parser internals.
 */
export async function parseBoundedJsonRequest(
  request: Request,
  options: { maxBytes: number; maxBytesLabel: string; requestId: string }
): Promise<BoundedJsonResult> {
  const rawContentType = request.headers.get("content-type")?.trim();
  if (rawContentType) {
    const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase();
    const isJsonType =
      mediaType === "application/json" ||
      mediaType?.endsWith("+json");
    if (!isJsonType) {
      return {
        ok: false,
        errorCategory: "unsupported_media_type",
        response: attachRequestId(
          NextResponse.json(
            {
              error: "Unsupported Content-Type. Expected application/json.",
            },
            { status: 415 }
          ),
          options.requestId
        ),
      };
    }
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > options.maxBytes) {
    return {
      ok: false,
      errorCategory: "payload_too_large",
      response: attachRequestId(
        NextResponse.json(
          { error: `Request payload exceeds ${options.maxBytesLabel} limit.` },
          { status: 413 }
        ),
        options.requestId
      ),
    };
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > options.maxBytes) {
    return {
      ok: false,
      errorCategory: "payload_too_large",
      response: attachRequestId(
        NextResponse.json(
          { error: `Request payload exceeds ${options.maxBytesLabel} limit.` },
          { status: 413 }
        ),
        options.requestId
      ),
    };
  }

  try {
    return { ok: true, data: JSON.parse(rawBody) };
  } catch {
    return {
      ok: false,
      errorCategory: "malformed_json",
      response: attachRequestId(
        NextResponse.json(
          { error: "Malformed JSON request body." },
          { status: 400 }
        ),
        options.requestId
      ),
    };
  }
}

/**
 * Validates `NEXT_PUBLIC_APP_URL` as an HTTP/HTTPS origin, falling back safely to
 * the incoming request's origin when absent or malformed.
 */
export function resolveSafeAppOrigin(requestUrl: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // Fall through cleanly to request origin
    }
  }
  return new URL(requestUrl).origin;
}
