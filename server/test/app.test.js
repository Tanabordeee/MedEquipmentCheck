import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { strFromU8, unzipSync } from 'fflate';
import { createApp } from '../src/app.js';
import { createAuth } from '../src/auth.js';
import { loadForms } from '../src/forms.js';
import { openStore } from '../src/store.js';
import { renderWorkbook } from '../src/workbook.js';

const templates = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates');
const forms = loadForms(templates);

/** PNG สีดำทึบขนาดที่กำหนด */
function makePng(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => (buf.reduce((c, b) => crcTable[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(width).fill([0, 0, 0, 255]).flat())]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const dataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`;

const allCells = (form) =>
  form.sheets.flatMap((sheet) =>
    sheet.blocks.flatMap((block) =>
      block.rows.flatMap((row) =>
        row.cells.map((ref) => ({ key: `${sheet.index}!${ref}`, kind: row.kind })),
      ),
    ),
  );

describe('แบบฟอร์มที่ใช้งานอยู่', () => {
  test('มี 9 แท็บหลังนำ Patient M ออก แต่ยังอ่านข้อมูลเดิมได้', () => {
    assert.equal(forms.list().length, 9);
    assert.ok(!forms.list().some(form => form.id === 'f04'));
    assert.equal(forms.get('f04').id, 'f04');
    assert.ok(!forms.has('f08'));
  });

  for (const form of forms.list()) {
    test(`${form.fileName}: เติมได้ทุกช่องและใส่เดือนแทนจุดไข่ปลา`, () => {
      const cells = Object.fromEntries(
        allCells(form).map(({ key, kind }) => [key, kind === 'signer' ? 'sig:1' : 'check']),
      );
      forms.validateCells(form.id, cells);
      const bytes = renderWorkbook({
        template: forms.template(form.id),
        form,
        month: 11,
        year: 2569,
        cells,
        signatures: new Map([[1, { png: makePng(30, 10), pngVertical: makePng(10, 30), width: 30, height: 10 }]]),
        signatureMode: 'fit',
      });
      const files = unzipSync(bytes);
      for (const sheet of form.sheets) {
        const xml = strFromU8(files[`xl/worksheets/sheet${sheet.index + 1}.xml`]);
        assert.ok(xml.includes('✓'));
        assert.ok(xml.includes('พฤศจิกายน พ.ศ. 2569'), 'ต้องมีเดือนและปี');
        assert.ok(xml.includes('<drawing r:id="rIdSignatures"/>'));
        for (const cell of xml.match(/<c r="[^"]+"[^>]*t="inlineStr"[^>]*>[\s\S]*?<\/c>/g)) {
          assert.ok(!/ประจำเดือน\s*[.…]/.test(cell.replace(/<[^>]+>/g, '')), `ยังมีจุดไข่ปลา ${cell}`);
        }
      }
    });
  }

  test('โหมดไม่มีลายเซ็นไม่ใส่รูปใด ๆ และไม่แตะส่วนอื่นของไฟล์', () => {
    const form = forms.get('f09');
    const template = forms.template('f09');
    const bytes = renderWorkbook({
      template,
      form,
      month: 1,
      year: 2570,
      cells: { '0!B14': 'sig:9', '0!B5': 'cross', '0!A10': 't:รายการเพิ่ม <&>' },
      signatureMode: 'none',
    });
    const [before_, after_] = [unzipSync(new Uint8Array(template)), unzipSync(bytes)];
    assert.deepEqual(Object.keys(after_).sort(), Object.keys(before_).sort());
    const xml = strFromU8(after_['xl/worksheets/sheet1.xml']);
    assert.ok(xml.includes('✗') && xml.includes('รายการเพิ่ม &lt;&amp;&gt;'));
    const strip = (s) => s.replace(/<c r="(?:B5|A10|A2)"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, '');
    assert.equal(strip(xml), strip(strFromU8(before_['xl/worksheets/sheet1.xml'])));
  });
});

describe('แถวรายการที่เพิ่มเอง', () => {
  const cellText = (xml, ref) => {
    const inner = new RegExp(`<c r="${ref}"[^>]*?(?:/>|>([\\s\\S]*?)</c>)`).exec(xml)?.[1] ?? '';
    return inner.replace(/<[^>]+>/g, '');
  };

  test('ตรวจค่าและนับสถิติ', () => {
    const cells = { '0!x0.0.label': 't:รายการใหม่', '0!x0.0.0': 'check', '0!x0.3.1': 'cross' };
    assert.deepEqual(forms.validateCells('f02', cells).cells, cells);
    assert.deepEqual(forms.stats('f02', cells), { checks: 1, crosses: 1, signed: 0, unsigned: 2, days: 2 });
    for (const bad of [
      { '0!x1.0.0': 'check' }, // ไม่มีตารางนี้
      { '0!x0.20.0': 'check' }, // เกินจำนวนแถว
      { '0!x0.0.31': 'check' }, // เกินจำนวนคอลัมน์
      { '0!x0.0.0': 'sig:1' }, // แถวรายการเซ็นไม่ได้
      { '0!x0.0.label': 'check' },
    ]) {
      assert.throws(() => forms.validateCells('f02', bad), JSON.stringify(bad));
    }
  });

  test('ฟอร์มแรกเหลือชีตเดียว และทิ้งค่าของชีตที่ตัดออก', () => {
    assert.equal(forms.get('f01').sheets.length, 1);
    assert.deepEqual(forms.validateCells('f01', { '1!D5': 'check', '0!B5': 'check' }).cells, { '0!B5': 'check' });
    const files = unzipSync(new Uint8Array(forms.template('f01')));
    assert.ok(!files['xl/worksheets/sheet2.xml']);
    assert.ok(!strFromU8(files['xl/workbook.xml']).includes('Sheet2'));
  });

  test('export แทรกแถวเหนือผู้ตรวจ และเลื่อนลายเซ็นตาม', () => {
    const form = forms.get('f09'); // แถวสุดท้าย 13, ผู้ตรวจ 14
    const cells = {
      '0!x0.0.label': 't:สายชาร์จ',
      '0!x0.0.0': 'check',
      '0!x0.5.label': 't:ขาตั้ง',
      '0!x0.5.30': 'cross',
      '0!B14': 'sig:1',
    };
    const xml = (mode) => {
      const files = unzipSync(
        renderWorkbook({
          template: forms.template('f09'),
          form,
          month: 11,
          year: 2569,
          cells,
          signatures: new Map([[1, { png: makePng(30, 10), pngVertical: makePng(10, 30), width: 30, height: 10 }]]),
          signatureMode: mode,
        }),
      );
      return {
        sheet: strFromU8(files['xl/worksheets/sheet1.xml']),
        drawing: files['xl/drawings/drawing1.xml'] && strFromU8(files['xl/drawings/drawing1.xml']),
      };
    };
    const { sheet, drawing } = xml('fit');
    assert.equal(cellText(sheet, 'A14'), 'สายชาร์จ');
    assert.equal(cellText(sheet, 'B14'), '✓');
    assert.equal(cellText(sheet, 'A15'), 'ขาตั้ง');
    assert.equal(cellText(sheet, 'AF15'), '✗');
    assert.equal(cellText(sheet, 'C14'), '');
    // แถวผู้ตรวจเดิม (แถว 14) เลื่อนลงสองแถว
    const original = strFromU8(unzipSync(new Uint8Array(forms.template('f09')))['xl/worksheets/sheet1.xml']);
    assert.equal(cellText(sheet, 'A16'), cellText(original, 'A14'));
    const numbers = [...sheet.matchAll(/<row [^>]*?r="(\d+)"/g)].map((m) => Number(m[1]));
    assert.deepEqual(numbers, [...new Set(numbers)].sort((a, b) => a - b), 'เลขแถวต้องเรียงและไม่ซ้ำ');
    assert.match(drawing, /<xdr:row>15<\/xdr:row>/);
    assert.ok(Number(/<pageSetup [^>]*scale="(\d+)"/.exec(sheet)[1]) < 100);
    assert.match(xml('tall').sheet, /<row [^>]*r="16"[^>]*ht="64"/);
  });

  test('ตารางที่แบ่งหลายช่วงได้แถวเพิ่มทุกช่วง', () => {
    const form = forms.get('f01'); // ผู้ตรวจที่แถว 9, 17, 25
    const bytes = renderWorkbook({
      template: forms.template('f01'),
      form,
      month: 11,
      year: 2569,
      cells: { '0!x0.0.label': 't:เพิ่มเอง', '0!x0.0.0': 'check', '0!x0.0.92': 'cross' },
    });
    const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']);
    for (const ref of ['A9', 'A18', 'A27']) assert.equal(cellText(xml, ref), 'เพิ่มเอง', ref);
    assert.equal(cellText(xml, 'B9'), '✓');
    const merges = [...xml.matchAll(/<mergeCell ref="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(merges.includes('B12:D12') && merges.includes('B21:D21'), 'หัวตารางช่วงถัดไปต้องเลื่อนตาม');
    assert.equal(Number(/<mergeCells count="(\d+)"/.exec(xml)[1]), merges.length);
  });

  test('ทุกฟอร์มทุกตารางเพิ่มแถวได้', () => {
    const keyOf = (block, i) => block.key ?? i;
    for (const form of forms.list()) {
      const cells = {};
      for (const sheet of form.sheets) {
        sheet.blocks.forEach((block, b) => {
          cells[`${sheet.index}!x${keyOf(block, b)}.0.label`] = 't:แถวเพิ่ม';
          cells[`${sheet.index}!x${keyOf(block, b)}.0.${block.columns.length - 1}`] = 'check';
        });
      }
      forms.validateCells(form.id, cells);
      const files = unzipSync(
        renderWorkbook({ template: forms.template(form.id), form, month: 1, year: 2570, cells }),
      );
      for (const sheet of form.sheets) {
        const xml = strFromU8(files[`xl/worksheets/sheet${sheet.index + 1}.xml`]);
        assert.ok(xml.includes('แถวเพิ่ม'), `${form.id} ชีต ${sheet.index}`);
      }
    }
  });
});

describe('ตารางซ้ำในไฟล์ 4 และการแก้แถวเดิม', () => {
  const sheetXml = (id, cells, number = 1, extra = {}) =>
    strFromU8(
      unzipSync(
        renderWorkbook({
          template: forms.template(id),
          form: forms.get(id),
          month: 11,
          year: 2569,
          cells,
          ...extra,
        }),
      )[`xl/worksheets/sheet${number}.xml`],
    );
  const shared = (id) =>
    [...strFromU8(unzipSync(new Uint8Array(forms.template(id)))['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(
      (m) => m[1].replace(/<[^>]+>/g, ''),
    );
  /** ข้อความของทุกแถวในคอลัมน์ A */
  const columnA = (id, xml) => {
    const strings = shared(id);
    return new Map(
      [...xml.matchAll(/<c r="A(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, row, attributes, inner = '']) => {
        const index = /<v>(\d+)<\/v>/.exec(inner)?.[1];
        const text = /t="s"/.test(attributes) && index ? strings[index] : inner.replace(/<[^>]+>/g, '');
        return [Number(row), text];
      }),
    );
  };

  test('เหลือเครื่องละหนึ่งตาราง', () => {
    const titles = (name) => forms.get('f04').sheets.find((s) => s.name === name).blocks.map((b) => b.title);
    assert.deepEqual(titles('EKG'), ['EKG เครื่องที่ 1', 'EKG เครื่องที่ 2']);
    assert.equal(titles('Infusion pump').length, 5);
    assert.equal(titles('Suction').length, 3);
  });

  test('export ไม่มีตารางซ้ำ และไม่มีเครื่องที่ 6', () => {
    for (const [number, tables, signers] of [[1, 2, 2], [2, 5, 5], [4, 3, 3]]) {
      const text = [...columnA('f04', sheetXml('f04', {}, number)).values()];
      assert.equal(text.filter((t) => t.includes('แบบบันทึก')).length, tables, `ชีต ${number}`);
      assert.equal(text.filter((t) => t.includes('ผู้ตรวจ')).length, signers, `ชีต ${number}`);
      assert.ok(!text.some((t) => t.includes('เครื่องที่ 6')));
    }
  });

  test('Suction เครื่องที่ 3 ขึ้นหน้าใหม่ แม้แถวจะเลื่อน', () => {
    const breakRow = (cells) => {
      const xml = sheetXml('f04', cells, 4);
      const id = Number(/<rowBreaks [^>]*><brk id="(\d+)"/.exec(xml)[1]);
      assert.match(columnA('f04', xml).get(id + 1), /แบบบันทึก.*เครื่องที่ 3/);
      return id;
    };
    assert.equal(breakRow({ '3!x0.0.label': 't:เพิ่ม' }), breakRow({}) + 1);
  });

  test('ทิ้งค่าของตารางที่ตัดออก และแถวเพิ่มอ้างตารางด้วยรหัสเดิม', () => {
    const input = { '0!B15': 'check', '0!x1.0.0': 'check', '0!B28': 'check', '0!x2.0.0': 'cross' };
    assert.deepEqual(forms.validateCells('f04', input).cells, { '0!B28': 'check', '0!x2.0.0': 'cross' });
    assert.deepEqual(forms.stats('f04', input).crosses, 1);
  });

  test('ลบแถว: ค่าในแถวหายไปและ export ไม่มีแถวนั้น', () => {
    const cells = { '0!row.B5': 'deleted', '0!B5': 'check', '0!B6': 'cross', '0!B14': 'sig:1' };
    const { cells: clean } = forms.validateCells('f09', cells);
    assert.ok(!('0!B5' in clean));
    assert.deepEqual(forms.stats('f09', clean).checks, 0);

    const before = columnA('f09', sheetXml('f09', {}));
    const { '0!B14': _signed, ...unsigned } = clean;
    const after_ = columnA('f09', sheetXml('f09', unsigned));
    assert.equal(after_.get(5), before.get(6));
    assert.equal(after_.get(13), before.get(14), 'แถวผู้ตรวจเลื่อนขึ้นหนึ่งแถว');
    const signatures = new Map([[1, { png: makePng(30, 10), pngVertical: makePng(10, 30), width: 30, height: 10 }]]);
    assert.match(sheetXml('f09', clean, 1, { signatures }), /<c r="B5"[^>]*>(?:(?!<\/c>)[\s\S])*✗/);
  });

  test('แก้ชื่อแถว: ล้างข้อความเดิมทุกช่องของชื่อ', () => {
    const cells = { '0!row.D20': 't:ชื่อใหม่ <&>' };
    forms.validateCells('f02', cells);
    const xml = sheetXml('f02', cells);
    assert.equal(columnA('f02', xml).get(20), 'ชื่อใหม่ &lt;&amp;&gt;');
    for (const ref of ['B20', 'C20']) assert.match(xml, new RegExp(`<c r="${ref}" s="\\d+"/>`));
  });

  test('ลบแถวในตารางแบ่งช่วง ลบครบทุกช่วง', () => {
    const xml = sheetXml('f01', { '0!row.B5': 'deleted', '0!x0.0.label': 't:แทน' });
    const text = columnA('f01', xml);
    assert.equal([...text.values()].filter((t) => t.includes('ดูแลทำความสะอาด')).length, 0);
    assert.equal([...text.values()].filter((t) => t === 'แทน').length, 3);
  });

  test('ปฏิเสธการแก้แถวที่ไม่ถูกต้อง', () => {
    for (const bad of [
      { '0!row.B14': 'deleted' }, // แถวผู้ตรวจลบไม่ได้
      { '0!row.Z99': 'deleted' },
      { '0!row.B5': 'check' },
      { '0!row.B5': `t:${'ก'.repeat(161)}` },
    ]) {
      assert.throws(() => forms.validateCells('f09', bad), JSON.stringify(bad));
    }
  });
});

describe('ตาราง: เพิ่ม ลบ และแก้ชื่อ', () => {
  const render = (id, cells, extra = {}) => {
    const { cells: clean } = forms.validateCells(id, cells);
    const files = unzipSync(
      renderWorkbook({ template: forms.template(id), form: forms.get(id), month: 11, year: 2569, cells: clean, ...extra }),
    );
    const strings = [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
      m[1].replace(/<[^>]+>/g, ''),
    );
    return (number = 1) => {
      const xml = strFromU8(files[`xl/worksheets/sheet${number}.xml`]);
      const text = new Map(
        [...xml.matchAll(/<c r="A(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, row, attributes, inner = '']) => {
          const index = /<v>(\d+)<\/v>/.exec(inner)?.[1];
          const value = /t="s"/.test(attributes) && index ? strings[index] : inner.replace(/<[^>]+>/g, '');
          return [Number(row), value.replaceAll('&quot;', '"')];
        }),
      );
      return { xml, text, lines: [...text.values()] };
    };
  };
  const clone = { '0!tbl.1': 'from:0' };

  test('ชีต Laryngoscope ซ้ำกับใบที่ 1 จึงไม่มีในใบที่ 4', () => {
    assert.ok(!forms.get('f04').sheets.some((s) => /laryngo/i.test(s.name)));
    assert.deepEqual(forms.validateCells('f04', { '2!B4': 'check' }).cells, {});
    const names = [...unzipSync(new Uint8Array(forms.template('f04')))['xl/workbook.xml']];
    assert.ok(!strFromU8(Uint8Array.from(names)).includes('Laryngo'));
  });

  test('ตารางที่เพิ่มมีช่องของตัวเอง และใช้ช่องได้เฉพาะเมื่อมีตารางนั้น', () => {
    assert.throws(() => forms.validateCells('f01', { '0!B1005': 'check' }), /ไม่มีช่อง/);
    const { cells } = forms.validateCells('f01', { ...clone, '0!B1005': 'check', '0!B5': 'cross' });
    assert.deepEqual(cells, { ...clone, '0!B1005': 'check', '0!B5': 'cross' });
    assert.equal(forms.stats('f01', cells).checks, 1);
    assert.equal(forms.stats('f01', cells).crosses, 1);
  });

  test('ปฏิเสธตารางที่เพิ่มผิดรูปแบบ', () => {
    for (const bad of [
      { '0!tbl.1': 'from:9' },
      { '0!tbl.1': 'check' },
      { '0!tbl.0': 'from:0' },
      { '0!tbl.21': 'from:0' },
      { '0!title.101': 't:ไม่มีตารางนี้' },
      { '0!block.0': 't:x' },
      { '0!block.7': 'deleted' },
      { ...clone, '0!title.101': `t:${'ก'.repeat(81)}` },
      { '0!block.0': 'deleted' }, // ลบตารางสุดท้าย
    ]) {
      assert.throws(() => forms.validateCells('f01', bad), /ไม่ถูกต้อง|ไม่มี|ไม่เกิน|ยาวเกิน|เหลืออย่างน้อย/, JSON.stringify(bad));
    }
    // ตารางที่ตัดออกจากฟอร์มแล้ว (EKG เครื่องที่ 2 เดิม) ถูกทิ้งเงียบ ๆ
    assert.deepEqual(forms.validateCells('f04', { '0!block.1': 'deleted', '0!title.1': 't:x' }).cells, {});
  });

  test('ลบตารางเดิม: ค่าทั้งหมดของตารางหายไป ตารางอื่นอยู่ครบ', () => {
    const { cells } = forms.validateCells('f04', {
      '5!block.0': 'deleted',
      '5!B5': 'check',
      '5!row.B5': 't:ชื่อ',
      '5!title.0': 't:ชื่อเดิม',
      '5!B28': 'check',
    });
    assert.deepEqual(cells, { '5!block.0': 'deleted', '5!B28': 'check' });
    const full = { '5!block.0': 'deleted', '5!B28': 'check', '5!B51': 'check' };
    assert.equal(forms.stats('f04', full).checks, 2);
    assert.equal(forms.stats('f04', { '5!B28': 'check', '5!B5': 'check' }).checks, 2);
  });

  test('export: ตารางที่เพิ่มต่อท้าย พร้อมชื่อ เดือน เครื่องหมาย และขึ้นหน้าใหม่', () => {
    const sheet = render('f01', {
      ...clone,
      '0!title.101': 't:Laryngoscope ห้องผ่าตัด',
      '0!B1005': 'check',
      '0!row.B1006': 't:แก้ชื่อในสำเนา',
    })();
    assert.equal(sheet.lines.filter((t) => t === 'ผู้ตรวจสอบ').length, 6);
    assert.equal(sheet.lines.filter((t) => t.includes('ประจำเดือน พฤศจิกายน พ.ศ. 2569')).length, 2);
    assert.equal(sheet.text.get(26), 'การตรวจสอบ Laryngoscope ห้องผ่าตัด งานอุบัติเหตุ-ฉุกเฉิน');
    assert.equal(sheet.text.get(1), 'การตรวจสอบ LARYNGO SCOPE งานอุบัติเหตุ-ฉุกเฉิน');
    assert.equal(sheet.text.get(30), '1.  ดูแลทำความสะอาด');
    assert.equal(sheet.text.get(31), 'แก้ชื่อในสำเนา');
    assert.equal(sheet.text.get(32), '3.  เปลี่ยนถ่านเมื่อไฟไม่สว่างพอเพียง');
    assert.match(sheet.xml, /<c r="B30"[^>]*><is><t[^>]*>✓<\/t>/);
    assert.match(sheet.xml, /<dimension ref="A1:AH50"\/>/);
    assert.match(sheet.xml, /<brk id="25" /);
    // ช่องผสานของหัวตารางถูกสำเนาไปด้วย
    assert.match(sheet.xml, /<mergeCell ref="A26:AH26"\/>/);
    assert.match(sheet.xml, /<mergeCell ref="A27:AH27"\/>/);
  });

  test('export: เพิ่มได้หลายตาราง ลำดับตามเลข และลายเซ็นตามไปอยู่ตารางใหม่', () => {
    const png = { png: makePng(30, 10), pngVertical: makePng(10, 30), width: 30, height: 10 };
    const cells = {
      '0!tbl.1': 'from:0',
      '0!tbl.3': 'from:0',
      '0!title.103': 't:ตัวที่ 3',
      '0!B1009': 'sig:1',
    };
    const files = unzipSync(
      renderWorkbook({
        template: forms.template('f01'),
        form: forms.get('f01'),
        month: 11,
        year: 2569,
        cells: forms.validateCells('f01', cells).cells,
        signatures: new Map([[1, png]]),
      }),
    );
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    assert.match(sheet, /<dimension ref="A1:AH75"\/>/);
    const drawing = strFromU8(files['xl/drawings/drawing1.xml']);
    // B1009 คือช่องผู้ตรวจของสำเนาแรก (ต้นแบบอยู่แถว 9 สำเนาอยู่ต่อจากแถว 25)
    assert.match(drawing, /<xdr:row>33<\/xdr:row>/);
    assert.equal((sheet.match(/<brk /g) ?? []).length, 2);
  });

  test('ตารางที่ตัดแถวแล้วยังสำเนาได้เท่าที่เห็น และไม่ดึงแถวที่ตัดกลับมา', () => {
    const sheet = render('f04', { '3!tbl.1': 'from:4', '3!title.101': 't:Suction เครื่องที่ 4' })(4);
    assert.equal(sheet.lines.filter((t) => t.includes('แบบบันทึก')).length, 4);
    assert.ok(sheet.text.get(37).includes('Suction เครื่องที่ 4'));
    assert.ok(!sheet.lines.some((t) => t.includes('เครื่องที่ 6')));
    assert.match(sheet.xml, /<dimension ref="A1:AF47"\/>/);
    const kept = [...sheet.text.entries()].filter(([row]) => row >= 37);
    assert.equal(kept.at(-1)[1], 'ผู้ตรวจสอบ');
  });

  test('export: แก้ชื่อตารางเดิม คงข้อความอื่นในหัวกระดาษ', () => {
    const sheet = render('f04', { '0!title.2': 't:EKG ห้องฉุกเฉิน' })(1);
    assert.match(sheet.text.get(12), /^แบบบันทึกการตรวจสอบเครื่อง EKG ห้องฉุกเฉิน หน่วยงาน ตึกผู้ป่วยในหญิง ประจำเดือน พฤศจิกายน/);
    assert.match(sheet.text.get(1), /EKG เครื่องที่ 1/);
  });

  test('export: ลบตารางเดิม แถวถัดไปเลื่อนขึ้นมา', () => {
    const sheet = render('f04', { '5!block.0': 'deleted' })(6);
    assert.equal(sheet.lines.filter((t) => t.includes('แบบบันทึก')).length, 2);
    assert.ok(sheet.text.get(1).includes('เครื่องที่ 2'));
    assert.match(sheet.xml, /<dimension ref="A1:AK43"\/>/);
    const first = render('f04', { '0!block.0': 'deleted' })(1);
    assert.equal(first.lines.filter((t) => t.includes('แบบบันทึก')).length, 1);
    assert.ok(first.text.get(1).includes('เครื่องที่ 2'));
  });

  test('ลบตารางเดิมแล้วเพิ่มใหม่ ได้ตารางที่ไม่ปนกับของเดิม', () => {
    const sheet = render('f04', {
      '5!block.0': 'deleted',
      '5!block.1': 'deleted',
      '5!tbl.2': 'from:2',
      '5!title.102': 't:PATIENT MONITOR ใหม่',
      '5!B2051': 'check',
    })(6);
    assert.equal(sheet.lines.filter((t) => t.includes('แบบบันทึก')).length, 2);
    assert.ok(sheet.text.get(1).includes('เครื่องที่ 3'));
    assert.ok(sheet.text.get(21).includes('PATIENT MONITOR ใหม่'));
    assert.match(sheet.xml, /<c r="B25"[^>]*><is><t[^>]*>✓<\/t>/);
  });

  test('ทุกฟอร์มทุกชีต: เพิ่มสำเนาของทุกตาราง ติ๊กและเซ็นได้ครบ export ได้', () => {
    const png = { png: makePng(30, 10), pngVertical: makePng(10, 30), width: 30, height: 10 };
    for (const form of forms.list()) {
      for (const sheet of form.sheets) {
        const input = {};
        sheet.blocks.forEach((block, i) => {
          input[`${sheet.index}!tbl.${i + 1}`] = `from:${block.key ?? i}`;
          input[`${sheet.index}!title.${100 + i + 1}`] = `t:ชื่อใหม่ ${i + 1}`;
        });
        const layout = forms.validateCells(form.id, input).cells;
        // ช่องของสำเนาใช้ ref ของต้นแบบเลื่อนไป N * 1000
        for (const [i, block] of sheet.blocks.entries()) {
          for (const row of block.rows) {
            row.cells.forEach((ref, c) => {
              const key = `${sheet.index}!${ref.replace(/\d+$/, (n) => Number(n) + (i + 1) * 1000)}`;
              layout[key] = row.kind === 'signer' ? 'sig:1' : c % 2 ? 'cross' : 'check';
            });
          }
        }
        const { cells } = forms.validateCells(form.id, layout);
        const files = unzipSync(
          renderWorkbook({
            template: forms.template(form.id),
            form,
            month: 11,
            year: 2569,
            cells,
            signatures: new Map([[1, png]]),
          }),
        );
        const xml = strFromU8(files[`xl/worksheets/sheet${sheet.index + 1}.xml`]);
        const sign = (files[`xl/drawings/drawing${sheet.index + 1}.xml`] && strFromU8(files[`xl/drawings/drawing${sheet.index + 1}.xml`])) ?? '';
        const signers = sheet.blocks.reduce((n, b) => n + b.rows.find((r) => r.kind === 'signer').cells.length, 0);
        assert.equal((sign.match(/<xdr:pic>/g) ?? []).length, signers, `${form.id} ชีต ${sheet.index}`);
        assert.ok(!/r="[A-Z]+\d{4,}"/.test(xml), `${form.id} ชีต ${sheet.index}: เลขแถวของสำเนาต้องถูกจัดเรียงใหม่`);
        assert.equal(forms.stats(form.id, cells).signed, signers);
      }
    }
  });

  test('ใบใหม่ยกโครงตารางมาด้วย แต่ไม่ยกเครื่องหมาย', () => {
    const { cells } = forms.validateCells('f01', {
      ...clone,
      '0!title.101': 't:ตัวที่ 2',
      '0!B1005': 'check',
      '0!row.B1006': 't:รายการแก้',
      '0!x101.0.label': 't:เพิ่ม',
      '0!x101.0.0': 'check',
    });
    assert.deepEqual(forms.structure('f01', cells), {
      '0!tbl.1': 'from:0',
      '0!title.101': 't:ตัวที่ 2',
      '0!row.B1006': 't:รายการแก้',
      '0!x101.0.label': 't:เพิ่ม',
    });
  });
});

describe('เข้าสู่ระบบและสิทธิ์ผู้ตรวจ', () => {
  let server;
  let base;
  let clock = Date.parse('2026-11-01T00:00:00Z');
  const store = openStore(':memory:', { now: () => new Date(clock).toISOString() });
  const secret = 'test-only-pass';

  before(async () => {
    const auth = createAuth({ store, now: () => clock });
    server = createApp({ store, forms, auth }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}/api`;
  });
  after(() => {
    server.close();
    store.close();
  });

  const call = async (method, url, { body, session, visitor } = {}) => {
    const response = await fetch(base + url, {
      method,
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(session && { Cookie: session }),
        ...(visitor && { 'x-share-visitor': visitor }),
      },
      body: body && JSON.stringify(body),
    });
    const setCookie = response.headers.get('set-cookie') ?? '';
    return {
      status: response.status,
      setCookie,
      session: setCookie.split(';')[0],
      body: await response.json().catch(() => null),
    };
  };

  let session;

  test('ยังไม่เข้าสู่ระบบ เรียกข้อมูลไม่ได้', async () => {
    for (const url of ['/forms', '/records', '/users', '/signatures', '/export', '/signatures/1/image', '/../API/records']) {
      assert.equal((await call('GET', url)).status, 401, url);
    }
    assert.equal((await call('POST', '/records', { body: { formId: 'f01' } })).status, 401);
    assert.equal((await call('GET', '/health')).status, 200);
    assert.deepEqual((await call('GET', '/auth/me')).body, { required: true, user: null });
  });

  test('สมัครแล้วเข้าใช้ได้ด้วย cookie', async () => {
    const res = await call('POST', '/auth/register', { body: { name: '  พยาบาล  ทดสอบ ', password: secret } });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.user, { id: 1, name: 'พยาบาล ทดสอบ' });
    assert.match(res.setCookie, /HttpOnly; SameSite=Lax; Path=\/; Max-Age=2592000/);
    session = res.session;
    assert.equal((await call('GET', '/records', { session })).status, 200);
    assert.equal((await call('GET', '/auth/me', { session })).body.user.name, 'พยาบาล ทดสอบ');
    assert.ok(!JSON.stringify(store.findUser('พยาบาล ทดสอบ')).includes(secret), 'ต้องไม่เก็บรหัสจริง');
  });

  test('ชื่อซ้ำ รหัสสั้น และข้อมูลว่าง', async () => {
    const register = (body) => call('POST', '/auth/register', { body });
    assert.equal((await register({ name: 'พยาบาล ทดสอบ', password: secret })).status, 409);
    assert.equal((await register({ name: 'อีกคน', password: '123' })).status, 400);
    assert.equal((await register({ name: '   ', password: secret })).status, 400);
  });

  test('รหัสผิดเข้าไม่ได้ และถูกพักเมื่อลองหลายครั้ง', async () => {
    const login = (password, visitor = 'a') =>
      call('POST', '/auth/login', { body: { name: 'พยาบาล ทดสอบ', password }, visitor });
    assert.equal((await login(secret)).status, 200);
    for (let i = 0; i < 10; i++) assert.equal((await login('wrong-password')).status, 401);
    assert.equal((await login(secret)).status, 429);
    assert.equal((await login(secret, 'b')).status, 200, 'ผู้เข้าชมคนอื่นไม่ถูกพักด้วย');
    clock += 11 * 60 * 1000;
    assert.equal((await login(secret)).status, 200);
  });

  test('ลงชื่อได้เฉพาะบัญชีและลายเซ็นของตัวเอง โดยคงลายเซ็นเดิมของคนอื่นได้', async () => {
    const other = await call('POST', '/auth/register', { body: { name: 'ผู้ตรวจอีกคน', password: secret } });
    const upload = async (cookie) => call('POST', '/signatures', { session: cookie, body: {
      name: 'ชื่อที่ส่งจาก client', image: `data:image/png;base64,${makePng(30, 10).toString('base64')}`,
      imageVertical: `data:image/png;base64,${makePng(10, 30).toString('base64')}`,
    } });
    const own = await upload(session);
    const theirs = await upload(other.session);
    assert.equal(own.status, 201);
    assert.equal(own.body.ownerId, 1);
    assert.equal(own.body.name, 'พยาบาล ทดสอบ');
    assert.equal((await call('PATCH', `/signatures/${theirs.body.id}`, { session, body: { archived: true } })).status, 403);
    const record = await call('POST', '/records', { session, body: { formId: 'f01', month: 11, year: 2569 } });
    const save = (cells, cookie = session, baseVersion = 1) => call('PUT', `/records/${record.body.id}/cells`, {
      session: cookie, body: { cells, baseVersion },
    });
    assert.equal((await save({ '0!B9': `sig:${theirs.body.id}` })).status, 403);
    assert.equal((await save({ '0!B9': 't:ผู้ตรวจอีกคน' })).status, 403);
    const first = await save({ '0!B5': 'check', '0!B9': 't:พยาบาล ทดสอบ' });
    assert.equal(first.status, 200);
    assert.equal(first.body.stats.signed, 1);
    assert.equal(first.body.stats.unsigned, 0);
    const second = await save({ ...first.body.cells, '0!C9': `sig:${theirs.body.id}` }, other.session, first.body.version);
    assert.equal(second.status, 200);
    const third = await save({ ...second.body.cells, '0!D9': `sig:${own.body.id}` }, session, second.body.version);
    assert.equal(third.status, 200);
    await call('PATCH', `/signatures/${own.body.id}`, { session, body: { archived: true } });
    assert.equal((await save({ ...third.body.cells, '0!E9': `sig:${own.body.id}` }, session, third.body.version)).status, 403);
  });

  test('ลบลายเซ็นถาวรได้เฉพาะของตัวเองที่ลบแล้ว และไม่ทำให้ประวัติใบตรวจเสีย', async () => {
    const other = await call('POST', '/auth/register', { body: { name: 'ผู้ทดสอบลบถาวร', password: secret } });
    const image = `data:image/png;base64,${makePng(10, 10).toString('base64')}`;
    const upload = await call('POST', '/signatures', { session, body: { image, imageVertical: image } });
    const id = upload.body.id;
    assert.equal((await call('DELETE', `/signatures/${id}`, { session })).status, 409, 'ต้องลบก่อน');
    await call('PATCH', `/signatures/${id}`, { session, body: { archived: true } });
    assert.equal((await call('DELETE', `/signatures/${id}`, { session: other.session })).status, 403);
    assert.equal((await call('DELETE', `/signatures/${id}`, { session })).status, 204);
    assert.equal((await call('GET', `/signatures/${id}/image`, { session })).status, 404);
    assert.ok(!(await call('GET', '/signatures', { session })).body.some((s) => s.id === id));
    assert.equal((await call('DELETE', `/signatures/${id}`, { session })).status, 404);

    const used = await call('POST', '/signatures', { session, body: { image, imageVertical: image } });
    const usedId = used.body.id;
    const record = await call('POST', '/records', { session, body: { formId: 'f01', month: 12, year: 2569, label: 'ทดสอบลบลายเซ็น' } });
    const signed = await call('PUT', `/records/${record.body.id}/cells`, { session, body: { cells: { '0!B9': `sig:${usedId}` }, baseVersion: 1 } });
    await call('PATCH', `/signatures/${usedId}`, { session, body: { archived: true } });
    assert.equal((await call('DELETE', `/signatures/${usedId}`, { session })).status, 409);
    await call('PUT', `/records/${record.body.id}/cells`, { session, body: { cells: {}, baseVersion: signed.body.version } });
    assert.equal((await call('DELETE', `/signatures/${usedId}`, { session })).status, 409, 'ยังมีในประวัติเก่า');
    await call('DELETE', `/records/${record.body.id}`, { session });
    assert.equal((await call('DELETE', `/signatures/${usedId}`, { session })).status, 409, 'ยังมีในถังขยะ');
    assert.equal((await call('GET', `/signatures/${usedId}/image`, { session })).status, 200);
    await call('DELETE', `/records/${record.body.id}?permanent=1`, { session });
    assert.equal((await call('DELETE', `/signatures/${usedId}`, { session })).status, 204);
  });

  test('กรองตามบัญชีผู้ตรวจ รวมชื่อและลายเซ็นทุกรูปของเจ้าของ เฉพาะช่องผู้ตรวจเวอร์ชันล่าสุด', async () => {
    const other = await call('POST', '/auth/register', { body: { name: 'ผู้ตรวจกรองอีกคน', password: secret } });
    const users = await call('GET', '/users', { session });
    assert.equal(users.status, 200);
    assert.ok(users.body.every((user) => Object.keys(user).sort().join(',') === 'id,name'));
    const image = `data:image/png;base64,${makePng(10, 10).toString('base64')}`;
    const upload = async (cookie) => (await call('POST', '/signatures', { session: cookie, body: { image, imageVertical: image } })).body;
    const first = await upload(session);
    const second = await upload(session);
    const theirs = await upload(other.session);
    const create = async (label, cells, cookie = session) => {
      const record = await call('POST', '/records', { session: cookie, body: { formId: 'f01', month: 7, year: 2569, label } });
      const saved = await call('PUT', `/records/${record.body.id}/cells`, { session: cookie, body: { cells, baseVersion: 1 } });
      assert.equal(saved.status, 200);
      return saved.body;
    };
    const byName = await create('กรองชื่อ', { '0!B9': 't:พยาบาล ทดสอบ' });
    const byFirst = await create('กรองรูปแรก', { '0!B9': `sig:${first.id}` });
    const bySecond = await create('กรองรูปสอง', { '0!B9': `sig:${second.id}` });
    const byOther = await create('กรองคนอื่น', { '0!B9': `sig:${theirs.id}` }, other.session);
    await create('ชื่อในหมายเหตุช่องรายการ', { '0!B5': 't:พยาบาล ทดสอบ' });
    const historical = await create('เซ็นเฉพาะประวัติเก่า', { '0!B9': `sig:${first.id}` });
    await call('PUT', `/records/${historical.id}/cells`, { session, body: { cells: {}, baseVersion: historical.version } });
    await call('PATCH', `/signatures/${first.id}`, { session, body: { archived: true, name: 'รูปที่เปลี่ยนชื่อ' } });
    const query = '/records?month=7&year=2569&userId=';
    const found = await call('GET', query + first.ownerId, { session });
    assert.deepEqual(found.body.map((r) => r.id).sort(), [byName.id, byFirst.id, bySecond.id].sort());
    assert.deepEqual((await call('GET', query + other.body.user.id, { session })).body.map((r) => r.id), [byOther.id]);
    assert.deepEqual((await call('GET', query + '999999', { session })).body, []);
    assert.equal((await call('GET', query + 'invalid', { session })).status, 400);
    const exported = await fetch(`${base}/export?month=7&year=2569&userId=${first.ownerId}`, { headers: { Cookie: session } });
    assert.equal(exported.status, 200);
    assert.equal(Object.keys(unzipSync(new Uint8Array(await exported.arrayBuffer()))).length, 3);
    await call('DELETE', `/records/${byName.id}`, { session });
    assert.deepEqual((await call('GET', query + first.ownerId + '&deleted=1', { session })).body.map((r) => r.id), [byName.id]);
  });

  test('แสดงตำแหน่งลายเซ็นทุกเวอร์ชัน และเอาออกเฉพาะลายเซ็นนี้โดยรักษาข้อมูลอื่นและกันร่างเก่าเขียนทับ', async () => {
    const other = await call('POST', '/auth/register', { body: { name: 'ผู้ตรวจทดสอบตำแหน่ง', password: secret } });
    const image = `data:image/png;base64,${makePng(10, 10).toString('base64')}`;
    const upload = await call('POST', '/signatures', { session, body: { image, imageVertical: image } });
    const id = upload.body.id;
    const second = await call('POST', '/signatures', { session, body: { image, imageVertical: image } });
    const record = await call('POST', '/records', { session, body: { formId: 'f01', month: 6, year: 2569, label: 'ค้นหาตำแหน่ง' } });
    const recordId = record.body.id;
    const initial = { '0!tbl.1': 'from:0', '0!B1009': `sig:${id}`, '0!B5': 'check', '0!B9': `sig:${id}`, '0!C9': `sig:${second.body.id}`, '0!D9': 't:พยาบาล ทดสอบ' };
    const signed = await call('PUT', `/records/${recordId}/cells`, { session, body: { cells: initial, baseVersion: 1 } });
    await call('PUT', `/records/${recordId}/cells`, { session, body: { cells: { ...initial, '0!E9': `sig:${id}` }, baseVersion: signed.body.version } });
    assert.equal((await call('GET', `/signatures/${id}/uses`, { session: other.session })).status, 403);
    assert.equal((await call('DELETE', `/signatures/${id}/uses/${recordId}`, { session })).status, 409, 'ต้องลบลายเซ็นก่อน');
    await call('PATCH', `/signatures/${id}`, { session, body: { archived: true } });
    assert.equal((await call('DELETE', `/signatures/${id}/uses/${recordId}`, { session: other.session })).status, 403);
    const uses = (await call('GET', `/signatures/${id}/uses`, { session })).body;
    assert.equal(uses.length, 1);
    assert.equal(uses[0].recordId, recordId);
    assert.equal(uses[0].formName, forms.get('f01').name);
    assert.equal(uses[0].versions.length, 2);
    assert.ok(uses[0].versions[0].locations.some((location) => location.key === '0!B9'));
    assert.ok(uses[0].versions[0].locations.some((location) => location.key === '0!B1009'));
    const position = uses[0].versions[0].locations.find((location) => location.key === '0!B9');
    assert.match(position.label, /วันที่ 1 เวรด/);
    await call('DELETE', `/records/${recordId}`, { session });
    assert.ok((await call('GET', `/signatures/${id}/uses`, { session })).body[0].deletedAt);
    const removed = await call('DELETE', `/signatures/${id}/uses/${recordId}`, { session });
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.body, { versions: 2, cells: 5 });
    const latest = (await call('GET', `/records/${recordId}`, { session })).body;
    assert.equal(latest.version, 4);
    assert.ok(latest.deletedAt, 'ยังอยู่ในถังขยะ');
    const expected = { '0!tbl.1': 'from:0', '0!B5': 'check', '0!C9': `sig:${second.body.id}`, '0!D9': 't:พยาบาล ทดสอบ' };
    assert.deepEqual(latest.cells, expected);
    assert.equal(latest.stats.signed, 2);
    assert.equal(latest.stats.unsigned, 1);
    assert.deepEqual((await call('GET', `/records/${recordId}/versions/2`, { session })).body.cells, expected);
    assert.deepEqual((await call('GET', `/signatures/${id}/uses`, { session })).body, []);
    await call('POST', `/records/${recordId}/untrash`, { session, body: {} });
    assert.equal((await call('PUT', `/records/${recordId}/cells`, { session, body: { cells: {}, baseVersion: 3 } })).status, 409);
    assert.equal((await call('DELETE', `/signatures/${id}`, { session })).status, 204);
    const exported = await fetch(`${base}/records/${recordId}/export?version=2`, { headers: { Cookie: session } });
    assert.equal(exported.status, 200);
    const files = unzipSync(new Uint8Array(await exported.arrayBuffer()));
    assert.ok(!files[`xl/media/signature${id}.png`]);
    assert.ok(files[`xl/media/signature${second.body.id}.png`]);
  });

  test('ต่ออายุเมื่อใช้งาน หมดอายุเมื่อไม่ใช้เกิน 30 วัน และออกจากระบบได้', async () => {
    const day = 24 * 60 * 60 * 1000;
    clock += 20 * day;
    assert.ok((await call('GET', '/auth/me', { session })).body.user);
    clock += 20 * day;
    assert.equal((await call('GET', '/records', { session })).status, 200);
    clock += 31 * day;
    assert.equal((await call('GET', '/records', { session })).status, 401);

    const fresh = await call('POST', '/auth/login', { body: { name: 'พยาบาล ทดสอบ', password: secret } });
    const out = await call('POST', '/auth/logout', { body: {}, session: fresh.session });
    assert.match(out.setCookie, /Max-Age=0/);
    assert.equal((await call('GET', '/records', { session: fresh.session })).status, 401);
  });
});

