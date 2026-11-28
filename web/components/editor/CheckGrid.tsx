'use client';

import { Check, ChevronLeft, ChevronRight, PenLine, Plus, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { signatureImage } from '@/lib/api';
import { TABLE_SIZES, columnWidths, tableSize, type Widths } from '@/lib/prefs';
import { daysInMonth, isWeekend, today, weekdayShort, type Period } from '@/lib/thai';
import { MAX_EXTRA_ROWS, MAX_ROW_LABEL, isDeleted, rowLabel } from '@/lib/rows';
import type { Block, Cells, Column, Row } from '@/lib/types';
import { DeletedRows } from './DeletedRows';

type DayState = { today: boolean; weekend: boolean; outside: boolean };

const fill = (value?: string) => value === 'gray' ? '#e5e7eb' : value === 'white' ? '#ffffff' : undefined;
const MIN_LABEL = 120;
const MIN_COLUMN = 26;
const MAX_WIDTH = 640;

type Props = {
  sheetIndex: number;
  blockIndex: number;
  block: Block;
  /** แถวของแบบฟอร์ม รวมแถวที่ผู้ใช้เพิ่มเองและแถวที่ถูกลบ */
  rows: Row[];
  cells: Cells;
  period: Period;
  readOnly: boolean;
  labelsReadOnly?: boolean;
  signerNames: Map<number, string>;
  highlightKey?: string | null;
  /** ชื่อสำหรับจำความกว้างคอลัมน์ของตารางนี้ */
  widthKey: string;
  /** ช่องชื่อรายการที่เพิ่งเพิ่ม ให้ย้ายโฟกัสไป */
  focusKey: string | null;
  /** กดหัวตาราง: ใช้เครื่องมือกับทั้งคอลัมน์ */
  onFill: (sheetIndex: number, blockIndex: number, columns: number[]) => void;
  onLabel: (sheetIndex: number, row: Row, text: string) => void;
  /** เริ่มแก้ชื่อรายการ จดสภาพก่อนแก้ไว้สำหรับเลิกทำ */
  onEditStart: () => void;
  onAddRow: (sheetIndex: number, blockIndex: number) => void;
  onDeleteRow: (sheetIndex: number, blockIndex: number, row: Row) => void;
  onRestoreRows: (sheetIndex: number, rows: Row[]) => void;
};

const dayTint = (state: DayState) => (state.today ? 'bg-accent-soft' : state.weekend ? 'bg-fill' : '');

function describe(value: string, signerNames: Map<number, string>) {
  if (!value) return 'ว่าง';
  if (value === 'check') return 'ปกติ';
  if (value === 'cross') return 'ผิดปกติ';
  if (value.startsWith('t:')) return value.slice(2);
  return `ลายเซ็น ${signerNames.get(Number(value.slice(4))) ?? ''}`;
}

function Mark({ value, signer }: { value: string; signer: boolean }) {
  if (value === 'check') {
    return <Check className="cell-mark size-(--mark) text-ok" strokeWidth={3} aria-hidden />;
  }
  if (value === 'cross') {
    return <X className="cell-mark size-(--mark) text-bad" strokeWidth={3} aria-hidden />;
  }
  if (value.startsWith('sig:')) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={signatureImage(Number(value.slice(4)))}
        alt=""
        draggable={false}
        className="cell-mark ink pointer-events-none h-[calc(var(--row)-8px)] w-full px-px"
      />
    );
  }
  if (value) {
    return (
      <span className={`cell-mark max-w-full px-0.5 font-bold ${signer ? 'py-2 text-[10px] leading-snug break-all whitespace-normal' : 'truncate text-[length:calc(var(--text)-2px)]'}`}>
        {value.slice(2)}
      </span>
    );
  }
  return null;
}

