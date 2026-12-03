/* POST /api/user/password — { current, next } the investor replaces their password with their own. */
import { send, onlyMethods, jsonBody, sleep, hashPassword, passwordProblem, setUserSession, withErrors } from '../_lib/common.js';
import { db, T_USERS } from '../_lib/db.js';
import { requireUser, checkUserPassword, userVersion } from '../_lib/investor.js';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  const u = await requireUser(req, res); if (!u) return;
  const b = jsonBody(req, res); if (!b) return;

  const current = typeof b.current === 'string' ? b.current.slice(0, 200) : '';
  if (!checkUserPassword(u, current)) { await sleep(700); return send(res, 401, { error: 'Current password is incorrect.' }); }

  const problem = passwordProblem(b.next, current, '');
  if (problem) return send(res, 400, { error: problem });

  const rec = hashPassword(b.next);
  const now = new Date().toISOString();
  await db('PATCH', `${T_USERS}?id=eq.${u.id}`, { password_salt: rec.salt, password_hash: rec.hash, password_set_at: now, updated_at: now }, { Prefer: 'return=minimal' });
  try { await db('PATCH', `${T_USERS}?id=eq.${u.id}`, { temp_password_enc: null }, { Prefer: 'return=minimal' }); } catch { /* column added by migration 011 */ }
  setUserSession(req, res, u.id, userVersion({ password_hash: rec.hash }));
  send(res, 200, { ok: true });
});
