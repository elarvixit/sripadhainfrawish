/* /api/admin/push — the Android app's phone registers here for notifications.
   POST   { token }   remember this phone (called after the admin signs in inside the app);
                      with test: true it also sends a test notification and says how that went
   DELETE { token }   forget this phone (called when the admin signs out inside the app)
   GET                { configured, devices }: whether notifications are set up, and how many phones are registered
   Admin only. `token` is the address Firebase gave the phone; it is not a credential. */
import { send, onlyMethods, jsonBody, requireAdminReady, withErrors } from '../_lib/common.js';
import { db, T_PUSH, DATA_ENV } from '../_lib/db.js';
import { pushConfigured, notifyAdmins } from '../_lib/push.js';

const MAX_DEVICES = 20;
const tokenOf = b => (typeof b.token === 'string' && /^[A-Za-z0-9_:\-.]{20,4096}$/.test(b.token.trim()) ? b.token.trim() : '');
const missingTable = e => /PGRST205|42P01|does not exist|Could not find the table/.test(String(e.message));
const NOT_ON = 'Notifications are not switched on yet. Run the SQL file 013 in Supabase, then try again.';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  const s = await requireAdminReady(req, res);
  if (!s) return;

  try {
    if (req.method === 'GET') {
      const rows = await db('GET', `${T_PUSH}?select=id&env=eq.${DATA_ENV}&limit=${MAX_DEVICES + 1}`);
      return send(res, 200, { configured: pushConfigured(), devices: rows.length });
    }

    const b = jsonBody(req, res);
    if (!b) return;
    const token = tokenOf(b);
    if (!token) return send(res, 400, { error: 'Invalid phone token' });
    const match = `env=eq.${DATA_ENV}&token=eq.${encodeURIComponent(token)}`;

    if (req.method === 'DELETE') {
      await db('DELETE', `${T_PUSH}?${match}`);
      return send(res, 200, { ok: true });
    }

    const now = new Date().toISOString();
    const known = await db('GET', `${T_PUSH}?select=id&${match}&limit=1`);
    if (known.length) {
      await db('PATCH', `${T_PUSH}?${match}`, { admin_email: s.email, last_seen_at: now }, { Prefer: 'return=minimal' });
    } else {
      const all = await db('GET', `${T_PUSH}?select=id&env=eq.${DATA_ENV}&order=last_seen_at.asc&limit=${MAX_DEVICES + 1}`);
      // keep the list small: the phones that were used longest ago make room
      const extra = all.slice(0, Math.max(0, all.length - (MAX_DEVICES - 1)));
      if (extra.length) await db('DELETE', `${T_PUSH}?id=in.(${extra.map(r => r.id).join(',')})`);
      await db('POST', T_PUSH, { env: DATA_ENV, token, admin_email: s.email, last_seen_at: now }, { Prefer: 'return=minimal' });
    }
    if (b.test === true) {
      if (!pushConfigured()) return send(res, 200, { ok: true, configured: false, sent: 0 });
      const r = await notifyAdmins({ title: 'Notifications are on', body: 'This phone will be told about new enquiries and advance payments.', url: '/admin' });
      return send(res, 200, { ok: true, configured: true, sent: r.sent || 0 });
    }
    send(res, 200, { ok: true, configured: pushConfigured() });
  } catch (e) {
    if (missingTable(e)) return send(res, 409, { error: NOT_ON });
    throw e;
  }
});
