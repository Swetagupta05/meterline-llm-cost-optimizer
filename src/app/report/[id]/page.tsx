import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicReportView } from "@/components/meterline/PublicReportView";
import { getPublicReportById } from "@/lib/server/reports-store";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await props.params;
  const projection = await getPublicReportById(id);

  if (!projection) {
    return {
      title: "Meterline — Saved LLM Cost Optimization Report",
      description:
        "Deterministic LLM API cost optimization snapshot with verified provider pricing provenance and disclosed assumptions.",
      robots: { index: false, follow: false },
    };
  }

  const { monthlySavingsUsd, annualSavingsUsd, savingsPct, currentMonthlyUsd, finalMonthlyUsd } =
    projection.report.totals.display;
  const ogTitle = `Meterline Report: Save ${monthlySavingsUsd}/mo (${savingsPct}) on LLM API Spend`;
  const ogDescription = `Projected ${annualSavingsUsd}/yr savings (${currentMonthlyUsd} -> ${finalMonthlyUsd}/mo) across ${projection.report.workloads.length} workload(s) with verified pricing provenance.`;
  const ogImageUrl = `/report/${projection.id}/opengraph-image`;

  return {
    title: ogTitle,
    description: ogDescription,
    robots: {
      index: false,
      follow: false,
    },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      type: "article",
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `Meterline optimization report showing ${monthlySavingsUsd}/mo savings`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description: ogDescription,
      images: [ogImageUrl],
    },
  };
}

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
