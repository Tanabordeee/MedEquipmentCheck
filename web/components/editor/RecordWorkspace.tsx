'use client';

import {
  AArrowDown,
  AArrowUp,
  CalendarDays,
  Check,
  Clock,
  Download,
  File,
  FoldHorizontal,
  History,
  Layers,
  Lock,
  Pencil,
  PenLine,
  Plus,
  RotateCcw,
  Search,
  SearchX,
  StickyNote,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, exportUrl, signatureImage } from '@/lib/api';
import { clearDraft, getDraft, setDraft } from '@/lib/drafts';
import { TABLE_SIZES, columnWidths, tableSize } from '@/lib/prefs';
import {
  DELETED,
  MAX_EXTRA_ROWS,
  blockRows,
  extraCount,
  isDeleted,
  removeExtraRow,
  rowKey,
} from '@/lib/rows';
import {
  MAX_CLONES,
  addTable,
  hasData as tableHasData,
  removeTable,
  renameTable,
  restoreTables,
  sheetTables,
  titleKey,
  type Table,
} from '@/lib/tables';
import { daysInMonth, formatDateTime } from '@/lib/thai';
import type { Cells, Form, RecordDetail, Row, VersionDetail } from '@/lib/types';
import { ExportDialog, type ExportScope } from '../ExportDialog';
import { useApp } from '../Providers';
import { Popover } from '../Popover';
import { RecordDialog } from '../RecordDialog';
import { StatBadges } from '../StatBadges';
import { Badge, Button, EmptyState, IconButton, Segmented, Spinner, inputClass } from '../ui';
import { useAppearance } from './AppearanceTools';
import { BulkActions } from './BulkActions';
import { CheckGrid } from './CheckGrid';
import { DeletedTables } from './DeletedTables';
import { TableTitle } from './TableTitle';
import { TextPopover, type TextTarget } from './TextPopover';
import { TOOLS, ToolDock, type Tool } from './ToolDock';
import { VersionsSheet } from './VersionsSheet';
import { changedKeys, setCell, useCellHistory } from './useCellHistory';
import { useCellPainting, type CellTarget } from './useCellPainting';

type SignChoice = 'name' | number;

/** ปุ่มย่อขยายตัวอักษรในตาราง */
function TextSize() {
  const level = tableSize.use();
  return (
    <div role="group" aria-label="ขนาดตัวอักษร" className="flex items-center gap-1 rounded-full bg-fill p-1">
      <IconButton
        label="ตัวเล็กลง"
        className="hover:!bg-surface"
        disabled={level === 0}
        onClick={() => tableSize.set(level - 1)}
      >
        <AArrowDown className="size-5" aria-hidden />
      </IconButton>
      <span className="min-w-18 text-center text-[13px] font-semibold" aria-live="polite">
        {TABLE_SIZES[level].name}
      </span>
      <IconButton
        label="ตัวใหญ่ขึ้น"
        tipSide="end"
        className="hover:!bg-surface"
        disabled={level === TABLE_SIZES.length - 1}
        onClick={() => tableSize.set(level + 1)}
      >
        <AArrowUp className="size-5" aria-hidden />
      </IconButton>
    </div>
  );
}

type Props = {
  form: Form;
  recordId: number;
  highlightKey?: string | null;
  auditHighlight?: boolean;
  highlightedSignatureId?: number | null;
  /** กำลังดูเวอร์ชันเก่า (อ่านอย่างเดียว) */
  viewVersion: number | null;
  onViewVersion: (version: number | null) => void;
  /** ข้อมูลบันทึกเปลี่ยน ให้หน้าแม่โหลดรายการใหม่ (moved = ย้ายเดือน) */
  onChanged: (moved?: { month: number; year: number; id: number }) => void;
};