describe('API', () => {
  let server;
  let base;
  const store = openStore(':memory:');

  before(async () => {
    server = createApp({ store, forms }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}/api`;
  });
  after(() => {
    server.close();
    store.close();
  });

  const call = async (method, url, body, headers = {}) => {
    const response = await fetch(base + url, {
      method,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers },
      body: body && JSON.stringify(body),
    });
    const type = response.headers.get('content-type') ?? '';
    return {
      status: response.status,
      headers: response.headers,
      body: type.includes('json')
        ? await response.json()
        : new Uint8Array(await response.arrayBuffer()),
    };
  };

  let id;
  let signatureId;

  test('สร้างบันทึก และกันสร้างซ้ำ', async () => {
    const input = { formId: 'f09', month: 11, year: 2569, label: 'เวรเช้า' };
    const created = await call('POST', '/records', input);
    assert.equal(created.status, 201);
    assert.equal(created.body.version, 1);
    id = created.body.id;
    assert.equal((await call('POST', '/records', input)).status, 409);
  });

  test('อัปโหลดลายเซ็น', async () => {
    const res = await call('POST', '/signatures', {
      name: 'พยาบาลทดสอบ',
      image: dataUrl(makePng(40, 12)),
      imageVertical: dataUrl(makePng(12, 40)),
    });
    assert.equal(res.status, 201);
    signatureId = res.body.id;
    const bad = await call('POST', '/signatures', { name: 'x', image: 'data:image/png;base64,AAAA' });
    assert.equal(bad.status, 400);
  });

  test('บันทึกสร้างเวอร์ชันใหม่ ไม่เปลี่ยนก็ไม่สร้าง และกันเขียนทับ', async () => {
    const cells = { '0!B5': 'check', '0!C5': 'cross', '0!B14': `sig:${signatureId}` };
    const saved = await call('PUT', `/records/${id}/cells`, { cells, baseVersion: 1 });
    assert.equal(saved.body.version, 2);
    assert.deepEqual(saved.body.stats, { checks: 1, crosses: 1, signed: 1, unsigned: 1, days: 2 });
    const same = await call('PUT', `/records/${id}/cells`, { cells, baseVersion: 2 });
    assert.equal(same.body.created, false);
    const stale = await call('PUT', `/records/${id}/cells`, { cells: {}, baseVersion: 1 });
    assert.equal(stale.status, 409);
  });

  test('ปฏิเสธช่องหรือค่าที่ไม่ถูกต้อง', async () => {
    for (const cells of [{ '0!ZZ1': 'check' }, { '0!B14': 'check' }, { '0!B5': 'sig:1' }, { '0!B14': 'sig:999' }]) {
      const res = await call('PUT', `/records/${id}/cells`, { cells, baseVersion: 2 });
      assert.ok([400, 404].includes(res.status), JSON.stringify(cells));
    }
  });

  test('ค้นหาและกรอง', async () => {
    const find = async (query) => (await call('GET', `/records?${query}`)).body.length;
    assert.equal(await find(`q=${encodeURIComponent('suction พฤศจิกายน')}`), 1);
    assert.equal(await find('q=zzz'), 0);
    assert.equal(await find('status=issues'), 1);
    assert.equal(await find('status=empty'), 0);
    assert.equal(await find(`signatureId=${signatureId}&month=11&year=2569`), 1);
    assert.equal(await find('month=10'), 0);
  });

  test('ดูและกู้คืนเวอร์ชันก่อนหน้า', async () => {
    assert.equal((await call('GET', `/records/${id}/versions`)).body.length, 2);
    assert.deepEqual((await call('GET', `/records/${id}/versions/1`)).body.cells, {});
    const restored = await call('POST', `/records/${id}/versions/1/restore`, {});
    assert.equal(restored.body.version, 3);
    assert.deepEqual(restored.body.cells, {});
  });

  test('export ไฟล์เดียว เวอร์ชันเก่า และหลายไฟล์', async () => {
    const old = await call('GET', `/records/${id}/export?version=2&signature=tall`);
    assert.equal(old.status, 200);
    assert.match(decodeURIComponent(old.headers.get('content-disposition')), /เวอร์ชัน 2/);
    const files = unzipSync(old.body);
    assert.ok(files[`xl/media/signature${signatureId}v.png`]);
    const tallSheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    assert.match(tallSheet, /<row [^>]*r="14"[^>]*ht="64"/);
    const scale = Number(/<pageSetup [^>]*scale="(\d+)"/.exec(tallSheet)[1]);
    assert.ok(scale < 100 && scale > 50, `สเกลการพิมพ์ต้องย่อลงพอดี ได้ ${scale}`);

    const unsigned = unzipSync((await call('GET', `/records/${id}/export?version=2&signature=none`)).body);
    assert.ok(!Object.keys(unsigned).some((name) => name.startsWith('xl/media/')));

    const zip = await call('GET', '/export?signature=fit');
    assert.equal(Object.keys(unzipSync(zip.body)).length, 1);
  });

  test('ลบ กู้คืน และลบถาวร', async () => {
    assert.equal((await call('DELETE', `/records/${id}?permanent=1`)).status, 409);
    await call('DELETE', `/records/${id}`);
    assert.equal((await call('GET', '/records')).body.length, 0);
    assert.equal((await call('GET', '/records?deleted=1')).body.length, 1);
    await call('POST', `/records/${id}/untrash`, {});
    assert.equal((await call('GET', '/records')).body.length, 1);
    await call('DELETE', `/records/${id}`);
    assert.equal((await call('DELETE', `/records/${id}?permanent=1`)).status, 204);
    assert.equal((await call('GET', `/records/${id}`)).status, 404);
  });

  test('ใบใหม่ยกรายการจากใบก่อน โดยไม่ยกเครื่องหมาย', async () => {
    const first = (await call('POST', '/records', { formId: 'f10', month: 1, year: 2569 })).body;
    const cells = { '0!row.E6': 'deleted', '0!row.D5': 't:ชื่อใหม่', '0!x0.0.label': 't:เพิ่ม', '0!x0.0.0': 'check' };
    const valid = Object.fromEntries(Object.entries(cells).filter(([key]) => key !== '0!row.E6'));
    await call('PUT', `/records/${first.id}/cells`, { cells: valid, baseVersion: 1 });
    const next = (await call('POST', '/records', { formId: 'f10', month: 2, year: 2569 })).body;
    assert.deepEqual((await call('GET', `/records/${next.id}`)).body.cells, {
      '0!row.D5': 't:ชื่อใหม่',
      '0!x0.0.label': 't:เพิ่ม',
    });
    assert.equal(next.stats.days, 0);
  });

  test('ตารางที่เพิ่ม ลบ และแก้ชื่อ ถูกบันทึกในฐานข้อมูลและยกไปใบใหม่', async () => {
    const first = (await call('POST', '/records', { formId: 'f04', month: 3, year: 2569 })).body;
    const source = forms.get('f04').sheets.find((s) => s.index === 3).blocks[2].rows[0].cells[0];
    const cells = {
      '3!tbl.1': 'from:4',
      '3!title.101': 't:Suction เครื่องที่ 4',
      [`3!${source.replace(/\d+$/, (n) => Number(n) + 1000)}`]: 'check',
      '3!block.2': 'deleted',
      '3!title.0': 't:Suction ชั้น 1',
    };
    const saved = await call('PUT', `/records/${first.id}/cells`, { cells, baseVersion: 1 });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.cells, cells);
    assert.equal(saved.body.stats.checks, 1);
    assert.deepEqual((await call('GET', `/records/${first.id}`)).body.cells, cells);

    const bad = await call('PUT', `/records/${first.id}/cells`, {
      cells: { '3!block.0': 'deleted', '3!block.2': 'deleted', '3!block.4': 'deleted' },
      baseVersion: saved.body.version,
    });
    assert.equal(bad.status, 400);

    const next = (await call('POST', '/records', { formId: 'f04', month: 4, year: 2569 })).body;
    assert.deepEqual((await call('GET', `/records/${next.id}`)).body.cells, {
      '3!tbl.1': 'from:4',
      '3!title.101': 't:Suction เครื่องที่ 4',
      '3!block.2': 'deleted',
      '3!title.0': 't:Suction ชั้น 1',
    });
    const file = await call('GET', `/records/${first.id}/export`);
    assert.equal(file.status, 200);
  });

  test('ลบลายเซ็นแล้วรูปยังอยู่สำหรับบันทึกเก่า', async () => {
    const res = await call('PATCH', `/signatures/${signatureId}`, { archived: true });
    assert.equal(res.body.archived, true);
    assert.equal((await call('GET', `/signatures/${signatureId}/image`)).status, 200);
  });

  test('createApp ที่ไม่ส่ง auth ใช้ได้สำหรับชุดทดสอบแบบไม่ยืนยันตัวตน', async () => {
    assert.deepEqual((await call('GET', '/auth/me')).body, { required: false, user: null });
  });

  test('ปฏิเสธคำขอจากเว็บภายนอก', async () => {
    const res = await call('GET', '/records', undefined, { Origin: 'https://example.com' });
    assert.equal(res.status, 403);
    const form = await fetch(`${base}/records`, { method: 'POST', body: 'a=1' });
    assert.equal(form.status, 415);
  });
});