const GridRow = memo(
  function GridRow({
    sheetIndex,
    blockIndex,
    row,
    columns,
    values,
    label,
    days,
    dayEnds,
    readOnly,
    labelsReadOnly,
    autoFocus,
    signerNames,
    highlightKey,
    rowFill, labelFill, cellFills,
    onLabel,
    onEditStart,
    onEnter,
    onDeleteRow,
  }: {
    sheetIndex: number;
    blockIndex: number;
    row: Row;
    columns: Column[];
    values: string[];
    label: string;
    days: DayState[];
    dayEnds: boolean[];
    readOnly: boolean;
    labelsReadOnly?: boolean;
    autoFocus: boolean;
    signerNames: Map<number, string>;
  highlightKey?: string | null;
    rowFill?: string; labelFill?: string; cellFills: (string | undefined)[];
    onLabel: Props['onLabel'];
    onEditStart: Props['onEditStart'];
    onEnter: (input: HTMLTextAreaElement) => void;
    onDeleteRow: Props['onDeleteRow'];
  }) {
    const signer = row.kind === 'signer';
    const name = label.trim() || 'แถวว่าง';
    const indent = row.kind === 'continuation';
    const input = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
      if (!autoFocus) return;
      input.current?.focus({ preventScroll: true });
      input.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [autoFocus]);

    return (
      <tr className={`row-${row.kind}`} data-row-key={`${sheetIndex}!${row.cells[0]}`}>
        <th scope="row" data-label-target={`${sheetIndex}!${row.cells[0]}`} className="pin text-left align-middle" style={{backgroundColor: labelFill ?? rowFill}}>
          {signer || readOnly || labelsReadOnly ? (
            <span className={`flex items-center gap-2 px-4 py-2 ${indent ? 'pl-8 text-muted' : ''}`}>
              {signer && <PenLine className="size-4 shrink-0 text-accent" aria-hidden />}
              <span className="min-w-0 break-words">{label}</span>
            </span>
          ) : (
            <span className="flex items-center">
              <span className={`row-edit ${indent ? 'is-indented' : ''}`} data-value={label}>
                <textarea
                  ref={input}
                  rows={1}
                  data-row-label
                  aria-label="ชื่อรายการ"
                  placeholder="พิมพ์รายการ"
                  maxLength={row.labelCell ? 60 : MAX_ROW_LABEL}
                  value={label}
                  onFocus={onEditStart}
                  onChange={(e) => onLabel(sheetIndex, row, e.target.value.replace(/\n/g, ' '))}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    onEnter(e.currentTarget);
                  }}
                />
              </span>
              <button
                type="button"
                aria-label={`ลบรายการ ${name}`}
                title="ลบรายการ"
                className="press mr-1.5 grid size-8 shrink-0 place-items-center rounded-full text-muted/70 hover:bg-bad/10 hover:text-bad"
                onClick={() => onDeleteRow(sheetIndex, blockIndex, row)}
              >
                <X className="size-4" strokeWidth={2.4} aria-hidden />
              </button>
            </span>
          )}
        </th>
        {row.cells.map((ref, i) => {
          const value = values[i];
          const { day, shift } = columns[i];
          const state = days[i];
          const locked = readOnly || (state.outside && !value);
          return (
            <td
              key={ref}
              style={{backgroundColor: cellFills[i] ?? rowFill}}
              className={`${state.outside ? 'outside-month' : dayTint(state)} ${dayEnds[i] ? 'day-end' : ''}`}
            >
              <button
                type="button"
                className="cell"
                style={{backgroundColor: cellFills[i] ?? rowFill}}
                data-key={`${sheetIndex}!${ref}`}
                data-highlighted={highlightKey === `${sheetIndex}!${ref}` || undefined}
                data-type={signer ? 'signer' : 'mark'}
                data-title={name.trim()}
                data-day={shift ? `วันที่ ${day} เวร${shift}` : `วันที่ ${day}`}
                disabled={locked}
                aria-label={`${name} วันที่ ${day}${shift ? ` เวร${shift}` : ''}: ${describe(value, signerNames)}`}
                title={signer && !value ? 'กดเพื่อลงชื่อผู้ตรวจสอบ' : value.startsWith('sig:') ? signerNames.get(Number(value.slice(4))) : value.startsWith('t:') ? value.slice(2) : undefined}
              >
                <Mark value={value} signer={signer} />
              </button>
            </td>
          );
        })}
      </tr>
    );
  },
  (a, b) =>
    a.row.cells[0] === b.row.cells[0] &&
    a.row.kind === b.row.kind &&
    a.row.extra === b.row.extra &&
    a.label === b.label &&
    a.readOnly === b.readOnly &&
    a.labelsReadOnly === b.labelsReadOnly &&
    a.autoFocus === b.autoFocus &&
    a.signerNames === b.signerNames &&
    a.highlightKey === b.highlightKey &&
    a.rowFill === b.rowFill && a.labelFill === b.labelFill && a.cellFills.every((color, index) => color === b.cellFills[index]) &&
    a.onLabel === b.onLabel &&
    a.onEditStart === b.onEditStart &&
    a.onEnter === b.onEnter &&
    a.onDeleteRow === b.onDeleteRow &&
    a.days === b.days &&
    a.values.every((value, i) => value === b.values[i]),
);

