import test from "node:test";
import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import { cliDatabase, publishWithMigrations, parseCfResult } from "../scripts/release-pipeline.mjs";
import { runCf } from "../scripts/cf-command.mjs";

const versionId = "11111111-1111-4111-8111-111111111111";
const databaseId = "22222222-2222-4222-8222-222222222222";
const previousVersionId = "33333333-3333-4333-8333-333333333333";
const commitSha = "a".repeat(40);
const initial = { id: "0001_items", statements: ["CREATE TABLE items (id TEXT PRIMARY KEY, title TEXT NOT NULL)"] };

function fixture(options = {}) {
  const sqlite = new DatabaseSync(":memory:");
  const calls = []; let schemaHash; let promoted = false; let deploymentReads = 0;
  const runCf = async (args, input = {}) => {
    const command = args.slice(0, 3).join(" "); calls.push({ command, args, input });
    if (command === "workers versions create") return { id: versionId };
    if (command === "workers versions get" && args[3] === previousVersionId) return { id: previousVersionId,
      bindings: [{ name: "DB", type: "d1", database_id: options.priorDatabaseId ?? databaseId }] };
    if (command === "workers versions get") return { id: versionId, bindings: [
      { name: "DB", type: "d1", database_id: options.databaseId ?? databaseId },
      { name: "RELEASE_VERSION", type: "version_metadata" },
      ...Object.entries({ ...(options.protected ? { RELEASE_RECOVERY_PROTOCOL: "1" } : {}), RELEASE_MIGRATION_PROTOCOL: "1", RELEASE_SCHEMA_HASH: schemaHash, RELEASE_COMMIT_SHA: commitSha,
        RELEASE_WORKER_NAME: options.workerBinding ?? "app-a" }).map(([name, text]) => ({ name, text, type: "plain_text" })),
    ] };
    if (command === "workers deployments list") {
      deploymentReads++;
      if (options.initial && !promoted) return { deployments: [] };
      return { deployments: [{ id: promoted ? "new" : options.conflict && deploymentReads > 1 ? "external" : "old",
        versions: [{ version_id: promoted ? versionId : previousVersionId, percentage: 100 }] }] };
    }
    if (command === "workers deployments create") {
      assert.equal(sqlite.prepare("SELECT commit_sha FROM _app_release_migrations WHERE version_id=?").get(versionId).commit_sha, commitSha);
      assert.equal(sqlite.prepare("SELECT name FROM sqlite_schema WHERE name='items'").get().name, "items");
      promoted = true;
      if (options.lostPromotion) throw new Error("response lost after promotion");
      return {};
    }
    if (command === "workers triggers deploy") return {};
    if (args[0] === "d1") {
      assert.equal(args[2], databaseId, "migrate only the DB bound to the uploaded version");
      sqlite.exec("BEGIN");
      try {
        const rows = input.batch.map(({ sql, params }) => {
          const statement = sqlite.prepare(sql);
          if (statement.columns().length) return { success: true, results: statement.all(...params) };
          statement.run(...params); return { success: true, results: [] };
        });
        sqlite.exec("COMMIT"); return rows;
      } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    }
    throw new Error(`Unexpected command ${command}`);
  };
  const input = { workerName: "app-a", commitSha, migrations: [initial], runCf,
    async build(extra) { schemaHash = extra.RELEASE_SCHEMA_HASH; calls.push({ command: "build" }); } };
  return { sqlite, calls, input };
}

test("initial and subsequent releases migrate the uploaded binding before any promotion", async () => {
  for (const initial of [true, false]) {
    const f = fixture({ initial });
    try {
      const result = await publishWithMigrations(f.input);
      assert.equal(result.versionId, versionId); assert.equal(result.databaseId, databaseId);
      const commands = f.calls.map(call => call.command);
      assert.equal(commands[0], "build");
      assert.ok(commands.indexOf("workers versions create") < commands.findIndex(command => command.startsWith("d1 query")));
      assert.ok(commands.lastIndexOf("workers triggers deploy") < commands.indexOf("workers deployments create"));
      assert.equal(commands.filter(command => command === "workers deployments create").length, 1);
    } finally { f.sqlite.close(); }
  }
});

test("failed migration rolls back and blocks receipt, triggers and promotion", async () => {
  const f = fixture();
  try {
    f.input.migrations = [{ ...initial, statements: [...initial.statements, "INSERT INTO absent_table VALUES (1)"] }];
    await assert.rejects(publishWithMigrations(f.input));
    assert.equal(f.sqlite.prepare("SELECT name FROM sqlite_schema WHERE name='items'").get(), undefined);
    assert.equal(f.sqlite.prepare("SELECT name FROM sqlite_schema WHERE name='_app_release_migrations'").get(), undefined);
    assert.equal(f.calls.some(call => call.command === "workers deployments create" || call.command === "workers triggers deploy"), false);
  } finally { f.sqlite.close(); }
});

test("version identity mismatch and external deployment changes block promotion", async () => {
  for (const options of [{ workerBinding: "app-b" }, { databaseId: "invalid" }, { priorDatabaseId: "another-db" }, { conflict: true }]) {
    const f = fixture(options);
    try {
      await assert.rejects(publishWithMigrations(f.input));
      assert.equal(f.calls.some(call => call.command === "workers deployments create"), false);
      if (!options.conflict) assert.equal(f.calls.some(call => call.args?.[0] === "d1"), false);
    } finally { f.sqlite.close(); }
  }
});

