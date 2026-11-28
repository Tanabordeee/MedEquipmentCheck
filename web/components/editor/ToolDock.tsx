'use client';

import { Check, CheckCheck, Eraser, LoaderCircle, Redo2, Save, Type, Undo2, X } from 'lucide-react';

export type Tool = 'check' | 'cross' | 'text' | 'erase';
export const TOOLS: { id: Tool; label: string; icon: typeof Check; color: string; active: string }[] = [
  { id: 'check', label: 'ปกติ', icon: Check, color: 'text-ok-bright', active: 'text-ok' },
  { id: 'cross', label: 'ผิดปกติ', icon: X, color: 'text-bad-bright', active: 'text-bad' },
  { id: 'text', label: 'ข้อความ', icon: Type, color: 'text-on-ink', active: 'text-ink' },
  { id: 'erase', label: 'ลบ', icon: Eraser, color: 'text-on-ink', active: 'text-ink' },
];

type Props = {
  tool: Tool; onTool: (tool: Tool) => void;
  canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void;
  changes: number; saving: boolean; blocked: boolean; onSave: () => void;
};

export function ToolDock({ tool, onTool, canUndo, canRedo, onUndo, onRedo, changes, saving, blocked, onSave }: Props) {
  const SaveIcon = saving ? LoaderCircle : changes ? Save : CheckCheck;
  return (
    <div className="editor-tools-frame" data-editor-tools>
      <div className="editor-tools" aria-label="แถบเครื่องมือใบตรวจ">
        <div role="toolbar" aria-label="เครื่องมือ" className="editor-tool-options">
          {TOOLS.map(({id,label,icon:Icon,color,active},index) => (
            <button key={id} type="button" aria-label={label} aria-pressed={tool===id}
              data-tip={`${label} ${index+1}`} data-tip-side="top-dark" onClick={()=>onTool(id)}
              className={`editor-tool-button ${tool===id ? 'is-selected' : ''}`}>
              <Icon className={`size-5 ${tool===id ? active : color}`} strokeWidth={2.3} aria-hidden />
              <span className="editor-tool-label">{label}</span>
            </button>
          ))}
        </div>
        <div className="editor-tool-actions">
          <button type="button" aria-label="เลิกทำ" data-tip="เลิกทำ" data-tip-side="top-dark" disabled={!canUndo} onClick={onUndo} className="editor-history-button"><Undo2 className="size-5" aria-hidden /></button>
          <button type="button" aria-label="ทำซ้ำ" data-tip="ทำซ้ำ" data-tip-side="top-dark" disabled={!canRedo} onClick={onRedo} className="editor-history-button"><Redo2 className="size-5" aria-hidden /></button>
          <button type="button" disabled={!changes||saving||blocked} onClick={onSave} className="editor-save-button">
            <SaveIcon className={`size-4.5 shrink-0 ${saving?'animate-spin motion-reduce:animate-none':''}`} aria-hidden />
            <span>{saving?'กำลังบันทึก':changes?'บันทึก':'บันทึกแล้ว'}</span>
            {changes>0&&!saving&&<span className="editor-change-count">{changes}</span>}
          </button>
        </div>
      </div>
    </div>
  );
}
