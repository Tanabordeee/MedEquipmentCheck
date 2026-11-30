import http from 'node:http';

// Google Sheets จำลอง: เก็บตารางเป็นอาร์เรย์ในหน่วยความจำ รองรับเฉพาะ endpoint ที่แอปใช้
export function fakeGoogle() {
  const tabs = new Map(); const log = []; const state = { failUpdates: 0 };
  const parse = (range) => {
    const [title, cells] = range.split('!'); const name = title.replace(/^'|'$/g, '');
    const [from, to] = cells.split(':'); const at = (cell) => { const m = /^([A-Z]+)(\d*)$/.exec(cell); return { col: [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1, row: m[2] ? Number(m[2]) : null }; };
    return { name, from: at(from), to: to ? at(to) : null };
  };
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://x'); const send = (code, json) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (url.pathname === '/token') return send(200, { access_token: 'test-token', expires_in: 3600 });
      if (req.headers.authorization !== 'Bearer test-token') return send(401, { error: { message: 'no token' } });
      const op = url.pathname.replace(/^\/v4\/spreadsheets\/[^/:]+/, '');
      log.push(op || 'get');
      if (op === '' && req.method === 'GET') return send(200, { sheets: [...tabs.keys()].map((title) => ({ properties: { title } })) });
      if (op === ':batchUpdate') { for (const r of JSON.parse(body).requests) tabs.set(r.addSheet.properties.title, []); return send(200, {}); }
      if (op === '/values:batchGet') {
        return send(200, { valueRanges: url.searchParams.getAll('ranges').map((range) => {
          const { name, from, to } = parse(range); const grid = tabs.get(name) ?? [];
          if (!to && from.row) { const v = grid[from.row - 1]?.[from.col]; return v === undefined || v === '' ? {} : { values: [[v]] }; }
          const rows = grid.map((row) => { const copy = [...row]; while (copy.length && copy.at(-1) === '') copy.pop(); return copy; });
          while (rows.length && !rows.at(-1).length) rows.pop();
          return { values: rows };
        }) });
      }
      if (op === '/values:batchUpdate') {
        if (state.failUpdates > 0) { state.failUpdates--; return send(500, { error: { message: 'boom' } }); }
        const { data } = JSON.parse(body); log.push({ writes: data.map((d) => d.range) });
        for (const { range, values } of data) {
          const { name, from } = parse(range); const grid = tabs.get(name);
          values.forEach((row, i) => { const target = (grid[from.row - 1 + i] ??= []); row.forEach((cell, j) => { target[from.col + j] = cell; }); });
        }
        return send(200, {});
      }
      send(404, { error: { message: `unknown ${op}` } });
    });
  });
  return { tabs, log, state, server };
}


// รันเดี่ยว ๆ เพื่อทดสอบแอปทั้งตัวโดยไม่ต้องมี Google จริง: node test/fake-google.js 4999
if (process.argv[1]?.endsWith('fake-google.js')) {
  const google = fakeGoogle();
  google.server.listen(Number(process.argv[2] || 4999), '127.0.0.1', () => console.log('fake google ready'));
  process.on('SIGTERM', () => process.exit(0));
}
