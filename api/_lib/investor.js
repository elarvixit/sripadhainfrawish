/* Investor (portal user) helpers.
   USER_DEFAULT_PASSWORD (Vercel env var) is the first-time password for every new investor.
   It only works until that investor sets their own password. */
import crypto from 'node:crypto';
import { send, readUserSession, clearUserSession } from './common.js';
import { db, T_USERS, DATA_ENV } from './db.js';

export const userDefaultPassword = () => process.env.USER_DEFAULT_PASSWORD || '';

/* Fingerprint of the investor's current password: changing or resetting it ends old sessions. */
export const userVersion = u => (u.password_hash ? crypto.createHash('sha256').update(u.password_hash).digest('base64url').slice(0, 12) : 'default');

export async function findUserByMobile(mobile) {
  const [u] = await db('GET', `${T_USERS}?select=id,name,mobile,email,active,password_salt,password_hash&mobile=eq.${mobile}&env=eq.${DATA_ENV}&limit=1`);
  return u || null;
}

/* Returns the signed-in, active investor ({ id, name, ..., usingDefault }) or sends 401. */
export async function requireUser(req, res) {
  const s = readUserSession(req);
  if (!s) { send(res, 401, { error: 'Not signed in' }); return null; }
  const [u] = await db('GET', `${T_USERS}?select=id,name,mobile,email,active,password_salt,password_hash&id=eq.${s.u}&env=eq.${DATA_ENV}&limit=1`);
  if (!u || !u.active || s.v !== userVersion(u)) { clearUserSession(req, res); send(res, 401, { error: 'Session expired' }); return null; }
  return { ...u, usingDefault: !u.password_hash };
}
