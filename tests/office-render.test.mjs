import test from "node:test";
import { strict as assert } from "node:assert";
import { mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";

// Executed by the existing Cloudflare-only check command. This test fixture is
// bundled in a temporary directory, never added to the application's routes.
test("office components import and render without browser globals", async () => {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const output = await mkdtemp(join(root, ".office-ssr-"));
  try {
    await build({
      root, configFile: false, plugins: [react()], logLevel: "error",
      resolve: { alias: { "@": root } },
      build: {
        ssr: join(root, "tests/fixtures/office-render.tsx"), outDir: output,
        emptyOutDir: false, minify: false,
        rollupOptions: { output: { entryFileNames: "office-render.mjs" } },
      },
    });
    const { renderOfficeFixture } = await import(pathToFileURL(join(output, "office-render.mjs")).href);
    const html = renderOfficeFixture();
    assert.match(html, /<table/);
    assert.match(html, /服务器渲染检查/);
    assert.match(html, /正在加载编辑器/);
    assert.match(html, /上移/);
  } finally { await rm(output, { recursive: true, force: true }); }
});
