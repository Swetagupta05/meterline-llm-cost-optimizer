import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  findDuplicateJsonKeys,
  VerifiedCatalogFileSchema,
  type VerifiedCatalogFile,
} from "./verified-schema";

export async function loadVerifiedCatalog(): Promise<VerifiedCatalogFile> {
  const filePath = path.join(
    process.cwd(),
    "data",
    "pricing",
    "verified-catalog.json"
  );
  const raw = await readFile(filePath, "utf8");
  const dupKeys = findDuplicateJsonKeys(raw);
  if (dupKeys.length > 0) {
    throw new Error(
      `Duplicate JSON keys in verified-catalog.json: ${dupKeys.join(", ")}`
    );
  }
  return VerifiedCatalogFileSchema.parse(JSON.parse(raw));
}
