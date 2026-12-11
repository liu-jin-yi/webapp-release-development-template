import { strict as assert } from 'node:assert';

export function recoveryClient({ origin, projectId, key, fetcher = fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const url = new URL(origin);
  assert.ok(url.protocol === 'https:' && url.origin === origin, 'PLATFORM_ORIGIN must be an exact HTTPS origin');
  assert.match(projectId || '', /^[a-zA-Z0-9_-]{1,100}$/);
  assert.ok(/^release_[a-f0-9]{64}$/.test(key || ''), 'Release control credential is missing or invalid');
  const call = async (action, input) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      let response;
      try {
        response = await fetcher(`${origin}/api/projects/${encodeURIComponent(projectId)}/release-control/${action}`, {
          method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(input), signal: AbortSignal.timeout(20000), redirect: 'error',
        });
      } catch {
        // These calls only reserve/inspect a deterministic publication attempt; they never restore a DB.
        if (attempt < 2) { await sleep(2000); continue; }
        throw new Error('Release control response is unknown; inspect the original publication');
      }
      const value = await response.json().catch(() => null);
      if (response.ok) {
        if (action === 'begin') assert.ok(value && typeof value.attemptId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value.attemptId)
          && Number.isSafeInteger(value.fence) && value.fence > 0, 'Release control permit was not confirmed');
        else assert.ok(value?.accepted === true, 'Release control stage was not confirmed');
        return value;
      }
      const code = value?.error?.code;
      if (['APPLICATION_DRAINING', 'CF_UNAVAILABLE', 'CF_RESPONSE_INVALID'].includes(code) && attempt < 59) { await sleep(2000); continue; }
      // Never include provider errors, headers, request bodies or credentials in build logs.
      throw new Error(`Release control rejected the stage (${/^[A-Z_]+$/.test(code || '') ? code : 'UNCONFIRMED'})`);
    }
    throw new Error('Release control did not finish draining requests');
  };
  return { begin: input => call('begin', input), checkpoint: (permit, stage) => call('checkpoint', { ...permit, stage }) };
}
