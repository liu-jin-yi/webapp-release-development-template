"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  useTable, tableFeatures, columnFilteringFeature, globalFilteringFeature, columnVisibilityFeature,
  rowSortingFeature, rowPaginationFeature, rowSelectionFeature, createFilteredRowModel,
  createSortedRowModel, createPaginatedRowModel, filterFns, sortFns, functionalUpdate,
  type ColumnDef, type RowData, type RowSelectionState,
} from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from "@/components/ui/table";
import { createTableQuery, changeTableQuery, type DataTableQuery } from "@/lib/office/table";

const features = tableFeatures({
  columnFilteringFeature, globalFilteringFeature, columnVisibilityFeature,
  rowSortingFeature, rowPaginationFeature, rowSelectionFeature,
  filteredRowModel: createFilteredRowModel(), sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(), filterFns, sortFns,
});

export type OfficeColumn<T extends RowData> = ColumnDef<typeof features, T>;
type CommonProps<T extends RowData> = {
  data: T[];
  columns: OfficeColumn<T>[];
  getRowId: (row: T) => string;
  label: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  filters?: readonly { columnId: string; label: string; options?: readonly { value: string; label: string }[] }[];
  selectable?: boolean;
  selection?: RowSelectionState;
  onSelectionChange?: (selection: RowSelectionState) => void;
  renderSelectionActions?: (ids: string[]) => ReactNode;
};
export type DataTableProps<T extends RowData> = CommonProps<T> & (
  | { mode: "server"; rowCount: number; query: DataTableQuery; onQueryChange: (query: DataTableQuery) => void }
  | { mode?: "client"; rowCount?: never; query?: DataTableQuery; onQueryChange?: (query: DataTableQuery) => void }
);

