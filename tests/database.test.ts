import test from "node:test";
import { strict as assert } from "node:assert";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { applyMigrations, requireDatabase, inspectMigrations, assertMigrationsReady, recordMigrationRelease, inspectMigrationRelease, migrationPlan, type DatabaseMigration } from "../app/lib/server/database-core.ts";

// Real SQLite transactions; adapt only the D1 transport, never the migration SQL.
function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  const db = {
    prepare(sql: string) {
      let values: SQLInputValue[] = [];
      const statement = {
        bind(...params: SQLInputValue[]) { values = params; return statement; },
        async first<T>() { return (sqlite.prepare(sql).get(...values) ?? null) as unknown as T | null; },
        async all<T>() { return { results: sqlite.prepare(sql).all(...values) as unknown as T[] }; },
        runSync() { sqlite.prepare(sql).run(...values); return { success: true }; },
        async run() { return statement.runSync(); },
      };
      return statement;
    },
    async batch(statements: Array<{ runSync(): unknown }>) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.runSync());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
  } as unknown as D1Database;
  return { db, sqlite };
}

const initial: DatabaseMigration = { id: "0001_create_items", statements: ["CREATE TABLE items (id TEXT PRIMARY KEY, title TEXT NOT NULL)"] };

test("a callable RPC prepare property on ASSETS is never mistaken for DB", () => {
  const assets = new Proxy({}, { get: () => () => { throw new Error('The RPC receiver does not implement the method "prepare".'); } });
  assert.equal(typeof (assets as { prepare: unknown }).prepare, "function");
  assert.throws(() => requireDatabase({ ASSETS: assets } as unknown as { DB?: D1Database }), { code: "DATABASE_NOT_CONFIGURED" });
  const { db, sqlite } = fixture();
  try { assert.equal(requireDatabase({ DB: db }), db); } finally { sqlite.close(); }
});

test("reopening and appending migrations preserves stored business data", async () => {
  const { db, sqlite } = fixture();
  try {
    await applyMigrations(db, [initial]);
    sqlite.prepare("INSERT INTO items VALUES (?, ?)").run("one", "saved task");
    await applyMigrations(db, [initial]);
    await applyMigrations(db, [initial, { id: "0002_add_done", statements: ["ALTER TABLE items ADD COLUMN done INTEGER NOT NULL DEFAULT 0"] }]);
    assert.deepEqual({ ...sqlite.prepare("SELECT * FROM items").get() }, { id: "one", title: "saved task", done: 0 });
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM _app_schema_migrations").get()!.n, 2);
  } finally { sqlite.close(); }
});

test("failed migration rolls back schema and marker, then can be retried", async () => {
  const { db, sqlite } = fixture();
  try {
    await assert.rejects(applyMigrations(db, [{ ...initial, statements: [...initial.statements, "INSERT INTO missing_table VALUES (1)"] }]));
    assert.equal(sqlite.prepare("SELECT name FROM sqlite_schema WHERE name = 'items'").get(), undefined);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM _app_schema_migrations").get()!.n, 0);
    await applyMigrations(db, [initial]);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM _app_schema_migrations").get()!.n, 1);
  } finally { sqlite.close(); }
});

test("changed or removed history fails before a new migration is executed", async () => {
  const { db, sqlite } = fixture();
  try {
    await applyMigrations(db, [initial]);
    await assert.rejects(applyMigrations(db, [{ ...initial, statements: ["CREATE TABLE changed (id TEXT)"] }]), /已被修改/);
    await assert.rejects(applyMigrations(db, []), /被删除或重新排序/);
    await assert.rejects(applyMigrations(db, [initial, initial]), /递增且唯一/);
    assert.equal(sqlite.prepare("SELECT name FROM sqlite_schema WHERE name = 'changed'").get(), undefined);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM _app_schema_migrations").get()!.n, 1);
  } finally { sqlite.close(); }
});

test("concurrent first requests commit a migration once", async () => {
  const { db, sqlite } = fixture();
  try {
    await Promise.all([applyMigrations(db, [initial]), applyMigrations(db, [initial])]);
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM _app_schema_migrations").get()!.n, 1);
  } finally { sqlite.close(); }
});

test("a completed migration in one database does not skip another database", async () => {
  const first = fixture(); const second = fixture();
  try {
    await applyMigrations(first.db, [initial]);
    assert.equal(second.sqlite.prepare("SELECT name FROM sqlite_schema WHERE name = 'items'").get(), undefined);
    await applyMigrations(second.db, [initial]);
    assert.equal(second.sqlite.prepare("SELECT count(*) AS n FROM items").get()!.n, 0);
  } finally { first.sqlite.close(); second.sqlite.close(); }
});

test("business readiness checks are read-only and reject unapplied migrations", async () => {
  const { db, sqlite } = fixture();
  try {
    const status = await inspectMigrations(db, [initial]);
    assert.equal(status.ready, false); assert.deepEqual(status.pending, [initial.id]);
    await assert.rejects(assertMigrationsReady(db, [initial]), { code: "DATABASE_SCHEMA_NOT_READY" });
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table'").get()!.n, 0);
    await applyMigrations(db, [initial]);
    await assertMigrationsReady(db, [initial]);
  } finally { sqlite.close(); }
});

test("release receipts match commit, version, schema and application; older receipts survive compatible upgrades", async () => {
  const { db, sqlite } = fixture();
  try {
    const migrations = [initial];
    const release = { commitSha: "a".repeat(40), versionId: "version-a", workerName: "app-a", schemaHash: (await migrationPlan(migrations)).schemaHash };
    assert.equal((await inspectMigrationRelease(db, migrations, release)).ready, false);
    await assert.rejects(recordMigrationRelease(db, migrations, release), { code: "DATABASE_SCHEMA_NOT_READY" });
    await applyMigrations(db, migrations); await recordMigrationRelease(db, migrations, release);
    await recordMigrationRelease(db, migrations, release);
    assert.equal((await inspectMigrationRelease(db, migrations, release)).ready, true);
    for (const change of [{ commitSha: "b".repeat(40) }, { versionId: "version-b" }, { workerName: "app-b" }, { schemaHash: "c".repeat(64) }]) {
      assert.equal((await inspectMigrationRelease(db, migrations, { ...release, ...change })).ready, false);
    }
    await applyMigrations(db, [initial, { id: "0002_add_done", statements: ["ALTER TABLE items ADD COLUMN done INTEGER NOT NULL DEFAULT 0"] }]);
    assert.equal((await inspectMigrationRelease(db, migrations, release)).ready, true, "old code can continue reading an expanded schema");
    await assert.rejects(applyMigrations(db, migrations), /被删除或重新排序/, "an older release cannot migrate the database backwards");
    assert.equal(sqlite.prepare("SELECT count(*) AS n FROM _app_release_migrations").get()!.n, 1);
  } finally { sqlite.close(); }
});
