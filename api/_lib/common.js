/* Shared helpers for the Vercel Functions in /api.
   Files under api/_lib are not exposed as endpoints.

   Storage: Supabase tables (see api/_lib/db.js and supabase/migrations/002_*.sql)
     sripadhainfrawish_enquiries          one row per form submission
     sripadhainfrawish_admin_credentials  the admin's own password hash (after the first reset)

   Admin login (Vercel env vars):
     ADMIN_EMAIL             the admin's email address
     ADMIN_DEFAULT_PASSWORD  first-time password. It works only until the admin sets their own
                             password from the dashboard; after that it is ignored.
     SESSION_SECRET          long random string used to sign the login cookie */

import crypto from 'node:crypto';
import { db, T_ADMIN, DATA_ENV } from './db.js';

const COOKIE = 'sr_admin';
const SESSION_SECONDS = 8 * 60 * 60;

/* ---------- small http helpers ---------- */
export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function onlyMethods(req, res, methods) {
  if (methods.includes(req.method)) return true;
  res.setHeader('Allow', methods.join(', '));
  send(res, 405, { error: 'Method not allowed' });
  return false;
}

/* JSON bodies only: blocks plain HTML-form cross-site posts. */
export function jsonBody(req, res) {
  const ct = String(req.headers['content-type'] || '');
  if (!ct.includes('application/json')) { send(res, 415, { error: 'Expected JSON' }); return null; }
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) { send(res, 400, { error: 'Invalid body' }); return null; }
  return b;
}

export const clean = (v, max = 200) =>
  (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- passwords (scrypt) ---------- */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return { algo: 'scrypt', salt: salt.toString('base64'), hash: hash.toString('base64') };
}

