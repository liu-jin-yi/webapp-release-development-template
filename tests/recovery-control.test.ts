import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { recoveryFetch, type RecoveryEnvironment, type RecoveryFetchHandler, type RequestMetadata } from '../release-control.ts';

// Node fixtures lack Cloudflare-provided incoming request metadata.
const incomingRequest = (headers?: HeadersInit) =>
  new Request('https://application.test', { headers }) as Parameters<RecoveryFetchHandler>[0];

type LifecycleLog = { stage: string; requestId: string; leaseId?: string; [key: string]: unknown };
function captureLifecycle(t: TestContext) {
  const logs: LifecycleLog[] = [];
  t.mock.method(console, 'log', (value: unknown) => { logs.push(JSON.parse(String(value)) as LifecycleLog); });
  return logs;
}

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

test('lifecycle logs correlate response completion, background work and release without exposing request data', async t => {
  const logs = captureLifecycle(t); const admission: { metadata?: RequestMetadata } = {};
  let releaseBackground!: () => void; let finishes = 0;
  const background = new Promise<void>(resolve => { releaseBackground = resolve; });
  const pending: Promise<unknown>[] = [];
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: {
      async admit(_version: string, _ticket?: string, metadata?: RequestMetadata) { admission.metadata = metadata; return 'lease-1'; },
      async finish() { finishes++; },
    } } as unknown as RecoveryEnvironment;
  const abort = new AbortController();
  const request = new Request('https://application.test/api/application?token=SECRET_QUERY', { method: 'POST', signal: abort.signal,
    headers: { Authorization: 'SECRET_AUTH', Cookie: 'SECRET_COOKIE', 'X-App-Release-Probe': 'SECRET_PROBE' }, body: 'SECRET_BODY' }) as Parameters<RecoveryFetchHandler>[0];
  const handler = recoveryFetch(async (_request, _env, ctx) => { ctx.waitUntil(background); return new Response('SECRET_RESPONSE'); });
  const response = await handler(request, env, { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext);
  assert.equal(await response.text(), 'SECRET_RESPONSE'); assert.equal(finishes, 0);
  const completed = logs.find(value => value.stage === 'response_completed')!;
  assert.equal(completed.bodyDone, true); assert.equal(completed.background, 1);
  releaseBackground(); await Promise.all(pending);
  assert.equal(finishes, 1); assert.ok(admission.metadata);
  assert.equal(admission.metadata.path, '/api/application'); assert.equal(admission.metadata.method, 'POST');
  assert.ok(logs.every(value => value.requestId === admission.metadata!.requestId));
  assert.ok(logs.filter(value => value.stage !== 'request_started').every(value => value.leaseId === 'lease-1'));
  assert.ok(logs.findIndex(value => value.stage === 'background_completed') < logs.findIndex(value => value.stage === 'finish_started'));
  assert.equal(logs.at(-1)!.stage, 'finish_completed');
  assert.equal(JSON.stringify(logs).includes('SECRET_'), false);
  const count = logs.length; abort.abort(); assert.equal(logs.length, count, 'completed requests remove their abort listener');
});

test('request abort and stream cancellation are observable without releasing outstanding background work', async t => {
  const logs = captureLifecycle(t); const pending: Promise<unknown>[] = [];
  let releaseBackground!: () => void; let cancelled = false; let finishes = 0;
  const background = new Promise<void>(resolve => { releaseBackground = resolve; });
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { return 'lease-1'; }, async finish() { assert.equal(cancelled, true); finishes++; } } } as unknown as RecoveryEnvironment;
  const handler = recoveryFetch(async (_request, _env, ctx) => {
    ctx.waitUntil(background);
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  });
  const abort = new AbortController();
  const request = new Request('https://application.test/', { signal: abort.signal }) as Parameters<RecoveryFetchHandler>[0];
  const response = await handler(request, env, { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext);
  abort.abort('SECRET_ABORT_REASON');
  assert.equal(logs.find(value => value.stage === 'request_aborted')!.bodyDone, false); assert.equal(finishes, 0);
  await response.body!.cancel('SECRET_CANCEL_REASON');
  assert.equal(finishes, 0); assert.ok(logs.some(value => value.stage === 'response_cancelled'));
  releaseBackground(); await Promise.all(pending);
  assert.equal(finishes, 1); assert.equal(logs.at(-1)!.stage, 'finish_completed');
  assert.equal(JSON.stringify(logs).includes('SECRET_'), false);
});