test("a lost promotion response is reconciled by reads without replaying the write", async () => {
  const f = fixture({ lostPromotion: true });
  try {
    await publishWithMigrations(f.input);
    assert.equal(f.calls.filter(call => call.command === "workers deployments create").length, 1);
    assert.equal(f.calls.at(-1).command, "workers deployments list");
  } finally { f.sqlite.close(); }
});

test("D1 transport preserves parameter binding and rejects mixed database batches", async () => {
  const calls = [];
  const run = async (args, input) => { calls.push({ args, input }); return input.batch.map(() => ({ success: true, results: [{ value: 1 }] })); };
  const first = cliDatabase(databaseId, run); const second = cliDatabase(databaseId, run);
  assert.deepEqual(await first.prepare("SELECT ? AS value").bind("quoted'value").first(), { value: 1 });
  assert.deepEqual(calls[0].input.batch, [{ sql: "SELECT ? AS value", params: ["quoted'value"] }]);
  await assert.rejects(first.batch([second.prepare("SELECT 1")]));
  assert.equal(calls.length, 1);
});

test("the installed cf CLI accepts migration batches as JSON without executing queries", async () => {
  const batch = [
    { sql: "CREATE TABLE IF NOT EXISTS _app_schema_migrations (id TEXT PRIMARY KEY)", params: [] },
    { sql: "SELECT ? AS title,\n? AS count, ? AS note", params: ["中文 'quoted' \"double\"\\path\n$(unused) `unused`", 2, null] },
  ];
  // Exercise the production process runner and the real CLI parser, not a mock.
  // --dry-run only renders the request: it never creates tables or sends SQL.
  const request = await runCf(["d1", "query", databaseId, "--dry-run"], { batch });
  assert.equal(request.command, "cf d1 query");
  assert.equal(request.method, "POST");
  assert.ok(request.url.endsWith(`/d1/database/${databaseId}/query`));
  assert.equal(request.bodyKind, "json");
  assert.deepEqual(request.body, { batch });
});

test("CLI output parsing accepts exact upload identities and fails closed on ambiguous output", () => {
  const upload = ["workers", "versions", "create"];
  assert.deepEqual(parseCfResult(upload, JSON.stringify({ id: versionId }), ""), { id: versionId });
  assert.deepEqual(parseCfResult(upload, "", `Worker Version ID: ${versionId}`), { id: versionId });
  assert.throws(() => parseCfResult(upload, "", `Database ID: ${databaseId}`));
  assert.throws(() => parseCfResult(upload, JSON.stringify({ success: false, result: { id: versionId } }), ""));
  assert.throws(() => parseCfResult(["d1", "query"], "not JSON", ""));
  assert.throws(() => parseCfResult(["workers", "triggers", "deploy"], "", "Aborted."));
});


test("protected releases obtain a checkpoint and fencing permit before the first D1 mutation", async () => {
  const f = fixture({ protected: true });
  try {
    const permit = { attemptId: 'attempt', fence: 3, recoveryPointId: 'point' };
    f.input.control = {
      async begin(input) { assert.deepEqual(input, { versionId, commitSha }); f.calls.push({ command: 'control begin' }); return permit; },
      async checkpoint(value, stage) { assert.deepEqual(value, permit); f.calls.push({ command: `control ${stage}` }); },
    };
    await publishWithMigrations(f.input);
    const commands = f.calls.map(call => call.command);
    assert.ok(commands.indexOf('control begin') < commands.findIndex(command => command.startsWith('d1 query')));
    assert.ok(commands.indexOf('control migrating') < commands.findIndex(command => command.startsWith('d1 query')));
    assert.ok(commands.indexOf('control promoting') < commands.indexOf('workers deployments create'));
    assert.equal(commands.at(-1), 'control promoted');
  } finally { f.sqlite.close(); }
});

test("missing or rejected recovery permits never fall back to unprotected migration", async () => {
  for (const rejected of [false, true]) {
    const f = fixture({ protected: true });
    try {
      if (rejected) f.input.control = { async begin() { throw new Error('checkpoint unavailable'); } };
      await assert.rejects(publishWithMigrations(f.input));
      assert.equal(f.calls.some(call => call.args?.[0] === 'd1' || call.command === 'workers deployments create'), false);
    } finally { f.sqlite.close(); }
  }
});

test("revoked migration fences and failed migrations report failure without running a restore from CI", async () => {
  const f = fixture({ protected: true }); const stages = [];
  try {
    f.input.control = { async begin() { return { attemptId: 'attempt', fence: 1 }; },
      async checkpoint(_permit, stage) { stages.push(stage); if (stage === 'migration-step') throw new Error('obsolete permit'); } };
    await assert.rejects(publishWithMigrations(f.input));
    assert.deepEqual(stages, ['migrating', 'migration-step', 'failed']);
    assert.equal(f.calls.some(call => call.args?.[0] === 'd1' || call.command === 'workers deployments create'), false);
  } finally { f.sqlite.close(); }
});


test("a malformed successful permit cannot accidentally enable an unprotected migration", async () => {
  for (const permit of [null, {}, { attemptId: 'attempt', fence: 0 }]) {
    const f = fixture({ protected: true });
    try {
      f.input.control = { async begin() { return permit; } };
      await assert.rejects(publishWithMigrations(f.input));
      assert.equal(f.calls.some(call => call.args?.[0] === 'd1' || call.command === 'workers deployments create'), false);
    } finally { f.sqlite.close(); }
  }
});
