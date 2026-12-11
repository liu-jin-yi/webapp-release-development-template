export type ReleaseControl = {
  admit(versionId: string, ticket?: string): Promise<string>;
  finish(id: string): Promise<void>;
};
export type RecoveryEnvironment = Cloudflare.Env & {
  RELEASE_RECOVERY_PROTOCOL?: string;
  APPLICATION_RELEASE_CONTROL?: ReleaseControl;
};

export type RecoveryFetchHandler = NonNullable<ExportedHandler<RecoveryEnvironment>['fetch']>;

/** HTTP-only admission. Request bodies, response streams and waitUntil work retain the same lease. */
export function recoveryFetch(handler: RecoveryFetchHandler) {
  return async (...[request, env, ctx]: Parameters<RecoveryFetchHandler>): Promise<Response> => {
    if (env.RELEASE_RECOVERY_PROTOCOL !== '1') return handler(request, env, ctx);
    const control = env.APPLICATION_RELEASE_CONTROL;
    const maintenance = () => new Response('应用正在维护，请稍后重试。', { status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '5' } });
    if (!control || request.headers.get('Upgrade')?.toLowerCase() === 'websocket') return maintenance();
    let lease: string;
    try { lease = await control.admit(env.RELEASE_VERSION.id, request.headers.get('X-App-Release-Probe') ?? undefined); }
    catch { return maintenance(); }
    let background = 0; let handlerDone = false; let bodyDone = false; let closing: Promise<void> | undefined;
    const finish = () => {
      if (handlerDone && bodyDone && background === 0) closing ??= control.finish(lease);
      return closing ?? Promise.resolve();
    };
    const context = new Proxy(ctx, { get(target, property) {
      if (property === 'waitUntil') return (promise: Promise<unknown>) => {
        background++;
        const tracked = Promise.resolve(promise).then(async () => { background--; await finish(); }, async error => {
          background--; await finish(); throw error;
        });
        target.waitUntil(tracked);
      };
      const value = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    } });
    try {
      const response = await handler(request, env, context); handlerDone = true;
      if (!response.body) { bodyDone = true; await finish(); return response; }
      const reader = response.body.getReader();
      return new Response(new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const chunk = await reader.read();
            if (chunk.done) { bodyDone = true; await finish(); controller.close(); }
            else controller.enqueue(chunk.value);
          } catch (error) { bodyDone = true; await finish(); controller.error(error); }
        },
        async cancel(reason) { try { await reader.cancel(reason); } finally { bodyDone = true; await finish(); } },
      }), { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (error) { handlerDone = true; bodyDone = true; await finish(); throw error; }
  };
}
