import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const NEEDLE = "TODO" + "(user)";

export const IGNORED_DIRS = new Set([
  ".git",
  ".next",
  "node_modules",
  "coverage",
  "dist",
  "out",
  "scripts",
]);

const DOC_ONLY_LINE_PATTERN =
  /check[:\-]todos|todo\s+guard|unresolved\s+.*marker|markers?\s+(?:found|remain)/i;

/**
 * Returns true when a line only documents the check-todos guard itself
 * rather than representing an unresolved actionable marker.
 */
export function isCheckDocumentationLine(line) {
  return DOC_ONLY_LINE_PATTERN.test(line);
}

async function walk(dir, root, hits) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.normalize(path.relative(root, full));

    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        await walk(full, root, hits);
      }
      continue;
    }

    if (entry.name.endsWith(".pdf")) continue;

    const text = await readFile(full, "utf8");
    if (!text.includes(NEEDLE)) continue;

    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      if (line.includes(NEEDLE) && !isCheckDocumentationLine(line)) {
        hits.push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    }
  }
}

export async function scanTodoMarkers(root = process.cwd()) {
  const hits = [];
  await walk(root, root, hits);
  return hits;
}

async function main() {
  const rootArgIndex = process.argv.indexOf("--root");
  const targetRoot =
    rootArgIndex >= 0 && process.argv[rootArgIndex + 1]
      ? path.resolve(process.argv[rootArgIndex + 1])
      : process.cwd();

  const hits = await scanTodoMarkers(targetRoot);

  if (hits.length > 0) {
    console.error(
      `Found ${hits.length} unresolved ${NEEDLE} marker(s):\n` +
        hits.map((h) => `  - ${h}`).join("\n")
    );
    process.exit(1);
  }

  console.log(`OK: Zero ${NEEDLE} markers found.`);
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
