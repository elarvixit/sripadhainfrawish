/* Investor (portal user) helpers.
   The admin sets each investor's password in /admin and shares it with them.
   password_set_at is null while the investor still has to replace that password with their own
   (when the admin ticked "must change at first sign-in"). */
import crypto from 'node:crypto';
import { send, readUserSession, clearUserSession, touchUserSession, verifyPassword } from './common.js';
import { db, T_USERS, DATA_ENV } from './db.js';

const COLS = 'id,name,mobile,email,survey_number,active,password_salt,password_hash,password_set_at';

/* Fingerprint of the investor's current password: changing or resetting it ends old sessions. */
export const userVersion = u => (u.password_hash ? crypto.createHash('sha256').update(u.password_hash).digest('base64url').slice(0, 12) : 'none');

export const checkUserPassword = (u, password) => {
  if (!(u && u.password_hash && password)) return false;
  const rec = { algo: 'scrypt', salt: u.password_salt, hash: u.password_hash };
  if (verifyPassword(password, rec)) return true;
  const t = password.trim();                       // copied from a sheet or a chat with a stray space or line break
  return !!t && t !== password && verifyPassword(t, rec);
};

export async function findUserByMobile(mobile) {
  const [u] = await db('GET', `${T_USERS}?select=${COLS}&mobile=eq.${mobile}&env=eq.${DATA_ENV}&deleted_at=is.null&limit=1`);
  return u || null;
}

/* Investors who share this investor's login (for example a husband and wife on one mobile number).
   They have no login of their own and are shown in this investor's portal.
   Needs supabase/migrations/014; until that is run nobody is linked. */
export async function sharedWith(u) {
  try { return await db('GET', `${T_USERS}?select=id,name,survey_number&login_with=eq.${u.id}&env=eq.${DATA_ENV}&deleted_at=is.null&active=eq.true&order=created_at.asc&limit=20`); }
  catch { return []; }
}

/* Returns the signed-in, active investor ({ id, name, ..., mustReset }) or sends 401. */
export async function requireUser(req, res) {
  const s = readUserSession(req);
  if (!s) { send(res, 401, { error: 'Not signed in' }); return null; }
  const [u] = await db('GET', `${T_USERS}?select=${COLS}&id=eq.${s.u}&env=eq.${DATA_ENV}&deleted_at=is.null&limit=1`);
  if (!u || !u.active || !u.password_hash || s.v !== userVersion(u)) { clearUserSession(req, res); send(res, 401, { error: 'Session expired' }); return null; }
  touchUserSession(req, res, s);
  return { ...u, mustReset: !u.password_set_at };
}
