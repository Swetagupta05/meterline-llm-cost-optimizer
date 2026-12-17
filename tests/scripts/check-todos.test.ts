import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const MARKER = "TODO" + "(user)";
const SCRIPT_PATH = path.join(process.cwd(), "scripts", "check-todos.mjs");

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

async function runCheckTodos(rootDir: string): Promise<{
  exitCode: number;
  stdout: string;
  stderr: string;
}> {
  try {
    const { stdout, stderr } = await execFileAsync("node", [
      SCRIPT_PATH,
      "--root",
      rootDir,
    ]);
    return { exitCode: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return {
      exitCode: typeof e.code === "number" ? e.code : 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
    };
  }
}

describe("scripts/check-todos.mjs", () => {
  it("ignores node_modules, .git, scripts/, and doc-only lines, and decrements when a real marker is resolved", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "meterline-todos-"));
    tempDirs.push(root);

    await mkdir(path.join(root, "node_modules", "pkg"), { recursive: true });
    await mkdir(path.join(root, ".git"), { recursive: true });
    await mkdir(path.join(root, "scripts"), { recursive: true });
    await mkdir(path.join(root, "docs"), { recursive: true });

    // Ignored directories & doc-only line:
    await writeFile(
      path.join(root, "node_modules", "pkg", "index.js"),
      `// ${MARKER}: ignored dependency\n`,
      "utf8"
    );
    await writeFile(
      path.join(root, ".git", "COMMIT_EDITMSG"),
      `${MARKER}: ignored git internal\n`,
      "utf8"
    );
    await writeFile(
      path.join(root, "scripts", "helper.ts"),
      `// ${MARKER}: ignored scripts dir\n`,
      "utf8"
    );
    await writeFile(
      path.join(root, "docs", "PLAN.md"),
      `Run npm run check:todos to confirm zero unresolved ${MARKER} markers remain.\n`,
      "utf8"
    );

    // Real unresolved markers (count = 2):
    await writeFile(
      path.join(root, "README.md"),
      `Live URL: ${MARKER}: add deployment URL\n`,
      "utf8"
    );
    await writeFile(
      path.join(root, "BUILD_LOG.md"),
      `Hours worked: ${MARKER}: add real hours\n`,
      "utf8"
    );

    const first = await runCheckTodos(root);
    expect(first.exitCode).toBe(1);
    expect(first.stderr).toContain(`Found 2 unresolved ${MARKER} marker(s):`);
    expect(first.stderr).not.toContain("node_modules");
    expect(first.stderr).not.toContain(".git");
    expect(first.stderr).not.toContain("scripts");
    expect(first.stderr).not.toContain("PLAN.md");

    // Resolve one real marker -> count drops from 2 to 1:
    await writeFile(
      path.join(root, "README.md"),
      "Live URL: https://meterline.example.com\n",
      "utf8"
    );
    const second = await runCheckTodos(root);
    expect(second.exitCode).toBe(1);
    expect(second.stderr).toContain(`Found 1 unresolved ${MARKER} marker(s):`);

    // Resolve remaining real marker -> exits 0 cleanly:
    await writeFile(
      path.join(root, "BUILD_LOG.md"),
      "Hours worked: 4.5\n",
      "utf8"
    );
    const third = await runCheckTodos(root);
    expect(third.exitCode).toBe(0);
    expect(third.stdout).toContain(`OK: Zero ${MARKER} markers found.`);
  });
});
