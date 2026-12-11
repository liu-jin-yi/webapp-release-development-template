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

export type AppliedMigration = { id: string; checksum: string };

export class DatabaseSchemaNotReadyError extends Error {
  readonly code = "DATABASE_SCHEMA_NOT_READY";
  constructor(message = "应用数据库尚未完成当前版本的迁移，请检查远程发布日志。") {
    super(message);
    this.name = "DatabaseSchemaNotReadyError";
  }
}

async function migrationChecksum(migration: DatabaseMigration): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(migration.statements)));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function migrationPlan(migrations: readonly DatabaseMigration[]) {
  let previous = "";
  for (const migration of migrations) {
    if (!/^\d{4}_[a-z0-9_]+$/.test(migration.id) || migration.id <= previous
      || !migration.statements.length || migration.statements.some(sql => !sql.trim())) {
      throw new Error("数据库迁移必须按递增且唯一的 ID 排列，每项包含非空 SQL；请只追加迁移。");
    }
    previous = migration.id;
  }
  const entries = await Promise.all(migrations.map(async migration => ({ id: migration.id, checksum: await migrationChecksum(migration) })));
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(entries)));
  return { entries, schemaHash: Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("") };
}

async function tableExists(db: D1Database, name: string): Promise<boolean> {
  return !!await db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ?").bind(name).first();
}

/** Read-only. Newer schemas may serve older code during a compatible rollout. */
export async function inspectMigrations(db: D1Database, migrations: readonly DatabaseMigration[]) {
  const plan = await migrationPlan(migrations);
  const rows = await tableExists(db, "_app_schema_migrations")
    ? (await db.prepare("SELECT id, checksum FROM _app_schema_migrations ORDER BY id").all<AppliedMigration>()).results : [];
  const pending: string[] = [];
  for (let index = 0; index < plan.entries.length; index++) {
    const expected = plan.entries[index]; const actual = rows[index];
    if (!actual) pending.push(expected.id);
    else if (actual.id !== expected.id || actual.checksum !== expected.checksum) {
      throw new DatabaseSchemaNotReadyError(`数据库迁移历史与 ${expected.id} 不匹配，不能继续业务操作。`);
    }
  }
  return { ready: pending.length === 0, pending, schemaHash: plan.schemaHash };
}

export async function assertMigrationsReady(db: D1Database, migrations: readonly DatabaseMigration[]): Promise<void> {
  const status = await inspectMigrations(db, migrations);
  if (!status.ready) throw new DatabaseSchemaNotReadyError();
}

/** Only the remote release pipeline executes migrations, never business requests. */
export async function applyMigrations(db: D1Database, migrations: readonly DatabaseMigration[], beforeMigration?: () => Promise<unknown>): Promise<void> {
  await beforeMigration?.();
  const plan = await migrationPlan(migrations);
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
    await beforeMigration?.();
    const checksum = plan.entries.find(entry => entry.id === migration.id)!.checksum;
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

export type MigrationRelease = { commitSha: string; versionId: string; workerName: string; schemaHash: string };

/** A per-version receipt is written only after read-back verification succeeds. */
export async function recordMigrationRelease(db: D1Database, migrations: readonly DatabaseMigration[], release: MigrationRelease): Promise<void> {
  const status = await inspectMigrations(db, migrations);
  if (!status.ready || status.schemaHash !== release.schemaHash) throw new DatabaseSchemaNotReadyError();
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS _app_release_migrations (
      version_id TEXT PRIMARY KEY, commit_sha TEXT NOT NULL, worker_name TEXT NOT NULL,
      schema_hash TEXT NOT NULL, verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    db.prepare(`INSERT INTO _app_release_migrations (version_id, commit_sha, worker_name, schema_hash)
      VALUES (?, ?, ?, ?) ON CONFLICT(version_id) DO NOTHING`)
      .bind(release.versionId, release.commitSha, release.workerName, release.schemaHash),
  ]);
  if (!(await inspectMigrationRelease(db, migrations, release)).ready) throw new DatabaseSchemaNotReadyError();
}

/** Used by the protected release endpoint; no writes or migrations occur here. */
export async function inspectMigrationRelease(db: D1Database, migrations: readonly DatabaseMigration[], release: MigrationRelease) {
  const status = await inspectMigrations(db, migrations);
  const receipt = await tableExists(db, "_app_release_migrations")
    ? await db.prepare("SELECT commit_sha, worker_name, schema_hash FROM _app_release_migrations WHERE version_id = ?")
      .bind(release.versionId).first<{ commit_sha: string; worker_name: string; schema_hash: string }>() : null;
  return { protocol: 1, schemaHash: status.schemaHash, versionId: release.versionId,
    ready: status.ready && status.schemaHash === release.schemaHash && receipt?.commit_sha === release.commitSha
      && receipt?.worker_name === release.workerName && receipt?.schema_hash === release.schemaHash };
}
