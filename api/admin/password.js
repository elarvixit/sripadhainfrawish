/* POST /api/admin/password — { current, next }. Replaces the default (or current) admin password. */
import { send, onlyMethods, jsonBody, sleep, requireAdmin, adminConfig, verifyPassword, safeEqual, hashPassword, writeJson, CRED_PATH, credVersion, setSession } from '../_lib/common.js';

export default async function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  const s = await requireAdmin(req, res);
  if (!s) return;
  const b = jsonBody(req, res);
  if (!b) return;

  const current = typeof b.current === 'string' ? b.current.slice(0, 200) : '';
  const next = typeof b.next === 'string' ? b.next : '';

  const okCurrent = s.cred ? verifyPassword(current, s.cred) : safeEqual(current, adminConfig().defaultPassword);
  if (!okCurrent) { await sleep(700); return send(res, 401, { error: 'Current password is incorrect.' }); }

  if (next.length < 10 || next.length > 200) return send(res, 400, { error: 'New password must be at least 10 characters.' });
  if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) return send(res, 400, { error: 'Use both letters and numbers in the new password.' });
  if (next === current) return send(res, 400, { error: 'The new password must be different from the current one.' });
  if (adminConfig().defaultPassword && safeEqual(next, adminConfig().defaultPassword)) return send(res, 400, { error: 'Do not reuse the default password.' });

  const rec = { ...hashPassword(next), updatedAt: new Date().toISOString() };
  await writeJson(CRED_PATH, rec, { overwrite: true });

  // new password → new session; every other session is signed out
  setSession(req, res, s.email, credVersion(rec));
  send(res, 200, { ok: true });
}
