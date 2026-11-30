/* POST /api/user/login — { mobile, password } */
import { send, onlyMethods, jsonBody, sleep, verifyPassword, safeEqual, normalizeMobile, setUserSession, withErrors } from '../_lib/common.js';
import { db, T_USERS } from '../_lib/db.js';
import { findUserByMobile, userDefaultPassword, userVersion } from '../_lib/investor.js';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  const b = jsonBody(req, res); if (!b) return;

  const mobile = normalizeMobile(b.mobile);
  const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
  const u = mobile && password ? await findUserByMobile(mobile) : null;

  let ok = false;
  if (u && u.active) {
    ok = u.password_hash
      ? verifyPassword(password, { algo: 'scrypt', salt: u.password_salt, hash: u.password_hash })
      : !!userDefaultPassword() && safeEqual(password, userDefaultPassword());
  }
  if (!ok) {
    await sleep(700); // slow down guessing
    if (u && !u.active) return send(res, 403, { error: 'This account is not active. Please contact Sripadha Infrawish.' });
    return send(res, 401, { error: 'Incorrect mobile number or password.' });
  }

  await db('PATCH', `${T_USERS}?id=eq.${u.id}`, { last_login_at: new Date().toISOString() }, { Prefer: 'return=minimal' });
  setUserSession(req, res, u.id, userVersion(u));
  send(res, 200, { ok: true, name: u.name, mustReset: !u.password_hash });
});
