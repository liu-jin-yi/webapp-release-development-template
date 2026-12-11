"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Toaster, createToastManager } from "@/components/ui/toast";
import { DataSyncRuntime } from "../lib/client/data-sync";

const DataContext = createContext<DataSyncRuntime | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  // Per-provider instances also isolate server render requests; no mutable module singleton.
  const [{ runtime, manager }] = useState(() => ({ runtime: new DataSyncRuntime(), manager: createToastManager() }));
  useEffect(() => runtime.connectNotifications(notice => {
    let id: string;
    id = manager.add({
      title: notice.title, description: notice.description, type: notice.type, timeout: notice.timeout,
      ...(notice.retry ? { actionProps: { children: "重新加载数据", onClick: () => { manager.close(id); void notice.retry?.(); } } } : {}),
    });
  }), [runtime, manager]);
  return <DataContext.Provider value={runtime}><Toaster toastManager={manager}>{children}</Toaster></DataContext.Provider>;
}

function useRuntime() {
  const runtime = useContext(DataContext);
  if (!runtime) throw new Error("数据同步 Hook 必须在 AppDataProvider 内使用");
  return runtime;
}

export function useDataSync(): Pick<DataSyncRuntime, "mutateData"> {
  const runtime = useRuntime();
  return useMemo(() => ({ mutateData: runtime.mutateData }), [runtime]);
}

export function useDataRefresh({ resources, refresh, paused = false }: {
  resources: readonly string[]; refresh: (signal: AbortSignal) => Promise<void>; paused?: boolean;
}) {
  const runtime = useRuntime();
  const latest = useRef({ refresh, paused });
  const resourceKey = JSON.stringify([...new Set(resources)].sort());
  const observer = useMemo(() => runtime.observe({
    resources: JSON.parse(resourceKey) as string[],
    refresh: signal => latest.current.refresh(signal),
    paused: () => latest.current.paused,
  }), [runtime, resourceKey]);
  const snapshot = useSyncExternalStore(observer.subscribe, observer.getSnapshot, observer.getServerSnapshot);
  useEffect(() => { latest.current = { refresh, paused }; });
  useEffect(() => observer.mount(), [observer]);
  useEffect(() => { observer.configure(); }, [observer, paused]);
  // Explicit user action authorizes a read even when automatic refresh is paused.
  const reload = useMemo(() => () => observer.sync(true), [observer]);
  return { ...snapshot, refresh: reload };
}
