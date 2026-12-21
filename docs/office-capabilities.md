# 通用办公能力

模板预装表单、表格、CSV/XLSX、富文本、拖拽排序和精确金额库。公共组件位于 `components/office/`，工具位于 `lib/office/`。这些能力不定义业务表、不注册业务 API/WebMCP、不内置业务页面，也不管理身份与权限。

**强制复用要求：** 编码前必须先阅读 [预装依赖与公共能力复用](preinstalled-dependencies.md)。涉及金额、校验、表单、表格、CSV/XLSX、富文本或排序时，必须优先使用下表的公共入口和已预装依赖，不得在 `app/` 中自行重写等价能力；需要底层库 API 时再按该文档核对锁定版本对应的官方文档或本地说明。旧应用缺少对应公共入口时沿用当前源码方式并在交付说明中写明缺口。

## 固定版本与入口

| 用途 | 依赖版本 | 公共入口 |
| --- | --- | --- |
| 校验 | `zod@4.6.7` | 直接导入 `zod` |
| 表单 | `react-hook-form@7.93.0`、`@hookform/resolvers@7.0.16` | `@/components/office/form` |
| 表格 | `@tanstack/react-table@9.3.1` | `@/components/office/data-table`、`@/lib/office/table` |
| CSV | `papaparse@5.7.1`，开发类型 `@types/papaparse@5.5.3` | `@/lib/office/transfer` |
| XLSX | `exceljs@4.4.0` | `@/lib/office/transfer` |
| 富文本 | `@tiptap/core`、`@tiptap/react`、`@tiptap/pm`、`@tiptap/starter-kit` 均为 `3.35.2` | `@/components/office/rich-text-editor` |
| 排序 | `@dnd-kit/react@0.5.4`、`@dnd-kit/helpers@0.5.4` | `@/components/office/sortable-list` |
| 金额 | `decimal.js@10.6.0` | `@/lib/office/money` |

按文件路径导入，不通过全量 barrel 导出。ExcelJS 只在读取/导出 XLSX 时动态加载；编辑器的实现只在组件挂载后加载。默认首页没有引用这些组件。

表格使用 TanStack Table **v9** 的 `useTable` 和 feature API，不套用 v8 `useReactTable` 示例；拖拽使用 `@dnd-kit/react`，不混用旧版 `@dnd-kit/core` API。底层 UI 仍为现有 shadcn Base UI。

## 表单与共享校验

业务 Schema 放在可同时被客户端和服务端导入的纯模块中。不要在 Schema 模块导入 `cloudflare:workers`、数据库或 UI。

```ts
import { z } from "zod";

export const RecordSchema = z.object({
  title: z.string().trim().min(1, "请输入名称"),
  status: z.enum(["open", "done"]),
  amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/, "请输入最多两位小数的金额"),
});
export type RecordInput = z.input<typeof RecordSchema>;
export type RecordData = z.output<typeof RecordSchema>;
```

下面的 `save` 由应用提供，必须等待实际业务写入完成，失败时抛错。

```tsx
"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { OfficeForm, InputField, SelectField, SubmitButton } from "@/components/office/form";
import { RecordSchema, type RecordInput, type RecordData } from "@/app/lib/record-schema";

export function RecordEditor({ save }: { save: (data: RecordData) => Promise<void> }) {
  const form = useForm<RecordInput, unknown, RecordData>({
    resolver: zodResolver(RecordSchema),
    defaultValues: { title: "", status: "open", amount: "0.00" },
  });
  return <OfficeForm form={form} onSubmit={save}>
    <InputField control={form.control} name="title" label="名称" />
    <SelectField control={form.control} name="status" label="状态"
      options={[{ value: "open", label: "进行中" }, { value: "done", label: "已完成" }]} />
    <InputField control={form.control} name="amount" label="金额" inputMode="decimal" />
    <SubmitButton submitting={form.formState.isSubmitting} />
  </OfficeForm>;
}
```

`OfficeForm` 使用已有表单方法，不替调用方创建 Schema。提交期间禁用字段和提交按钮；失败保留字段值并显示错误，不发送 Toast。`InputField` 用于字符串值；数字转换放在 Schema 或业务适配层，金额保持字符串。

`TextareaField` 提供多行输入；`OfficeField` 暴露 Controller 的 `field`、控件 `id`、`aria-invalid` 和 `aria-describedby`，可组合日期、复选框、富文本等控件。调用方须将这些属性和相应的 `onBlur`、`ref` 接到实际控件。动态明细直接配合 `useFieldArray` 使用。

