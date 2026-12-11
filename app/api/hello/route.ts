import { getDatabase } from "../../lib/server/database.ts";
import { DatabaseConfigurationError } from "../../lib/server/database-core.ts";

export const dynamic = "force-dynamic";

/** Read-only reachability probe; never creates tables or writes business data. */
export async function GET() {
  try {
    const row = await getDatabase().prepare("SELECT 1 AS ok").first<{ ok: number }>();
    if (row?.ok !== 1) throw new Error("数据库健康检查未返回预期结果");
    return Response.json({
      ok: true,
      message: "Hello from vinext on Cloudflare Workers",
      database: { binding: "DB", reachable: true },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const missing = error instanceof DatabaseConfigurationError;
    console.error("[database-health]", error);
    return Response.json({
      ok: false,
      database: { binding: "DB", reachable: false },
      error: { code: missing ? error.code : "DATABASE_UNAVAILABLE", message: missing ? error.message : "应用数据库暂不可用，请检查服务端日志。" },
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