export function RecordWorkspace({ form, recordId, viewVersion, onViewVersion, onChanged, highlightKey, highlightedSignatureId, auditHighlight }: Props) {
  const { signatures, user, toast, fail, confirm } = useApp();
  const router = useRouter();
  const workspace = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState<RecordDetail | null>(null);
  const [old, setOld] = useState<VersionDetail | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [tool, setTool] = useState<Tool>('check');
  const [editingRows,setEditingRows] = useState(false);
  const [signChoice, setSignChoice] = useState<SignChoice | null>(null);
  const [signTarget, setSignTarget] = useState<{ anchor: HTMLElement; key?: string } | null>(null);
  const signKey = `check-signer:${user?.id}`;
  const [sheetIndex, setSheetIndex] = useState(form.sheets[0].index);
  const [blockQuery, setBlockQuery] = useState('');
  const [textTarget, setTextTarget] = useState<TextTarget | null>(null);
  const [panel, setPanel] = useState<'history' | 'edit' | null>(null);
  const [exporting, setExporting] = useState<{ version?: number; monthCount: number } | null>(null);
  const { cells, canUndo, canRedo, edit, checkpoint, undo, redo, reset } = useCellHistory();
  const appearance = useAppearance(edit, checkpoint);
  // แถวที่กดเพิ่มแต่ยังว่าง (แถวที่มีข้อมูลนับจาก cells ได้เอง)
  const [added, setAdded] = useState<Record<string, number>>({});
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const widths = columnWidths.use();

  const active = signatures.filter((s) => !s.archived && s.ownerId === user?.id);
  const signerValue = signChoice === 'name' && user ? `t:${user.name}`
    : active.some((s) => s.id === signChoice) ? `sig:${signChoice}` : null;
  const signerNames = useMemo(() => new Map(signatures.map((s) => [s.id, s.name])), [signatures]);
  const changes = saved ? changedKeys(cells, saved.cells) : 0;
  const viewing = viewVersion !== null;

  const adopt = useCallback(
    (record: RecordDetail) => {
      setSaved(record);
      reset(record.cells);
      setAdded({});
      setFocusKey(null);
      setConflict(false);
      clearDraft(record.id);
    },
    [reset],
  );

  useEffect(() => {
    let cancelled = false;
    api
      .record(recordId)
      .then((record) => {
        if (cancelled) return;
        const draft = getDraft(recordId);
        setSaved(record);
        if (draft && changedKeys(draft.cells, record.cells)) {
          reset(draft.cells, record.cells);
          setConflict(draft.baseVersion !== record.version);
          toast('นำการแก้ไขที่ยังไม่บันทึกกลับมาแล้ว', { tone: 'info' });
        } else {
          reset(record.cells);
          clearDraft(recordId);
        }
      })
      .catch((error: Error) => !cancelled && setLoadError(error.message));
    return () => {
      cancelled = true;
    };
  }, [recordId, reset, toast]);

  // เก็บร่างทุกครั้งที่แก้ (ระหว่างมีความขัดแย้ง ให้คงเวอร์ชันอ้างอิงเดิมไว้)
  useEffect(() => {
    if (!saved) return;
    if (!changes) return clearDraft(recordId);
    const base = conflict ? (getDraft(recordId)?.baseVersion ?? saved.version) : saved.version;
    setDraft(recordId, { formId: form.id, baseVersion: base, cells });
  }, [saved, cells, changes, conflict, recordId, form.id]);

  useEffect(() => {
    setOld(null);
    if (viewVersion === null) return;
    let cancelled = false;
    api
      .version(recordId, viewVersion)
      .then((v) => !cancelled && setOld(v))
      .catch(fail);
    return () => {
      cancelled = true;
    };
  }, [recordId, viewVersion, fail]);

  useEffect(() => {
    setSignChoice(null);
    try {
      const choice = JSON.parse(localStorage.getItem(signKey) ?? 'null');
      if (choice === 'name' || (Number.isInteger(choice) && choice > 0)) setSignChoice(choice);
    } catch { /* เลือกใหม่ได้เมื่อใช้พื้นที่จัดเก็บไม่ได้ */ }
  }, [signKey]);

  const chooseSigner = (choice: SignChoice) => {
    const value = choice === 'name' ? `t:${user!.name}` : `sig:${choice}`;
    setSignChoice(choice);
    try { localStorage.setItem(signKey, JSON.stringify(choice)); } catch { /* จำในหน้านี้แทน */ }
    if (signTarget?.key) edit((current) => setCell(current, signTarget.key!, value));
    setSignTarget(null);
  };

  /* ---------- การแก้ไขช่อง ---------- */

  const toolValue = () => tool === 'check' || tool === 'cross' ? tool : null;
  const hintFor = (_type: CellTarget['type']) => {
    toast('กดช่องแถวผู้ตรวจเพื่อลงชื่อ', { tone: 'info' });
  };

  const painting = useCellPainting((target) => {
    if (appearance.active) {
      checkpoint(); appearance.paint(target, true);
      return (next) => appearance.paint(next, true);
    }
    // แถวผู้ตรวจทำงานโดยตรง ไม่ขึ้นกับเครื่องมือที่เลือก
    if (target.type === 'signer' && tool !== 'erase') {
      if (!signerValue) {
        setSignTarget({ anchor: target.element, key: target.key });
        return null;
      }
      checkpoint();
      // กดซ้ำเพื่อเปลี่ยนรูปแบบหรือเอาออกได้
      if (cells[target.key] === signerValue) {
        setSignTarget({ anchor: target.element, key: target.key });
        return null;
      }
      edit((current) => setCell(current, target.key, signerValue), { merge: true });
      return (next) => {
        if (next.type === 'signer') edit((current) => setCell(current, next.key, signerValue), { merge: true });
      };
    }
    if (tool === 'text') {
      setTextTarget({ key: target.key, value: cells[target.key] ?? '', anchor: target.element });
      return null;
    }
    const value = toolValue();
    const removing = tool === 'erase' || cells[target.key] === value;
    const apply = (cell: CellTarget) => {
      if (tool !== 'erase' && cell.type !== 'mark') return;
      edit((current) => {
        if (removing) return tool === 'erase' || current[cell.key] === value ? setCell(current, cell.key, null) : current;
        return setCell(current, cell.key, value);
      }, { merge: true });
    };
    checkpoint();
    apply(target);
    return apply;
  });

  /* ---------- ตารางและแถวรายการ ---------- */

  const sheetOf = (sheet: number) => form.sheets.find((s) => s.index === sheet)!;
  /** ตารางที่ใช้อยู่ของชีต (รวมตารางที่เพิ่ม ไม่รวมตารางที่ลบ) blockIndex ในโค้ดข้างล่างคือลำดับในรายการนี้ */
  const tablesOf = (source: Cells, sheet: number) => sheetTables(sheetOf(sheet), source).live;
  const blockAt = (sheet: number, blockIndex: number) => tablesOf(cells, sheet)[blockIndex];

  /** แถวทั้งหมดของตาราง รวมแถวที่เพิ่มเอง (ยังรวมแถวที่ลบ) */
  const allRows = (source: Cells, sheet: number, blockIndex: number) => {
    const block = tablesOf(source, sheet)[blockIndex];
    const pending = viewing ? 0 : (added[`${sheet}.${block.key}`] ?? 0);
    return blockRows(block, block.key, Math.max(extraCount(source, sheet, block.key), pending));
  };

  const liveRows = (source: Cells, sheet: number, blockIndex: number) =>
    allRows(source, sheet, blockIndex).filter((row) => !isDeleted(source, sheet, row));

  /** แถวที่ติ๊กรวดเดียวได้: รายการตรวจ และรายการเพิ่มเติมที่ตั้งชื่อแล้ว */
  const checkable = (source: Cells, sheet: number, row: Row) =>
    row.kind === 'item' || (!!row.labelCell && !!source[`${sheet}!${row.labelCell}`]);

  const rowActions = {
    add(sheet: number, blockIndex: number) {
      setEditingRows(true);
      const { key } = blockAt(sheet, blockIndex);
      const count = allRows(cells, sheet, blockIndex).length - blockAt(sheet, blockIndex).rows.length;
      if (count >= MAX_EXTRA_ROWS) return;
      setAdded((current) => ({ ...current, [`${sheet}.${key}`]: count + 1 }));
      setFocusKey(`${sheet}!x${key}.${count}.label`);
    },
    remove(sheet: number, blockIndex: number, row: Row) {
      setFocusKey(null);
      if (row.extra === undefined) {
        // แถวของแบบฟอร์ม: จดว่าลบ และล้างค่าในแถว
        edit((current) => {
          const cleared = [...row.cells, row.labelCell].reduce(
            (next, ref) => setCell(next, `${sheet}!${ref}`, null),
            current,
          );
          return setCell(cleared, rowKey(sheet, row), DELETED);
        });
        return toast('ลบรายการแล้ว', { action: { label: 'เลิกทำ', run: undo } });
      }
      const { key } = blockAt(sheet, blockIndex);
      const count = allRows(cells, sheet, blockIndex).length - blockAt(sheet, blockIndex).rows.length;
      const filled = Object.keys(cells).some((k) => k.startsWith(`${sheet}!x${key}.${row.extra}.`));
      setAdded((current) => ({ ...current, [`${sheet}.${key}`]: count - 1 }));
      if (!filled && row.extra === count - 1) return;
      edit((current) => removeExtraRow(current, sheet, key, row.extra!));
      if (filled) toast('ลบรายการแล้ว', { action: { label: 'เลิกทำ', run: undo } });
    },
    restore(sheet: number, rows: Row[]) {
      edit((current) => rows.reduce((next, row) => setCell(next, rowKey(sheet, row), null), current));
    },
    rename(sheet: number, row: Row, text: string) {
      // แก้กลับเป็นชื่อตามแบบฟอร์ม = ไม่ต้องจดการแก้ไข
      const [key, value] = row.labelCell
        ? [`${sheet}!${row.labelCell}`, text ? `t:${text}` : null]
        : [rowKey(sheet, row), text === row.label.trim() ? null : `t:${text}`];
      edit((current) => setCell(current, key, value), { merge: true });
    },
  };
  const tableActions = {
    add(sheet: number) {
      const result = addTable(cells, sheetOf(sheet));
      if (!result) return toast(`เพิ่มตารางได้ไม่เกิน ${MAX_CLONES} ตาราง`, { tone: 'info' });
      edit(() => result.cells);
      setFocusKey(titleKey(sheet, result.table.key));
      toast('เพิ่มตารางแล้ว', { action: { label: 'เลิกทำ', run: undo } });
    },
    rename(sheet: number, table: Table, title: string) {
      edit((current) => renameTable(current, sheetOf(sheet), table, title));
    },
    async remove(sheet: number, table: Table) {
      if (tableHasData(sheet, table, cells)) {
        const ok = await confirm({
          title: `ลบตาราง ${table.title}`,
          message: 'ช่องที่ติ๊กและลายเซ็นในตารางนี้จะหายไป',
          confirm: 'ลบ',
          danger: true,
          icon: Trash2,
        });
        if (!ok) return;
      }
      setFocusKey(null);
      setAdded((current) => {
        const { [`${sheet}.${table.key}`]: _gone, ...rest } = current;
        return rest;
      });
      edit((current) => removeTable(current, sheetOf(sheet), table));
      toast('ลบตารางแล้ว', { action: { label: 'เลิกทำ', run: undo } });
    },
    restore(sheet: number, tables: Table[]) {
      edit((current) => restoreTables(current, sheetOf(sheet), tables));
    },
  };

  // ตารางจำแถวไว้ จึงต้องส่งฟังก์ชันที่ไม่เปลี่ยนตัว แต่เรียกค่าล่าสุดเสมอ
  const actions = useRef(rowActions);
  actions.current = rowActions;
  const stable = useMemo(
    () => ({
      add: (sheet: number, block: number) => actions.current.add(sheet, block),
      remove: (sheet: number, block: number, row: Row) => actions.current.remove(sheet, block, row),
      restore: (sheet: number, rows: Row[]) => actions.current.restore(sheet, rows),
      rename: (sheet: number, row: Row, text: string) => actions.current.rename(sheet, row, text),
    }),
    [],
  );

  /* ---------- ติ๊กและล้างทั้งตาราง ---------- */

  const tickAll = (sheet: number, blockIndexes: number[], upTo: number | null) => {
    if (!saved) return;
    const last = Math.min(upTo ?? 31, daysInMonth(saved));
    const targets = blockIndexes.flatMap((blockIndex) => {
      const { columns } = blockAt(sheet, blockIndex);
      return liveRows(cells, sheet, blockIndex)
        .filter((row) => checkable(cells, sheet, row))
        .flatMap((row) => row.cells.filter((_, i) => columns[i].day <= last))
        .map((ref) => `${sheet}!${ref}`)
        .filter((key) => !cells[key]);
    });
    if (!targets.length) return toast('ติ๊กครบแล้ว', { tone: 'info' });
    edit((current) => targets.reduce((next, key) => setCell(next, key, 'check'), current));
    toast(`ติ๊ก ${targets.length} ช่อง รอบันทึก`, { action: { label: 'เลิกทำ', run: undo } });
  };

  const clearAll = (sheet: number, blockIndexes: number[]) => {
    const targets = blockIndexes.flatMap((blockIndex) =>
      liveRows(cells, sheet, blockIndex)
        .flatMap((row) => row.cells.map((ref) => `${sheet}!${ref}`))
        .filter((key) => cells[key]),
    );
    if (!targets.length) return toast('ตารางว่างอยู่แล้ว', { tone: 'info' });
    edit((current) => targets.reduce((next, key) => setCell(next, key, null), current));
    toast(`ล้าง ${targets.length} ช่อง รอบันทึก`, { action: { label: 'เลิกทำ', run: undo } });
  };

  const fillColumns = (sheet: number, blockIndex: number, columns: number[]) => {
    if (appearance.active) return toast('กดช่องหรือชื่อรายการเพื่อลงสี', {tone:'info'});
    if (tool === 'text') return toast('เปลี่ยนเครื่องมือก่อนกดหัวตาราง', { tone: 'info' });
    const value = toolValue();
    if (tool !== 'erase' && !value) return hintFor('signer');
    edit((current) => {
      const keys = liveRows(current, sheet, blockIndex)
        .filter((row) => {
          if (tool === 'erase') return true;
          return checkable(current, sheet, row);
        })
        .flatMap((row) => columns.map((i) => `${sheet}!${row.cells[i]}`));
      if (tool === 'erase') return keys.reduce((next, key) => setCell(next, key, null), current);
      const all = keys.every((key) => current[key] === value);
      return keys.reduce((next, key) => {
        if (all) return setCell(next, key, null);
        return next[key] ? next : setCell(next, key, value);
      }, current);
    });
  };

  const signAll = () => {
    if (!signerValue) return toast('กดช่องผู้ตรวจหรือเปลี่ยนรูปแบบเพื่อตั้งค่าก่อน', { tone: 'info' });
    const targets: string[] = [];
    for (const sheet of form.sheets) {
      tablesOf(cells, sheet.index).forEach((_, blockIndex) => {
        const rows = liveRows(cells, sheet.index, blockIndex);
        const signer = rows.find((row) => row.kind === 'signer')!;
        signer.cells.forEach((ref, i) => {
          const key = `${sheet.index}!${ref}`;
          const checked = rows.some((row) => row !== signer && cells[`${sheet.index}!${row.cells[i]}`]);
          if (checked && !cells[key]) targets.push(key);
        });
      });
    }
    if (!targets.length) return toast('ไม่มีช่องที่ต้องเซ็นเพิ่ม', { tone: 'info' });
    edit((current) => targets.reduce((next, key) => setCell(next, key, signerValue), current));
    toast(`เซ็น ${targets.length} ช่อง รอบันทึก`, {
      action: { label: 'เลิกทำ', run: undo },
    });
  };

  /* ---------- บันทึก / กู้คืน / ลบ ---------- */

  const save = useCallback(async (): Promise<boolean> => {
    if (!saved || conflict) return false;
    if (!changes) return true;
    setSaving(true);
    const sent = cells;
    try {
      const record = await api.saveCells(recordId, sent, saved.version);
      setSaved(record);
      toast(record.created ? `บันทึกแล้ว เวอร์ชัน ${record.version}` : 'บันทึกแล้ว');
      // เซิร์ฟเวอร์อาจตัดช่องว่างท้ายข้อความ ให้หน้าจอตรงกัน (ถ้าระหว่างนั้นไม่ได้แก้เพิ่ม)
      edit((current) => (current === sent ? record.cells : current), { merge: true });
      onChanged();
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setDraft(recordId, { formId: form.id, baseVersion: saved.version, cells: sent });
        const latest = await api.record(recordId).catch(() => null);
        if (latest && !latest.deletedAt) {
          setSaved(latest);
          setConflict(true);
        }
      }
      fail(error);
      return false;
    } finally {
      setSaving(false);
    }
  }, [saved, conflict, changes, cells, recordId, form.id, toast, fail, edit, onChanged]);

  const overwrite = async () => {
    try {
      const latest = await api.record(recordId);
      const record = await api.saveCells(recordId, cells, latest.version);
      setSaved(record);
      setConflict(false);
      toast(`บันทึกทับแล้ว เวอร์ชัน ${record.version}`);
      onChanged();
    } catch (error) {
      fail(error);
    }
  };

  const restore = async (version: number) => {
    if (changes) {
      const ok = await confirm({
        title: `กู้คืนเวอร์ชัน ${version}?`,
        message: 'การแก้ไขที่ยังไม่บันทึกจะหายไป',
        confirm: 'กู้คืน',
        danger: true,
        icon: RotateCcw,
      });
      if (!ok) return;
    }
    try {
      const record = await api.restoreVersion(recordId, version);
      adopt(record);
      setPanel(null);
      onViewVersion(null);
      onChanged();
      toast(`กู้คืนเวอร์ชัน ${version} เป็นเวอร์ชัน ${record.version} แล้ว`);
    } catch (error) {
      fail(error);
    }
  };

  const remove = async () => {
    try {
      await api.trashRecord(recordId);
      onChanged();
      toast('ย้ายใบตรวจลงถังขยะแล้ว', {
        action: {
          label: 'เลิกทำ',
          run: () => void api.untrashRecord(recordId).then(() => onChanged(), fail),
        },
      });
    } catch (error) {
      fail(error);
    }
  };

  /* ---------- Export ---------- */

  const openExport = async (version?: number) => {
    if (!saved) return;
    const list = await api.records({ month: saved.month, year: saved.year }).catch(() => []);
    setPanel(null);
    setExporting({ version, monthCount: list.length });
  };

  const savedFirst = async (url: string) => ((viewing || !changes || (await save())) ? url : null);
  const notice = changes && !viewing ? 'บันทึกการแก้ไขก่อนดาวน์โหลด' : undefined;
  const scopes: ExportScope[] = !saved
    ? []
    : exporting?.version
      ? [
          {
            id: 'version',
            label: `เวอร์ชัน ${exporting.version}`,
            icon: History,
            url: (mode) => exportUrl.record(recordId, mode, exporting.version),
          },
        ]
      : [
          {
            id: 'current',
            label: 'ใบนี้',
            icon: File,
            detail: '1 ไฟล์',
            notice,
            url: (mode) => savedFirst(exportUrl.record(recordId, mode)),
          },
          {
            id: 'month',
            label: 'ทั้งเดือน',
            icon: CalendarDays,
            detail: `${exporting?.monthCount ?? 0} ไฟล์`,
            notice,
            url: (mode) => savedFirst(exportUrl.many({ month: saved.month, year: saved.year }, mode)),
          },
          {
            id: 'all',
            label: 'ทั้งหมด',
            icon: Layers,
            detail: 'ทุกเดือน',
            notice,
            url: (mode) => savedFirst(exportUrl.many({}, mode)),
          },
        ];

  /* ---------- คีย์ลัด ---------- */

  const keys = useRef({ save, undo, redo });
  keys.current = { save, undo, redo };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // ใช้ event.code เพื่อให้ทำงานได้แม้แป้นพิมพ์เป็นภาษาไทย
      const command = event.metaKey || event.ctrlKey;
      if (command && event.code === 'KeyS') {
        event.preventDefault();
        void keys.current.save();
        return;
      }
      const typing = (event.target as HTMLElement).closest('input, textarea, select');
      if (viewing || typing || document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"]')) return;
      if (command && (event.code === 'KeyZ' || event.code === 'KeyY')) {
        event.preventDefault();
        if (event.code === 'KeyY' || event.shiftKey) keys.current.redo();
        else keys.current.undo();
        return;
      }
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(event.code);
      if (!command && !event.altKey && digit) setTool(TOOLS[Number(digit[1]) - 1].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewing]);

  useEffect(() => {
    if (!highlightKey) return;
    const sheet = Number(highlightKey.split('!')[0]);
    if (form.sheets.some((item) => item.index === sheet)) setSheetIndex(sheet);
    setBlockQuery('');
  }, [highlightKey, form]);

  useEffect(() => {
    if (!highlightKey || !saved || (viewing && !old) || Number(highlightKey.split('!')[0]) !== sheetIndex) return;
    const frame = requestAnimationFrame(() => {
      workspace.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(highlightKey)}"]`)?.scrollIntoView({ block: 'center', inline: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [highlightKey, saved?.id, old?.version, viewing, sheetIndex]);

  /* ---------- หน้าจอ ---------- */

  if (loadError) return <EmptyState icon={TriangleAlert} title={loadError} />;
  if (!saved || (viewing && !old)) return <Spinner label="กำลังโหลดใบตรวจ" />;

  const sheet = form.sheets.find((s) => s.index === sheetIndex) ?? form.sheets[0];
  const query = blockQuery.trim().toLowerCase();
  const shown: Cells = viewing ? old!.cells : cells;
  const { live, removed } = sheetTables(sheet, shown);
  const blocks = live
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => block.title.toLowerCase().includes(query));
  const hasData = (index: number) => Object.keys(shown).some((k) => k.startsWith(`${index}!`));

  return (
    <div ref={workspace} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge icon={History} tip="เวอร์ชัน">
            <span className="sr-only">เวอร์ชัน </span>
            {saved.version}
          </Badge>
          <Badge icon={Clock} tip="บันทึกล่าสุด">
            {formatDateTime(saved.savedAt)}
          </Badge>
          <StatBadges stats={saved.stats} />
          {changes > 0 && (
            <Badge tone="accent" icon={Pencil} tip="ยังไม่บันทึก">
              <span className="sr-only">ยังไม่บันทึก </span>
              {changes}
            </Badge>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
          <TextSize />
          <div className="flex gap-1 rounded-full border border-line p-1">
            <IconButton label="ประวัติ" onClick={() => setPanel('history')}>
              <History className="size-5" aria-hidden />
            </IconButton>
            <IconButton label="Export" onClick={() => void openExport(viewVersion ?? undefined)}>
              <Download className="size-5" aria-hidden />
            </IconButton>
            <IconButton label="แก้ไขข้อมูล" onClick={() => setPanel('edit')}>
              <Pencil className="size-5" aria-hidden />
            </IconButton>
            <IconButton label="ลบ" tipSide="end" className="!text-bad hover:!bg-bad/10" onClick={() => void remove()}>
              <Trash2 className="size-5" aria-hidden />
            </IconButton>
          </div>
        </div>
      </div>

      {saved.note && (
        <p className="flex max-w-2xl items-start gap-3 rounded-3xl bg-fill px-5 py-4 text-sm whitespace-pre-wrap">
          <StickyNote className="mt-0.5 size-4.5 shrink-0 text-muted" aria-label="หมายเหตุ" />
          {saved.note}
        </p>
      )}

      {highlightKey && (
        <div className="sticky top-20 z-20 space-y-3 rounded-3xl border-2 border-amber-400 bg-amber-50 p-5 text-ink shadow-card">
          <p className="font-bold">{auditHighlight ? 'ช่องที่เปลี่ยนแปลงในประวัติถูกไฮไลต์สีเหลืองในตาราง' : 'ช่องที่ใช้ลายเซ็นนี้ถูกไฮไลต์สีเหลืองในตาราง'}</p>
          <p className="text-sm">{auditHighlight ? 'กำลังดูใบตรวจตามเวอร์ชันในประวัติการใช้งาน เปรียบเทียบค่าก่อนและหลังได้ในหน้าประวัติการใช้งาน' : viewing ? 'กำลังดูประวัติเดิมซึ่งแก้ทีละช่องไม่ได้ ใช้ปุ่มจัดการเพื่อเอาลายเซ็นนี้ออกจากใบตรวจและประวัติ' : 'กดช่องสีเหลืองแล้วเลือกล้างช่อง หรือกดปุ่มล้างช่องด้านล่าง จากนั้นบันทึก ประวัติเดิมอาจยังใช้ลายเซ็นนี้อยู่'}</p>
          <div className="flex flex-wrap gap-3">
            {auditHighlight && <Link href="/audit" className="press rounded-full bg-ink px-5 py-3 text-sm font-semibold text-on-ink">กลับประวัติการใช้งาน</Link>}
            {!viewing && cells[highlightKey]?.startsWith('sig:') && <Button onClick={() => edit((current) => setCell(current, highlightKey, null))}>ล้างช่องที่ไฮไลต์</Button>}
            {highlightedSignatureId && <Link href={`/signatures?cleanup=${highlightedSignatureId}`} className="press rounded-full bg-ink px-5 py-3 text-sm font-semibold text-on-ink">จัดการลายเซ็นนี้และประวัติ</Link>}
          </div>
        </div>
      )}

      {viewing && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-accent-soft px-5 py-4">
          <p className="flex items-center gap-3 text-sm font-semibold">
            <Lock className="size-5 shrink-0 text-accent" aria-label="อ่านอย่างเดียว" />
            เวอร์ชัน {old!.version}
            <span className="font-medium text-muted">{formatDateTime(old!.createdAt)}</span>
          </p>
          <div className="flex gap-2">
            {old!.version !== saved.version && (
              <Button className="!bg-surface" onClick={() => void restore(old!.version)}>
                <RotateCcw className="size-4" aria-hidden /> กู้คืน
              </Button>
            )}
            <Button variant="primary" onClick={() => onViewVersion(null)}>
              ล่าสุด
            </Button>
          </div>
        </div>
      )}

      {conflict && !viewing && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-warn/10 px-5 py-4">
          <p className="flex items-center gap-3 text-sm font-semibold">
            <TriangleAlert className="size-5 shrink-0 text-warn" aria-hidden />
            มีเวอร์ชันใหม่กว่า งานบนจอยังไม่บันทึก
          </p>
          <div className="flex gap-2">
            <Button className="!bg-surface" onClick={() => adopt(saved)}>
              ใช้ล่าสุด
            </Button>
            <Button variant="primary" onClick={() => void overwrite()}>
              บันทึกทับ
            </Button>
          </div>
        </div>
      )}

      {!viewing && (
        <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-accent-soft px-5 py-4">
          <PenLine className="size-5 shrink-0 text-accent" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">ผู้ตรวจสอบ · {user?.name}</p>
            <p className="text-sm text-muted">{signerValue ? `${signChoice === 'name' ? 'ใช้ชื่อบัญชี' : 'ใช้ลายเซ็นของฉัน'} · กดช่องผู้ตรวจเพื่อลงชื่อได้ทันที` : 'กดช่องแถวผู้ตรวจ แล้วเลือกใช้ชื่อหรือลายเซ็นของฉันครั้งแรก'}</p>
          </div>
          <Button onClick={(event) => setSignTarget({ anchor: event.currentTarget })}>
            {signerValue ? 'เปลี่ยนรูปแบบ' : 'ตั้งค่าการลงชื่อ'}
          </Button>
          {signerValue && <Button onClick={signAll}>ลงชื่อทุกวันที่ตรวจแล้ว</Button>}
        </div>
      )}

      {(form.sheets.length > 1 || live.length > 1) && (
        <div className="flex flex-wrap items-center gap-4">
          {form.sheets.length > 1 && (
            <Segmented
              label="ชีต"
              value={sheet.index}
              onChange={(value) => {
                setSheetIndex(value);
                setBlockQuery('');
              }}
              options={form.sheets.map((s) => ({
                value: s.index,
                label: (
                  <>
                    {s.name}
                    {hasData(s.index) && (
                      <Check className="size-3.5 text-ok" strokeWidth={3} aria-label="มีข้อมูล" />
                    )}
                  </>
                ),
              }))}
            />
          )}
          {live.length > 2 && (
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-4 left-4 size-4 text-muted" aria-hidden />
              <input
                type="search"
                aria-label="ค้นหาตารางในชีตนี้"
                className={`${inputClass} !rounded-full !pl-11`}
                placeholder="ค้นหาตาราง"
                value={blockQuery}
                onChange={(e) => setBlockQuery(e.target.value)}
              />
            </div>
          )}
          {!viewing && live.length > 1 && (
            <div className="ml-auto">
              <BulkActions
                every
                period={saved}
                onTick={(upTo) => tickAll(sheet.index, live.map((_, i) => i), upTo)}
                onClear={() => clearAll(sheet.index, live.map((_, i) => i))}
              />
            </div>
          )}
        </div>
      )}

      {!viewing && <div className="space-y-3">{appearance.toolbar}<Button aria-pressed={editingRows} onClick={()=>setEditingRows(value=>!value)}>{editingRows?'เสร็จสิ้นการแก้รายการ':'แก้รายการในใบนี้'}</Button></div>}
      <div {...(viewing ? {} : { ...painting, onPointerDownCapture: appearance.onCapture })} className="space-y-8">
        {blocks.map(({ block, index }) => {
          const widthKey = `${form.id}.${sheet.index}.${block.key}`;
          return (
            <section key={widthKey} className="inspection-card rounded-[32px] border border-line p-3 sm:p-6">
              <div className="mb-4 flex min-h-11 flex-wrap items-center gap-3 px-2">
                <TableTitle
                  title={block.title}
                  readOnly={viewing}
                  focus={focusKey === titleKey(sheet.index, block.key)}
                  onRename={(title) => tableActions.rename(sheet.index, block, title)}
                />
                {!viewing && (
                  <BulkActions
                    period={saved}
                    onTick={(upTo) => tickAll(sheet.index, [index], upTo)}
                    onClear={() => clearAll(sheet.index, [index])}
                  />
                )}
                {widths[widthKey] && (
                  <IconButton
                    label="คืนความกว้างเดิม"
                    tipSide="end"
                    className="bg-fill text-accent hover:!bg-accent-soft"
                    onClick={() => {
                      const { [widthKey]: _removed, ...rest } = columnWidths.get();
                      columnWidths.set(rest);
                    }}
                  >
                    <FoldHorizontal className="size-5" aria-hidden />
                  </IconButton>
                )}
                {!viewing && live.length > 1 && (
                  <IconButton
                    label="ลบตาราง"
                    tipSide="end"
                    className="!text-bad hover:!bg-bad/10"
                    onClick={() => void tableActions.remove(sheet.index, block)}
                  >
                    <Trash2 className="size-5" aria-hidden />
                  </IconButton>
                )}
              </div>
              <CheckGrid
                sheetIndex={sheet.index}
                blockIndex={index}
                block={block}
                rows={allRows(shown, sheet.index, index)}
                cells={shown}
                period={saved}
                readOnly={viewing}
                labelsReadOnly={!editingRows}
                signerNames={signerNames}
                highlightKey={highlightKey}
                widthKey={widthKey}
                focusKey={focusKey}
                onFill={fillColumns}
                onLabel={stable.rename}
                onEditStart={checkpoint}
                onAddRow={stable.add}
                onDeleteRow={stable.remove}
                onRestoreRows={stable.restore}
              />
            </section>
          );
        })}
        {!blocks.length && <EmptyState icon={SearchX} title="ไม่พบตาราง" />}
      </div>

      {!viewing && (
        <ToolDock
          tool={tool}
          onTool={setTool}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={undo}
          onRedo={redo}
          changes={changes}
          saving={saving}
          blocked={conflict}
          onSave={() => void save()}
        />
      )}

      {!viewing && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="press flex min-h-14 min-w-56 flex-1 items-center justify-center gap-3 rounded-[28px] border border-dashed border-ink/30 text-[15px] font-semibold hover:bg-fill disabled:cursor-not-allowed disabled:opacity-50"
            disabled={live.filter((t) => t.clone).length >= MAX_CLONES}
            onClick={() => tableActions.add(sheet.index)}
          >
            <span className="grid size-8 place-items-center rounded-full bg-ink text-on-ink">
              <Plus className="size-4.5" strokeWidth={2.6} aria-hidden />
            </span>
            เพิ่มตาราง
          </button>
          {removed.length > 0 && (
            <DeletedTables tables={removed} onRestore={(list) => tableActions.restore(sheet.index, list)} />
          )}
        </div>
      )}


      {signTarget && !viewing && (
        <Popover anchor={signTarget.anchor} label="ลงชื่อผู้ตรวจสอบ" width={340} onClose={() => setSignTarget(null)}>
          <div className="space-y-3 overflow-y-auto p-4">
            <div>
              <p className="font-bold">ลงชื่อผู้ตรวจสอบ</p>
              <p className="text-sm text-muted">จำตัวเลือกนี้สำหรับช่องถัดไป เปลี่ยนได้ทุกเมื่อ</p>
            </div>
            <Button className="w-full justify-start" onClick={() => chooseSigner('name')}>
              ใช้ชื่อบัญชี · {user?.name}
            </Button>
            {active.map((signature) => (
              <Button key={signature.id} className="w-full justify-start" onClick={() => chooseSigner(signature.id)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={signatureImage(signature.id)} alt="" className="ink h-9 w-20" />
                ใช้ลายเซ็นของฉัน
              </Button>
            ))}
            {!active.length && <Button className="w-full" onClick={() => router.push('/signatures')}>เพิ่มลายเซ็นของฉัน</Button>}
            {signTarget.key && cells[signTarget.key] && (
              <Button className="w-full text-bad" onClick={() => {
                edit((current) => setCell(current, signTarget.key!, null));
                setSignTarget(null);
              }}>ล้างช่องนี้</Button>
            )}
          </div>
        </Popover>
      )}

      {textTarget && (
        <TextPopover
          target={textTarget}
          onClose={() => setTextTarget(null)}
          onApply={(value) => {
            edit((c) => setCell(c, textTarget.key, value));
            setTextTarget(null);
          }}
        />
      )}

      <VersionsSheet
        open={panel === 'history'}
        onClose={() => setPanel(null)}
        record={saved}
        onView={(version) => {
          setPanel(null);
          onViewVersion(version === saved.version ? null : version);
        }}
        onRestore={(version) => void restore(version)}
        onExport={(version) => void openExport(version)}
      />
      <RecordDialog
        open={panel === 'edit'}
        onClose={() => setPanel(null)}
        record={saved}
        defaults={saved}
        onDone={(record) => {
          setSaved((current) => current && { ...current, ...record });
          onChanged({ month: record.month, year: record.year, id: record.id });
        }}
      />
      <ExportDialog open={!!exporting} onClose={() => setExporting(null)} scopes={scopes} />
    </div>
  );
}
