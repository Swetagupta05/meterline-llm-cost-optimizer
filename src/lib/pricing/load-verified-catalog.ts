import verifiedCatalogRaw from "../../../data/pricing/verified-catalog.json";
import {
  VerifiedCatalogFileSchema,
  type VerifiedCatalogFile,
} from "./verified-schema";

let cachedCatalog: VerifiedCatalogFile | null = null;

/**
 * Loads the verified pricing catalog from static JSON import so Next.js/Vercel
 * serverless bundles include it reliably without relying on runtime cwd paths.
 */
export async function loadVerifiedCatalog(): Promise<VerifiedCatalogFile> {
  if (!cachedCatalog) {
    cachedCatalog = VerifiedCatalogFileSchema.parse(verifiedCatalogRaw);
  }
  return cachedCatalog;
}
