import type { ColumnFiltersState, PaginationState, SortingState } from "@tanstack/react-table";

export type DataTableQuery = {
  search: string;
  columnFilters: ColumnFiltersState;
  sorting: SortingState;
  pagination: PaginationState;
};

export function createTableQuery(pageSize = 20): DataTableQuery {
  return { search: "", columnFilters: [], sorting: [], pagination: { pageIndex: 0, pageSize } };
}

export function changeTableQuery(query: DataTableQuery, patch: Partial<DataTableQuery>): DataTableQuery {
  const next = { ...query, ...patch };
  if (patch.search !== undefined || patch.columnFilters !== undefined || patch.sorting !== undefined) {
    next.pagination = { ...next.pagination, pageIndex: 0 };
  }
  return next;
}
