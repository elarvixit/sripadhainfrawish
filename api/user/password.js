/* POST /api/user/password — { current, next } replaces the default (or current) password. */
import { send, onlyMethods, jsonBody, sleep, verifyPassword, safeEqual, hashPassword, passwordProblem, setUserSession, withErrors } from '../_lib/common.js';
import { db, T_USERS } from '../_lib/db.js';
import { requireUser, userDefaultPassword, userVersion } from '../_lib/investor.js';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  const u = await requireUser(req, res); if (!u) return;
  const b = jsonBody(req, res); if (!b) return;

  const current = typeof b.current === 'string' ? b.current.slice(0, 200) : '';
  const okCurrent = u.password_hash
    ? verifyPassword(current, { algo: 'scrypt', salt: u.password_salt, hash: u.password_hash })
    : safeEqual(current, userDefaultPassword());
  if (!okCurrent) { await sleep(700); return send(res, 401, { error: 'Current password is incorrect.' }); }

  const problem = passwordProblem(b.next, current, userDefaultPassword());
  if (problem) return send(res, 400, { error: problem });

  const rec = hashPassword(b.next);
  await db('PATCH', `${T_USERS}?id=eq.${u.id}`,
    { password_salt: rec.salt, password_hash: rec.hash, password_set_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { Prefer: 'return=minimal' });
  setUserSession(req, res, u.id, userVersion({ password_hash: rec.hash }));
  send(res, 200, { ok: true });
});
