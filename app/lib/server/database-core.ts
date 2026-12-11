/** Server-side D1 helpers. No binding discovery or fallback storage. */
export class DatabaseConfigurationError extends Error {
  readonly code = "DATABASE_NOT_CONFIGURED";
  constructor() {
    super("应用未配置 DB 数据库绑定，请由管理员升级应用配置后重新发布。");
    this.name = "DatabaseConfigurationError";
  }
}

export function requireDatabase(bindings: { readonly DB?: D1Database }): D1Database {
  if (!bindings.DB) throw new DatabaseConfigurationError();
  return bindings.DB;
}

export type DatabaseMigration = {
  /** Increasing identifiers, e.g. 0001_create_items. Never edit an applied migration. */
  id: string;
  /** One SQL statement per entry. D1 batch commits these and the marker atomically. */
  statements: readonly string[];
};

type AppliedMigration = { id: string; checksum: string };

async function migrationChecksum(migration: DatabaseMigration): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(migration.statements)));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Run before business queries. Failed migrations never receive a success marker. */
export async function applyMigrations(db: D1Database, migrations: readonly DatabaseMigration[]): Promise<void> {
  let previous = "";
  for (const migration of migrations) {
    if (!/^\d{4}_[a-z0-9_]+$/.test(migration.id) || migration.id <= previous
      || !migration.statements.length || migration.statements.some(sql => !sql.trim())) {
      throw new Error("数据库迁移必须按递增且唯一的 ID 排列，每项包含非空 SQL；请只追加迁移。");
    }
    previous = migration.id;
  }
  await db.prepare(`CREATE TABLE IF NOT EXISTS _app_schema_migrations (
    id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`).run();
  const { results } = await db.prepare("SELECT id, checksum FROM _app_schema_migrations ORDER BY id").all<AppliedMigration>();
  // Applied history must remain an unchanged prefix of this release's migrations.
  for (let index = 0; index < results.length; index++) {
    if (migrations[index]?.id !== results[index].id) throw new Error("已应用的数据库迁移被删除或重新排序；请恢复历史并追加新迁移。");
  }
  const applied = new Map(results.map(row => [row.id, row.checksum]));
  for (const migration of migrations) {
    const checksum = await migrationChecksum(migration);
    if (applied.has(migration.id)) {
      if (applied.get(migration.id) !== checksum) throw new Error(`数据库迁移 ${migration.id} 已被修改；请恢复原内容并追加新迁移。`);
      continue;
    }
    try {
      await db.batch([
        ...migration.statements.map(sql => db.prepare(sql)),
        db.prepare("INSERT INTO _app_schema_migrations (id, checksum) VALUES (?, ?)").bind(migration.id, checksum),
      ]);
    } catch (error) {
      // Another isolate may have committed the same migration after our read.
      // Its matching marker proves that all of its statements committed too.
      const concurrent = await db.prepare("SELECT checksum FROM _app_schema_migrations WHERE id = ?")
        .bind(migration.id).first<{ checksum: string }>();
      if (concurrent?.checksum !== checksum) throw error;
    }
  }
}
