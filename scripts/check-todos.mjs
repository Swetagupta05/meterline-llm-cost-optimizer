import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const NEEDLE = "TODO" + "(user)";

const IGNORED_DIRS = new Set([
  ".git",
  ".next",
  "node_modules",
  "coverage",
  "dist",
  "out",
]);

const IGNORED_FILES = new Set([
  path.normalize("scripts/check-todos.mjs"),
  path.normalize("scripts/check-todos.sh"),
]);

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

    if (IGNORED_FILES.has(rel)) continue;
    if (entry.name.endsWith(".pdf")) continue;

    const text = await readFile(full, "utf8");
    if (!text.includes(NEEDLE)) continue;

    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i]?.includes(NEEDLE)) {
        hits.push(`${rel}:${i + 1}: ${lines[i].trim()}`);
      }
    }
  }
}

async function main() {
  const root = process.cwd();
  const hits = [];
  await walk(root, root, hits);

  if (hits.length > 0) {
    console.error(
      `Found ${hits.length} unresolved ${NEEDLE} marker(s):\n` +
        hits.map((h) => `  - ${h}`).join("\n")
    );
    process.exit(1);
  }

  console.log(`OK: Zero ${NEEDLE} markers found.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
