"use client";

import { useId, type ReactNode } from "react";
import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { move } from "@dnd-kit/helpers";
import { Button } from "@/components/ui/button";

export type SortableListProps<T> = {
  items: readonly T[];
  getId: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  onOrderChange: (ids: string[]) => void;
  label: string;
  disabled?: boolean;
};

function SortableItem({ id, index, group, disabled, children, onMove, last }: {
  id: string; index: number; group: string; disabled: boolean; children: ReactNode;
  onMove: (direction: -1 | 1) => void; last: boolean;
}) {
  const { ref, handleRef, isDragging } = useSortable({ id, index, group, disabled });
  return <li ref={ref} className={`flex items-center gap-3 rounded-xl border p-3 ${isDragging ? "opacity-50" : ""}`}>
    <Button type="button" ref={handleRef} variant="ghost" size="sm" disabled={disabled} aria-label={`拖动第 ${index + 1} 项`} className="touch-none cursor-grab">拖动</Button>
    <div className="min-w-0 flex-1">{children}</div>
    <Button type="button" variant="ghost" size="sm" disabled={disabled || index === 0} onClick={() => onMove(-1)} aria-label={`上移第 ${index + 1} 项`}>上移</Button>
    <Button type="button" variant="ghost" size="sm" disabled={disabled || last} onClick={() => onMove(1)} aria-label={`下移第 ${index + 1} 项`}>下移</Button>
  </li>;
}

export function SortableList<T>({ items, getId, renderItem, onOrderChange, label, disabled = false }: SortableListProps<T>) {
  const group = useId();
  const ids = items.map(getId);
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error("排序列表必须提供唯一且非空的稳定 ID");
  function shift(index: number, direction: -1 | 1) {
    const next = [...ids];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    onOrderChange(next);
  }
  return <DragDropProvider onDragEnd={event => {
    if (disabled || event.canceled) return;
    const next = move([...ids], event);
    if (next.some((id, index) => id !== ids[index])) onOrderChange(next);
  }}>
    <ul aria-label={label} className="space-y-2">
      {items.map((item, index) => <SortableItem key={ids[index]} id={ids[index]} index={index} group={group} disabled={disabled} last={index === items.length - 1} onMove={direction => shift(index, direction)}>
        {renderItem(item)}
      </SortableItem>)}
    </ul>
  </DragDropProvider>;
}
