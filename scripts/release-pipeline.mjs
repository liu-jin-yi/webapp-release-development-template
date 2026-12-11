import { strict as assert } from "node:assert";
import { applyMigrations, inspectMigrations, inspectMigrationRelease, migrationPlan, recordMigrationRelease } from "../app/lib/server/database-core.ts";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const binding = (version, name) => version.bindings?.find(item => item.name === name) ?? version.env?.[name];

export function parseCfResult(args, stdout, stderr) {
  if (/\bAborted\b/i.test(stderr)) throw new Error("Cloudflare aborted the release command");
  const upload = args.slice(0, 3).join(" ") === "workers versions create";
  let value;
  if (stdout.trim()) {
    try { value = JSON.parse(stdout); }
    catch { if (!upload) throw new Error("Cloudflare returned invalid JSON; release outcome requires inspection"); }
    if (value?.success === false) throw new Error("Cloudflare rejected the release command");
    value = value?.result ?? value;
  }
  if (upload) {
    const id = value?.id ?? value?.version_id ?? value?.versionId
      ?? `${stderr}\n${stdout}`.match(/Worker\s+Version\s+ID\s*:\s*([a-f0-9-]{36})\b/i)?.[1];
    assert.match(id ?? "", uuid, "Cannot identify the uploaded version; no migration or promotion attempted");
    return { id };
  }
  return value;
}

/** Adapter to the cf D1 query command. Each batch is one transactional API call. */
export function cliDatabase(databaseId, runCf) {
  assert.match(databaseId, uuid, "D1 ID is missing or invalid");
  const owner = Symbol("database");
  const query = async statements => {
    const results = await runCf(["d1", "query", databaseId], { batch: statements });
    assert.ok(Array.isArray(results) && results.length === statements.length && results.every(row => row.success === true), "D1 query did not return a successful result for every statement");
    return results;
  };
  return {
    prepare(sql) {
      const statement = {
        owner, sql, params: [],
        bind(...params) { return { ...statement, params }; },
        async first() { return (await query([{ sql, params: this.params }]))[0].results?.[0] ?? null; },
        async all() { return (await query([{ sql, params: this.params }]))[0]; },
        async run() { return (await query([{ sql, params: this.params }]))[0]; },
      };
      return statement;
    },
    async batch(statements) {
      assert.ok(statements.every(statement => statement.owner === owner), "Cannot mix databases in a migration batch");
      return query(statements.map(({ sql, params }) => ({ sql, params })));
    },
  };
}

function deploymentState(value) {
  assert.ok(Array.isArray(value?.deployments), "Invalid deployment response");
  const current = value.deployments[0];
  if (!current) return "initial";
  assert.ok(typeof current.id === "string" && Array.isArray(current.versions), "Invalid active deployment");
  return JSON.stringify({ id: current.id, versions: current.versions });
}

