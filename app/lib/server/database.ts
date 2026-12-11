import { env } from "cloudflare:workers";
import { applyMigrations, requireDatabase } from "./database-core.ts";
import { migrations } from "./migrations.ts";

/** Import only from server routes/modules. The template declares exactly env.DB. */
export function getDatabase(): D1Database {
  return requireDatabase(env);
}

/** Run append-only application migrations before executing business SQL. */
export async function getMigratedDatabase(): Promise<D1Database> {
  const db = getDatabase();
  await applyMigrations(db, migrations);
  return db;
}
