'use client';

import { Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MAX_TITLE } from '@/lib/tables';

type Props = {
  title: string;
  readOnly: boolean;
  /** เพิ่งเพิ่มตารางนี้ ให้เลือกชื่อไว้พร้อมพิมพ์ทับ */
  focus: boolean;
  onRename: (title: string) => void;
};

/** ชื่อตาราง กดแล้วพิมพ์แก้ได้เลย บันทึกเมื่อกด Enter หรือคลิกที่อื่น และ Esc เพื่อยกเลิก */
export function TableTitle({ title, readOnly, focus, onRename }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!focus) return;
    input.current?.focus();
    input.current?.select();
  }, [focus]);

  if (readOnly) return <h2 className="mr-auto min-w-0 px-2 text-lg font-bold">{title}</h2>;

  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft.trim() !== title) onRename(draft);
  };

  return (
    <h2 className="mr-auto min-w-0 max-w-full flex-1 basis-56">
      <label className="group relative flex items-center">
        <span className="sr-only">ชื่อตาราง</span>
        <input
          ref={input}
          value={draft ?? title}
          maxLength={MAX_TITLE}
          spellCheck={false}
          className="peer h-11 w-full min-w-0 rounded-xl bg-transparent px-2 pr-10 text-lg font-bold text-ink hover:bg-fill focus:bg-fill"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setDraft(null);
              event.currentTarget.blur();
            }
          }}
        />
        <Pencil
          className="pointer-events-none absolute right-3 size-4 text-muted opacity-0 transition-opacity group-hover:opacity-100 peer-focus:opacity-0"
          aria-hidden
        />
      </label>
    </h2>
  );
}