API 和 WebMCP 收到参数后仍须调用同一 Schema 的 `safeParse`/`parse`；表单校验不代替服务端校验和权限。WebMCP 可通过 `z.toJSONSchema` 描述可转换的输入 Schema，包含 transform 的 Schema 应单独提供输入描述，不能假定转换后的 Schema 可直接导出。

## DataTable

```tsx
import { DataTable, type OfficeColumn } from "@/components/office/data-table";

type Row = { id: string; title: string; status: string };
const columns: OfficeColumn<Row>[] = [
  { accessorKey: "title", header: "名称" },
  { accessorKey: "status", header: "状态", filterFn: "equalsString" },
];

export function RecordTable({ rows }: { rows: Row[] }) {
  return <DataTable label="记录" data={rows} columns={columns} getRowId={row => row.id}
    selectable filters={[{ columnId: "status", label: "状态", options: [
      { value: "open", label: "进行中" }, { value: "done", label: "已完成" },
    ] }]} />;
}
```

- 默认 client 模式要求 `data` 包含完整数据集；支持搜索、列筛选、排序、分页、列显示和当前页全选。
- 服务端模式传 `mode="server"`、`rowCount`、`query`、`onQueryChange`。`query` 由 `createTableQuery()` 创建，包含 `search`、`columnFilters`、`sorting`、`pagination`；页码从 0 开始，默认每页 20 条。
- 服务端模式不在当前页重复筛选或排序。应用负责将查询条件传入真实 API，取消过时请求，并传回当前页数据及筛选后的总数。筛选、搜索、排序变化时组件重置到第一页。
- `query` 与 `onQueryChange` 必须同时提供。若需要恢复 URL 查询条件，由应用将这个受控状态映射到 URL；组件不自行导航。
- `loading`、`error`、`onRetry` 控制读取反馈。传 `selection` 与 `onSelectionChange` 可受控保存跨页选择；两者须同时提供，键为稳定记录 ID。
- `renderSelectionActions(ids)` 渲染调用方定义的批量操作。服务端模式的当前页数据不能代表全部选中记录，批量 API 应按 ID 处理并重新授权。

## CSV/XLSX 导入与导出

```tsx
import { ImportDialog } from "@/components/office/import-dialog";
import { ExportButton } from "@/components/office/export-button";

// 放在业务组件的 JSX 内；open、setOpen、saveRows、rows 和 RecordSchema 由应用提供。
<ImportDialog open={open} onOpenChange={setOpen} schema={RecordSchema}
  fields={[
    { key: "title", label: "名称", required: true },
    { key: "status", label: "状态", required: true },
    { key: "amount", label: "金额", required: true },
  ]}
  onImport={saveRows} />

<ExportButton rows={rows} format="xlsx" filename="记录"
  columns={[
    { header: "名称", value: row => row.title },
    { header: "金额", value: row => row.amount },
  ]} />
```

导入流程为选择文件 → 选择工作表 → 字段映射 → 预览前 10 行 → 全行校验 → 确认提交。错误展示源记录行号，并可下载全部错误明细；含换行的 CSV 记录按逻辑记录计数。任意校验错误都会阻止整批提交，不自动跳过错误行。

默认最多 5 MiB、每张工作表 1,000 条非空数据记录、100 列；`limits` 只能调低字节与行数上限。支持逗号分隔的 UTF-8 CSV（允许 BOM）和 XLSX，不支持 XLS。表头必须非空且唯一。空行忽略，前导零和金额字符串保留；表格中的日期值转换为 ISO 字符串，由业务 Schema 决定如何接受。公式单元格明确报错，须先转为值。

`onImport(rows)` 接收到的是 Schema 校验、转换后的数据，必须返回等待实际写入的 Promise。保存期间阻止重复提交和关闭弹窗；失败保留预览且不自动重试。数据库重复记录、覆盖策略、整批事务、幂等、权限及写入结果不确定时的对账都由业务 API 处理，客户端校验通过不代表已保存。

导出只处理传入的 `rows`，不会偷偷抓取全部记录。调用方明确选择当前页、选中记录或全部筛选数据；金额应传字符串。CSV 使用 UTF-8 BOM，并转义公式前缀；XLSX 将字符串写为文本，不生成公式。`ExportButton` 显示导出错误，也可用 `onError` 接入应用反馈。

