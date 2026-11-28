/**
 * Workbook: เติมข้อมูลลงไฟล์ Excel ต้นฉบับ
 *
 * แก้เฉพาะช่องที่มีข้อมูลใน XML ของไฟล์ xlsx โดยตรง ส่วนอื่น (ฟอนต์ เส้นตาราง
 * ช่องผสาน ความกว้างคอลัมน์ การตั้งค่าหน้ากระดาษ) จึงคงเดิมตามต้นฉบับ
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { DELETED, blockKey, extraRows, parseRowRef, rowOverride } from './extra.js';
import { CLONE_STRIDE, blockRowNumbers, parseTableRef, shiftRef, sheetTables, titleOf } from './tables.js';
import { monthName } from './thai.js';

const MONTH_PLACEHOLDER = /ประจำเดือน[\s.…]*(?:พ\s*\.?\s*ศ[\s.…]*)?/;
const MARKS = { check: '✓', cross: '✗' };
const TALL_ROW_PT = 64;
const EMU_PER_PX = 9525;
const CHAR_PX = 7;
const TEXT_NODE = /<t(?:\s[^>]*)?\/>|<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
const EMPTY_RUN = /<r>(?:<rPr>(?:(?!<\/rPr>)[\s\S])*<\/rPr>)?<t xml:space="preserve"><\/t><\/r>/g;

const escapeXml = (text) =>
  text
    // อักขระควบคุมที่ XML ไม่รับ
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const columnIndex = (letters) =>
  [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

const textNode = (text) => `<t xml:space="preserve">${text}</t>`;

/** แทนที่ข้อความที่ regex พบใน rich text โดยรักษารูปแบบตัวอักษรแต่ละช่วงไว้ */
function replaceInRich(stringXml, find, replacementFor) {
  const nodes = [...stringXml.matchAll(TEXT_NODE)];
  const texts = nodes.map((node) => node[1] ?? '');
  const whole = texts.join('');
  const match = find.exec(whole);
  if (!match) return stringXml;

  const start = match.index;
  const end = start + match[0].length;
  const replacement = replacementFor(whole, end);

  let offset = 0;
  let node = 0;
  const filled = stringXml.replace(TEXT_NODE, () => {
    const text = texts[node++];
    const from = offset;
    offset += text.length;
    const head = text.slice(0, Math.max(0, start - from));
    const tail = text.slice(Math.max(0, end - from));
    const insert = start >= from && start < offset ? replacement : '';
    return textNode(head + insert + tail);
  });
  // ตัดช่วงตัวอักษรที่ว่างเปล่าหลังแทนที่
  return filled.replace(EMPTY_RUN, '');
}

/** แทนที่ "ประจำเดือน......พ.ศ....." */
const fillMonth = (stringXml, period) =>
  replaceInRich(
    stringXml,
    MONTH_PLACEHOLDER,
    (whole, end) => `ประจำเดือน ${period}${end < whole.length ? ' ' : ''}`,
  );

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** เปลี่ยนชื่อตารางในหัวกระดาษ (ข้อความช่วงที่ระบุใน titleSpan) */
const renameTitle = (stringXml, span, title) =>
  replaceInRich(stringXml, new RegExp(escapeRegExp(escapeXml(span))), () => escapeXml(title));

const sharedStrings = (files) => {
  const xml = files['xl/sharedStrings.xml'];
  if (!xml) return [];
  return [...strFromU8(xml).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => m[1]);
};

