import { env } from "cloudflare:workers";
import { assertMigrationsReady, requireDatabase } from "./database-core.ts";
import { migrations } from "./migrations.ts";

/** Import only from server routes/modules. The template declares exactly env.DB. */
export function getDatabase(): D1Database {
  return requireDatabase(env);
}

/** Compatibility name: only verify readiness; remote CI executes migrations. */
export async function getMigratedDatabase(): Promise<D1Database> {
  const db = getDatabase();
  await assertMigrationsReady(db, migrations);
  return db;
}