export function DataTable<T extends RowData>(props: DataTableProps<T>) {
  const { data, columns, getRowId, label, loading, error, onRetry, filters = [], selectable, renderSelectionActions } = props;
  const [localQuery, setLocalQuery] = useState(createTableQuery);
  const [localSelection, setLocalSelection] = useState<RowSelectionState>({});
  const query = props.query ?? localQuery;
  const selection = props.selection ?? localSelection;
  if ((props.query === undefined) !== (props.onQueryChange === undefined)) throw new Error("query 和 onQueryChange 必须同时提供");
  if ((props.selection === undefined) !== (props.onSelectionChange === undefined)) throw new Error("selection 和 onSelectionChange 必须同时提供");
  function update(patch: Partial<DataTableQuery>) {
    const next = changeTableQuery(query, patch);
    if (props.onQueryChange) props.onQueryChange(next); else setLocalQuery(next);
  }
  const server = props.mode === "server";
  const table = useTable({
    features, data, columns, getRowId,
    state: { globalFilter: query.search, columnFilters: query.columnFilters, sorting: query.sorting, pagination: query.pagination, rowSelection: selection },
    onGlobalFilterChange: value => update({ search: functionalUpdate(value, query.search) }),
    onColumnFiltersChange: value => update({ columnFilters: functionalUpdate(value, query.columnFilters) }),
    onSortingChange: value => update({ sorting: functionalUpdate(value, query.sorting) }),
    onPaginationChange: value => update({ pagination: functionalUpdate(value, query.pagination) }),
    onRowSelectionChange: value => {
      const next = functionalUpdate(value, selection);
      if (props.onSelectionChange) props.onSelectionChange(next); else setLocalSelection(next);
    },
    manualFiltering: server, manualSorting: server, manualPagination: server,
    rowCount: server ? props.rowCount : undefined,
    globalFilterFn: "includesString", autoResetPageIndex: false, enableRowSelection: !!selectable,
  });
  const pageCount = Math.max(1, table.getPageCount());
  useEffect(() => {
    if (!loading && !error && query.pagination.pageIndex >= pageCount) {
      const next = { ...query, pagination: { ...query.pagination, pageIndex: pageCount - 1 } };
      if (props.onQueryChange) props.onQueryChange(next); else setLocalQuery(next);
    }
  }, [pageCount, query, loading, error, props.onQueryChange]);
  const selectedIds = Object.keys(selection).filter(id => selection[id]);
  const leafColumns = table.getAllLeafColumns();
  const colSpan = Math.max(1, table.getVisibleLeafColumns().length + (selectable ? 1 : 0));
  const rows = table.getRowModel().rows;
  return <section aria-label={label} aria-busy={loading} className="space-y-4">
    <div className="flex flex-wrap items-center gap-3">
      <Input aria-label={`${label}搜索`} placeholder="搜索…" value={query.search} onChange={event => update({ search: event.target.value })} className="max-w-xs" />
      {filters.map(filter => {
        const column = table.getColumn(filter.columnId);
        if (!column) return null;
        const value = String(column.getFilterValue() ?? "");
        return filter.options ? <NativeSelect key={filter.columnId} aria-label={filter.label} value={value} onChange={event => column.setFilterValue(event.target.value || undefined)}>
          <NativeSelectOption value="">全部{filter.label}</NativeSelectOption>
          {filter.options.map(option => <NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}
        </NativeSelect> : <Input key={filter.columnId} aria-label={filter.label} placeholder={filter.label} value={value} onChange={event => column.setFilterValue(event.target.value || undefined)} className="max-w-44" />;
      })}
      <details className="relative">
        <summary className="cursor-pointer text-sm">显示列</summary>
        <div className="absolute right-0 z-10 mt-2 min-w-40 space-y-2 rounded-xl border bg-popover p-3 shadow-sm">
          {leafColumns.filter(column => column.getCanHide()).map(column => <label key={column.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={column.getIsVisible()} disabled={column.getIsVisible() && table.getVisibleLeafColumns().length <= 1} onCheckedChange={checked => column.toggleVisibility(checked)} />
            {typeof column.columnDef.header === "string" ? column.columnDef.header : column.id}
          </label>)}
        </div>
      </details>
    </div>
    {selectable && selectedIds.length ? <div className="flex flex-wrap items-center gap-3 text-sm">
      <span>已选择 {selectedIds.length} 条</span>{renderSelectionActions?.(selectedIds)}
      <Button type="button" variant="ghost" onClick={() => table.resetRowSelection()}>清除选择</Button>
    </div> : null}
    <Table>
      <TableHeader>{table.getHeaderGroups().map((group, index) => <TableRow key={group.id}>
        {selectable && index === 0 ? <TableHead rowSpan={table.getHeaderGroups().length}>
          <Checkbox aria-label="选择当前页" checked={table.getIsAllPageRowsSelected()} indeterminate={table.getIsSomePageRowsSelected()} disabled={loading || !!error || !rows.length} onCheckedChange={checked => table.toggleAllPageRowsSelected(checked)} />
        </TableHead> : null}
        {group.headers.map(header => <TableHead key={header.id} colSpan={header.colSpan} aria-sort={header.column.getIsSorted() === "asc" ? "ascending" : header.column.getIsSorted() === "desc" ? "descending" : undefined}>
          {header.isPlaceholder ? null : header.column.getCanSort() ? <Button type="button" variant="ghost" size="sm" onClick={header.column.getToggleSortingHandler()}>
            <table.FlexRender header={header} />
            {header.column.getIsSorted() ? <span className="text-xs">{header.column.getIsSorted() === "asc" ? "升序" : "降序"}</span> : null}
          </Button> : <table.FlexRender header={header} />}
        </TableHead>)}
      </TableRow>)}</TableHeader>
      <TableBody>
        {error ? <TableRow><TableCell colSpan={colSpan}><div role="alert" className="flex items-center gap-3 py-5">{error}{onRetry ? <Button type="button" variant="outline" onClick={onRetry}>重新加载</Button> : null}</div></TableCell></TableRow>
          : loading ? <TableRow><TableCell colSpan={colSpan}><p role="status" className="py-5 text-center">正在加载…</p></TableCell></TableRow>
          : rows.length ? rows.map(row => <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
            {selectable ? <TableCell><Checkbox aria-label={`选择记录 ${row.id}`} checked={row.getIsSelected()} onCheckedChange={checked => row.toggleSelected(checked)} /></TableCell> : null}
            {row.getVisibleCells().map(cell => <TableCell key={cell.id}><table.FlexRender cell={cell} /></TableCell>)}
          </TableRow>) : <TableRow><TableCell colSpan={colSpan} className="py-8 text-center text-muted-foreground">没有符合条件的数据</TableCell></TableRow>}
      </TableBody>
    </Table>
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span>第 {Math.min(query.pagination.pageIndex + 1, pageCount)} / {pageCount} 页，共 {server ? props.rowCount : table.getFilteredRowModel().rows.length} 条</span>
      <div className="flex items-center gap-2">
        <NativeSelect aria-label="每页条数" value={query.pagination.pageSize} onChange={event => update({ pagination: { pageIndex: 0, pageSize: Number(event.target.value) } })}>
          {[10, 20, 50, 100].map(size => <NativeSelectOption key={size} value={size}>{size} 条/页</NativeSelectOption>)}
        </NativeSelect>
        <Button type="button" variant="outline" size="sm" disabled={loading || !table.getCanPreviousPage()} onClick={() => table.previousPage()}>上一页</Button>
        <Button type="button" variant="outline" size="sm" disabled={loading || !table.getCanNextPage()} onClick={() => table.nextPage()}>下一页</Button>
      </div>
    </div>
  </section>;
}
