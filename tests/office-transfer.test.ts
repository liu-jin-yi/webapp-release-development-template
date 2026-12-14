import test from "node:test";
import { strict as assert } from "node:assert";
import { z } from "zod";
import { parseCsv, parseXlsx, readImportFile, validateImport, exportCsv, exportXlsx, resolveImportLimits } from "../lib/office/transfer.ts";

test("CSV preserves Unicode, leading zeros, quoted commas and line breaks", () => {
  const columns = [ { header: "编号", value: (row: { id: string; title: string }) => row.id }, { header: "标题", value: (row: { id: string; title: string }) => row.title } ];
  const csv = exportCsv([{ id: "001", title: '中文,包含"引号"\n和换行' }], columns);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const parsed = parseCsv(csv);
  assert.deepEqual(parsed.headers, ["编号", "标题"]);
  assert.deepEqual(parsed.rows[0].values, ["001", '中文,包含"引号"\n和换行']);
});

test("CSV reports broken syntax, duplicate headers and oversized rows", () => {
  assert.throws(() => parseCsv('a,b\n"unterminated,2'));
  assert.throws(() => parseCsv("a,a\n1,2"), /表头不能重复/);
  assert.throws(() => parseCsv("a,b\n1,2,3"), /列数/);
  assert.throws(() => parseCsv("a\n1\n2", { maxRows: 1 }), /超过 1 行/);
  assert.throws(() => resolveImportLimits({ maxRows: 1001 }));
  assert.throws(() => resolveImportLimits({ maxBytes: 0 }));
});

test("field mapping validates every row and returns original source row numbers", () => {
  const sheet = parseCsv("名称,数量\n有效,2\n\n无效,0");
  const fields = [{ key: "title", label: "名称", required: true }, { key: "count", label: "数量", required: true }];
  const schema = z.object({ title: z.string().min(1), count: z.coerce.number().int().positive() });
  const result = validateImport(sheet, fields, { title: "名称", count: "数量" }, schema);
  assert.deepEqual(result.validRows, [{ title: "有效", count: 2 }]);
  assert.equal(result.issues[0].rowNumber, 4);
  assert.equal(result.issues[0].field, "count");
  assert.equal(validateImport(sheet, fields, { title: "名称" }, schema).issues[0].rowNumber, 0);
  assert.equal(validateImport(sheet, fields, { title: "名称", count: "名称" }, schema).validRows.length, 0);
});

test("CSV escapes formulas in values and headers", () => {
  const result = exportCsv([{ value: "=SUM(A1:A2)" }], [{ header: "@header", value: row => row.value }]);
  const parsed = parseCsv(result);
  assert.equal(parsed.headers[0], "'@header");
  assert.equal(parsed.rows[0].values[0], "'=SUM(A1:A2)");
});

test("file checks reject size, unsupported formats and invalid UTF-8 before import", async () => {
  await assert.rejects(readImportFile(new File(["a\n1"], "test.xls")), /仅支持/);
  await assert.rejects(readImportFile(new File(["a\n1"], "test.csv"), { maxBytes: 2 }), /大小/);
  await assert.rejects(readImportFile(new File([new Uint8Array([0xff])], "test.csv")));
});

test("XLSX round-trip retains exact strings and supports worksheet selection", async () => {
  const data = [{ code: "001", amount: "9007199254740993.01", title: "中文" }];
  const buffer = await exportXlsx(data, [{ header: "编号", value: row => row.code }, { header: "金额", value: row => row.amount }, { header: "名称", value: row => row.title }]);
  const sheets = await parseXlsx(buffer);
  assert.deepEqual(sheets[0].rows[0].values, ["001", "9007199254740993.01", "中文"]);
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  book.addWorksheet("第一张").addRows([["编号"], ["1"]]);
  book.addWorksheet("第二张").addRows([["编号"], ["2"]]);
  const serialized = await book.xlsx.writeBuffer();
  const result = await parseXlsx(Uint8Array.from(new Uint8Array(serialized)).buffer);
  assert.deepEqual(result.map(sheet => sheet.name), ["第一张", "第二张"]);
});

test("XLSX formulas and row-limit violations fail explicitly", async () => {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("公式");
  sheet.addRow(["金额"]); sheet.addRow([{ formula: "1+1", result: 2 }]);
  const bytes = await book.xlsx.writeBuffer();
  await assert.rejects(parseXlsx(Uint8Array.from(new Uint8Array(bytes)).buffer), /公式/);
  const buffer = await exportXlsx(["1", "2"], [{ header: "编号", value: row => row }]);
  await assert.rejects(parseXlsx(buffer, { maxRows: 1 }), /超过 1 行/);
});
