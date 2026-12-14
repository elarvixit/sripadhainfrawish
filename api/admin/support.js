/* /api/admin/support — queries investors raise in their portal (migration 020)
   GET              — every query with its conversation, latest first
   PATCH ?id=<id>   — { reply?, status? }   answer it and / or change its status (open | in_progress | resolved) */
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid } from '../_lib/common.js';
import { db, T_USERS, T_TICKETS, DATA_ENV } from '../_lib/db.js';
import { SETUP_020, missing, longText } from '../_lib/project-info.js';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'PATCH'])) return;
  if (!(await requireAdminReady(req, res))) return;
  try {
    if (req.method === 'GET') {
      const rows = await db('GET', `${T_TICKETS}?select=*&env=eq.${DATA_ENV}&order=updated_at.desc&limit=500`);
      const ids = [...new Set(rows.map(r => r.user_id))];
      const users = ids.length ? await db('GET', `${T_USERS}?select=id,name,mobile,investor_code&id=in.(${ids.join(',')})&env=eq.${DATA_ENV}`) : [];
      const by = Object.fromEntries(users.map(u => [u.id, u]));
      return send(res, 200, { items: rows.map(r => ({ id: r.id, userId: r.user_id, projectId: r.project_id, topic: r.topic, subject: r.subject, status: r.status,
        messages: r.messages || [], createdAt: r.created_at, updatedAt: r.updated_at,
        investor: by[r.user_id]?.name || 'Investor', investorId: by[r.user_id]?.investor_code || '', mobile: by[r.user_id]?.mobile || '' })) });
    }

    const id = clean(req.query?.id, 60);
    if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
    const b = jsonBody(req, res); if (!b) return;
    const reply = longText(b.reply, 2000), status = ['open', 'in_progress', 'resolved'].includes(b.status) ? b.status : null;
    if (!reply && !status) return send(res, 400, { error: 'Write a reply or choose a status.' });
    const [t] = await db('GET', `${T_TICKETS}?select=messages,status&id=eq.${id}&env=eq.${DATA_ENV}`);
    if (!t) return send(res, 404, { error: 'Not found' });
    const now = new Date().toISOString(), patch = { updated_at: now, status: status || (t.status === 'open' ? 'in_progress' : t.status) };   // an answered query is in progress
    if (reply) patch.messages = [...(t.messages || []), { by: 'team', text: reply, at: now }];
    await db('PATCH', `${T_TICKETS}?id=eq.${id}&env=eq.${DATA_ENV}`, patch, { Prefer: 'return=minimal' });
    return send(res, 200, { ok: true, status: patch.status, messages: patch.messages || t.messages || [], updatedAt: now });
  } catch (e) {
    if (!missing(e)) throw e;
    return req.method === 'GET' ? send(res, 200, { items: [], setupNeeded: true }) : send(res, 503, { error: SETUP_020, setupNeeded: true });
  }
});
