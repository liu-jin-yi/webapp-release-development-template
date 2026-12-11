import { bindings, defineConfig, defineWorker } from "cf/config";

const workerName = process.env.APP_WORKER_NAME || "webapp-release-development-template";
const projectId = process.env.APP_PROJECT_ID;

export default defineConfig({
  worker: defineWorker({
    name: workerName,
    entrypoint: "./worker-entry.ts",
    compatibilityDate: "2026-12-09",
    compatibilityFlags: ["nodejs_compat"],
    previewUrls: false,
    observability: { enabled: true, traces: { enabled: true } },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      // Each application has its own database. cf provisions it on first deploy.
      // APP_DATABASE_ID can pin a previously provisioned database during upgrades.
      DB: bindings.d1({ id: process.env.APP_DATABASE_ID || undefined, name: `${workerName}-db` }),
      RELEASE_MIGRATION_PROTOCOL: bindings.text("1"),
      RELEASE_RECOVERY_PROTOCOL: bindings.text(projectId ? "1" : "0"),
      RELEASE_RECOVERY_TRANSPORT: bindings.text("fetch"),
      ...(projectId ? { APPLICATION_RELEASE_CONTROL: bindings.worker({ worker: process.env.PLATFORM_WORKER_NAME || 'app-release',
        exportName: 'ApplicationControl', props: { projectId, workerName } }) } : {}),
      RELEASE_SCHEMA_HASH: bindings.text(process.env.RELEASE_SCHEMA_HASH || "unprepared"),
      RELEASE_WORKER_NAME: bindings.text(workerName),
      RELEASE_VERSION: bindings.versionMetadata(),
      RELEASE_COMMIT_SHA: bindings.text(process.env.WORKERS_CI_COMMIT_SHA || "unknown"),
      PLATFORM_ORIGIN: bindings.text(process.env.PLATFORM_ORIGIN || ""),
    },
  }),
});
