"use client";

import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Button } from "@/components/ui/button";
import type { RichTextEditorProps } from "./rich-text-editor";

export function RichTextEditorContent({ value, onChange, readOnly = false, label, id, ...accessibility }: RichTextEditorProps) {
  const latestChange = useRef(onChange);
  useEffect(() => { latestChange.current = onChange; }, [onChange]);
  const [error, setError] = useState<string | null>(null);
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } })],
    content: value,
    immediatelyRender: false,
    enableContentCheck: true,
    editable: !readOnly,
    onUpdate: ({ editor }) => latestChange.current?.(editor.getJSON()),
    onContentError: () => setError("富文本内容格式无效"),
  });
  const state = useEditorState({ editor, selector: ({ editor: current }) => current ? {
    bold: current.isActive("bold"), italic: current.isActive("italic"),
    bullet: current.isActive("bulletList"), ordered: current.isActive("orderedList"),
    undo: current.can().undo(), redo: current.can().redo(),
  } : null });
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);
  useEffect(() => {
    if (!editor || JSON.stringify(editor.getJSON()) === JSON.stringify(value)) return;
    try { editor.commands.setContent(value, { emitUpdate: false, errorOnInvalidContent: true }); setError(null); }
    catch { setError("富文本内容格式无效"); }
  }, [editor, value]);
  useEffect(() => {
    editor?.setOptions({ editorProps: { attributes: {
      id: id ?? "", role: "textbox", "aria-label": label, "aria-multiline": "true",
      "aria-readonly": String(readOnly), "aria-invalid": String(accessibility["aria-invalid"] ?? false),
      "aria-describedby": accessibility["aria-describedby"] ?? "",
      class: "min-h-32 p-3 outline-none [&_p]:my-2 [&_h1]:text-2xl [&_h2]:text-xl [&_h3]:text-lg [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_pre]:whitespace-pre-wrap",
    } } });
  }, [editor, id, label, readOnly, accessibility["aria-describedby"], accessibility["aria-invalid"]]);
  return <div className="overflow-hidden rounded-xl border border-input">
    {!readOnly ? <div role="toolbar" aria-label={`${label}格式`} className="flex flex-wrap gap-1 border-b p-2">
      <Button type="button" size="sm" variant="ghost" disabled={!editor} aria-pressed={state?.bold ?? false} onClick={() => editor?.chain().focus().toggleBold().run()}>加粗</Button>
      <Button type="button" size="sm" variant="ghost" disabled={!editor} aria-pressed={state?.italic ?? false} onClick={() => editor?.chain().focus().toggleItalic().run()}>斜体</Button>
      <Button type="button" size="sm" variant="ghost" disabled={!editor} aria-pressed={state?.bullet ?? false} onClick={() => editor?.chain().focus().toggleBulletList().run()}>项目列表</Button>
      <Button type="button" size="sm" variant="ghost" disabled={!editor} aria-pressed={state?.ordered ?? false} onClick={() => editor?.chain().focus().toggleOrderedList().run()}>编号列表</Button>
      <Button type="button" size="sm" variant="ghost" disabled={!state?.undo} onClick={() => editor?.chain().focus().undo().run()}>撤销</Button>
      <Button type="button" size="sm" variant="ghost" disabled={!state?.redo} onClick={() => editor?.chain().focus().redo().run()}>重做</Button>
    </div> : null}
    <EditorContent editor={editor} />
    {error ? <p role="alert" className="p-3 text-sm text-destructive">{error}</p> : null}
  </div>;
}