/** Only remote CI calls this function. No promotion happens before verified migration. */
export async function publishWithMigrations({ workerName, commitSha, migrations, build, runCf, control, database = cliDatabase, log = () => {} }) {
  assert.match(workerName, /^[a-z0-9][a-z0-9_-]{0,62}$/, "APP_WORKER_NAME is invalid");
  assert.match(commitSha, /^[a-f0-9]{40}$/i, "WORKERS_CI_COMMIT_SHA must identify the exact release commit");
  const plan = await migrationPlan(migrations);
  log("building", { schemaHash: plan.schemaHash });
  await build({ RELEASE_SCHEMA_HASH: plan.schemaHash });

  // Version upload provisions bindings but does not switch production traffic.
  log("uploading");
  const uploaded = await runCf(["workers", "versions", "create", "--prebuilt", "--worker", workerName]);
  assert.match(uploaded?.id ?? "", uuid, "Upload did not return an exact Worker version ID");
  const versionId = uploaded.id;
  const version = await runCf(["workers", "versions", "get", versionId, "--worker-id", workerName]);
  assert.equal(version.id, versionId, "Uploaded version identity changed");
  for (const [name, text] of Object.entries({ RELEASE_COMMIT_SHA: commitSha, RELEASE_SCHEMA_HASH: plan.schemaHash, RELEASE_MIGRATION_PROTOCOL: "1", RELEASE_WORKER_NAME: workerName })) {
    assert.equal(binding(version, name)?.text, text, `Uploaded ${name} does not match this release`);
  }
  assert.equal(binding(version, "RELEASE_VERSION")?.type, "version_metadata", "Runtime version metadata binding is missing");
  const dbBinding = binding(version, "DB");
  assert.equal(dbBinding?.type, "d1", "Uploaded version has no DB D1 binding");
  const databaseId = dbBinding.database_id ?? dbBinding.id;
  assert.match(databaseId ?? "", uuid, "Uploaded DB binding has no concrete database ID");
  const protectedRelease = binding(version, 'RELEASE_RECOVERY_PROTOCOL')?.text === '1';
  assert.ok(!protectedRelease || control, 'Recovery protocol requires a platform migration permit');
  const previous = await runCf(["workers", "deployments", "list", "--worker", workerName]);
  const before = deploymentState(previous);
  if (previous.deployments.length) {
    const serving = previous.deployments[0].versions.filter(item => item.percentage > 0);
    assert.ok(serving.length === 1 && serving[0].percentage === 100, "Cannot migrate while another traffic split is active");
    const prior = await runCf(["workers", "versions", "get", serving[0].version_id, "--worker-id", workerName]);
    assert.equal(prior.id, serving[0].version_id, "Previous version identity changed");
    const priorDb = binding(prior, "DB");
    if (priorDb) {
      assert.equal(priorDb.type, "d1", "Existing DB binding is not D1");
      assert.equal(priorDb.database_id ?? priorDb.id, databaseId, "DB ID changed; explicit administrator data migration is required");
    }
  }
  const db = database(databaseId, runCf);
  const release = { commitSha, versionId, workerName, schemaHash: plan.schemaHash };
  const permit = control ? await control.begin({ versionId, commitSha }) : null;
  assert.ok(!control || permit && typeof permit.attemptId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(permit.attemptId)
    && Number.isSafeInteger(permit.fence) && permit.fence > 0, 'Recovery permit response is invalid; no migration attempted');
  try {
  if (permit) { log('recovery-point-ready', { recoveryPointId: permit.recoveryPointId }); await control.checkpoint(permit, 'migrating'); }
  log("migrating", { versionId });
  await applyMigrations(db, migrations, permit ? () => control.checkpoint(permit, 'migration-step') : undefined);
  assert.equal((await inspectMigrations(db, migrations)).ready, true, "Migration read-back failed");
  await recordMigrationRelease(db, migrations, release);
  assert.equal((await inspectMigrationRelease(db, migrations, release)).ready, true, "Migration release receipt is missing");
  log("migration-verified", { versionId, schemaHash: plan.schemaHash });

  // Source-controlled triggers are applied after migration, before promotion.
  await runCf(["workers", "triggers", "deploy", "--prebuilt", "--worker", workerName]);
  assert.equal(deploymentState(await runCf(["workers", "deployments", "list", "--worker", workerName])), before,
    "Production deployment changed while migrating; refusing to replace another release");
  log("promoting", { versionId });
  if (permit) await control.checkpoint(permit, 'promoting');
  // Never automatically retry this write when its network outcome is unknown.
  let promotionError;
  try {
    await runCf(["workers", "deployments", "create", "--worker", workerName, "--strategy", "percentage", "--versions",
      JSON.stringify([{ version_id: versionId, percentage: 100 }])]);
  } catch (error) { promotionError = error; }
  // Reconcile a lost response with a read, never by replaying the promotion.
  const final = await runCf(["workers", "deployments", "list", "--worker", workerName]);
  const serving = final?.deployments?.[0]?.versions?.filter(item => item.percentage > 0);
  if (!Array.isArray(serving) || serving.length !== 1 || serving[0].version_id !== versionId || serving[0].percentage !== 100) {
    throw new Error("Promotion outcome is not confirmed; inspect the existing deployment before retrying", { cause: promotionError });
  }
  log("promoted", { versionId, schemaHash: plan.schemaHash });
  if (permit) await control.checkpoint(permit, 'promoted');
  return { versionId, databaseId, schemaHash: plan.schemaHash };
  } catch (error) {
    if (permit) await control.checkpoint(permit, 'failed').catch(() => {});
    throw error;
  }
}
