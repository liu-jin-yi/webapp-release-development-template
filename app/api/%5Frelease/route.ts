import { env } from "cloudflare:workers";
import { getDatabase } from "../../lib/server/database.ts";
import { inspectMigrationRelease } from "../../lib/server/database-core.ts";
import { migrations } from "../../lib/server/migrations.ts";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const migration = await inspectMigrationRelease(getDatabase(), migrations, {
      commitSha: env.RELEASE_COMMIT_SHA, versionId: env.RELEASE_VERSION.id,
      workerName: env.RELEASE_WORKER_NAME, schemaHash: env.RELEASE_SCHEMA_HASH,
    });
    return Response.json({ commitSha: env.RELEASE_COMMIT_SHA, migration }, {
      status: migration.ready ? 200 : 503, headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[release-migration-check]", error);
    return Response.json({ commitSha: env.RELEASE_COMMIT_SHA, migration: { protocol: 1, ready: false } }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
}
