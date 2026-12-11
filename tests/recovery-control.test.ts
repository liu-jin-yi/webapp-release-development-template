import test from 'node:test';
import assert from 'node:assert/strict';
import { recoveryFetch, type RecoveryEnvironment, type RecoveryFetchHandler } from '../release-control.ts';

// Node fixtures lack Cloudflare-provided incoming request metadata.
const incomingRequest = (headers?: HeadersInit) =>
  new Request('https://application.test', { headers }) as Parameters<RecoveryFetchHandler>[0];

test('maintenance and unsupported WebSocket requests do not invoke application code', async () => {
  let called = 0;
  const handler = recoveryFetch(async () => { called++; return new Response('business'); });
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { throw new Error('closed'); }, async finish() {} } } as unknown as RecoveryEnvironment;
  const ctx = { waitUntil() {} } as unknown as ExecutionContext;
  const response = await handler(incomingRequest(), env, ctx);
  assert.equal(response.status, 503); assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal((await handler(incomingRequest({ Upgrade: 'websocket' }), env, ctx)).status, 503);
  assert.equal(called, 0);
});

test('response completion and tracked background writes must both finish before releasing a request', async () => {
  let releaseBackground!: () => void; let finishes = 0;
  const background = new Promise<void>(resolve => { releaseBackground = resolve; });
  const pending: Promise<unknown>[] = [];
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit(version: string, ticket?: string) { assert.equal(version, 'version'); assert.equal(ticket, 'probe'); return 'lease'; },
      async finish(id: string) { assert.equal(id, 'lease'); finishes++; } } } as unknown as RecoveryEnvironment;
  const handler = recoveryFetch(async (_request, _env, ctx) => { ctx.waitUntil(background); return new Response('body'); });
  const ctx = { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext;
  const response = await handler(incomingRequest({ 'X-App-Release-Probe': 'probe' }), env, ctx);
  assert.equal(await response.text(), 'body'); assert.equal(finishes, 0);
  releaseBackground(); await Promise.all(pending); assert.equal(finishes, 1);
});

test('cancelling a response drains its underlying stream before releasing the lease', async () => {
  let cancelled = false; let finished = false;
  const handler = recoveryFetch(async () => new Response(new ReadableStream({ cancel() { cancelled = true; } })));
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { return 'lease'; }, async finish() { assert.equal(cancelled, true); finished = true; } } } as unknown as RecoveryEnvironment;
  const response = await handler(incomingRequest(), env, { waitUntil() {} } as unknown as ExecutionContext);
  await response.body!.cancel(); assert.equal(finished, true);
});