export function useDayStates(columns: Column[], period: Period) {
  const cache = useRef<{ key: string; columns: Column[]; days: DayState[] }>(null);
  const now = today();
  const key = `${period.year}-${period.month}-${now.day}`;
  if (cache.current?.key !== key || cache.current.columns !== columns) {
    const length = daysInMonth(period);
    const current = now.month === period.month && now.year === period.year;
    cache.current = {
      key,
      columns,
      days: columns.map(({ day }) => ({
        today: current && day === now.day,
        outside: day > length,
        weekend: day <= length && isWeekend(period, day),
      })),
    };
  }
  return cache.current.days;
}

/**
 * การยืดคอลัมน์ ปกติทุกคอลัมน์กว้างเท่ากัน (ให้ CSS จัด)
 * เมื่อเริ่มลากครั้งแรกจะจำความกว้างจริงของทุกคอลัมน์ไว้ แล้วเปลี่ยนเฉพาะคอลัมน์ที่ลาก
 */
function useResize(key: string, count: number, table: { current: HTMLTableElement | null }) {
  const all = columnWidths.use();
  const [draft, setDraft] = useState<Widths | null>(null);
  const saved = all[key]?.now?.length === count + 1 ? all[key] : null;
  const widths = draft ?? saved;

  const measure = (): Widths => {
    const node = table.current!;
    const label = node.querySelector<HTMLElement>('thead .pin')!;
    const first = [...node.querySelectorAll<HTMLElement>('tbody tr:first-child > td')];
    const base = [label, ...first].map((el) => Math.round(el.getBoundingClientRect().width));
    return { base, now: base };
  };

  const resized = (from: Widths, indexes: number[], delta: number): Widths => {
    const now = [...from.now];
    for (const i of indexes) {
      const min = i === 0 ? MIN_LABEL : MIN_COLUMN;
      now[i] = Math.round(Math.min(MAX_WIDTH, Math.max(min, from.now[i] + delta / indexes.length)));
    }
    return { base: from.base, now };
  };

  const store = (next: Widths) => {
    const rest = { ...columnWidths.get() };
    if (next.now.every((w, i) => w === next.base[i])) delete rest[key];
    else rest[key] = next;
    columnWidths.set(rest);
  };

  const stop = useRef<() => void>(null);
  useEffect(() => () => stop.current?.(), []);

  const handleProps = (indexes: number[], label: string) => ({
    role: 'separator' as const,
    'aria-orientation': 'vertical' as const,
    'aria-label': `ปรับความกว้าง ${label}`,
    'aria-valuenow': widths?.now[indexes[0]] ?? 0,
    title: 'ลากเพื่อยืด ดับเบิลคลิกเพื่อคืนค่า',
    className: 'col-resize',
    onPointerDown(event: PointerEvent) {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const start = widths ?? measure();
      const x = event.clientX;
      const handle = event.currentTarget as HTMLElement;
      handle.dataset.active = 'true';
      let latest: Widths | null = null;
      const move = (e: globalThis.PointerEvent) => {
        if (!latest && Math.abs(e.clientX - x) < 2) return;
        latest = resized(start, indexes, e.clientX - x);
        setDraft(latest);
      };
      const end = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        delete handle.dataset.active;
        stop.current = null;
        if (latest) store(latest);
        setDraft(null);
      };
      stop.current = end;
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    },
    onDoubleClick() {
      if (!saved) return;
      const now = saved.now.map((w, i) => (indexes.includes(i) ? saved.base[i] : w));
      store({ base: saved.base, now });
    },
    onKeyDown(event: KeyboardEvent) {
      const step = event.key === 'ArrowRight' ? 8 : event.key === 'ArrowLeft' ? -8 : 0;
      if (!step) return;
      event.preventDefault();
      store(resized(widths ?? measure(), indexes, step * indexes.length));
    },
  });

  return { widths, handleProps };
}

