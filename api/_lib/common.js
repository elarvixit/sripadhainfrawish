/* Shared helpers for the Vercel Functions in /api.
   Files under api/_lib are not exposed as endpoints.

   Storage: a private Vercel Blob store (BLOB_READ_WRITE_TOKEN is set by Vercel).
     submissions/<type>/<timestamp>-<id>.json   one file per form submission
     admin/credentials.json                     the admin's own password hash (after the first reset)

   Admin login:
     ADMIN_EMAIL             the admin's email address (Vercel env var)
     ADMIN_DEFAULT_PASSWORD  first-time password (Vercel env var). It works only until the admin
                             sets their own password from the dashboard; after that it is ignored. */

import crypto from 'node:crypto';
import { get, put } from '@vercel/blob';

/* STORAGE_PREFIX keeps local test runs (e.g. "local-test/") out of the live data; unset in production. */
export const PREFIX = (process.env.STORAGE_PREFIX || '').replace(/^\/+/, '');
export const CRED_PATH = PREFIX + 'admin/credentials.json';
export const SUBMISSIONS = PREFIX + 'submissions/';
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

/* ---------- blob json ---------- */
export async function readJson(pathname) {
  const r = await get(pathname, { access: 'private', useCache: false });
  if (!r || !r.stream) return null;
  const text = await new Response(r.stream).text();
  try { return JSON.parse(text); } catch { return null; }
}

export async function writeJson(pathname, data, { overwrite = false } = {}) {
  return put(pathname, JSON.stringify(data), {
    access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: overwrite
  });
}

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

export function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

/* ---------- admin config ---------- */
export function adminConfig() {
  return {
    email: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
    defaultPassword: process.env.ADMIN_DEFAULT_PASSWORD || ''
  };
}

/* The stored credential record, or null while the admin still uses the default password. */
export async function loadCredentials() {
  return readJson(CRED_PATH);
}

/* A short fingerprint of the active password: changing the password signs out every old session. */
export function credVersion(cred) {
  return cred ? crypto.createHash('sha256').update(cred.hash).digest('base64url').slice(0, 12) : 'default';
}

/* ---------- signed session cookie ---------- */
function sessionKey() {
  const seed = process.env.SESSION_SECRET || process.env.BLOB_READ_WRITE_TOKEN || '';
  if (!seed) throw new Error('No session key available');
  return crypto.createHash('sha256').update('sripadha-admin-session|' + seed).digest();
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', sessionKey()).update(body).digest('base64url');
  return body + '.' + mac;
}

function unsign(token) {
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const want = crypto.createHmac('sha256', sessionKey()).update(body).digest('base64url');
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
}

function isLocal(req) {
  const host = String(req.headers.host || '');
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

export function setSession(req, res, email, version) {
  const token = sign({ e: email, v: version, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS });
  const secure = isLocal(req) ? '' : '; Secure';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_SECONDS}${secure}`);
}

export function clearSession(req, res) {
  const secure = isLocal(req) ? '' : '; Secure';
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

function readCookie(req) {
  const raw = String(req.headers.cookie || '');
  const m = raw.split(/;\s*/).find(c => c.startsWith(COOKIE + '='));
  return m ? m.slice(COOKIE.length + 1) : '';
}

/* Returns { email, cred, usingDefault } for a valid session, otherwise sends 401 and returns null. */
export async function requireAdmin(req, res) {
  const s = unsign(readCookie(req));
  const cfg = adminConfig();
  if (!s || !cfg.email || s.e !== cfg.email || s.exp < Date.now() / 1000) {
    send(res, 401, { error: 'Not signed in' });
    return null;
  }
  const cred = await loadCredentials();
  if (s.v !== credVersion(cred)) { clearSession(req, res); send(res, 401, { error: 'Session expired' }); return null; }
  return { email: cfg.email, cred, usingDefault: !cred };
}
