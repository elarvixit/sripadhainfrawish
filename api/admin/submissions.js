/* GET    /api/admin/submissions          — every enquiry, newest first
   DELETE /api/admin/submissions?id=<id>  — remove one enquiry */
import { send, onlyMethods, requireAdmin, clean, withErrors } from '../_lib/common.js';
import { db, T_ENQUIRIES, DATA_ENV } from '../_lib/db.js';

/* select=* so newer columns (referral details, migration 005) appear when present without breaking before */
const COLS = '*';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'DELETE'])) return;
  const s = await requireAdmin(req, res);
  if (!s) return;
  if (s.usingDefault) return send(res, 403, { error: 'Please set a new password first.', mustReset: true });

  if (req.method === 'DELETE') {
    const id = clean(req.query?.id, 60);
    if (!/^[0-9a-f-]{36}$/i.test(id)) return send(res, 400, { error: 'Invalid id' });
    const gone = await db('DELETE', `${T_ENQUIRIES}?id=eq.${id}&env=eq.${DATA_ENV}`, undefined, { Prefer: 'return=representation' });
    return gone && gone.length ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Not found' });
  }

  // page through everything (PostgREST caps a single response)
  const items = [];
  for (let from = 0; ; from += 1000) {
    const page = await db('GET', `${T_ENQUIRIES}?select=${COLS}&env=eq.${DATA_ENV}&order=created_at.desc`, undefined,
      { 'Range-Unit': 'items', Range: `${from}-${from + 999}` });
    items.push(...page);
    if (page.length < 1000) break;
  }
  send(res, 200, { items: items.map(r => ({
    id: r.id, type: r.type, name: r.name, mobile: r.mobile, email: r.email, city: r.city, interest: r.interest, range: r.range,
    location: r.location, size: r.size, ownership: r.ownership, discussion: r.discussion, message: r.message,
    referredBy: r.referred_by || null, referrerName: r.referrer_name || null, referrerMobile: r.referrer_mobile || null, heardFrom: r.heard_from || null,
    submittedAt: r.created_at
  })) });
});
