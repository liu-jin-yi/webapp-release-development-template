import test from "node:test";
import { strict as assert } from "node:assert";
import { DataSyncRuntime, type DataNotice } from "../app/lib/client/data-sync.ts";

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function notifications(runtime: DataSyncRuntime) {
  const values: DataNotice[] = [];
  const disconnect = runtime.connectNotifications(notice => values.push(notice));
  return { values, disconnect };
}

test("committed writes refresh only related views and return their real results", async () => {
  const runtime = new DataSyncRuntime();
  const records = new Map<string, string>();
  let visible: string[] = []; let otherQueries = 0; let writes = 0;
  const list = runtime.observe({ resources: ["items"], paused: () => false, refresh: async signal => {
    const next = [...records.values()]; signal.throwIfAborted(); visible = next;
  } });
  const other = runtime.observe({ resources: ["other"], paused: () => false, refresh: async () => { otherQueries++; } });
  const unmount = list.mount(); const unmountOther = other.mount();
  const result = await runtime.mutateData({ resources: ["items", "items"], execute: async () => {
    writes++; records.set("one", "saved"); return { id: "one" };
  } });
  assert.deepEqual(result, { data: { id: "one" }, viewStatus: "updated" });
  assert.deepEqual(visible, ["saved"]); assert.equal(writes, 1); assert.equal(otherQueries, 0);
  assert.equal(list.getSnapshot().stale, false);
  assert.equal(list.getSnapshot(), list.getSnapshot(), "unchanged snapshots must retain identity");
  unmount(); unmountOther();
});

test("failed or cancelled writes do not invalidate records or retry the operation", async () => {
  const runtime = new DataSyncRuntime({ notificationWindow: 0 });
  const { values, disconnect } = notifications(runtime);
  let writes = 0; let reads = 0;
  const observer = runtime.observe({ resources: ["items"], paused: () => false, refresh: async () => { reads++; } });
  const unmount = observer.mount();
  await assert.rejects(runtime.mutateData({ resources: ["items"], execute: async () => { writes++; throw new Error("API rejected write"); } }));
  await tick();
  assert.equal(runtime.version(["items"]), 0); assert.equal(reads, 0); assert.equal(writes, 1);
  assert.equal(values[0].type, "error"); assert.equal(values[0].retry, undefined);
  unmount(); disconnect();
});

test("a saved write is observable when a page mounts later and runtimes stay isolated", async () => {
  const runtime = new DataSyncRuntime(); const otherRuntime = new DataSyncRuntime();
  const result = await runtime.mutateData({ resources: ["items"], execute: async () => 7 });
  assert.equal(result.viewStatus, "unobserved");
  let reads = 0;
  const observer = runtime.observe({ resources: ["items"], paused: () => false, refresh: async () => { reads++; } });
  const unmount = observer.mount();
  await tick();
  assert.equal(reads, 1); assert.equal(observer.getSnapshot().stale, false);
  assert.equal(otherRuntime.version(["items"]), 0);
  assert.deepEqual(observer.getServerSnapshot(), { stale: false, refreshing: false, error: null });
  unmount();
});

test("dirty forms defer automatic refresh until the user requests the new data", async () => {
  const runtime = new DataSyncRuntime(); let dirty = true; let draft = "unsaved"; let reads = 0;
  const observer = runtime.observe({ resources: ["items"], paused: () => dirty, refresh: async () => { reads++; draft = "latest"; } });
  const unmount = observer.mount();
  const result = await runtime.mutateData({ resources: ["items"], execute: async () => "committed" });
  assert.equal(result.viewStatus, "deferred"); assert.equal(draft, "unsaved"); assert.equal(reads, 0);
  assert.equal(observer.getSnapshot().stale, true);
  assert.equal(await observer.sync(true), "updated", "explicit reload permits reading despite the dirty flag");
  assert.equal(draft, "latest");
  dirty = false; observer.configure(); unmount();
});

test("saving a draft resumes a previously deferred subscription", async () => {
  const runtime = new DataSyncRuntime(); let dirty = true; let reads = 0;
  const observer = runtime.observe({ resources: ["items"], paused: () => dirty, refresh: async () => { reads++; } });
  const unmount = observer.mount();
  await runtime.mutateData({ resources: ["items"], execute: async () => undefined });
  dirty = false; observer.configure(); await tick();
  assert.equal(reads, 1); assert.equal(observer.getSnapshot().stale, false); unmount();
});

test("concurrent invalidations cancel obsolete reads and settle against the newest revision", async () => {
  const runtime = new DataSyncRuntime(); let value = "before"; let visible = "before";
  const firstRead = deferred<void>(); const started = deferred<void>(); let reads = 0;
  const observer = runtime.observe({ resources: ["items"], paused: () => false, refresh: async signal => {
    const next = value;
    if (++reads === 1) { started.resolve(); await firstRead.promise; }
    signal.throwIfAborted(); visible = next;
  } });
  const unmount = observer.mount();
  const one = runtime.mutateData({ resources: ["items"], execute: async () => { value = "one"; return 1; } });
  await started.promise;
  const two = runtime.mutateData({ resources: ["items"], execute: async () => { value = "two"; return 2; } });
  const results = await Promise.all([one, two]);
  firstRead.resolve(); await tick();
  assert.equal(visible, "two"); assert.ok(reads >= 2);
  assert.ok(results.every(result => result.viewStatus === "updated")); unmount();
});