/** สร้างสไตล์ "จัดกึ่งกลาง" ที่สืบทอดจากสไตล์เดิมของช่อง */
function centeredStyles(files) {
  let styles = strFromU8(files['xl/styles.xml']);
  const block = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles);
  const xfs = block[1].match(/<xf\b[^>]*?\/>|<xf\b[^>]*?>[\s\S]*?<\/xf>/g);
  const original = xfs.length;
  const made = new Map();
  const fillsBlock = /<fills[^>]*>([\s\S]*?)<\/fills>/.exec(styles);
  const fills = fillsBlock[1].match(/<fill\b[^>]*?(?:\/>|>[\s\S]*?<\/fill>)/g) ?? [];
  const colorStyles = new Map(), fillIds = new Map();
  const alignment = '<alignment horizontal="center" vertical="center" shrinkToFit="true"/>';

  return {
    of(styleId) {
      if (!made.has(styleId)) {
        const xf = xfs[styleId] ?? xfs[0];
        const open = /^<xf\b[^>]*?(?=\/?>)/
          .exec(xf)[0]
          .replace(/\sapplyAlignment="[^"]*"/, '');
        const inner = xf.endsWith('/>') ? '' : xf.slice(xf.indexOf('>') + 1, -'</xf>'.length);
        const rest = inner.replace(/<alignment\b[^>]*?(?:\/>|>[\s\S]*?<\/alignment>)/, '');
        made.set(styleId, xfs.length);
        xfs.push(`${open} applyAlignment="true">${alignment}${rest}</xf>`);
      }
      return made.get(styleId);
    },
    fill(styleId, color) {
      const key = `${styleId}:${color}`;
      if (!colorStyles.has(key)) {
        if (!fillIds.has(color)) {
          fillIds.set(color, fills.length);
          fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="${color === 'gray' ? 'FFE5E7EB' : 'FFFFFFFF'}"/><bgColor indexed="64"/></patternFill></fill>`);
        }
        let xf = xfs[styleId] ?? xfs[0];
        xf = xf.replace(/\sfillId="[^"]*"/, '').replace(/\sapplyFill="[^"]*"/, '').replace('<xf ', `<xf fillId="${fillIds.get(color)}" applyFill="1" `);
        colorStyles.set(key, xfs.length); xfs.push(xf);
      }
      return colorStyles.get(key);
    },
    commit() {
      if (xfs.length === original) return;
      styles = styles.replace(
        block[0],
        () => `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>`,
      );
      if (fillIds.size) styles = styles.replace(fillsBlock[0], () => `<fills count="${fills.length}">${fills.join('')}</fills>`);
      files['xl/styles.xml'] = strToU8(styles);
    },
  };
}

function sheetGeometry(xml) {
  const format = /<sheetFormatPr\b[^>]*>/.exec(xml)?.[0] ?? '';
  const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  const defaultWidth = Number(attr(format, 'defaultColWidth') ?? 8.43);
  const defaultHeight = Number(attr(format, 'defaultRowHeight') ?? 15);
  const cols = [...xml.matchAll(/<col\s[^>]*>/g)].map(([tag]) => ({
    min: Number(attr(tag, 'min')),
    max: Number(attr(tag, 'max')),
    width: Number(attr(tag, 'width')),
  }));
  const heights = new Map(
    [...xml.matchAll(/<row\s[^>]*>/g)].map(([tag]) => [
      Number(attr(tag, 'r')),
      Number(attr(tag, 'ht') ?? defaultHeight),
    ]),
  );
  return {
    columnPx: (index) => {
      const col = cols.find((c) => index + 1 >= c.min && index + 1 <= c.max);
      return Math.floor((col?.width ?? defaultWidth) * CHAR_PX);
    },
    rowPx: (row) => Math.floor(((heights.get(row) ?? defaultHeight) * 96) / 72),
  };
}

/** เพิ่มความสูงแถว แล้วย่อสเกลการพิมพ์ตามสัดส่วน เพื่อให้จำนวนหน้ากระดาษใกล้เคียงเดิม */
function raiseRows(xml, rows, points) {
  const defaultHeight = Number(/<sheetFormatPr\b[^>]*?\sdefaultRowHeight="([^"]+)"/.exec(xml)?.[1] ?? 15);
  let before = 0;
  let after = 0;
  const raised = xml.replace(/<row\s[^>]*?>/g, (tag) => {
    const row = Number(/\sr="(\d+)"/.exec(tag)[1]);
    const height = Number(/\sht="([^"]+)"/.exec(tag)?.[1] ?? defaultHeight);
    before += height;
    after += rows.has(row) ? points : height;
    if (!rows.has(row)) return tag;
    return tag
      .replace(/\s(?:ht|customHeight)="[^"]*"/g, '')
      .replace(/(\/?)>$/, ` ht="${points}" customHeight="true"$1>`);
  });
  return shrinkPrint(raised, before / after);
}

const rowNumber = (ref) => Number(/\d+/.exec(ref)[0]);
const columnLetters = (ref) => /[A-Z]+/.exec(ref)[0];

/**
 * วางแผนแทรกแถวที่ผู้ใช้เพิ่มเอง
 * ตารางหนึ่งอาจถูกแบ่งเป็นหลายช่วงบนกระดาษ (เช่น วันที่ 1-10, 11-20, 21-31)
 * แต่ละช่วงจึงได้แถวเพิ่มของตัวเอง เหนือแถวผู้ตรวจ
 */
function planExtraRows(sheet, cells) {
  const insertions = [];
  sheet.blocks.forEach((block, blockIndex) => {
    const rows = extraRows(cells, sheet.index, blockKey(block, blockIndex), block.columns.length);
    if (!rows.length) return;
    const signer = block.rows.find((row) => row.kind === 'signer');
    // ใช้แถวรายการสุดท้ายเป็นต้นแบบเส้นตารางและรูปแบบตัวอักษร
    const model =
      block.rows.findLast((row) => row.kind === 'item' || row.kind === 'blank') ??
      block.rows.findLast((row) => row !== signer);
    const regions = new Map();
    signer.cells.forEach((ref, i) => {
      const before = rowNumber(ref);
      if (!regions.has(before)) regions.set(before, []);
      regions.get(before).push(i);
    });
    for (const [before, columns] of regions) {
      insertions.push({
        before,
        source: rowNumber(model.cells[columns[0]]),
        rows: rows.map((row) => [
          { column: 'A', value: row.label, center: false },
          ...columns.map((i) => ({
            column: columnLetters(signer.cells[i]),
            value: row.values[i],
            center: true,
          })),
        ]),
      });
    }
  });
  return insertions;
}

/** สำเนาแถวต้นแบบ (คงสไตล์ ลบค่าเดิม) แล้วเติมค่าของแถวเพิ่ม */
function buildRow(model, number, values, styles) {
  const byColumn = new Map(values.map((v) => [v.column, v]));
  const open = /^<row\b[^>]*?(?=\/?>)/.exec(model)[0].replace(/\sr="\d+"/, ` r="${number}"`);
  const cells = [...model.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g)].map(
    ([, column, attributes]) => {
      let style = Number(/\ss="(\d+)"/.exec(attributes)?.[1] ?? 0);
      const entry = byColumn.get(column);
      byColumn.delete(column);
      if (!entry?.value) return `<c r="${column}${number}" s="${style}"/>`;
      if (entry.center) style = styles.of(style);
      const text = MARKS[entry.value] ?? entry.value.slice(2);
      return `<c r="${column}${number}" s="${style}" t="inlineStr"><is>${textNode(escapeXml(text))}</is></c>`;
    },
  );
  const missing = [...byColumn.values()].filter((v) => v.value);
  if (missing.length) {
    throw new Error(`ไฟล์ต้นฉบับไม่มีคอลัมน์ ${missing.map((v) => v.column).join(', ')}`);
  }
  return `${open}>${cells.join('')}</row>`;
}

const columnName = (index) =>
  index < 26 ? String.fromCharCode(65 + index) : columnName(Math.floor(index / 26) - 1) + columnName(index % 26);

/**
 * แถวเดิมที่ผู้ใช้แก้ชื่อหรือลบ
 * ชื่อใหม่ใส่ในคอลัมน์ A และล้างข้อความเดิมในคอลัมน์ชื่อที่เหลือ (บางฟอร์มพิมพ์ชื่อต่อกันหลายช่อง)
 */
function planRowChanges(sheet, cells) {
  const renamed = new Map();
  const cleared = new Set();
  const deleted = new Set();
  for (const block of sheet.blocks) {
    for (const row of block.rows) {
      if (row.kind === 'signer') continue;
      const override = rowOverride(cells, sheet.index, row);
      if (override === undefined) continue;
      const first = new Map();
      for (const ref of row.cells) {
        const number = rowNumber(ref);
        const column = columnIndex(columnLetters(ref));
        first.set(number, Math.min(column, first.get(number) ?? column));
      }
      for (const [number, column] of first) {
        if (override === DELETED) {
          deleted.add(number);
          continue;
        }
        renamed.set(`A${number}`, override.slice(2));
        for (let i = 1; i < column; i++) cleared.add(`${columnName(i)}${number}`);
      }
    }
  }
  return { renamed, cleared, deleted };
}

/**
 * ต่อสำเนาของตารางที่ผู้ใช้เพิ่มไว้ท้ายชีต (เลขแถวเลื่อนไป n * CLONE_STRIDE ตรงกับ ref ใน tables.js)
 * ช่วงว่างระหว่างกันและแถวที่ตัดออกจากต้นแบบถูกนับเป็นแถวที่ตัดออก ตอนจัดแถวใหม่จะหายไปเอง
 * @returns {{xml: string, retired: number[][]}}
 */
function appendClones(xml, clones, removedRows) {
  if (!clones.length) return { xml, retired: [] };
  const data = /<sheetData>([\s\S]*)<\/sheetData>/.exec(xml)[1];
  const rows = data.match(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g) ?? [];
  const numberOf = (row) => Number(/\sr="(\d+)"/.exec(row)[1]);
  const merges = [...xml.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)];

  const retired = [];
  const copies = [];
  const addedMerges = [];
  let cursor = Math.max(...rows.map(numberOf));
  for (const clone of clones) {
    const offset = clone.clone * CLONE_STRIDE;
    const [from, to] = clone.sourceRange;
    if (clone.range[0] > cursor + 1) retired.push([cursor + 1, clone.range[0] - 1]);
    cursor = clone.range[1];
    for (const [a, b] of removedRows) {
      const [lo, hi] = [Math.max(a, from), Math.min(b, to)];
      if (lo <= hi) retired.push([lo + offset, hi + offset]);
    }
    for (const row of rows) {
      const number = numberOf(row);
      if (number < from || number > to) continue;
      copies.push(
        row
          .replace(/(<row\b[^>]*?\sr=")\d+(")/, `$1${number + offset}$2`)
          .replace(/(<c r="[A-Z]+)\d+(")/g, (_, head, tail) => `${head}${number + offset}${tail}`),
      );
    }
    for (const [, c1, r1, c2, r2] of merges) {
      if (Number(r1) >= from && Number(r2) <= to) {
        addedMerges.push(`<mergeCell ref="${c1}${Number(r1) + offset}:${c2}${Number(r2) + offset}"/>`);
      }
    }
  }
  let result = xml.replace('</sheetData>', () => `${copies.join('')}</sheetData>`);
  if (addedMerges.length) {
    result = result.replace(/<mergeCells count="(\d+)">([\s\S]*?)<\/mergeCells>/, (_, count, inner) =>
      `<mergeCells count="${Number(count) + addedMerges.length}">${inner}${addedMerges.join('')}</mergeCells>`,
    );
  }
  return { xml: result, retired };
}

/**
 * ตัดช่วงแถวที่ไม่ใช้ ลบแถวที่ผู้ใช้ลบ และแทรกแถวที่เพิ่ม
 * แล้วเลื่อนเลขแถว ช่องผสาน และย่อสเกลการพิมพ์เมื่อตารางสูงกว่าเดิม
 * @returns {{xml: string, moved: (row: number) => number, gone: (row: number) => boolean}}
 */
function restructureRows(xml, { retired, deleted, insertions }, styles) {
  const isRetired = (row) => retired.some(([from, to]) => row >= from && row <= to);
  const gone = (row) => deleted.has(row) || isRetired(row);
  const moved = (row) =>
    row +
    insertions.reduce((n, i) => n + (i.before <= row ? i.rows.length : 0), 0) -
    retired.reduce((n, [from, to]) => n + Math.max(0, Math.min(to, row - 1) - from + 1), 0) -
    [...deleted].filter((other) => other < row && !isRetired(other)).length;
  if (!retired.length && !deleted.size && !insertions.length) return { xml, moved, gone };

  const data = /<sheetData>([\s\S]*)<\/sheetData>/.exec(xml)[1];
  const rows = data.match(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g);
  const numberOf = (row) => Number(/\sr="(\d+)"/.exec(row)[1]);
  const byNumber = new Map(rows.map((row) => [numberOf(row), row]));
  const defaultHeight = Number(/<sheetFormatPr\b[^>]*?\sdefaultRowHeight="([^"]+)"/.exec(xml)?.[1] ?? 15);
  const heightOf = (row) => Number(/\sht="([^"]+)"/.exec(row)?.[1] ?? defaultHeight);

  let official = 0; // ความสูงของแบบฟอร์มก่อนผู้ใช้ปรับ
  let change = 0;
  let last = 1;
  const output = rows.map((row) => {
    const current = numberOf(row);
    if (isRetired(current)) return '';
    official += heightOf(row);
    const target = moved(current);
    const fresh = insertions
      .filter((i) => i.before === current)
      .flatMap((i) => {
        const model = byNumber.get(i.source);
        change += heightOf(model) * i.rows.length;
        return i.rows.map((values, n) => buildRow(model, target - i.rows.length + n, values, styles));
      });
    if (deleted.has(current)) {
      change -= heightOf(row);
      return fresh.join('');
    }
    last = Math.max(last, target);
    const shifted = row
      .replace(/(<row\b[^>]*?\sr=")\d+(")/, `$1${target}$2`)
      .replace(/(<c r="[A-Z]+)\d+(")/g, `$1${target}$2`);
    return fresh.join('') + shifted;
  });

  const merges = [...xml.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)].flatMap(
    ([, c1, from, c2, to]) => {
      const [r1, r2] = [Number(from), Number(to)];
      const kept = [];
      for (let row = r1; row <= r2; row++) if (!gone(row)) kept.push(row);
      const result = [];
      if (kept.length) {
        const [start, end] = [moved(kept[0]), moved(kept.at(-1))];
        if (start !== end || c1 !== c2) result.push(`<mergeCell ref="${c1}${start}:${c2}${end}"/>`);
      }
      // ช่องผสานแนวนอนของแถวต้นแบบ ต้องมีในแถวใหม่ด้วย
      if (r1 === r2) {
        for (const i of insertions.filter((x) => x.source === r1)) {
          i.rows.forEach((_, n) => {
            const row = moved(i.before) - i.rows.length + n;
            result.push(`<mergeCell ref="${c1}${row}:${c2}${row}"/>`);
          });
        }
      }
      return result;
    },
  );

  const result = xml
    .replace(/<sheetData>[\s\S]*<\/sheetData>/, () => `<sheetData>${output.join('')}</sheetData>`)
    .replace(/<mergeCells[^>]*>[\s\S]*?<\/mergeCells>/, () =>
      merges.length ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : '',
    )
    .replace(/(<dimension ref="[A-Z]+\d+:[A-Z]+)\d+(")/, `$1${last}$2`);
  return { xml: shrinkPrint(result, Math.min(1, official / (official + change))), moved, gone };
}

const shrinkPrint = (xml, ratio) =>
  xml.replace(
    /(<pageSetup\b[^>]*?\sscale=")(\d+)(")/,
    (_, open, scale, close) => `${open}${Math.max(10, Math.floor(scale * ratio))}${close}`,
  );

/** ขึ้นหน้าใหม่ก่อนแถวที่กำหนด กันหัวตารางหลุดไปอยู่ท้ายหน้าก่อน */
function addPageBreaks(xml, rows) {
  if (!rows.length) return xml;
  const breaks = rows.map((row) => `<brk id="${row - 1}" max="16383" man="true"/>`).join('');
  const element = `<rowBreaks count="${rows.length}" manualBreakCount="${rows.length}">${breaks}</rowBreaks>`;
  return xml.replace(/<\/headerFooter>|<headerFooter\b[^>]*\/>/, (tag) => `${tag}${element}`);
}

function pictureAnchor({ col, row, x, y, cx, cy, rel, id }) {
  return (
    `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${x}</xdr:colOff>` +
    `<xdr:row>${row}</xdr:row><xdr:rowOff>${y}</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/>` +
    `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Signature ${id}"/>` +
    `<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
    `<xdr:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
    `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`
  );
}

const relationship = (id, type, target) =>
  `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;

const relationships = (body) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`;

/** เพิ่มรูปลายเซ็นลงชีตหนึ่ง คืนค่า XML ของชีตที่ผูกกับ drawing แล้ว */
function addPictures(files, { number, sheetXml, placements, signatures, tall }) {
  const geometry = sheetGeometry(sheetXml);
  const media = new Map();
  const anchors = placements.map(({ col, row, signatureId }, i) => {
    const signature = signatures.get(signatureId);
    if (!media.has(signatureId)) {
      const name = `signature${signatureId}${tall ? 'v' : ''}.png`;
      files[`xl/media/${name}`] = tall ? signature.pngVertical : signature.png;
      media.set(signatureId, { rel: `rId${media.size + 1}`, name });
    }
    const [width, height] = tall
      ? [signature.height, signature.width]
      : [signature.width, signature.height];
    const boxWidth = geometry.columnPx(col);
    const boxHeight = geometry.rowPx(row);
    const scale = Math.min((boxWidth - 2) / width, (boxHeight - 2) / height);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    return pictureAnchor({
      col,
      row: row - 1,
      x: Math.floor((boxWidth - w) / 2) * EMU_PER_PX,
      y: Math.floor((boxHeight - h) / 2) * EMU_PER_PX,
      cx: w * EMU_PER_PX,
      cy: h * EMU_PER_PX,
      rel: media.get(signatureId).rel,
      id: i + 1,
    });
  });

  const drawing = `drawing${number}.xml`;
  files[`xl/drawings/${drawing}`] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ' +
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `${anchors.join('')}</xdr:wsDr>`,
  );
  files[`xl/drawings/_rels/${drawing}.rels`] = strToU8(
    relationships(
      [...media.values()].map((m) => relationship(m.rel, 'image', `../media/${m.name}`)).join(''),
    ),
  );

  const relsPath = `xl/worksheets/_rels/sheet${number}.xml.rels`;
  const link = relationship('rIdSignatures', 'drawing', `../drawings/${drawing}`);
  files[relsPath] = strToU8(
    files[relsPath]
      ? strFromU8(files[relsPath]).replace('</Relationships>', `${link}</Relationships>`)
      : relationships(link),
  );

  let types = strFromU8(files['[Content_Types].xml']);
  if (!types.includes('Extension="png"')) {
    types = types.replace('</Types>', '<Default Extension="png" ContentType="image/png"/></Types>');
  }
  types = types.replace(
    '</Types>',
    `<Override PartName="/xl/drawings/${drawing}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`,
  );
  files['[Content_Types].xml'] = strToU8(types);

  // ลำดับ element ใน worksheet ถูกกำหนดโดยมาตรฐาน: drawing ต้องมาก่อนกลุ่มนี้
  const after = /<(?:legacyDrawing|legacyDrawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b|<\/worksheet>/;
  return sheetXml.replace(after, (tag) => `<drawing r:id="rIdSignatures"/>${tag}`);
}

/**
 * @param {object} input
 * @param {Uint8Array} input.template ไฟล์ xlsx ต้นฉบับ
 * @param {object} input.form นิยามแบบฟอร์มจาก forms.json
 * @param {number} input.month 1-12
 * @param {number} input.year พ.ศ.
 * @param {Record<string,string>} input.cells
 * @param {Map<number,{png:Uint8Array,pngVertical:Uint8Array,width:number,height:number}>} [input.signatures]
 * @param {'none'|'fit'|'tall'} [input.signatureMode]
 *   none = เว้นช่องเซ็น, fit = พอดีช่องเดิม, tall = แนวตั้งและขยายความสูงแถวผู้ตรวจ
 * @returns {Uint8Array}
 */
function applyCellFills(xml, sheet, cells, movement, styles) {
  const colors = new Map();
  const prefix = `${sheet.index}!fill.`;
  const put = (ref, color) => { if (color === 'gray' || color === 'white') colors.set(ref, color); };
  for (const block of sheet.blocks) {
    for (const row of block.rows) {
      const rowColor = cells[`${prefix}row.${row.cells[0]}`];
      row.cells.forEach(ref => { if (!movement.gone(rowNumber(ref))) put(`${columnLetters(ref)}${movement.moved(rowNumber(ref))}`, cells[prefix + ref] ?? rowColor); });
      for (const number of new Set(row.cells.map(rowNumber))) {
        if (movement.gone(number)) continue;
        const first = Math.min(...row.cells.filter(ref => rowNumber(ref) === number).map(ref => columnIndex(columnLetters(ref))));
        for (let col = 0; col < first; col++) put(`${columnName(col)}${movement.moved(number)}`, cells[`${prefix}label.${row.cells[0]}`] ?? rowColor);
      }
    }
    const signer = block.rows.find(row => row.kind === 'signer');
    const extraPrefix = `${sheet.index}!x${block.key}.`;
    const indices = [...new Set(Object.keys(cells).filter(key => key.startsWith(extraPrefix)).map(key => Number(key.slice(extraPrefix.length).split('.')[0])))].sort((a,b)=>a-b);
    indices.forEach((n, position) => {
      const firstRef = `x${block.key}.${n}.0`;
      const rowColor = cells[`${prefix}row.${firstRef}`];
      signer.cells.forEach((ref, col) => {
        const number = movement.moved(rowNumber(ref)) - indices.length + position;
        put(`${columnLetters(ref)}${number}`, cells[`${prefix}x${block.key}.${n}.${col}`] ?? rowColor);
        const first = Math.min(...signer.cells.filter(other => rowNumber(other) === rowNumber(ref)).map(other => columnIndex(columnLetters(other))));
        for (let labelCol = 0; labelCol < first; labelCol++) put(`${columnName(labelCol)}${number}`, cells[`${prefix}label.${firstRef}`] ?? rowColor);
      });
    });
  }
  if (!colors.size) return xml;
  return xml.replace(/<c r="([A-Z]+\d+)"([^>]*?)(\/>|>)/g, (tag, ref, attrs, end) => {
    if (!colors.has(ref)) return tag;
    const original = Number(/\ss="(\d+)"/.exec(attrs)?.[1] ?? 0);
    return `<c r="${ref}"${attrs.replace(/\ss="\d+"/, '')} s="${styles.fill(original, colors.get(ref))}"${end}`;
  });
}

export function renderWorkbook({
  template,
  form,
  month,
  year,
  cells,
  signatures = new Map(),
  signatureMode = 'fit',
}) {
  const files = unzipSync(new Uint8Array(template));
  const strings = sharedStrings(files);
  const styles = centeredStyles(files);
  const period = `${monthName(month)} พ.ศ. ${year}`;

  for (const base of form.sheets) {
    const number = base.index + 1;
    const file = `xl/worksheets/sheet${number}.xml`;
    const { blocks, clones } = sheetTables(base, cells);
    const original = strFromU8(files[file]);
    const added = appendClones(original, clones, base.removedRows ?? []);
    const inRange = (ref, [from, to]) => rowNumber(ref) >= from && rowNumber(ref) <= to;
    const sheet = {
      ...base,
      blocks: blocks.filter((block) => !block.deleted),
      removedRows: [...(base.removedRows ?? []), ...added.retired],
      monthCells: [
        ...base.monthCells,
        ...clones.flatMap((clone) =>
          base.monthCells
            .filter((ref) => inRange(ref, clone.sourceRange))
            .map((ref) => shiftRef(ref, clone.clone * CLONE_STRIDE)),
        ),
      ],
    };
    const monthCells = new Set(sheet.monthCells);
    const edits = new Map();
    const placements = [];

    for (const ref of sheet.monthCells) edits.set(ref, { month: true });
    for (const ref of sheet.monthFillCells) edits.set(ref, { text: `ประจำเดือน ${period}` });

    // ชื่อตารางในหัวกระดาษ ตารางเดิมเปลี่ยนเมื่อผู้ใช้แก้ชื่อ ตารางที่เพิ่มใช้ชื่อของตัวเองเสมอ
    for (const block of sheet.blocks) {
      const renamed = cells[`${sheet.index}!title.${block.key}`] !== undefined;
      if (!renamed && !block.clone) continue;
      edits.set(block.titleCell, {
        ...edits.get(block.titleCell),
        title: { span: block.titleSpan, to: titleOf(cells, sheet.index, block) },
      });
    }

    const changes = planRowChanges(sheet, cells);
    for (const [ref, text] of changes.renamed) edits.set(ref, { text });
    // ตารางที่ลบ: เอาแถวทั้งช่วงของตารางออก
    for (const block of blocks.filter((b) => b.deleted)) {
      for (const row of blockRowNumbers(block)) changes.deleted.add(row);
    }

    const prefix = `${sheet.index}!`;
    const labelCells = new Set(
      sheet.blocks.flatMap((b) => b.rows.map((r) => r.labelCell).filter(Boolean)),
    );
    for (const [key, value] of Object.entries(cells)) {
      if (!key.startsWith(prefix)) continue;
      const ref = key.slice(prefix.length);
      if (ref.startsWith('fill.') || ref.startsWith('x') || parseRowRef(ref) || parseTableRef(ref)) continue; // จัดการแยกด้านบนและด้านล่าง
      if (value.startsWith('sig:')) {
        if (signatureMode === 'none') continue;
        const signatureId = Number(value.slice(4));
        if (!signatures.has(signatureId)) throw new Error(`ไม่พบรูปลายเซ็น ${signatureId}`);
        const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(ref);
        placements.push({ col: columnIndex(letters), row: Number(row), signatureId });
      } else {
        edits.set(ref, {
          text: MARKS[value] ?? value.slice(2),
          center: !labelCells.has(ref),
        });
      }
    }

    const applied = new Set();
    let xml = added.xml.replace(
      /<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
      (original, ref, attributes, inner = '') => {
        const edit = edits.get(ref);
        if (!edit) {
          if (!changes.cleared.has(ref)) return original;
          const style = /\ss="(\d+)"/.exec(attributes)?.[1] ?? 0;
          return `<c r="${ref}" s="${style}"/>`;
        }
        applied.add(ref);

        let style = Number(/\ss="(\d+)"/.exec(attributes)?.[1] ?? 0);
        if (edit.center) style = styles.of(style);

        let content;
        if (edit.month || edit.title) {
          const shared = /\st="s"/.test(attributes) && /<v>(\d+)<\/v>/.exec(inner);
          content = shared
            ? strings[Number(shared[1])]
            : (/<is>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? '');
          if (edit.title) content = renameTitle(content, edit.title.span, edit.title.to);
          if (edit.month && monthCells.has(ref)) content = fillMonth(content, period);
        } else {
          content = textNode(escapeXml(edit.text));
        }
        return `<c r="${ref}" s="${style}" t="inlineStr"><is>${content}</is></c>`;
      },
    );

    const missing = [...edits.keys()].filter((ref) => !applied.has(ref));
    if (missing.length) throw new Error(`ไฟล์ต้นฉบับ ${form.id} ไม่มีช่อง ${missing.join(', ')}`);

    // ขยับแถวหลังเติมค่าแล้ว เพราะ ref ข้างบนอ้างตามแถวของต้นฉบับ
    const result = restructureRows(
      xml,
      {
        retired: sheet.removedRows ?? [],
        deleted: changes.deleted,
        insertions: planExtraRows(sheet, cells),
      },
      styles,
    );
    // ตารางที่เพิ่มเองขึ้นหน้าใหม่ทุกตาราง จะได้ไม่คาบเส้นแบ่งหน้า
    const breaks = [...(sheet.pageBreaks ?? []), ...clones.map((clone) => clone.range[0])];
    xml = addPageBreaks(result.xml, breaks.filter((row) => !result.gone(row)).map(result.moved));

    const visible = placements.filter((p) => !result.gone(p.row));
    if (visible.length) {
      const tall = signatureMode === 'tall';
      const moved = visible.map((p) => ({ ...p, row: result.moved(p.row) }));
      if (tall) xml = raiseRows(xml, new Set(moved.map((p) => p.row)), TALL_ROW_PT);
      xml = addPictures(files, { number, sheetXml: xml, placements: moved, signatures, tall });
    }
    xml = applyCellFills(xml, sheet, cells, result, styles);
    files[file] = strToU8(xml);
  }

  styles.commit();
  return zipSync(files, { level: 6 });
}
