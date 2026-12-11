import "./require-cf-build.mjs";
import { fileURLToPath } from "node:url";
import { migrations } from "../app/lib/server/migrations.ts";
import { publishWithMigrations } from "./release-pipeline.mjs";
import { runCf } from "./cf-command.mjs";
import { recoveryClient } from './recovery-client.mjs';

const vite = new URL("../node_modules/vite/bin/vite.js", import.meta.url);
const root = new URL("../", import.meta.url);

try {
  await publishWithMigrations({
    workerName: process.env.APP_WORKER_NAME || "webapp-release-development-template",
    commitSha: process.env.WORKERS_CI_COMMIT_SHA || "",
    migrations,
    runCf,
    control: process.env.APP_PROJECT_ID || process.env.PLATFORM_RELEASE_KEY ? recoveryClient({
      origin: process.env.PLATFORM_ORIGIN, projectId: process.env.APP_PROJECT_ID, key: process.env.PLATFORM_RELEASE_KEY,
    }) : undefined,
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
