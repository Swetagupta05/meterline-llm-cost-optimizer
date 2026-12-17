import { MeterlineWorkspace } from "@/components/meterline/MeterlineWorkspace";
import { loadVerifiedCatalog } from "@/lib/pricing/load-verified-catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const catalog = await loadVerifiedCatalog();
  const initialRunDate = new Date().toISOString().slice(0, 10);

  return (
    <MeterlineWorkspace
      catalog={catalog.models}
      initialRunDate={initialRunDate}
    />
  );
}
