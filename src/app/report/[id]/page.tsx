import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicReportView } from "@/components/meterline/PublicReportView";
import { getPublicReportById } from "@/lib/server/reports-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Meterline — Saved LLM Cost Optimization Report",
  description:
    "Deterministic LLM API cost optimization snapshot with verified provider pricing provenance and disclosed assumptions.",
  robots: {
    index: false,
    follow: false,
  },
  openGraph: {
    title: "Meterline — Saved LLM Cost Optimization Report",
    description:
      "Inspect deterministic LLM savings across routing, downgrade, caching, batch pricing, and committed capacity.",
    type: "article",
  },
  twitter: {
    card: "summary",
    title: "Meterline — Saved LLM Cost Optimization Report",
    description:
      "Deterministic LLM API optimization snapshot with verified provider pricing.",
  },
};

export default async function PublicReportPage(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  const projection = await getPublicReportById(id);

  if (!projection) {
    notFound();
  }

  return <PublicReportView projection={projection} />;
}
