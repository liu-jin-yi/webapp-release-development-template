import Papa from "papaparse";
import type { z } from "zod";

export type ImportLimits = { maxBytes?: number; maxRows?: number };
export const DEFAULT_IMPORT_LIMITS = { maxBytes: 5 * 1024 * 1024, maxRows: 1000 } as const;
const MAX_COLUMNS = 100;
export type ImportRow = { rowNumber: number; values: string[] };
export type ImportSheet = { name: string; headers: string[]; rows: ImportRow[] };
export type ImportField = { key: string; label: string; required?: boolean };
export type ImportMapping = Record<string, string>;
export type ImportIssue = { rowNumber: number; field?: string; message: string };
export type ValidatedImport<T> = { validRows: T[]; issues: ImportIssue[] };
export type ExportColumn<T> = { header: string; value: (row: T) => string | number | boolean | null | undefined };

export function resolveImportLimits(limits: ImportLimits = {}) {
  const { maxBytes = DEFAULT_IMPORT_LIMITS.maxBytes, maxRows = DEFAULT_IMPORT_LIMITS.maxRows } = limits;
  if (!Number.isInteger(maxBytes) || maxBytes <= 0 || maxBytes > DEFAULT_IMPORT_LIMITS.maxBytes
    || !Number.isInteger(maxRows) || maxRows <= 0 || maxRows > DEFAULT_IMPORT_LIMITS.maxRows) {
    throw new Error("导入限制必须为正整数，且不能超过 5 MiB、1000 行");
  }
  return { maxBytes, maxRows };
}

function sheetFromRows(name: string, matrix: ImportRow[], maxRows: number): ImportSheet {
  const nonempty = matrix.filter(row => row.values.some(value => value.trim() !== ""));
  const first = nonempty.shift();
  if (!first) throw new Error(`工作表 ${name} 为空`);
  const headers = first.values.map(value => value.trim());
  if (!headers.length || headers.length > MAX_COLUMNS || headers.some(value => !value)) throw new Error("表头不能为空，且最多支持 100 列");
  if (new Set(headers).size !== headers.length) throw new Error("表头不能重复");
  if (nonempty.length > maxRows) throw new Error(`数据超过 ${maxRows} 行，请拆分后导入`);
  const rows = nonempty.map(row => {
    if (row.values.length > headers.length) throw new Error(`第 ${row.rowNumber} 行列数超过表头`);
    return { ...row, values: headers.map((_, index) => row.values[index] ?? "") };
  });
  return { name, headers, rows };
}

export function parseCsv(text: string, limits: ImportLimits = {}): ImportSheet {
  const { maxBytes, maxRows } = resolveImportLimits(limits);
  if (new TextEncoder().encode(text).length > maxBytes) throw new Error("文件超过大小限制");
  if (text.includes("\0")) throw new Error("CSV 必须为 UTF-8 文本");
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { delimiter: ",", skipEmptyLines: false });
  if (result.errors.length) throw new Error(result.errors.map(error => `第 ${(error.row ?? 0) + 1} 行：${error.message}`).join("；"));
  return sheetFromRows("CSV", result.data.map((values, index) => ({ values, rowNumber: index + 1 })), maxRows);
}

async function workbook() {
  // Vite resolves ExcelJS's browser entry. Never use its Node streaming API here.
  const module = await import("exceljs");
  const ExcelJS = module.default ?? module;
  return new ExcelJS.Workbook();
}

function cellText(value: import("exceljs").CellValue): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString();
  if ("formula" in value || "sharedFormula" in value) throw new Error("工作表包含公式，请先转换为值再导入");
  if ("richText" in value) return value.richText.map(part => part.text).join("");
  if ("hyperlink" in value) return value.text;
  throw new Error("工作表包含无法导入的单元格类型");
}