非 UI 场景可直接调用 `readImportFile`、`parseCsv`、`parseXlsx`、`validateImport`、`exportCsv`、`exportXlsx`。`validateImport` 使用同步 Zod Schema，返回 `{ validRows, issues }`；如果自行使用它，调用方须明确处理 `issues`，不能直接丢弃失败行。需要查询数据库的校验留给业务 API。

## 富文本、排序与金额

```tsx
import { RichTextEditor } from "@/components/office/rich-text-editor";
import { SortableList } from "@/components/office/sortable-list";

<RichTextEditor label="说明" value={documentJson} onChange={setDocumentJson} />
<RichTextEditor label="说明" value={documentJson} readOnly />
<SortableList label="排序" items={rows} getId={row => row.id}
  renderItem={row => row.title} onOrderChange={saveOrder} />
```

富文本使用 Tiptap JSON，初始空内容为 `{ type: "doc", content: [{ type: "paragraph" }] }`。支持加粗、斜体、列表、撤销重做和只读展示，服务端渲染时输出加载占位。编辑模式应提供 `onChange`，内容由调用方保存；外部 value 更新会替换当前内容，应用应先处理未保存草稿。不要把外部 HTML 直接插入页面；本轮不接入协同编辑、文件上传或付费扩展。

排序组件要求唯一、非空、稳定的字符串 ID。拖放或“上移/下移”只输出新的 ID 顺序，组件不修改传入数据、不写数据库。调用方按新顺序更新受控数据，并处理保存失败及重新查询；保存期间可传 `disabled`。

```ts
import { Decimal, addMoney, roundMoney, formatMoney, parseMoney } from "@/lib/office/money";

const cny = { currency: "CNY", decimalPlaces: 2, rounding: Decimal.ROUND_HALF_UP };
addMoney(["0.1", "0.2"], cny); // "0.30"
roundMoney("1.005", cny); // "1.01"
formatMoney("9007199254740993.01", cny); // "¥9,007,199,254,740,993.01"
parseMoney("12.34").times("2").toFixed(2, cny.rounding);
```

金额输入是普通十进制字符串，单项最多 60 位数字；不接受 Number、指数、NaN、Infinity 和带千分位的输入。币种、小数位（0–20）与舍入规则由调用方明确提供。工具使用独立 Decimal 构造器，避免全局配置影响；API、JSON 和高精度数据库字段继续使用字符串，不转回浮点数。展示 `RMB`/`USD`/`SGD`/`HKD` 等业务币种前缀或中文大写金额时，仍使用 `parseMoney`/`Decimal` 做精确运算，再做字符串展示格式化，不要为此绕开模板金额库或改用 `Number` 自建计算工具。

## 与现有模板的衔接

公共封装只处理交互和数据转换，不负责身份、权限、API、全局业务状态或通知。页面和 WebMCP 继续复用业务 actions，由 `mutateData` 统一写入反馈，视图使用 `useDataRefresh` 查询；参见 [数据同步文档](data-sync.md)。不额外挂载 Toaster，不引入第二套查询缓存。

本轮不变更 D1 迁移、恢复协议、Cloudflare 绑定和部署流程。新应用随模板获得依赖及公共组件；已有应用需要按各自源码基线增量升级，更新平台 `TEMPLATE_SHA` 不会自动覆盖已有应用。

## 验证与维护

现有远程 `npm run check` 自动包含 `office-*.test.*`：金额精度、CSV/XLSX 往返、错误行、字段映射、文件限制、公式处理、分页条件和组件 SSR。SSR 夹具仅在测试时临时打包，不注册应用路由。完整安装、类型检查、测试和构建仍在 Cloudflare Workers Builds 执行。

模板维护者经明确授权可在本地使用 `npm install --package-lock-only --ignore-scripts --save-exact` 更新依赖声明与锁文件；这不安装 `node_modules`，不运行生命周期脚本。不能设置伪造的 `WORKERS_CI` 来绕过保护，不手改传递依赖树或完整性字段。普通业务应用 Agent 仍只使用已提供依赖。

官方参考：[Zod](https://zod.dev/)、[React Hook Form](https://react-hook-form.com/get-started)、[TanStack Table v9](https://tanstack.com/table/latest/docs/framework/react/quick-start)、[Papa Parse](https://www.papaparse.com/docs)、[ExcelJS](https://github.com/exceljs/exceljs)、[Tiptap](https://tiptap.dev/docs/editor/getting-started/install/nextjs)、[dnd kit](https://dndkit.com/react/quickstart/)、[Decimal.js](https://mikemcl.github.io/decimal.js/)。
