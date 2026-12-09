import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: process.env.APP_WORKER_NAME || "webapp-release-development-template",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-09",
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: true, traces: { enabled: true } },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      RELEASE_COMMIT_SHA: bindings.text(process.env.WORKERS_CI_COMMIT_SHA || "unknown"),
      PLATFORM_ORIGIN: bindings.text(process.env.PLATFORM_ORIGIN || ""),
    },
  }),
});
