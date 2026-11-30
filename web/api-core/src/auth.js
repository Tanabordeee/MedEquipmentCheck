/**
 * บัญชีผู้ใช้และการเข้าสู่ระบบ ใช้ทั้งในเครื่องและชุดที่แชร์ให้คนอื่นลอง
 *
 * - รหัสผ่านเก็บเป็นค่า scrypt พร้อม salt ไม่เก็บตัวรหัส
 * - session เป็น cookie แบบ HttpOnly ฐานข้อมูลเก็บเฉพาะค่าแฮชของ token
 * - ต่ออายุอัตโนมัติทุกครั้งที่เปิดเว็บ
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError, badRequest, conflict } from './errors.js';

const COOKIE = 'check_session';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_NAME = 40;
const MIN_PASSWORD = 6;
const MAX_PASSWORD = 128;
const MAX_USERS = 500;
const WINDOW_MS = 10 * 60 * 1000;
const LIMITS = { login: 10, register: 20 };

const derive = promisify(scrypt);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const tooMany = () => new AppError(429, 'ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่');
const wrong = () => new AppError(401, 'ชื่อหรือรหัสไม่ถูกต้อง');

const tokenFrom = (req) =>
  new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`).exec(req.get('cookie') ?? '')?.[1];

const cookie = (token, maxAge) =>
  `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(maxAge / 1000)}`;

function credentials(body) {
  const name = typeof body?.name === 'string' ? body.name.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!name) throw badRequest('กรุณาใส่ชื่อ');
  if (name.length > MAX_NAME) throw badRequest(`ชื่อยาวเกิน ${MAX_NAME} ตัวอักษร`);
  if (password.length > MAX_PASSWORD) throw badRequest('รหัสยาวเกินไป');
  return { name, key: name.toLowerCase(), password };
}

export function createAuth({ store, now = Date.now, registrationCode = process.env.REGISTRATION_CODE ?? '' }) {
  const attempts = new Map();

  /** นับความพยายามต่อผู้เข้าชม ด่านแชร์เป็นผู้ระบุ x-share-visitor */
  function limiter(kind, req, extra = '') {
    const key = `${kind}:${req.get('x-share-visitor') ?? req.socket.remoteAddress}:${extra}`;
    const entry = attempts.get(key);
    const live = entry && entry.until > now() ? entry : { count: 0, until: now() + WINDOW_MS };
    if (live.count >= LIMITS[kind]) throw tooMany();
    return {
      hit: () => attempts.set(key, { count: live.count + 1, until: live.until }),
      clear: () => attempts.delete(key),
    };
  }

  const expiry = () => new Date(now() + SESSION_MS).toISOString();

  function issueSession(user) {
    const token = randomBytes(32).toString('base64url');
    store.createSession({ tokenHash: sha256(token), userId: user.id, expiresAt: expiry() });
    return token;
  }

  const accountEvent = (user) => ({ entityType: 'account', entityId: user.id, entityName: `บัญชี ${user.name}` });
  function sendSession(res, user, token) {
    res.set('Set-Cookie', cookie(token, SESSION_MS));
    res.json({ required: true, user: { id: user.id, name: user.name } });
  }

  function sessionUser(req) {
    const token = tokenFrom(req);
    return token ? store.findSessionUser(sha256(token), new Date(now()).toISOString()) : null;
  }

  return {
    /** ทุกคำสั่งต้องเข้าสู่ระบบ ยกเว้นการตรวจสถานะโปรแกรมและคำสั่งบัญชี */
    guard(req, res, next) {
      req.user = sessionUser(req);
      if (/^\/api\/(?:health$|auth\/|connection(?:\/|$))/i.test(req.path) || req.user) return next();
      res.status(401).json({ error: 'กรุณาเข้าสู่ระบบ' });
    },

    /** สถานะปัจจุบัน พร้อมต่ออายุ session */
    me(req, res) {
      const user = sessionUser(req);
      if (user) {
        const token = tokenFrom(req);
        store.extendSession(sha256(token), expiry(), 24 * 60 * 60 * 1000);
        res.set('Set-Cookie', cookie(token, SESSION_MS));
      }
      res.json({ required: true, user: user ? { id: user.id, name: user.name } : null });
    },

    async register(req, res) {
      const limit = limiter('register', req);
      // เมื่อเปิดใช้งานบนอินเทอร์เน็ตตั้ง REGISTRATION_CODE เพื่อให้เฉพาะคนที่ได้รับรหัสเชิญสมัครได้
      if (registrationCode) {
        const given = Buffer.from(typeof req.body?.code === 'string' ? req.body.code.trim() : '');
        const wanted = Buffer.from(registrationCode);
        if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) { limit.hit(); throw new AppError(403, 'รหัสเชิญไม่ถูกต้อง'); }
      }
      const { name, key, password } = credentials(req.body);
      if (password.length < MIN_PASSWORD) throw badRequest(`รหัสต้องมีอย่างน้อย ${MIN_PASSWORD} ตัว`);
      limit.hit();
      if (store.countUsers() >= MAX_USERS) throw conflict('จำนวนบัญชีเต็มแล้ว');
      const salt = randomBytes(16).toString('hex');
      const hash = (await derive(password, salt, 64)).toString('hex');
      const result = store.withAudit(null, 'account.register', () => {
        const user = store.createUser({ name, key, hash, salt });
        if (!user) throw conflict('ชื่อนี้มีคนใช้แล้ว');
        return { user, token: issueSession(user) };
      }, ({ user }) => ({ ...accountEvent(user), actorId: user.id, actorName: user.name }));
      sendSession(res, result.user, result.token);
    },

    async login(req, res) {
      const { key, password } = credentials(req.body);
      const limit = limiter('login', req, key);
      const user = store.findUser(key);
      // คำนวณแฮชเสมอ เวลาที่ใช้จึงไม่บอกว่ามีชื่อนี้หรือไม่
      const hash = await derive(password, user?.salt ?? 'no-such-user', 64);
      if (!user || !timingSafeEqual(hash, Buffer.from(user.hash, 'hex'))) {
        limit.hit();
        store.addAudit(null, 'auth.login_failed', {
          actorName: 'ผู้ไม่ผ่านการยืนยันตัวตน', entityType: 'account', entityName: `พยายามเข้าสู่ระบบ ${key}`,
          details: { attemptedName: key, reason: 'ชื่อหรือรหัสไม่ถูกต้อง' },
        });
        throw wrong();
      }
      limit.clear();
      const token = store.withAudit(user, 'auth.login', () => issueSession(user), () => accountEvent(user));
      sendSession(res, user, token);
    },

    logout(req, res) {
      const token = tokenFrom(req);
      const user = sessionUser(req);
      store.withAudit(user, 'auth.logout', () => { if (token) store.deleteSession(sha256(token)); }, () => user ? accountEvent(user) : null);
      res.set('Set-Cookie', cookie('', 0));
      res.json({ required: true, user: null });
    },
  };
}