export function verifyPassword(password, rec) {
  if (!rec || rec.algo !== 'scrypt') return false;
  const want = Buffer.from(rec.hash, 'base64');
  const got = crypto.scryptSync(password, Buffer.from(rec.salt, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(want, got);
}

/* A first (temporary) password is kept locked (AES-256-GCM, key from SESSION_SECRET) so the admin can
   send it to the investor again. It is never stored as plain text, and it is wiped once the investor
   sets their own password. */
function tempKey() {
  const seed = process.env.SESSION_SECRET || '';
  if (seed.length < 32) throw new Error('SESSION_SECRET is missing or shorter than 32 characters');
  return crypto.createHash('sha256').update('sripadha-first-password|' + DATA_ENV + '|' + seed).digest();
}
export function lockSecret(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', tempKey(), iv);
  const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return 'v1.' + [iv, c.getAuthTag(), body].map(b => b.toString('base64url')).join('.');
}
export function unlockSecret(blob) {
  try {
    const [v, iv, tag, body] = String(blob || '').split('.');
    if (v !== 'v1' || !iv || !tag || !body) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', tempKey(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}

export function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

/* ---------- admin config + stored password ---------- */
export function adminConfig() {
  return {
    email: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
    defaultPassword: process.env.ADMIN_DEFAULT_PASSWORD || ''
  };
}

/* The stored credential record for this environment, or null while the default password is in use. */
export async function loadCredentials() {
  const rows = await db('GET', `${T_ADMIN}?select=algo,salt,hash,updated_at&env=eq.${DATA_ENV}&limit=1`);
  const r = rows && rows[0];
  return r ? { algo: r.algo, salt: r.salt, hash: r.hash, updatedAt: r.updated_at } : null;
}

export async function saveCredentials(rec) {
  await db('POST', `${T_ADMIN}?on_conflict=env`,
    { env: DATA_ENV, algo: rec.algo, salt: rec.salt, hash: rec.hash, updated_at: new Date().toISOString() },
    { Prefer: 'resolution=merge-duplicates,return=minimal' });
}

/* A short fingerprint of the active password: changing the password signs out every old session. */
export function credVersion(cred) {
  return cred ? crypto.createHash('sha256').update(cred.hash).digest('base64url').slice(0, 12) : 'default';
}

/* ---------- signed session cookies (admin: sr_admin, investors: sr_user) ---------- */
function sessionKey(purpose) {
  const seed = process.env.SESSION_SECRET || '';
  if (seed.length < 32) throw new Error('SESSION_SECRET is missing or shorter than 32 characters');
  return crypto.createHash('sha256').update(`sripadha-${purpose}-session|` + DATA_ENV + '|' + seed).digest();
}

function sign(payload, purpose) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', sessionKey(purpose)).update(body).digest('base64url');
  return body + '.' + mac;
}

function unsign(token, purpose) {
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const want = crypto.createHmac('sha256', sessionKey(purpose)).update(body).digest('base64url');
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch { return null; }
}

function isLocal(req) {
  const host = String(req.headers.host || '');
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

function cookieHeader(req, name, value, maxAge, sameSite = 'Strict') {
  const secure = isLocal(req) ? '' : '; Secure';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${maxAge}${secure}`;
}

function readCookie(req, name) {
  const raw = String(req.headers.cookie || '');
  const m = raw.split(/;\s*/).find(c => c.startsWith(name + '='));
  return m ? m.slice(name.length + 1) : '';
}

export function setSession(req, res, email, version) {
  const token = sign({ e: email, v: version, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS }, 'admin');
  res.setHeader('Set-Cookie', cookieHeader(req, COOKIE, token, SESSION_SECONDS));
}

export function clearSession(req, res) {
  res.setHeader('Set-Cookie', cookieHeader(req, COOKIE, '', 0));
}

/* investor sessions */
const USER_COOKIE = 'sr_user';
const USER_SESSION_SECONDS = 12 * 60 * 60;
export function setUserSession(req, res, userId, version) {
  const token = sign({ u: userId, v: version, exp: Math.floor(Date.now() / 1000) + USER_SESSION_SECONDS }, 'user');
  res.setHeader('Set-Cookie', cookieHeader(req, USER_COOKIE, token, USER_SESSION_SECONDS, 'Lax'));
}
/* investor cookie is SameSite=Lax so a portal link opened in a new tab stays signed in.
   Re-issue an existing (older, Strict) cookie as Lax with its remaining lifetime. */
export function touchUserSession(req, res, s) {
  const left = s.exp - Math.floor(Date.now() / 1000);
  if (left > 0) res.setHeader('Set-Cookie', cookieHeader(req, USER_COOKIE, readCookie(req, USER_COOKIE), left, 'Lax'));
}
export function clearUserSession(req, res) {
  res.setHeader('Set-Cookie', cookieHeader(req, USER_COOKIE, '', 0, 'Lax'));
}
export function readUserSession(req) {
  return unsign(readCookie(req, USER_COOKIE), 'user');
}

/* ---------- mobile numbers: stored as digits, Indian numbers as their 10 digits ---------- */
/* One investor's survey numbers, as the separate survey numbers they are.
   "139-13,14,18" is ONE survey number (139, parts 13, 14 and 18), exactly as it is written in the sheet;
   "45/2, 46/1A" are two. A piece with no "-" or "/" belongs to the survey number before it.
   Different survey numbers of one investor are kept apart with ";" ("53-3; 139-4, 11, 12, 15"). */
export const surveyGroups = s => String(s || '').split(/[;\n]+/).flatMap(chunk => {
  const out = [];
  chunk.split(',').map(x => x.trim()).filter(Boolean).forEach(t => {
    const last = out[out.length - 1];
    if (/[-\/]/.test(t) || !last || !/[-\/]/.test(last[0])) out.push([t]); else last.push(t);
  });
  return out.map(g => g.join(', '));
});

export function normalizeMobile(v) {
  let d = String(v || '').replace(/\D/g, '').replace(/^00/, '');           // 00971… is the same as +971…
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[0-9]{6,15}$/.test(d) ? d : '';
}

/* Returns { email, cred, usingDefault } for a valid session, otherwise sends 401 and returns null. */
export async function requireAdmin(req, res) {
  const s = unsign(readCookie(req, COOKIE), 'admin');
  const cfg = adminConfig();
  if (!s || !cfg.email || s.e !== cfg.email) {
    send(res, 401, { error: 'Not signed in' });
    return null;
  }
  const cred = await loadCredentials();
  if (s.v !== credVersion(cred)) { clearSession(req, res); send(res, 401, { error: 'Session expired' }); return null; }
  return { email: cfg.email, cred, usingDefault: !cred };
}

/* Admin who has already replaced the default password — required for every data screen. */
export async function requireAdminReady(req, res) {
  const s = await requireAdmin(req, res);
  if (!s) return null;
  if (s.usingDefault) { send(res, 403, { error: 'Please set a new password first.', mustReset: true }); return null; }
  return s;
}

/* Strong-enough new password (shared by admin and investor password changes). */
export function passwordProblem(next, current, defaultPassword) {
  if (typeof next !== 'string' || next.length < 8 || next.length > 200) return 'New password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) return 'Use both letters and numbers in the new password.';
  if (next === current) return 'The new password must be different from the current one.';
  if (defaultPassword && safeEqual(next, defaultPassword)) return 'Do not reuse the default password.';
  return '';
}

export const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));

/* Wraps a handler so setup problems (missing keys, tables not created) give a clear 503, not a crash. */
export function withErrors(handler) {
  return async (req, res) => {
    try { return await handler(req, res); }
    catch (err) {
      console.error(err);
      if (res.headersSent) return;
      const setup = /not configured|SESSION_SECRET|PGRST205|does not exist|42P01/.test(String(err.message));
      send(res, setup ? 503 : 500, { error: setup ? 'The server is not fully set up yet. Please try again later.' : 'Something went wrong. Please try again.' });
    }
  };
}
