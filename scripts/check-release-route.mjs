import "./require-cf-build.mjs";
import { strict as assert } from "node:assert";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";

// Exercise the actual scanner from the pinned vinext version. This resolves
// routing only; it does not evaluate the Worker-specific route module in Node.
const scannerUrl = new URL("./routing/app-router.js", import.meta.resolve("vinext"));
const { appRouter, matchAppRoute } = await import(scannerUrl.href);
const appDir = fileURLToPath(new URL("../app/", import.meta.url));
const routes = await appRouter(appDir);
const matched = matchAppRoute("/api/_release", routes);
assert.ok(matched?.route.routeHandler, "版本接口 /api/_release 未注册：请使用 %5Frelease 目录");
assert.equal(
  relative(appDir, matched.route.routeHandler).replaceAll("\\", "/"),
  "api/%5Frelease/route.ts",
  "版本接口应映射到受保护的 %5Frelease/route.ts",
);
console.log("[release-route] /api/_release -> api/%5Frelease/route.ts");
