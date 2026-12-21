import React from "react";

/**
 * Geometric stepped metering mark representing baseline -> optimized LLM spend.
 */
export function MeterlineLogo({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1.5"
        y="1.5"
        width="21"
        height="21"
        rx="5.5"
        fill="#111114"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="1.25"
      />
      <rect x="6" y="7" width="3" height="10" rx="1.2" fill="#71717a" />
      <rect x="10.5" y="10" width="3" height="7" rx="1.2" fill="#60a5fa" />
      <rect x="15" y="13" width="3" height="4" rx="1.2" fill="#34d399" />
    </svg>
  );
}

/**
 * Parses internal catalog IDs (`creator::model-id`) into clean display parts
 * while leaving full IDs intact when needed for selection/test matching.
 */
export function formatCatalogIdentifier(rawId: string): {
  provider: string | null;
  model: string;
} {
  const parts = rawId.split("::");
  if (parts.length === 2 && parts[0] && parts[1]) {
    return { provider: parts[0], model: parts[1] };
  }
  return { provider: null, model: rawId };
}
