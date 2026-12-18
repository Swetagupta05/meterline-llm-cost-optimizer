import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/": ["./data/pricing/verified-catalog.json"],
    "/api/**": ["./data/pricing/verified-catalog.json"],
    "/report/**": ["./data/pricing/verified-catalog.json"],
  },
};

export default nextConfig;
