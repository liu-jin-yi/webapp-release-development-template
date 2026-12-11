import test from 'node:test';
import assert from 'node:assert/strict';
import { recoveryClient } from '../scripts/recovery-client.mjs';

test('CI retries only its original permit request, authenticates headers and never transports the key in JSON', async () => {
  const key = `release_${'a'.repeat(64)}`; const bodies = []; let calls = 0;
  const client = recoveryClient({ origin: 'https://platform.test', projectId: 'app_a', key, sleep: async () => {},
    async fetcher(url, input) {
      assert.equal(url, 'https://platform.test/api/projects/app_a/release-control/begin');
      assert.equal(input.headers.Authorization, `Bearer ${key}`);
      assert.equal(input.body.includes(key), false); bodies.push(input.body);
      if (calls++ === 0) return Response.json({ error: { code: 'APPLICATION_DRAINING' } }, { status: 503 });
      return Response.json({ attemptId: 'attempt', fence: 1 });
    } });
  assert.deepEqual(await client.begin({ versionId: 'version', commitSha: 'commit' }), { attemptId: 'attempt', fence: 1 });
  assert.equal(bodies.length, 2); assert.equal(bodies[0], bodies[1]);
});

test('invalid credentials and provider errors never echo secrets into release logs', async () => {
  const malformed = 'secret-invalid-credential';
  assert.throws(() => recoveryClient({ origin: 'https://platform.test', projectId: 'app', key: malformed }), error => !String(error).includes(malformed));
  const key = `release_${'a'.repeat(64)}`;
  const client = recoveryClient({ origin: 'https://platform.test', projectId: 'app', key,
    fetcher: async () => Response.json({ error: { code: key, message: key } }, { status: 403 }) });
  await assert.rejects(client.begin({}), error => !String(error).includes(key));
});


test('malformed 200 responses fail closed for both migration permits and stage acknowledgements', async () => {
  const client = recoveryClient({ origin: 'https://platform.test', projectId: 'app', key: `release_${'a'.repeat(64)}`,
    fetcher: async () => Response.json(null) });
  await assert.rejects(client.begin({}));
  await assert.rejects(client.checkpoint({ attemptId: 'attempt', fence: 1 }, 'migrating'));
});