test('a failed release RPC is logged once without fabricating success or changing retry behavior', async t => {
  const logs = captureLifecycle(t); let finishes = 0;
  const failure = new Error('Too many subrequests: SECRET_RPC_DETAILS');
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { return 'lease-1'; }, async finish() { finishes++; throw failure; } } } as unknown as RecoveryEnvironment;
  const handler = recoveryFetch(async () => new Response(null, { status: 204 }));
  await assert.rejects(handler(incomingRequest(), env, { waitUntil() {} } as unknown as ExecutionContext), failure);
  assert.equal(finishes, 1);
  assert.equal(logs.filter(value => value.stage === 'finish_failed').length, 1);
  assert.equal(logs.find(value => value.stage === 'finish_failed')!.reason, 'subrequest_limit');
  assert.equal(logs.some(value => value.stage === 'finish_completed'), false);
  assert.equal(JSON.stringify(logs).includes('SECRET_'), false);
});

test('background rejections retain their task identity and still wait for response completion before release', async t => {
  const logs = captureLifecycle(t); const pending: Promise<unknown>[] = [];
  let rejectBackground!: (error: Error) => void; let finishes = 0;
  const failure = new Error('SECRET_BACKGROUND');
  const background = new Promise<void>((_resolve, reject) => { rejectBackground = reject; });
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { return 'lease-1'; }, async finish() { finishes++; } } } as unknown as RecoveryEnvironment;
  const handler = recoveryFetch(async (_request, _env, ctx) => { ctx.waitUntil(background); return new Response('body'); });
  const response = await handler(incomingRequest(), env, { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext);
  const settled = assert.rejects(Promise.all(pending), failure);
  rejectBackground(failure); await settled;
  assert.equal(finishes, 0, 'an unsettled response still holds the lease');
  assert.equal(await response.text(), 'body'); assert.equal(finishes, 1);
  assert.equal(logs.find(value => value.stage === 'background_started')!.backgroundId,
    logs.find(value => value.stage === 'background_failed')!.backgroundId);
  assert.equal(JSON.stringify(logs).includes('SECRET_'), false);
});

test('response read errors are recorded with the final request state', async t => {
  const logs = captureLifecycle(t); let finishes = 0;
  const failure = new Error('SECRET_STREAM');
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { return 'lease-1'; }, async finish() { finishes++; } } } as unknown as RecoveryEnvironment;
  const handler = recoveryFetch(async () => new Response(new ReadableStream({ start(controller) { controller.error(failure); } })));
  const response = await handler(incomingRequest(), env, { waitUntil() {} } as unknown as ExecutionContext);
  await assert.rejects(response.text(), failure);
  assert.equal(finishes, 1); assert.equal(logs.find(value => value.stage === 'response_failed')!.bodyDone, true);
  assert.equal(JSON.stringify(logs).includes('SECRET_'), false);
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

test('disconnect during admission retains the committed lease until its delayed receipt can be released', async t => {
  const logs = captureLifecycle(t);
  const started = deferred<void>(); const receipt = deferred<string>();
  const pending: Promise<unknown>[] = []; const leases = new Set<string>();
  let protectedBeforeAdmission = false; let businessCalls = 0; let finishes = 0;
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: {
      async admit() {
        protectedBeforeAdmission = pending.length > 0;
        leases.add('committed-lease'); started.resolve();
        return receipt.promise;
      },
      async finish(id: string) { assert.equal(id, 'committed-lease'); leases.delete(id); finishes++; },
    } } as unknown as RecoveryEnvironment;
  const abort = new AbortController();
  const request = new Request('https://application.test/api/applications', { signal: abort.signal }) as Parameters<RecoveryFetchHandler>[0];
  const handler = recoveryFetch(async () => { businessCalls++; return new Response(null, { status: 204 }); });
  const result = handler(request, env, { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext);
  await started.promise;
  abort.abort();
  assert.equal(leases.size, 1, 'the lease cannot be discarded while admission is unresolved');
  receipt.resolve('committed-lease');
  assert.equal((await result).status, 499);
  await Promise.all(pending);
  assert.equal(protectedBeforeAdmission, true, 'waitUntil is registered before invoking the admission RPC');
  assert.equal(businessCalls, 0); assert.equal(finishes, 1); assert.equal(leases.size, 0);
  assert.ok(logs.some(value => value.stage === 'admission_cancelled'));
  assert.equal(logs.at(-1)!.stage, 'finish_completed');
});

test('a request cancelled before admission never acquires a lease or invokes business code', async t => {
  captureLifecycle(t);
  const pending: Promise<unknown>[] = []; let admissions = 0; let finishes = 0; let businessCalls = 0;
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { admissions++; return 'lease'; }, async finish() { finishes++; } } } as unknown as RecoveryEnvironment;
  const abort = new AbortController(); abort.abort();
  const request = new Request('https://application.test/', { signal: abort.signal }) as Parameters<RecoveryFetchHandler>[0];
  const handler = recoveryFetch(async () => { businessCalls++; return new Response('business'); });
  assert.equal((await handler(request, env, { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext)).status, 499);
  await Promise.all(pending);
  assert.equal(admissions, 0); assert.equal(businessCalls, 0); assert.equal(finishes, 0);
});

