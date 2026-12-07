/* GET    /api/admin/submissions          — every enquiry, newest first
   PATCH  /api/admin/submissions?id=<id>  — { status?, note? } set the follow-up status and/or the note
   DELETE /api/admin/submissions?id=<id>  — remove one enquiry */
import { send, onlyMethods, requireAdmin, jsonBody, clean, withErrors } from '../_lib/common.js';
import { db, T_ENQUIRIES, DATA_ENV } from '../_lib/db.js';

/* select=* so newer columns (referral details, migration 005) appear when present without breaking before */
const COLS = '*';

/* follow-up status of an enquiry (migration 012) */
const STATUSES = ['new', 'called', 'site_visit', 'converted', 'not_interested'];

const shape = r => ({
  id: r.id, type: r.type, name: r.name, mobile: r.mobile, email: r.email, city: r.city, interest: r.interest, range: r.range,
  location: r.location, size: r.size, ownership: r.ownership, discussion: r.discussion, message: r.message,
  referredBy: r.referred_by || null, referrerName: r.referrer_name || null, referrerMobile: r.referrer_mobile || null, heardFrom: r.heard_from || null,
  status: STATUSES.includes(r.follow_up_status) ? r.follow_up_status : 'new',
  note: r.follow_up_note || '', noteBy: r.follow_up_note_by || null, noteAt: r.follow_up_note_at || null,
  submittedAt: r.created_at
});

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'PATCH', 'DELETE'])) return;
  const s = await requireAdmin(req, res);
  if (!s) return;
  if (s.usingDefault) return send(res, 403, { error: 'Please set a new password first.', mustReset: true });

  if (req.method === 'DELETE') {
    const id = clean(req.query?.id, 60);
    if (!/^[0-9a-f-]{36}$/i.test(id)) return send(res, 400, { error: 'Invalid id' });
    const gone = await db('DELETE', `${T_ENQUIRIES}?id=eq.${id}&env=eq.${DATA_ENV}`, undefined, { Prefer: 'return=representation' });
    return gone && gone.length ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Not found' });
  }

  if (req.method === 'PATCH') {
    const id = clean(req.query?.id, 60);
    if (!/^[0-9a-f-]{36}$/i.test(id)) return send(res, 400, { error: 'Invalid id' });
    const b = jsonBody(req, res);
    if (!b) return;
    const now = new Date().toISOString(), patch = {};
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) return send(res, 400, { error: 'Unknown status' });
      patch.follow_up_status = b.status; patch.follow_up_at = now;
    }
    if (b.note !== undefined) {
      // keep line breaks in the note; strip other control characters
      const text = (typeof b.note === 'string' ? b.note : '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 1000);
      patch.follow_up_note = text || null;
      patch.follow_up_note_by = text ? 'Admin' : null;
      patch.follow_up_note_at = text ? now : null;
    }
    if (!Object.keys(patch).length) return send(res, 400, { error: 'Nothing to update' });
    let rows;
    try {
      rows = await db('PATCH', `${T_ENQUIRIES}?id=eq.${id}&env=eq.${DATA_ENV}`, patch, { Prefer: 'return=representation' });
    } catch (err) {
      if (/follow_up_/.test(err.message || '')) return send(res, 409, { error: 'Follow-up status is not switched on yet. Run the SQL file 012 in Supabase, then try again.' });
      throw err;
    }
    return rows && rows.length ? send(res, 200, { ok: true, item: shape(rows[0]) }) : send(res, 404, { error: 'Not found' });
  }

  // page through everything (PostgREST caps a single response)
  const items = [];
  for (let from = 0; ; from += 1000) {
    const page = await db('GET', `${T_ENQUIRIES}?select=${COLS}&env=eq.${DATA_ENV}&order=created_at.desc`, undefined,
      { 'Range-Unit': 'items', Range: `${from}-${from + 999}` });
    items.push(...page);
    if (page.length < 1000) break;
  }
  send(res, 200, { items: items.map(shape) });
});
