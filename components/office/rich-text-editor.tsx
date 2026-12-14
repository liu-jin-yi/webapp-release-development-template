"use client";

import { useEffect, useState, type ComponentType } from "react";
import type { JSONContent } from "@tiptap/core";

export type RichTextEditorProps = {
  value: JSONContent;
  onChange?: (value: JSONContent) => void;
  readOnly?: boolean;
  label: string;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

export function RichTextEditor(props: RichTextEditorProps) {
  const [Content, setContent] = useState<ComponentType<RichTextEditorProps> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    void import("./rich-text-editor-content").then(module => {
      if (active) setContent(() => module.RichTextEditorContent);
    }).catch(() => { if (active) setError("编辑器加载失败"); });
    return () => { active = false; };
  }, [attempt]);
  if (Content) return <Content {...props} />;
  if (error) return <div role="alert">{error} <button type="button" className="underline" onClick={() => setAttempt(value => value + 1)}>重试</button></div>;
  return <div role="status" aria-label={props.label} className="min-h-32 rounded-xl border bg-muted/30 p-3 text-sm text-muted-foreground">正在加载编辑器…</div>;
}
