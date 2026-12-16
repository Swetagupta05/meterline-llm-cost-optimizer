import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Meterline — LLM Cost Optimizer",
  description:
    "Evidence-driven LLM cost optimizer with deterministic cost modeling and provenance-backed pricing.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
