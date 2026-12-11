import "./require-cf-build.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrations } from "../app/lib/server/migrations.ts";
import { publishWithMigrations, parseCfResult } from "./release-pipeline.mjs";

const execute = promisify(execFile);
const cf = new URL("../node_modules/cf/bin/cf", import.meta.url);
const vite = new URL("../node_modules/vite/bin/vite.js", import.meta.url);
const root = new URL("../", import.meta.url);

async function runCf(args, options = {}) {
  let directory;
  try {
    const actual = [...args];
    if (options.batch) {
      directory = await mkdtemp(join(tmpdir(), "app-d1-migration-"));
      const file = join(directory, "batch.json");
      await writeFile(file, JSON.stringify(options.batch), { mode: 0o600 });
      actual.push("--batch", `@${file}`);
    }
    const { stdout, stderr } = await execute(process.execPath, [fileURLToPath(cf), ...actual], { cwd: root, env: process.env, maxBuffer: 8 * 1024 * 1024 });
    return parseCfResult(args, stdout, stderr);
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}

try {
  await publishWithMigrations({
    workerName: process.env.APP_WORKER_NAME || "webapp-release-development-template",
    commitSha: process.env.WORKERS_CI_COMMIT_SHA || "",
    migrations,
    runCf,
    async build(extra) {
      // Keep normal Vite build logs visible, but never print binding metadata or credentials.
      const { spawn } = await import("node:child_process");
      await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [fileURLToPath(vite), "build"], { cwd: root, env: { ...process.env, ...extra }, stdio: "inherit", shell: false });
        child.once("error", reject);
        child.once("close", code => code === 0 ? resolve() : reject(new Error(`Remote build failed (${code})`)));
      });
    },
    log(stage, details = {}) { console.log(JSON.stringify({ event: "application-release", stage, ...details })); },
  });
} catch (error) {
  console.error("[release-failed]", error instanceof Error ? error.message : "Unknown release failure");
  process.exitCode = 1;
}