export async function parseXlsx(buffer: ArrayBuffer, limits: ImportLimits = {}): Promise<ImportSheet[]> {
  const { maxBytes, maxRows } = resolveImportLimits(limits);
  if (buffer.byteLength > maxBytes) throw new Error("文件超过大小限制");
  const book = await workbook();
  // ExcelJS declares its own Buffer interface, but its browser reader accepts ArrayBuffer.
  await book.xlsx.load(buffer);
  const sheets: ImportSheet[] = [];
  for (const sheet of book.worksheets) {
    if (!sheet.actualRowCount) continue;
    const rows: ImportRow[] = [];
    sheet.eachRow((row, rowNumber) => {
      if (row.cellCount > MAX_COLUMNS) throw new Error("工作表最多支持 100 列");
      const values: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, index) => { values[index - 1] = cellText(cell.value); });
      rows.push({ rowNumber, values: Array.from({ length: values.length }, (_, index) => values[index] ?? "") });
      if (rows.length > maxRows + 1) throw new Error(`数据超过 ${maxRows} 行，请拆分后导入`);
    });
    sheets.push(sheetFromRows(sheet.name, rows, maxRows));
  }
  if (!sheets.length) throw new Error("工作簿中没有可导入的数据");
  return sheets;
}

export async function readImportFile(file: Pick<File, "name" | "size" | "arrayBuffer">, limits: ImportLimits = {}): Promise<ImportSheet[]> {
  const { maxBytes } = resolveImportLimits(limits);
  if (file.size > maxBytes) throw new Error("文件超过大小限制");
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw new Error("仅支持 UTF-8 CSV 和 XLSX 文件");
  const buffer = await file.arrayBuffer();
  if (buffer.byteLength > maxBytes) throw new Error("文件超过大小限制");
  if (/\.csv$/i.test(file.name)) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return [parseCsv(text, limits)];
  }
  return parseXlsx(buffer, limits);
}

export function validateImport<T>(sheet: ImportSheet, fields: readonly ImportField[], mapping: ImportMapping, schema: z.ZodType<T>): ValidatedImport<T> {
  const issues: ImportIssue[] = [];
  const validRows: T[] = [];
  const used = new Set<string>();
  for (const field of fields) {
    const header = mapping[field.key];
    if (!header) { if (field.required) issues.push({ rowNumber: 0, field: field.key, message: `${field.label} 尚未映射` }); continue; }
    if (!sheet.headers.includes(header) || used.has(header)) issues.push({ rowNumber: 0, field: field.key, message: `${field.label} 的映射无效或重复` });
    used.add(header);
  }
  if (issues.length) return { validRows, issues };
  for (const row of sheet.rows) {
    const input: Record<string, string> = Object.create(null);
    for (const field of fields) {
      const index = sheet.headers.indexOf(mapping[field.key]);
      if (index >= 0) input[field.key] = row.values[index];
    }
    const result = schema.safeParse(input);
    if (result.success) validRows.push(result.data);
    else issues.push(...result.error.issues.map(issue => ({ rowNumber: row.rowNumber, field: issue.path.map(String).join("."), message: issue.message })));
  }
  return { validRows, issues };
}

function exportRows<T>(rows: readonly T[], columns: readonly ExportColumn<T>[]) {
  if (!columns.length || columns.some(column => !column.header.trim()) || new Set(columns.map(column => column.header)).size !== columns.length) throw new Error("导出列不能为空或重复");
  return rows.map(row => columns.map(column => {
    const value = column.value(row);
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error("不能导出非有限数字");
    return value ?? "";
  }));
}

export function exportCsv<T>(rows: readonly T[], columns: readonly ExportColumn<T>[]): string {
  return "\uFEFF" + Papa.unparse({ fields: columns.map(column => column.header), data: exportRows(rows, columns) }, { escapeFormulae: true });
}

export async function exportXlsx<T>(rows: readonly T[], columns: readonly ExportColumn<T>[]): Promise<ArrayBuffer> {
  const values = exportRows(rows, columns);
  const book = await workbook();
  const sheet = book.addWorksheet("数据");
  sheet.addRow(columns.map(column => column.header));
  values.forEach(row => sheet.addRow(row));
  const buffer = await book.xlsx.writeBuffer();
  return Uint8Array.from(new Uint8Array(buffer)).buffer;
}
