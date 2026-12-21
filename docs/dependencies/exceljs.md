# ExcelJS 本地说明（4.4.0）

优先使用 `@/lib/office/transfer` 的 `readImportFile`、`parseXlsx`、`validateImport`、`exportXlsx`，以及 `ImportDialog`、`ExportButton`。ExcelJS 只应在读取或导出 XLSX 时使用，模板封装会按需动态加载，避免拖慢默认页面。

模板封装常用规则：

- 支持 `.xlsx`，不支持旧版 `.xls`；默认限制 5 MiB、每张工作表 1,000 条非空数据记录、100 列，`limits` 只能调低上限。
- 导出把金额等字符串写成文本，不生成公式；不私自抓取全部数据，调用方明确传入 `rows`。
- 导入遇到公式单元格明确报错，需要用户先转换为值；表头必须非空且唯一。

仅在封装不满足时直接使用 ExcelJS：

```ts
const module = await import("exceljs");
const ExcelJS = module.default ?? module;
const workbook = new ExcelJS.Workbook();
const sheet = workbook.addWorksheet("Sheet1");
sheet.columns = [
  { header: "名称", key: "name", width: 24 },
  { header: "金额", key: "amount", width: 18 },
];
sheet.addRow({ name: "示例", amount: "12.34" });

const buffer = await workbook.xlsx.writeBuffer();
```

读取文件时使用 `workbook.xlsx.load(arrayBuffer)`，逐工作表检查 `worksheet.eachRow` 并限制行数和列数；不要把不可信上传文件无限制读入内存。API 与 JSON 中的金额保持字符串。

官方 README：https://raw.githubusercontent.com/exceljs/exceljs/master/README.md
