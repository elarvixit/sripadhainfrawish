/* POST /api/user/support — the signed-in investor (migration 020)
   { topic, projectId?, subject, message }   raise a query
   { id, message }                           write again in one of their own queries (a resolved one opens again)
   { seen: true }                            their notifications were opened
   Their queries are part of GET /api/user/me. */
import { send, onlyMethods, jsonBody, clean, withErrors, isUuid } from '../_lib/common.js';
import { db, T_USERS, T_USER_PROJECTS, T_TICKETS, DATA_ENV } from '../_lib/db.js';
import { requireUser, sharedWith } from '../_lib/investor.js';
import { missing, longText } from '../_lib/project-info.js';
import { notifyAdmins } from '../_lib/push.js';

export const TOPICS = ['Payment', 'Documents', 'Project progress', 'Site visit', 'My details', 'General'];
const MAX_A_DAY = 10, MAX_MESSAGES = 100;

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  const u = await requireUser(req, res); if (!u) return;
  if (u.mustReset) return send(res, 403, { error: 'Please set your own password first.' });
  const b = jsonBody(req, res); if (!b) return;
  const now = new Date().toISOString();
  const shape = t => ({ id: t.id, topic: t.topic, projectId: t.project_id, subject: t.subject, status: t.status, messages: t.messages || [], createdAt: t.created_at, updatedAt: t.updated_at });
  try {
    if (b.seen === true) {
      await db('PATCH', `${T_USERS}?id=eq.${u.id}&env=eq.${DATA_ENV}`, { notices_seen_at: now }, { Prefer: 'return=minimal' });
      return send(res, 200, { ok: true, seenAt: now });
    }

    const message = longText(b.message, 2000);
    if (!/\p{L}/u.test(message)) return send(res, 400, { error: 'Write your message in words.' });

    if (b.id) {
      if (!isUuid(b.id)) return send(res, 400, { error: 'Invalid id' });
      const [t] = await db('GET', `${T_TICKETS}?select=*&id=eq.${b.id}&user_id=eq.${u.id}&env=eq.${DATA_ENV}`);      // only their own
      if (!t) return send(res, 404, { error: 'Not found' });
      if ((t.messages || []).length >= MAX_MESSAGES) return send(res, 400, { error: 'This query is full. Please raise a new one.' });
      const patch = { messages: [...(t.messages || []), { by: 'investor', text: message, at: now }], status: t.status === 'resolved' ? 'open' : t.status, updated_at: now };
      await db('PATCH', `${T_TICKETS}?id=eq.${t.id}&user_id=eq.${u.id}&env=eq.${DATA_ENV}`, patch, { Prefer: 'return=minimal' });
      await notifyAdmins({ title: 'Investor replied', body: `${u.name}: ${t.subject}`, url: '/admin#support' });
      return send(res, 200, { ok: true, item: shape({ ...t, ...patch }) });
    }

    const subject = clean(b.subject, 200), topic = TOPICS.includes(b.topic) ? b.topic : 'General';
    if (!/\p{L}/u.test(subject)) return send(res, 400, { error: 'Write the subject in words.' });
    let projectId = null;
    if (b.projectId) {                                                                                  // only a project this login is in
      const ids = [u, ...(await sharedWith(u))].map(p => p.id).join(',');
      const tag = isUuid(b.projectId) ? await db('GET', `${T_USER_PROJECTS}?select=project_id&project_id=eq.${b.projectId}&user_id=in.(${ids})`) : [];
      if (!tag.length) return send(res, 400, { error: 'Choose one of your projects.' });
      projectId = b.projectId;
    }
    const recent = await db('GET', `${T_TICKETS}?select=created_at&user_id=eq.${u.id}&env=eq.${DATA_ENV}&order=created_at.desc&limit=${MAX_A_DAY}`);
    if (recent.filter(t => Date.parse(t.created_at) > Date.now() - 864e5).length >= MAX_A_DAY) return send(res, 429, { error: 'You have raised many queries today. Please call our team, or try again tomorrow.' });
    const [t] = await db('POST', T_TICKETS, { env: DATA_ENV, user_id: u.id, project_id: projectId, topic, subject, status: 'open', messages: [{ by: 'investor', text: message, at: now }], created_at: now, updated_at: now }, { Prefer: 'return=representation' });
    await notifyAdmins({ title: 'New investor query', body: `${u.name}: ${subject}`, url: '/admin#support' });
    return send(res, 200, { ok: true, item: shape(t) });
  } catch (e) {
    if (missing(e)) return send(res, 503, { error: 'This is not available yet. Please call or WhatsApp our team.' });
    throw e;
  }
});
