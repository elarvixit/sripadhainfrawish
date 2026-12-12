/* GET  /api/user/family — { needed, family }: whether the investor still has to fill in their family details.
   POST /api/user/family — { dob, married, spouse:{ name, dob }, children:[{ name, dob }] } saves them.
   Asked once, right after the investor sets their own password (and on the next sign-in for anyone who has not filled them in).
   Needs supabase/migrations/018; until that is run nothing is asked. */
import { send, onlyMethods, jsonBody, withErrors } from '../_lib/common.js';
import { db, T_USERS, DATA_ENV } from '../_lib/db.js';
import { requireUser } from '../_lib/investor.js';
import '../../assets/validate.js';

const noColumn = e => e && /family|column|PGRST204|schema cache/i.test(e.message || '');
const text = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
function readFamily(b){
  const f = { dob: text(b.dob, 10), married: !!b.married, spouse: null, children: [] };
  if (f.married) f.spouse = { name: text(b.spouse?.name, 100), dob: text(b.spouse?.dob, 10) };
  const kids = Array.isArray(b.children) ? b.children : [];
  if (kids.length > 15) throw new Error('Up to 15 children can be added.');
  kids.forEach(k => f.children.push({ name: text(k?.name, 100), dob: text(k?.dob, 10) }));
  const wrong = globalThis.SIWCheck.family(f);      // the same rules as the page (assets/validate.js)
  if (wrong) throw new Error(wrong.msg);
  return f;
}

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST'])) return;
  const u = await requireUser(req, res); if (!u) return;
  res.setHeader('Cache-Control', 'no-store');
  if (u.mustReset) return send(res, req.method === 'GET' ? 200 : 403, req.method === 'GET' ? { needed: false } : { error: 'Please set a new password first.', mustReset: true });

  if (req.method === 'GET') {
    try {
      const [row] = await db('GET', `${T_USERS}?select=family&id=eq.${u.id}&env=eq.${DATA_ENV}`);
      return send(res, 200, { needed: !row?.family, family: row?.family || null });
    } catch (e) { if (noColumn(e)) return send(res, 200, { needed: false }); throw e; }
  }

  const b = jsonBody(req, res); if (!b) return;
  let family;
  try { family = readFamily(b); } catch (e) { return send(res, 400, { error: e.message }); }
  family.savedAt = new Date().toISOString();
  try { await db('PATCH', `${T_USERS}?id=eq.${u.id}&env=eq.${DATA_ENV}`, { family, updated_at: family.savedAt }, { Prefer: 'return=minimal' }); }
  catch (e) { if (noColumn(e)) return send(res, 503, { error: 'This is not available yet. Please continue.' }); throw e; }
  send(res, 200, { ok: true });
});
