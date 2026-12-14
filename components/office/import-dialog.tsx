"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { z } from "zod";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { ExportButton } from "./export-button";
import { validateImport, resolveImportLimits, type ImportField, type ImportLimits, type ImportMapping, type ImportSheet, type ImportIssue } from "@/lib/office/transfer";

export type ImportDialogProps<T> = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: readonly ImportField[];
  schema: z.ZodType<T>;
  onImport: (rows: T[]) => Promise<void>;
  limits?: ImportLimits;
  title?: string;
};

function defaultMapping(sheet: ImportSheet, fields: readonly ImportField[]): ImportMapping {
  return Object.fromEntries(fields.map(field => [field.key, sheet.headers.find(header => header === field.label || header === field.key) ?? ""]));
}

const issueColumns = [
  { header: "行号", value: (issue: ImportIssue) => issue.rowNumber || "字段映射" },
  { header: "字段", value: (issue: ImportIssue) => issue.field ?? "" },
  { header: "错误", value: (issue: ImportIssue) => issue.message },
];

export function ImportDialog<T>({ open, onOpenChange, fields, schema, onImport, limits, title = "导入数据" }: ImportDialogProps<T>) {
  const resolvedLimits = resolveImportLimits(limits);
  const [sheets, setSheets] = useState<ImportSheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const saveLock = useRef(false);
  const currentSheet = sheets[sheetIndex];
  const validation = useMemo(() => currentSheet ? validateImport(currentSheet, fields, mapping, schema) : { validRows: [], issues: [] }, [currentSheet, fields, mapping, schema]);
  useEffect(() => {
    if (open) return;
    request.current++;
    setSheets([]); setSheetIndex(0); setMapping({}); setReading(false); setError(null);
  }, [open]);
  useEffect(() => () => { request.current++; }, []);
  async function chooseFile(file: File | undefined) {
    const token = ++request.current;
    setSheets([]); setMapping({}); setSheetIndex(0); setError(null);
    if (!file) { setReading(false); return; }
    setReading(true);
    try {
      const { readImportFile } = await import("@/lib/office/transfer");
      const next = await readImportFile(file, resolvedLimits);
      if (token !== request.current) return;
      setSheets(next); setMapping(defaultMapping(next[0], fields));
    } catch (failure) {
      if (token === request.current) setError(failure instanceof Error ? failure.message : "文件读取失败");
    } finally { if (token === request.current) setReading(false); }
  }
  async function confirm() {
    if (saveLock.current || !validation.validRows.length || validation.issues.length) return;
    saveLock.current = true; setSaving(true); setError(null);
    try { await onImport(validation.validRows); onOpenChange(false); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "导入失败，请核对结果"); }
    finally { saveLock.current = false; setSaving(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!saveLock.current) onOpenChange(next); }}>
    <DialogContent className="sm:max-w-3xl" showCloseButton={!saving}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>
        支持 UTF-8 CSV、XLSX；最多 {resolvedLimits.maxRows} 行、{Math.round(resolvedLimits.maxBytes / 1024)} KiB。校验全部通过后才可提交。
      </DialogDescription></DialogHeader>
      <div className="max-h-[65vh] space-y-4 overflow-y-auto p-1">
        <Input type="file" accept=".csv,.xlsx" aria-label="选择导入文件" disabled={saving} onChange={event => { void chooseFile(event.target.files?.[0]); event.target.value = ""; }} />
        {reading ? <p role="status">正在读取文件…</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {sheets.length > 1 ? <label className="flex items-center gap-3 text-sm">工作表
          <NativeSelect value={sheetIndex} disabled={saving} onChange={event => {
            const index = Number(event.target.value); setSheetIndex(index); setMapping(defaultMapping(sheets[index], fields)); setError(null);
          }}>{sheets.map((sheet, index) => <NativeSelectOption key={index} value={index}>{sheet.name}</NativeSelectOption>)}</NativeSelect>
        </label> : null}
        {currentSheet ? <>
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map(field => <label key={field.key} className="flex items-center justify-between gap-3 text-sm">
              <span>{field.label}{field.required ? "（必填）" : ""}</span>
              <NativeSelect aria-label={`${field.label}对应列`} value={mapping[field.key] ?? ""} disabled={saving} onChange={event => setMapping(previous => ({ ...previous, [field.key]: event.target.value }))}>
                <NativeSelectOption value="">不导入此字段</NativeSelectOption>
                {currentSheet.headers.map(header => <NativeSelectOption key={header} value={header}>{header}</NativeSelectOption>)}
              </NativeSelect>
            </label>)}
          </div>
          <p className="text-sm">共 {currentSheet.rows.length} 行，校验通过 {validation.validRows.length} 行。以下预览前 10 行。</p>
          <Table><TableHeader><TableRow><TableHead>行号</TableHead>{currentSheet.headers.map(header => <TableHead key={header}>{header}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{currentSheet.rows.slice(0, 10).map(row => <TableRow key={row.rowNumber}><TableCell>{row.rowNumber}</TableCell>{row.values.map((value, index) => <TableCell key={index}>{value}</TableCell>)}</TableRow>)}</TableBody>
          </Table>
          {validation.issues.length ? <div className="space-y-2">
            <p role="alert" className="text-sm text-destructive">发现 {validation.issues.length} 项错误，请修正映射或文件后重试。</p>
            <ul className="space-y-1 text-sm">{validation.issues.slice(0, 10).map((issue, index) => <li key={index}>{issue.rowNumber ? `第 ${issue.rowNumber} 行` : "字段映射"}：{issue.message}</li>)}</ul>
            <ExportButton rows={validation.issues} columns={issueColumns} format="csv" filename="导入错误" label="下载全部错误明细" />
          </div> : null}
        </> : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>取消</Button>
        <Button type="button" disabled={reading || saving || !validation.validRows.length || !!validation.issues.length} onClick={() => void confirm()}>{saving ? "正在导入…" : `确认导入 ${validation.validRows.length} 条`}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
