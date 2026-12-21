import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Meterline — LLM FinOps & Cost Optimizer",
  description:
    "Model multi-workload LLM API spend across six provider families with deterministic pricing, capability gating, and marginal lever attribution.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-blue-500/30 selection:text-blue-100">
        {children}
      </body>
    </html>
  );
}
