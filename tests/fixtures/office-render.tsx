import { renderToString } from "react-dom/server";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { OfficeForm, InputField, SelectField, TextareaField, SubmitButton } from "../../components/office/form";
import type { RowData } from "@tanstack/react-table";
import { DataTable, type DataTableProps, type OfficeColumn } from "../../components/office/data-table";
import { ImportDialog } from "../../components/office/import-dialog";
import { ExportButton } from "../../components/office/export-button";
import { RichTextEditor } from "../../components/office/rich-text-editor";
import { SortableList } from "../../components/office/sortable-list";

const schema = z.object({ title: z.string().min(1), count: z.string().transform(Number), status: z.string(), notes: z.string() });
type Input = z.input<typeof schema>;
const rows = [{ id: "stable-id", title: "服务器渲染检查" }];
const columns: OfficeColumn<(typeof rows)[number]>[] = [{ accessorKey: "title", header: "名称" }];
const exportColumns = [{ header: "名称", value: (row: (typeof rows)[number]) => row.title }];

// Compile the public table API through a generic consumer as well as concrete rows.
function GenericDataTable<T extends RowData>(props: DataTableProps<T>) {
  return <DataTable<T> {...props} />;
}

function Fixture() {
  const form = useForm<Input, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { title: "", count: "1", status: "open", notes: "" } });
  return <>
    <OfficeForm form={form} onSubmit={async () => {}}>
      <InputField control={form.control} name="title" label="名称" />
      <InputField control={form.control} name="count" label="数量" />
      <SelectField control={form.control} name="status" label="状态" options={[{ value: "open", label: "进行中" }]} />
      <TextareaField control={form.control} name="notes" label="备注" />
      <SubmitButton submitting={false} />
    </OfficeForm>
    <GenericDataTable label="通用表格" data={rows} columns={columns} getRowId={row => row.id} selectable />
    <ImportDialog open={false} onOpenChange={() => {}} fields={[{ key: "title", label: "名称", required: true }]} schema={z.object({ title: z.string() })} onImport={async () => {}} />
    <ExportButton rows={rows} columns={exportColumns} format="xlsx" filename="检查" />
    <RichTextEditor value={{ type: "doc", content: [{ type: "paragraph" }] }} onChange={() => {}} label="富文本" />
    <SortableList items={rows} getId={row => row.id} renderItem={row => row.title} onOrderChange={() => {}} label="排序" />
  </>;
}

export function renderOfficeFixture() { return renderToString(<Fixture />); }