test("read errors preserve committed data, and toast retry only re-queries", async () => {
  const runtime = new DataSyncRuntime({ notificationWindow: 0 });
  const { values, disconnect } = notifications(runtime);
  let writes = 0; let offline = true; let reads = 0;
  const observer = runtime.observe({ resources: ["items"], paused: () => false, refresh: async () => {
    reads++; if (offline) throw new Error("offline");
  } });
  const unmount = observer.mount();
  const result = await runtime.mutateData({ resources: ["items"], execute: async () => { writes++; return "saved"; } });
  assert.deepEqual(result, { data: "saved", viewStatus: "failed" }); await tick();
  assert.equal(values[0].title, "数据已保存，界面更新失败"); assert.equal(values[0].timeout, 0);
  assert.equal(observer.getSnapshot().error, "offline");
  offline = false; await values[0].retry!(); await tick();
  assert.equal(writes, 1); assert.equal(reads, 2); assert.equal(values[1].title, "数据已更新");
  unmount(); disconnect();
});

test("unresponsive refreshes cannot hold up a committed write indefinitely", async () => {
  const runtime = new DataSyncRuntime({ syncTimeout: 5 });
  const observer = runtime.observe({ resources: ["items"], paused: () => false, refresh: () => new Promise(() => {}) });
  const unmount = observer.mount();
  assert.deepEqual(await runtime.mutateData({ resources: ["items"], execute: async () => "saved" }), { data: "saved", viewStatus: "failed" });
  assert.match(observer.getSnapshot().error!, /超时/); unmount();
});

test("unmount aborts reads and effect replay can resubscribe without duplicate observers", async () => {
  const runtime = new DataSyncRuntime(); const gate = deferred<void>(); let count = 0; let oldSignal: AbortSignal | undefined;
  const observer = runtime.observe({ resources: ["items"], paused: () => false, refresh: async signal => {
    if (++count === 1) { oldSignal = signal; await gate.promise; }
    signal.throwIfAborted();
  } });
  const cleanup = observer.mount();
  const mutation = runtime.mutateData({ resources: ["items"], execute: async () => 1 });
  await tick(); cleanup(); const cleanupReplay = observer.mount();
  assert.equal((await mutation).viewStatus, "updated"); assert.equal(oldSignal?.aborted, true);
  gate.resolve(); cleanupReplay();
});

test("one notification window merges operations and disconnect clears queued notices", async () => {
  const runtime = new DataSyncRuntime({ notificationWindow: 0 });
  const { values, disconnect } = notifications(runtime);
  await Promise.all([1, 2, 3].map(value => runtime.mutateData({ resources: ["items"], execute: async () => value })));
  await tick();
  assert.equal(values.length, 1); assert.equal(values[0].title, "数据已保存");
  assert.match(values[0].description!, /3 项/); assert.equal(values[0].timeout, 4000);
  await runtime.mutateData({ resources: ["items"], execute: async () => 4 }); disconnect(); await tick();
  assert.equal(values.length, 1);
});

test("multiple subscribed views prefer failed synchronization over deferred and updated", async () => {
  const runtime = new DataSyncRuntime();
  const cleanups = [
    runtime.observe({ resources: ["items"], paused: () => false, refresh: async () => {} }),
    runtime.observe({ resources: ["items"], paused: () => true, refresh: async () => {} }),
    runtime.observe({ resources: ["items"], paused: () => false, refresh: async () => { throw new Error("failed query"); } }),
  ].map(observer => observer.mount());
  assert.equal((await runtime.mutateData({ resources: ["items"], execute: async () => 1 })).viewStatus, "failed");
  cleanups.forEach(cleanup => cleanup());
});

test("custom messages and silent operations do not add duplicate notification paths", async () => {
  const runtime = new DataSyncRuntime({ notificationWindow: 0 }); const { values, disconnect } = notifications(runtime);
  await runtime.mutateData({ resources: ["items"], execute: async () => 1, messages: { unobserved: "自定义保存结果" } }); await tick();
  assert.equal(values[0].title, "自定义保存结果");
  await runtime.mutateData({ resources: ["items"], execute: async () => 2, notify: false }); await tick();
  assert.equal(values.length, 1);
  await assert.rejects(runtime.mutateData({ resources: [], execute: async () => 3 })); disconnect();
});

test("notification reflects catch-up or query errors after a saved form closes", async () => {
  const runtime = new DataSyncRuntime({ notificationWindow: 20 });
  const { values, disconnect } = notifications(runtime); let dirty = true; let broken = false;
  const observer = runtime.observe({ resources: ["items"], paused: () => dirty, refresh: async () => { if (broken) throw new Error("read failed"); } });
  const unmount = observer.mount();
  assert.equal((await runtime.mutateData({ resources: ["items"], execute: async () => 1 })).viewStatus, "deferred");
  dirty = false; observer.configure();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(values[0].title, "数据已更新");
  dirty = true; broken = true;
  await runtime.mutateData({ resources: ["items"], execute: async () => 2 });
  dirty = false; observer.configure();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(values[1].title, "数据已保存，界面更新失败");
  unmount(); disconnect();
});

test("a write arriving during subscriber settlement cannot leave a fresh-looking stale view", async () => {
  const runtime = new DataSyncRuntime(); let writes = 0; let visible = 0;
  let following: Promise<unknown> | undefined;
  const observer = runtime.observe({ resources: ["items"], paused: () => false, refresh: async signal => {
    const current = writes; signal.throwIfAborted(); visible = current;
  } });
  const unmount = observer.mount();
  const unsubscribe = observer.subscribe(() => {
    if (!observer.getSnapshot().stale && !following && writes === 1) {
      following = runtime.mutateData({ resources: ["items"], execute: async () => { writes++; return writes; } });
    }
  });
  await runtime.mutateData({ resources: ["items"], execute: async () => { writes++; return writes; } });
  await following;
  assert.equal(visible, 2); assert.equal(observer.getSnapshot().stale, false);
  unsubscribe(); unmount();
});
