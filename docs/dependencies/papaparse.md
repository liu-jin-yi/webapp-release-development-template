# PapaParse 本地说明（5.7.1）

优先使用 `@/lib/office/transfer` 导出的 `parseCsv`、`readImportFile`、`validateImport`、`exportCsv`，以及 `ImportDialog`、`ExportButton`。不要自行手写 CSV 解析、转义或下载逻辑。

```ts
import { parseCsv, exportCsv, type ExportColumn } from "@/lib/office/transfer";

const sheet = parseCsv(text); // { name, headers, rows }
const columns: ExportColumn<{ name: string }>[] = [
  { header: "名称", value: row => row.name },
];
const csv = exportCsv([{ name: "示例" }], columns);
```

底层 PapaParse 常用能力（仅在模板封装不满足需求时使用）：

- `Papa.parse(input, config)`：支持字符串或 `File`，`header: true` 启用表头，`skipEmptyLines: true` 忽略空行。
- `config.dynamicTyping` 默认关闭，模板封装保留字符串，金额、前导零和日期等由业务 Schema 决定转换方式。
- `config.encoding` 默认按 UTF-8 处理，可读取 UTF-8 BOM。
- 读取 `errors` 与 `results.errors`，不要把解析失败当成空数据或成功导入。
- 导出时注意 CSV 单元格公式前缀转义和 UTF-8 BOM；模板 `exportCsv` 已处理这些规则。
- 含换行的字段按逻辑记录计数，错误信息需要返回源记录行号。

官方文档：https://www.papaparse.com/docs