test('disconnect during business work waits for the handler, background work and asynchronous stream cancellation', async t => {
  const logs = captureLifecycle(t);
  const started = deferred<void>(); const completeHandler = deferred<void>();
  const background = deferred<void>(); const cancelStarted = deferred<void>(); const completeCancel = deferred<void>();
  const pending: Promise<unknown>[] = []; let finishes = 0; let cancelled = false;
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { return 'lease'; }, async finish() { assert.equal(cancelled, true); finishes++; } } } as unknown as RecoveryEnvironment;
  const handler = recoveryFetch(async (_request, _env, ctx) => {
    ctx.waitUntil(background.promise); started.resolve();
    await completeHandler.promise;
    return new Response(new ReadableStream({ async cancel() { cancelStarted.resolve(); await completeCancel.promise; cancelled = true; } }));
  });
  const abort = new AbortController();
  const request = new Request('https://application.test/', { signal: abort.signal }) as Parameters<RecoveryFetchHandler>[0];
  const result = handler(request, env, { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext);
  await started.promise;
  abort.abort(); assert.equal(finishes, 0, 'abort cannot release a running handler');
  completeHandler.resolve(); await cancelStarted.promise;
  background.resolve();
  // Await the tracked business task while the underlying cancel is still pending.
  await pending[1];
  assert.equal(finishes, 0, 'reader EOF during cancellation cannot release an unfinished cancellation');
  completeCancel.resolve();
  assert.equal((await result).status, 499);
  await Promise.all(pending);
  assert.equal(finishes, 1);
  assert.ok(logs.findIndex(value => value.stage === 'response_cancelled') < logs.findIndex(value => value.stage === 'finish_started'));
});

test('the final release RPC stays protected after response consumption reaches EOF', async t => {
  captureLifecycle(t);
  const finishStarted = deferred<void>(); const finishReceipt = deferred<void>();
  const pending: Promise<unknown>[] = []; let finishes = 0;
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { return 'lease'; }, async finish() { finishes++; finishStarted.resolve(); await finishReceipt.promise; } } } as unknown as RecoveryEnvironment;
  const response = await recoveryFetch(async () => new Response('body'))(incomingRequest(), env,
    { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext);
  const countBeforeFinish = pending.length;
  const reading = response.text();
  await finishStarted.promise;
  assert.equal(pending.length, countBeforeFinish + 1, 'finish is independently registered with waitUntil');
  finishReceipt.resolve();
  assert.equal(await reading, 'body'); await Promise.all(pending);
  assert.equal(finishes, 1);
});

test('cancellation after returning a response protects asynchronous stream cleanup before releasing', async t => {
  captureLifecycle(t);
  const cancelStarted = deferred<void>(); const completeCancel = deferred<void>();
  const pending: Promise<unknown>[] = []; let finishes = 0;
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { return 'lease'; }, async finish() { finishes++; } } } as unknown as RecoveryEnvironment;
  const response = await recoveryFetch(async () => new Response(new ReadableStream({
    async cancel() { cancelStarted.resolve(); await completeCancel.promise; },
  })))(incomingRequest(), env,
    { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext);
  const countBeforeCancel = pending.length;
  const cancellation = response.body!.cancel();
  await cancelStarted.promise;
  assert.equal(pending.length, countBeforeCancel + 1, 'stream cancellation has its own protected lifetime');
  assert.equal(finishes, 0);
  completeCancel.resolve(); await cancellation; await Promise.all(pending);
  assert.equal(finishes, 1);
});

test('rejected admission settles protected work without invoking business code or reporting release success', async t => {
  const logs = captureLifecycle(t); const pending: Promise<unknown>[] = [];
  let businessCalls = 0; let finishes = 0;
  const env = { RELEASE_RECOVERY_PROTOCOL: '1', RELEASE_VERSION: { id: 'version' },
    APPLICATION_RELEASE_CONTROL: { async admit() { throw new Error('unavailable'); }, async finish() { finishes++; } } } as unknown as RecoveryEnvironment;
  const response = await recoveryFetch(async () => { businessCalls++; return new Response('business'); })(incomingRequest(), env,
    { waitUntil(value: Promise<unknown>) { pending.push(value); } } as unknown as ExecutionContext);
  assert.equal(response.status, 503); await Promise.all(pending);
  assert.equal(businessCalls, 0); assert.equal(finishes, 0);
  assert.ok(logs.some(value => value.stage === 'admission_failed'));
  assert.equal(logs.some(value => value.stage === 'finish_completed'), false);
});
