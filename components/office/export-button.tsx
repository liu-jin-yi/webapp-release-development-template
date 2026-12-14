"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ExportColumn } from "@/lib/office/transfer";

export type ExportButtonProps<T> = {
  rows: readonly T[];
  columns: readonly ExportColumn<T>[];
  format: "csv" | "xlsx";
  filename: string;
  label?: string;
  disabled?: boolean;
  onError?: (error: Error) => void;
};

export function ExportButton<T>({ rows, columns, format, filename, label = "导出", disabled, onError }: ExportButtonProps<T>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function download() {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const transfer = await import("@/lib/office/transfer");
      const content = format === "csv" ? transfer.exportCsv(rows, columns) : await transfer.exportXlsx(rows, columns);
      const type = format === "csv" ? "text/csv;charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      const url = URL.createObjectURL(new Blob([content], { type }));
      const link = document.createElement("a");
      link.href = url; link.download = `${filename.replace(/\.(csv|xlsx)$/i, "")}.${format}`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      const next = failure instanceof Error ? failure : new Error("导出失败");
      setError(next.message); onError?.(next);
    } finally { setBusy(false); }
  }
  return <div className="space-y-2">
    <Button type="button" variant="outline" disabled={disabled || busy} onClick={() => void download()}>{busy ? "正在导出…" : label}</Button>
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
  </div>;
}