export function CheckGrid({
  sheetIndex,
  blockIndex,
  block,
  rows,
  cells,
  period,
  readOnly,
  labelsReadOnly,
  signerNames,
  highlightKey,
  widthKey,
  focusKey,
  onFill,
  onLabel,
  onEditStart,
  onAddRow,
  onDeleteRow,
  onRestoreRows,
}: Props) {
  const { columns } = block;
  const days = useDayStates(columns, period);
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const shifts = columns.some((c) => c.shift);
  const level = tableSize.use();
  const size = TABLE_SIZES[level];
  const [zoom,setZoom] = useState(1);
  const { widths, handleProps } = useResize(widthKey, columns.length, table);
  const total = widths?.now.reduce((sum, w) => sum + w, 0);

  // จัดกลุ่มคอลัมน์ตามวัน (ฟอร์มที่มีเวร หนึ่งวันมีหลายคอลัมน์)
  const groups: { day: number; columns: number[] }[] = [];
  columns.forEach(({ day }, i) => {
    const last = groups.at(-1);
    if (last?.day === day) last.columns.push(i);
    else groups.push({ day, columns: [i] });
  });
  const dayEnds = columns.map(({ day }, i) => shifts && i < columns.length - 1 && columns[i + 1].day !== day);

  const availableDays = groups.filter(group => group.day <= daysInMonth(period));
  const [selectedDay,setSelectedDay] = useState(groups[0]?.day ?? 1);
  const jump = (day: number) => {
    const box=scroller.current;
    const target=box?.querySelector<HTMLElement>(`[data-day-number="${day}"]`);
    const label=box?.querySelector<HTMLElement>('thead .pin');
    if(!box||!target||!label)return;
    setSelectedDay(day);
    box.scrollTo({left:Math.max(0,target.offsetLeft-label.offsetWidth),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  };
  useEffect(()=>{const current=groups.find(group=>days[group.columns[0]].today)?.day;setSelectedDay(current??groups[0]?.day??1);},[period.month,period.year,columns]);

  // เลื่อนให้เห็นคอลัมน์ของวันนี้
  useEffect(() => {
    const box = scroller.current;
    const column = box?.querySelector<HTMLElement>('[data-today]');
    const label = box?.querySelector<HTMLElement>('thead .pin');
    if (!box || !column || !label) return;
    const hidden = column.offsetLeft + column.offsetWidth * 3 - box.clientWidth;
    box.scrollLeft = hidden > 0 ? Math.min(hidden + 60, column.offsetLeft - label.offsetWidth) : 0;
  }, [period.month, period.year, level]);

  // Enter ในช่องชื่อรายการ: ไปช่องถัดไป ถ้าเป็นช่องสุดท้ายให้เพิ่มแถวใหม่
  const latest = useRef(onAddRow);
  latest.current = onAddRow;
  const enter = useRef((input: HTMLTextAreaElement) => {
    const inputs = [...(table.current?.querySelectorAll<HTMLTextAreaElement>('[data-row-label]') ?? [])];
    const next = inputs[inputs.indexOf(input) + 1];
    if (next) next.focus();
    else if (input.value.trim()) latest.current(sheetIndex, blockIndex);
  }).current;

  const extras = rows.length - block.rows.length;
  const visible = rows.filter((row) => !isDeleted(cells, sheetIndex, row));
  const deleted = rows.filter((row) => isDeleted(cells, sheetIndex, row));

  return (
    <div
      className={`check-frame ${widths ? 'w-fit max-w-full' : ''}`}
      style={
        {
          '--mobile-scale': zoom,
          '--column-count': columns.length,
          '--text': `${size.text}px`,
          '--head': `${size.head}px`,
          '--row': `${size.row}px`,
          '--column-min': `${size.column}px`,
          '--mark': `${size.mark}px`,
          '--label-width': `clamp(${135 + level * 15}px, ${17 + level * 3}vw, ${240 + level * 50}px)`,
        } as CSSProperties
      }
    >
      <div className="check-mobile-controls flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface p-2 sm:hidden">
        <div className="flex min-w-0 items-center gap-1">
          <button type="button" aria-label="วันที่ก่อนหน้าในตาราง" className="grid size-11 place-items-center rounded-full bg-fill" disabled={selectedDay<=availableDays[0]?.day} onClick={()=>jump(selectedDay-1)}><ChevronLeft className="size-5"/></button>
          <select aria-label="เลื่อนไปวันที่" className="h-11 max-w-32 rounded-full bg-fill px-3 text-base font-semibold" value={selectedDay} onChange={event=>jump(Number(event.target.value))}>{availableDays.map(group=><option key={group.day} value={group.day}>วันที่ {group.day}</option>)}</select>
          <button type="button" aria-label="วันที่ถัดไปในตาราง" className="grid size-11 place-items-center rounded-full bg-fill" disabled={selectedDay>=availableDays.at(-1)!.day} onClick={()=>jump(selectedDay+1)}><ChevronRight className="size-5"/></button>
        </div>
        <div className="flex items-center gap-1"><button type="button" aria-label="ย่อตารางบนมือถือ" disabled={zoom<=1} onClick={()=>setZoom(value=>Math.max(1,value-.25))} className="grid size-11 place-items-center rounded-full bg-fill"><ZoomOut className="size-5"/></button><span className="text-xs font-semibold">{Math.round(zoom*100)}%</span><button type="button" aria-label="ขยายตารางบนมือถือ" disabled={zoom>=1.75} onClick={()=>setZoom(value=>Math.min(1.75,value+.25))} className="grid size-11 place-items-center rounded-full bg-fill"><ZoomIn className="size-5"/></button></div>
        <p className="w-full px-2 text-xs text-muted">แตะช่องเพื่อติ๊ก · ปัดตารางซ้าย–ขวา · ใช้สองนิ้วขยายหน้าจอได้</p>
      </div>
      <div ref={scroller} className="check-scroll relative overflow-x-auto overscroll-x-contain" onScroll={()=>{
        const box=scroller.current;if(!box)return;
        const label=box.querySelector<HTMLElement>('thead .pin');const left=box.scrollLeft+(label?.offsetWidth??0)+1;
        const headers=[...box.querySelectorAll<HTMLElement>('[data-day-number]')];
        const active=headers.findLast(header=>header.offsetLeft<=left);
        if(active)setSelectedDay(Number(active.dataset.dayNumber));
      }}>
        <table
          ref={table}
          className="check-grid"
          style={
            total
              ? { width: total, minWidth: total }
              : { width: '100%', minWidth: `calc(var(--label-width) + ${columns.length} * var(--column-min))` }
          }
        >
          <colgroup>
            <col style={{ width: widths?.now[0] ?? 'var(--label-width)' }} />
            {columns.map((_, i) => (
              <col key={i} style={widths ? { width: widths.now[i + 1] } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" rowSpan={shifts ? 2 : 1} className="pin text-left font-semibold text-muted">
                <span className="block px-4">รายการ</span>
                <span {...handleProps([0], 'คอลัมน์รายการ')} tabIndex={0} />
              </th>
              {groups.map((group, g) => {
                const state = days[group.columns[0]];
                return (
                  <th
                    key={group.day}
                    scope="col"
                    colSpan={group.columns.length}
                    data-day-number={group.day}
                    data-today={state.today || undefined}
                    className={`day-head ${shifts && g < groups.length - 1 ? 'day-end' : ''} ${
                      state.outside ? 'outside-month text-muted/50' : state.weekend ? 'bg-fill' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="press group flex w-full flex-col items-center justify-center py-1.5 leading-tight disabled:cursor-default"
                      disabled={readOnly || state.outside}
                      aria-label={`ใช้เครื่องมือกับทั้งวันที่ ${group.day}`}
                      onClick={() => onFill(sheetIndex, blockIndex, group.columns)}
                    >
                      <span
                        className={`grid size-[calc(var(--head)+14px)] max-w-full place-items-center rounded-full text-(length:--head) font-bold ${
                          state.today ? 'bg-accent text-on-ink' : 'group-enabled:group-hover:bg-fill-strong'
                        }`}
                      >
                        {group.day}
                      </span>
                      <span
                        className={`text-[length:calc(var(--head)-4px)] font-medium ${
                          state.today ? 'text-accent' : state.weekend ? 'text-bad' : 'text-muted'
                        }`}
                      >
                        {state.outside ? ' ' : weekdayShort(period, group.day)}
                      </span>
                    </button>
                    <span
                      {...handleProps(
                        group.columns.map((i) => i + 1),
                        `วันที่ ${group.day}`,
                      )}
                      tabIndex={-1}
                    />
                  </th>
                );
              })}
            </tr>
            {shifts && (
              <tr>
                {columns.map((column, i) => (
                  <th
                    key={i}
                    scope="col"
                    className={`day-head h-9 text-[length:calc(var(--head)-2px)] font-semibold ${dayTint(days[i])} ${
                      dayEnds[i] ? 'day-end' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="press h-full w-full enabled:hover:bg-fill-strong"
                      disabled={readOnly || days[i].outside}
                      aria-label={`ใช้เครื่องมือกับวันที่ ${column.day} เวร${column.shift}`}
                      onClick={() => onFill(sheetIndex, blockIndex, [i])}
                    >
                      {column.shift}
                    </button>
                    <span {...handleProps([i + 1], `วันที่ ${column.day} เวร${column.shift}`)} tabIndex={-1} />
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {visible.map((row) => (
              <GridRow
                key={row.cells[0]}
                sheetIndex={sheetIndex}
                blockIndex={blockIndex}
                row={row}
                columns={columns}
                values={row.cells.map((ref) => cells[`${sheetIndex}!${ref}`] ?? '')}
                label={rowLabel(cells, sheetIndex, row)}
                days={days}
                dayEnds={dayEnds}
                readOnly={readOnly}
                labelsReadOnly={labelsReadOnly}
                autoFocus={!!row.labelCell && focusKey === `${sheetIndex}!${row.labelCell}`}
                signerNames={signerNames}
                highlightKey={highlightKey}
                rowFill={fill(cells[`${sheetIndex}!fill.row.${row.cells[0]}`])}
                labelFill={fill(cells[`${sheetIndex}!fill.label.${row.cells[0]}`])}
                cellFills={row.cells.map((ref) => fill(cells[`${sheetIndex}!fill.${ref}`]))}
                onLabel={onLabel}
                onEditStart={onEditStart}
                onEnter={enter}
                onDeleteRow={onDeleteRow}
              />
            ))}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <div className="check-footer">
          <button
            type="button"
            className="mobile-hidden check-add press"
            disabled={extras >= MAX_EXTRA_ROWS}
            onClick={() => onAddRow(sheetIndex, blockIndex)}
          >
            <span className="grid size-7 place-items-center rounded-full bg-ink text-on-ink">
              <Plus className="size-4" strokeWidth={2.6} aria-hidden />
            </span>
            เพิ่มรายการ
          </button>
          {deleted.length > 0 && (
            <DeletedRows rows={deleted} onRestore={(list) => onRestoreRows(sheetIndex, list)} />
          )}
        </div>
      )}
    </div>
  );
}
