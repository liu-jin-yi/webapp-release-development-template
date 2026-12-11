# 数据同步与通用 Toast

此能力在同一个应用文档中连接页面操作、WebMCP 与当前视图。无需 WebSocket、SSE 或刷新 iframe；它不监听后台任务、其他设备或发布平台直接执行的数据库管理 SQL。数据仍通过业务 API 写入独立数据库。

## 已接入的基础设施

根布局已挂载 `AppDataProvider`，包裹业务页面和 `WebMCPTools`。它为每个 Provider 创建独立的同步运行时与 Base UI Toast manager，统一渲染一个现有 shadcn `Toaster`。业务页面不要再次挂载 Toaster，也不要使用另一个全局 manager 发送相同通知。SSR 没有跨请求共享的数据或订阅。

从 `@/app/components/AppDataProvider` 导入 `useDataSync`、`useDataRefresh`。运行时类型从 `@/app/lib/client/data-sync` 导入。查询函数由业务实现：校验返回结果、使用当前筛选和分页，并在调用状态 setter 前执行 `signal.throwIfAborted()`。查询失败必须 reject，不能吞掉错误后返回成功。

## 统一业务写入入口

下面是接入示例，不代表模板已经提供 `/api/items` 或业务表。先实现真实的服务端 API、校验和权限，再让界面与 WebMCP 调用同一个 actions 工厂：

```ts
import type { DataSyncRuntime } from "@/app/lib/client/data-sync";

type Item = { id: string; title: string };
type Sync = Pick<DataSyncRuntime, "mutateData">;

export function createItemActions(sync: Sync) {
  return {
    update: (id: string, title: string, signal?: AbortSignal) => sync.mutateData({
      resources: ["items"],
      execute: async () => {
        const response = await fetch(`/api/items/${encodeURIComponent(id)}`, {
          method: "PATCH", signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title }),
        });
        const body = await response.json();
        if (!response.ok || body.ok !== true) throw new Error(body.error?.message ?? "未能确认保存结果");
        return body.data as Item;
      },
    }),
  };
}
```

`execute` 必须等待服务端确认写入成功，业务失败要抛出异常。不要把 `{ ok: false }` 当成成功结果直接返回。`mutateData` 不会自动重试写入；请求取消或网络中断后，结果可能不确定，应重新查询对账。

返回 `{ data, viewStatus }`，其中 `data` 始终是已确认的写入结果。`viewStatus` 是 `updated`、`unobserved`、`deferred` 或 `failed`。同步查询失败或超时不会把已保存的数据变成失败写入；业务工具应保留这一区别，例如返回 `{ ok: true, data, viewStatus }`，不因 `viewStatus === "failed"` 再次提交写入。

资源名称是应用内部的语义约定。例如列表、详情和分类统计可以共同订阅 `items`，一次写入就会同步这几处。不同业务资源用不同名称。不要在资源键中放凭据或业务记录全文。

## 页面订阅与手动重新查询

```tsx
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDataRefresh, useDataSync } from "@/app/components/AppDataProvider";
import { createItemActions } from "@/app/lib/item-actions";

type Item = { id: string; title: string };

export function ItemsView({ initialItems }: { initialItems: Item[] }) {
  const [items, setItems] = useState(initialItems);
  const [keywords, setKeywords] = useState("");
  const [draft, setDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  const sync = useDataSync();
  const actions = useMemo(() => createItemActions(sync), [sync]);
  const load = useCallback(async (signal: AbortSignal) => {
    const response = await fetch(`/api/items?q=${encodeURIComponent(keywords)}`, { signal, cache: "no-store" });
    const body = await response.json();
    if (!response.ok || body.ok !== true) throw new Error(body.error?.message ?? "读取失败");
    signal.throwIfAborted(); // Prevent a cancelled, obsolete response from replacing newer state.
    setItems(body.data as Item[]);
  }, [keywords]);
  const { stale, refreshing, error, refresh } = useDataRefresh({ resources: ["items"], refresh: load, paused: dirty });

  // Manual reads use the current filters. They do not produce success toasts.
  // If filters can change while a form is dirty, guard that navigation separately.
  useEffect(() => { if (!dirty) void refresh(); }, [keywords, dirty, refresh]);

  async function acceptLatest() {
    if (await refresh() === "updated") { setDraft(""); setDirty(false); }
  }

  async function save(id: string) {
    setWriteError(null);
    try { await actions.update(id, draft); setDraft(""); setDirty(false); }
    catch (error) { setWriteError(error instanceof Error ? error.message : "未能确认保存结果，请先查询核对"); }
  }

  return <section>
    <Input aria-label="搜索" value={keywords} onChange={event => setKeywords(event.target.value)} />
    {stale && dirty ? <div role="status">
      当前内容有更新，未保存的输入已保留。
      <Button disabled={refreshing} onClick={() => void acceptLatest()}>放弃未保存内容并加载最新数据</Button>
    </div> : null}
    {error ? <div role="alert">{error}<Button onClick={() => void refresh()}>重新加载数据</Button></div> : null}
    {writeError ? <div role="alert">{writeError}</div> : null}
    <ul>{items.map(item => <li key={item.id}>
      {item.title}
      <Button onClick={() => void save(item.id)}>保存修改</Button>
    </li>)}</ul>
    <Input aria-label="编辑内容" value={draft} onChange={event => { setDraft(event.target.value); setDirty(true); }} />
  </section>;
}
```

