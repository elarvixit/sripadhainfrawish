/* POST /api/admin/login — { email, password } */
import { send, onlyMethods, jsonBody, clean, sleep, adminConfig, loadCredentials, verifyPassword, safeEqual, credVersion, setSession, withErrors } from '../_lib/common.js';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  const b = jsonBody(req, res);
  if (!b) return;

  const cfg = adminConfig();
  if (!cfg.email) return send(res, 503, { error: 'Admin login is not set up yet (ADMIN_EMAIL is missing).' });

  const email = clean(b.email, 200).toLowerCase();
  const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';

  const cred = await loadCredentials();
  let ok = false;
  if (email === cfg.email && password) {
    if (cred) ok = verifyPassword(password, cred);
    else ok = !!cfg.defaultPassword && safeEqual(password, cfg.defaultPassword);
  }

  if (!ok) {
    await sleep(700); // slow down guessing
    if (!cred && !cfg.defaultPassword) return send(res, 503, { error: 'Admin login is not set up yet (ADMIN_DEFAULT_PASSWORD is missing).' });
    return send(res, 401, { error: 'Incorrect email or password.' });
  }

  setSession(req, res, cfg.email, credVersion(cred));
  send(res, 200, { ok: true, email: cfg.email, mustReset: !cred });
});
