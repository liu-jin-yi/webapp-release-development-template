export type RequestMetadata = { requestId: string; method: string; path: string };
export type ReleaseControl = {
  admit(versionId: string, ticket?: string, metadata?: RequestMetadata): Promise<string>;
  finish(id: string): Promise<void>;
};
export type RecoveryEnvironment = Cloudflare.Env & {
  RELEASE_RECOVERY_PROTOCOL?: string;
  APPLICATION_RELEASE_CONTROL?: ReleaseControl;
};

export type RecoveryFetchHandler = NonNullable<ExportedHandler<RecoveryEnvironment>['fetch']>;

function requestFailure(error: unknown) {
  let reason = 'unknown'; let errorType = 'unknown';
  try {
    if (error instanceof Error) {
      errorType = ['Error', 'TypeError', 'RangeError', 'AbortError', 'TimeoutError'].includes(error.name) ? error.name : 'Error';
      reason = /too many subrequests/i.test(error.message) ? 'subrequest_limit'
        : /exceeded CPU time limit/i.test(error.message) ? 'cpu_limit'
          : /invalid receiver|illegal invocation/i.test(error.message) ? 'invalid_receiver'
            : error.name === 'AbortError' ? 'aborted' : /timeout|timed out/i.test(error.message) ? 'timeout' : 'exception';
    }
  } catch { /* Never serialize arbitrary thrown values, messages or stacks. */ }
  return { reason, errorType };
}

/** HTTP-only admission. Request bodies, response streams and waitUntil work retain the same lease. */
export function recoveryFetch(handler: RecoveryFetchHandler) {
  const handle = async (...[request, env, ctx]: Parameters<RecoveryFetchHandler>): Promise<Response> => {
    const control = env.APPLICATION_RELEASE_CONTROL;
    const maintenance = () => new Response('应用正在维护，请稍后重试。', { status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '5' } });
    const startedAt = Date.now();
    const metadata: RequestMetadata = { requestId: crypto.randomUUID(), method: request.method,
      path: new URL(request.url).pathname.slice(0, 256) };
    let lease: string | undefined;
    let background = 0; let backgroundSequence = 0; let handlerDone = false; let bodyDone = false;
    let chunksRead = 0; let bytesRead = 0; let closing: Promise<void> | undefined;
    const log = (stage: string, details: Record<string, unknown> = {}) => {
      try {
        console.log(JSON.stringify({ event: 'application-request', source: 'application', stage, ...metadata,
          workerName: env.RELEASE_WORKER_NAME, versionId: env.RELEASE_VERSION.id, leaseId: lease,
          startedAt, elapsedMs: Math.max(0, Date.now() - startedAt), handlerDone, bodyDone, background, chunksRead, bytesRead, ...details }));
      } catch { /* Diagnostics must not change request lifetime or release behavior. */ }
    };
    log('request_started');
    if (!control || request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      log('admission_rejected', { reason: !control ? 'missing_control' : 'unsupported_websocket' });
      return maintenance();
    }
    if (request.signal.aborted) {
      log('admission_rejected', { reason: 'aborted' });
      return new Response(null, { status: 499 });
    }
    const aborted = () => log('request_aborted');
    const cleanup = () => request.signal.removeEventListener('abort', aborted);
    request.signal.addEventListener('abort', aborted, { once: true });
    if (request.signal.aborted) aborted();
    try {
      lease = await control.admit(env.RELEASE_VERSION.id, request.headers.get('X-App-Release-Probe') ?? undefined, metadata);
      log('admitted');
    } catch (error) { log('admission_failed', requestFailure(error)); cleanup(); return maintenance(); }
    const finish = () => {
      if (handlerDone && bodyDone && background === 0 && !closing && lease !== undefined) {
        log('finish_started');
        try {
          closing = control.finish(lease).then(() => {
            log('finish_completed'); cleanup();
          }, error => {
            log('finish_failed', requestFailure(error)); cleanup(); throw error;
          });
          ctx.waitUntil(closing);
        } catch (error) { log('finish_failed', requestFailure(error)); throw error; }
      }
      return closing ?? Promise.resolve();
    };
    if (request.signal.aborted) {
      log('admission_cancelled');
      handlerDone = true; bodyDone = true;
      await finish();
      return new Response(null, { status: 499 });
    }
    const context = new Proxy(ctx, { get(target, property) {
      if (property === 'waitUntil') return (promise: Promise<unknown>) => {
        const backgroundId = ++backgroundSequence;
        background++; log('background_started', { backgroundId });
        const tracked = Promise.resolve(promise).then(async () => {
          background--; log('background_completed', { backgroundId }); await finish();
        }, async error => {
          background--; log('background_failed', { backgroundId, ...requestFailure(error) }); await finish(); throw error;
        });
        try { target.waitUntil(tracked); }
        catch (error) { log('background_registration_failed', { backgroundId, ...requestFailure(error) }); throw error; }
      };
      const value = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    } });
    try {
      const response = await handler(request, env, context); handlerDone = true;
      log('handler_completed', { status: response.status, hasBody: !!response.body });
      if (!response.body) { bodyDone = true; log('response_completed'); await finish(); return response; }
      const reader = response.body.getReader();
      let responseCancelling = false;
      return new Response(new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const chunk = await reader.read();
            if (responseCancelling) return;
            if (chunk.done) { bodyDone = true; log('response_completed'); await finish(); controller.close(); }
            else {
              chunksRead++; bytesRead += chunk.value.byteLength;
              if (chunksRead === 1) log('response_started');
              controller.enqueue(chunk.value);
            }
          } catch (error) { if (responseCancelling) return; bodyDone = true; log('response_failed', requestFailure(error)); await finish(); controller.error(error); }
        },
        cancel(reason) {
          const cancellation = (async () => {
            responseCancelling = true;
            log('response_cancel_started');
            try { await reader.cancel(reason); bodyDone = true; log('response_cancelled'); }
            catch (error) { bodyDone = true; log('response_cancel_failed', requestFailure(error)); throw error; }
            finally { bodyDone = true; await finish(); }
          })();
          ctx.waitUntil(cancellation);
          return cancellation;
        },
      }), { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (error) { handlerDone = true; bodyDone = true; log('request_failed', requestFailure(error)); await finish(); throw error; }
  };
  return async (...args: Parameters<RecoveryFetchHandler>): Promise<Response> => {
    const [request, env, ctx] = args;
    if (env.RELEASE_RECOVERY_PROTOCOL !== '1') return handler(...args);
    // Register before starting admission: a disconnected caller must not cancel
    // the RPC after the gate commits a lease but before we receive its ID.
    const execution = Promise.resolve().then(() => handle(...args)).then(async response => {
      if (request.signal.aborted) {
        await response.body?.cancel();
        return new Response(null, { status: 499 });
      }
      return response;
    });
    ctx.waitUntil(execution);
    return execution;
  };
}
