// Browser-document scoped coordination only. Business records remain in the API/database.
export type ViewStatus = "updated" | "unobserved" | "deferred" | "failed";
export type DataMessages = Partial<Record<ViewStatus | "writeFailed", string>>;
export type DataNotice = {
  title: string;
  description?: string;
  type: "success" | "warning" | "error";
  timeout: number;
  retry?: () => Promise<void>;
};
export type RefreshSnapshot = Readonly<{ stale: boolean; refreshing: boolean; error: string | null }>;
export type RefreshOptions = { resources: readonly string[]; refresh: (signal: AbortSignal) => Promise<void>; paused: () => boolean };
type PendingNotice = { status: ViewStatus | "writeFailed"; resources: string[]; messages?: DataMessages; error?: string };
const initialSnapshot: RefreshSnapshot = Object.freeze({ stale: false, refreshing: false, error: null });
const defaults = {
  updated: "数据已更新", unobserved: "数据已保存", deferred: "数据已保存，当前内容有更新",
  failed: "数据已保存，界面更新失败", writeFailed: "操作未完成，请核对结果",
};
function resourceList(resources: readonly string[]) {
  if (!resources.length || resources.some(key => typeof key !== "string" || !key.trim())) throw new Error("至少提供一个非空数据资源名称");
  return [...new Set(resources)].sort();
}
function errorText(error: unknown) { return error instanceof Error ? error.message : "请检查网络或服务状态。"; }
function waitForRefresh(refresh: (signal: AbortSignal) => Promise<void>, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    // Also observe a callback that ignores cancellation; it cannot hold up a tool forever.
    Promise.resolve().then(() => { signal.throwIfAborted(); return refresh(signal); }).then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

export class DataObserver {
  readonly resources: string[];
  readonly getServerSnapshot = () => initialSnapshot;
  readonly getSnapshot = () => this.snapshot;
  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private runtime: DataSyncRuntime;
  private options: RefreshOptions;
  private listeners = new Set<() => void>();
  private snapshot = initialSnapshot;
  private applied = 0;
  private active = false;
  private controller: AbortController | null = null;
  private running: Promise<ViewStatus> | null = null;
  private forcePending = false;
  private forceCurrent = false;

  constructor(runtime: DataSyncRuntime, options: RefreshOptions) {
    this.runtime = runtime; this.options = options; this.resources = resourceList(options.resources);
  }
  private setSnapshot(next: RefreshSnapshot) {
    if (Object.keys(next).every(key => next[key as keyof RefreshSnapshot] === this.snapshot[key as keyof RefreshSnapshot])) return;
    this.snapshot = Object.freeze(next);
    for (const listener of this.listeners) { try { listener(); } catch { /* One view cannot break other subscribers or a committed write. */ } }
  }
  mount() {
    this.active = true; this.runtime.attach(this);
    if (this.runtime.version(this.resources) > this.applied || this.snapshot.stale) void this.sync();
    return () => {
      this.active = false; this.runtime.detach(this);
      if (this.controller) { this.setSnapshot({ ...this.snapshot, stale: true, refreshing: false }); this.controller.abort("unmounted"); }
    };
  }
  configure() {
    if (this.options.paused() && !this.forceCurrent) this.controller?.abort("paused");
    if (this.active && this.runtime.version(this.resources) > this.applied) void this.sync();
  }
  invalidate() {
    this.forcePending ||= this.forceCurrent;
    this.controller?.abort("superseded");
    this.setSnapshot({ ...this.snapshot, stale: true });
  }
  sync(force = false): Promise<ViewStatus> {
    if (!this.active) return Promise.resolve("unobserved");
    this.forcePending ||= force;
    if (force && this.running) this.controller?.abort("superseded");
    const reconcile = (status: ViewStatus): ViewStatus | Promise<ViewStatus> => {
      // A mutation may arrive between pump's return and its promise cleanup.
      if (this.active && (this.forcePending || status === "updated" && this.runtime.version(this.resources) > this.applied)) return this.sync();
      return status;
    };
    if (this.running) return this.running.then(reconcile);
    // Defer pump until running is assigned, so synchronous subscriber callbacks cannot start another pump.
    const job = Promise.resolve().then(() => this.pump());
    this.running = job;
    const clear = () => { if (this.running === job) this.running = null; };
    void job.then(clear, clear);
    return job.then(reconcile);
  }
  private async pump(): Promise<ViewStatus> {
    const deadline = Date.now() + this.runtime.syncTimeout;
    while (this.active) {
      this.forceCurrent = this.forcePending; this.forcePending = false;
      if (this.options.paused() && !this.forceCurrent) {
        this.setSnapshot({ stale: true, refreshing: false, error: null }); return "deferred";
      }
      const target = this.runtime.version(this.resources);
      const controller = new AbortController(); this.controller = controller;
      const timer = setTimeout(() => controller.abort(new Error("界面数据同步超时")), Math.max(0, deadline - Date.now()));
      this.setSnapshot({ ...this.snapshot, refreshing: true, error: null });
      try {
        await waitForRefresh(this.options.refresh, controller.signal);
        controller.signal.throwIfAborted();
        this.applied = target;
        if (this.runtime.version(this.resources) > target) continue;
        this.setSnapshot({ stale: false, refreshing: false, error: null }); return "updated";
      } catch (error) {
        if (controller.signal.reason === "unmounted") { if (this.active) continue; return "unobserved"; }
        if (controller.signal.reason === "paused") {
          this.setSnapshot({ stale: true, refreshing: false, error: null }); return "deferred";
        }
        if (controller.signal.reason === "superseded" && Date.now() < deadline) continue;
        this.setSnapshot({ stale: true, refreshing: false, error: errorText(error) }); return "failed";
      } finally {
        clearTimeout(timer);
        if (this.controller === controller) this.controller = null;
        this.forceCurrent = false;
      }
    }
    return "unobserved";
  }
}

export class DataSyncRuntime {
  readonly syncTimeout: number;
  private revision = 0;
  private versions = new Map<string, number>();
  private observers = new Set<DataObserver>();
  private notifier: ((notice: DataNotice) => void) | null = null;
  private notices: PendingNotice[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private notificationWindow: number;

  constructor(options: { syncTimeout?: number; notificationWindow?: number } = {}) {
    this.syncTimeout = options.syncTimeout ?? 5000;
    this.notificationWindow = options.notificationWindow ?? 500;
  }
  version(resources: readonly string[]) { return Math.max(0, ...resources.map(key => this.versions.get(key) ?? 0)); }
  attach(observer: DataObserver) { this.observers.add(observer); }
  detach(observer: DataObserver) { this.observers.delete(observer); }
  observe(options: RefreshOptions) { return new DataObserver(this, options); }
  connectNotifications(notify: (notice: DataNotice) => void) {
    this.notifier = notify;
    return () => {
      if (this.notifier !== notify) return;
      this.notifier = null; this.notices = [];
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    };
  }
  private async syncResources(resources: string[], changed: boolean): Promise<ViewStatus> {
    if (changed) { const version = ++this.revision; for (const key of resources) this.versions.set(key, version); }
    const affected = [...this.observers].filter(observer => observer.resources.some(key => resources.includes(key)));
    if (changed) for (const observer of affected) observer.invalidate();
    const results = await Promise.allSettled(affected.map(observer => observer.sync()));
    const statuses = results.map(result => result.status === "fulfilled" ? result.value : "failed");
    if (statuses.includes("failed")) return "failed";
    if (statuses.includes("deferred")) return "deferred";
    return statuses.includes("updated") ? "updated" : "unobserved";
  }
  private enqueue(notice: PendingNotice) {
    if (!this.notifier) return;
    this.notices.push(notice);
    if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.flushNotices(); }, this.notificationWindow);
  }
  private flushNotices() {
    const batch = this.notices; this.notices = [];
    if (!batch.length || !this.notifier) return;
    // A form may close after its own successful save, before the toast is rendered.
    for (const item of batch) {
      if (item.status !== "deferred" && item.status !== "failed") continue;
      const affected = [...this.observers].filter(observer => observer.resources.some(key => item.resources.includes(key)));
      if (!affected.length) item.status = "unobserved";
      else if (affected.some(observer => observer.getSnapshot().error)) item.status = "failed";
      else if (affected.every(observer => { const state = observer.getSnapshot(); return !state.stale && !state.refreshing && !state.error; })) item.status = "updated";
    }
    const priority = { unobserved: 0, updated: 1, deferred: 2, failed: 3, writeFailed: 4 };
    const selected = batch.reduce((a, b) => priority[b.status] > priority[a.status] ? b : a);
    const resources = [...new Set(batch.flatMap(item => item.resources))];
    const status = selected.status;
    const notice: DataNotice = {
      title: (batch.length === 1 ? selected.messages?.[status] : undefined)
        ?? (batch.length > 1 && status === "writeFailed" ? "部分操作未完成，请核对结果" : defaults[status]),
      type: status === "failed" || status === "writeFailed" ? "error" : status === "deferred" ? "warning" : "success",
      timeout: status === "failed" || status === "writeFailed" || status === "deferred" ? 0 : 4000,
      description: status === "failed" ? "请重新加载数据；已经保存的操作无需再次提交。"
        : status === "deferred" ? "当前有未保存内容，请核对后选择加载最新数据。"
        : status === "writeFailed" ? selected.error : batch.length > 1 ? `已完成 ${batch.length} 项操作。` : undefined,
    };
    if (status === "failed") notice.retry = async () => {
      const result = await this.syncResources(resources, false);
      this.enqueue({ status: result, resources });
    };
    // Notification rendering must never turn a committed write into a failed tool call.
    try { this.notifier(notice); } catch { /* The page can still inspect observer error/stale state. */ }
  }
  readonly mutateData = async <T>({ resources, execute, messages, notify = true }: {
    resources: readonly string[]; execute: () => Promise<T>; messages?: DataMessages; notify?: boolean;
  }): Promise<{ data: T; viewStatus: ViewStatus }> => {
    const keys = resourceList(resources);
    let data: T;
    try { data = await execute(); }
    catch (error) {
      if (notify) this.enqueue({ status: "writeFailed", resources: keys, messages, error: errorText(error) });
      throw error;
    }
    const viewStatus = await this.syncResources(keys, true);
    if (notify) this.enqueue({ status: viewStatus, resources: keys, messages });
    return { data, viewStatus };
  };
}
