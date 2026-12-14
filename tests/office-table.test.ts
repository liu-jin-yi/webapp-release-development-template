import test from "node:test";
import { strict as assert } from "node:assert";
import { createTableQuery, changeTableQuery } from "../lib/office/table.ts";

test("searching, filtering and sorting reset pagination without clearing other criteria", () => {
  const query = { ...createTableQuery(), search: "原搜索", pagination: { pageIndex: 4, pageSize: 20 } };
  for (const patch of [{ search: "新搜索" }, { sorting: [{ id: "title", desc: true }] }, { columnFilters: [{ id: "status", value: "done" }] }]) {
    const next = changeTableQuery(query, patch);
    assert.equal(next.pagination.pageIndex, 0);
    assert.equal(next.pagination.pageSize, 20);
    assert.equal(query.pagination.pageIndex, 4);
  }
  assert.equal(changeTableQuery(query, { pagination: { pageIndex: 2, pageSize: 50 } }).search, "原搜索");
});
