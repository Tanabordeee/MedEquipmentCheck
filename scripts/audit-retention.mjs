import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../server/src/store.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = openStore(path.join(process.env.DATA_DIR || path.join(root, 'data'), 'app.db'));
try { console.log(JSON.stringify({ at: new Date().toISOString(), ...store.runAuditRetention() })); }
finally { store.close(); }
