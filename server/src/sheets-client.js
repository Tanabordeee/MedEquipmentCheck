/**
 * ตัวเรียก Google Sheets API แบบเบา ไม่ใช้ googleapis เพื่อให้ cold start บน Vercel เร็ว
 * ยืนยันตัวตนด้วย service account (JWT RS256) ผ่าน node:crypto
 */
import { createSign } from 'node:crypto';

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const b64url = (input) => Buffer.from(input).toString('base64url');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class SheetsError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export function createSheetsClient({
  spreadsheetId, clientEmail, privateKey,
  fetchImpl = fetch, apiBase = 'https://sheets.googleapis.com', tokenUrl = 'https://oauth2.googleapis.com/token',
  now = Date.now, retries = 4, retryDelayMs = 400,
}) {
  if (!spreadsheetId || !clientEmail || !privateKey) throw new Error('ตั้งค่า Google Sheet ไม่ครบ (GOOGLE_SHEET_ID, GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY)');
  const key = privateKey.replace(/\\n/g, '\n');
  let token = null, expiresAt = 0, pending = null;

  async function accessToken() {
    if (token && now() < expiresAt - 60000) return token;
    pending ??= (async () => {
      const issued = Math.floor(now() / 1000);
      const claim = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: clientEmail, scope: SCOPE, aud: tokenUrl, iat: issued, exp: issued + 3600 }))}`;
      const signature = createSign('RSA-SHA256').update(claim).sign(key).toString('base64url');
      const response = await fetchImpl(tokenUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${claim}.${signature}` }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.access_token) throw new SheetsError(`ขอสิทธิ์เข้า Google ไม่สำเร็จ: ${body.error_description ?? body.error ?? response.status}`, response.status);
      token = body.access_token; expiresAt = now() + (body.expires_in ?? 3600) * 1000;
      return token;
    })().finally(() => { pending = null; });
    return pending;
  }

  async function call(method, pathAndQuery, body) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const response = await fetchImpl(`${apiBase}/v4/spreadsheets/${spreadsheetId}${pathAndQuery}`, {
          method, headers: { Authorization: `Bearer ${await accessToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
        if (response.ok) return response.json();
        const detail = await response.json().catch(() => ({}));
        const message = detail.error?.message ?? `HTTP ${response.status}`;
        if (response.status === 401) token = null;
        // 429 = เกินโควตาต่อนาที ลองใหม่ด้วยการรอเพิ่มขึ้น
        if (![401, 429, 500, 502, 503, 504].includes(response.status)) throw new SheetsError(`Google Sheet: ${message}`, response.status);
        lastError = new SheetsError(`Google Sheet: ${message}`, response.status);
      } catch (error) {
        if (error instanceof SheetsError && ![401, 429, 500, 502, 503, 504].includes(error.status)) throw error;
        lastError = error;
      }
      if (attempt < retries) await sleep(retryDelayMs * 2 ** attempt);
    }
    throw lastError;
  }

  const range = (value) => encodeURIComponent(value);
  return {
    async titles() {
      const info = await call('GET', '?fields=sheets.properties.title');
      return (info.sheets ?? []).map((sheet) => sheet.properties.title);
    },
    addTabs: (titles) => call('POST', ':batchUpdate', { requests: titles.map((title) => ({ addSheet: { properties: { title } } })) }),
    async batchGet(ranges) {
      const query = ranges.map((r) => `ranges=${range(r)}`).join('&');
      const result = await call('GET', `/values:batchGet?${query}&valueRenderOption=UNFORMATTED_VALUE&majorDimension=ROWS`);
      return (result.valueRanges ?? []).map((item) => item.values ?? []);
    },
    batchUpdate: (data) => call('POST', '/values:batchUpdate', { valueInputOption: 'RAW', data }),
    batchClear: (ranges) => call('POST', '/values:batchClear', { ranges }),
  };
}