上例突出订阅和冲突处理，实际业务表单仍需校验、提交期间禁用和错误处理。写入成功后可关闭表单并清除 dirty；只有用户明确选择“放弃未保存内容”后才能覆盖草稿。分页、排序等条件与搜索一样放进查询回调；不要在重新查询时重置这些界面状态。删除当前详情时应显示“记录已删除”并提供返回入口，不保留失效详情。

自动刷新暂停时，其他未暂停的列表或统计仍正常更新。恢复订阅会读取尚未应用的资源版本，晚挂载的页面也不会错过此前变更。手动 `refresh()` 是明确授权的只读重新查询，即使 `paused` 为 true 也会执行；不要在编辑期间从 effect 中无条件调用它。

## WebMCP 复用同一入口

在已有 `WebMCPTools` 中调用 `const sync = useDataSync()`，在注册 effect 内创建 `const actions = createItemActions(sync)`，把同一 actions 传给业务工具工厂。effect 依赖包含稳定的 `sync`，沿用现有 AbortController 与准确的 `exposedTo`：

```ts
// In the validated update tool's execute callback:
const { data, viewStatus } = await actions.update(input.id, input.title, signal);
return { ok: true, data, viewStatus };
```

只读工具不调用 `mutateData`。不要在工具中再次弹 Toast，不独立复制一份 PATCH 请求，也不通过 monkey-patch fetch、registerTool 或读取 annotations 推断成功写入。只读示例 `get_app_info` 保持原样。

## 通知语义与失败恢复

| 状态 | 默认通知 | 行为 |
| --- | --- | --- |
| `updated` | 数据已更新 | 当前相关视图查询完成，4 秒后关闭 |
| `unobserved` | 数据已保存 | 当前没有相关订阅视图，4 秒后关闭 |
| `deferred` | 数据已保存，当前内容有更新 | 保留草稿，提供持续的页面冲突状态 |
| `failed` | 数据已保存，界面更新失败 | 持续显示，可关闭；“重新加载数据”只重新查询 |
| 写入异常 | 操作未完成，请核对结果 | 持续显示，可关闭；没有自动重试写入按钮 |

相关视图同步最多等待 5 秒。存在失败优先于暂停，暂停优先于完全同步；已经卸载的视图不会阻塞工具。每 500 毫秒合并一批通知，部分失败优先提示核对；仅在单次操作时使用 `messages` 自定义标题。`notify: false` 可在已有明确反馈的业务流程中避免重复提示，仍然执行数据同步。业务数据的全量内容不写入通知。

订阅并不等于页面业务已接入：AI 必须为相关视图实现真实的 refresh 回调、在写入 actions 中使用 mutateData，并按需处理 dirty。不能只引用 Hook 而不重新查询，也不能用 Toast 或工具返回值代替界面验收。

## 验收与兼容

远程 `npm run check` 覆盖资源隔离、真实异步回读、失败不重写、请求竞争、编辑暂停、晚挂载、effect 重放、超时和通知合并。上线后使用已授权的可丢弃应用验收：工具增删改后预览无需手动刷新，列表/详情/统计与 API 一致；dirty 草稿保留；断网后保存与查询错误不混淆；只读重新加载不重复写入；键盘可关闭和操作通知。

更新模板及平台 TEMPLATE_SHA 只影响新应用。已有应用保留源码、数据库和当前版本，按需把此能力增量接入；不导入整仓覆盖，不让应用 Agent 编辑受保护布局。没有 Provider 的旧应用须使用允许编辑且常驻的客户端入口统一接入，先确认已有通知入口，避免重复 Provider 或 Toaster。
