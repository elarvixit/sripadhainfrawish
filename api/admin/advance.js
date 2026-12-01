/* GET    /api/admin/advance          — every advance-payment submission, newest first
   GET    /api/admin/advance?file=<id> — a 5-minute link to that submission's payment screenshot
   DELETE /api/admin/advance?id=<id>  — remove one */
import { send, onlyMethods, requireAdmin, clean, withErrors } from '../_lib/common.js';
import { db, T_ADVANCE, DATA_ENV, signedDownloadUrl, removeObjects } from '../_lib/db.js';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'DELETE'])) return;
  const s = await requireAdmin(req, res);
  if (!s) return;
  if (s.usingDefault) return send(res, 403, { error: 'Please set a new password first.', mustReset: true });

  if (req.method === 'DELETE') {
    const id = clean(req.query?.id, 60);
    if (!/^[0-9a-f-]{36}$/i.test(id)) return send(res, 400, { error: 'Invalid id' });
    const gone = await db('DELETE', `${T_ADVANCE}?id=eq.${id}&env=eq.${DATA_ENV}`, undefined, { Prefer: 'return=representation' });
    if (!gone || !gone.length) return send(res, 404, { error: 'Not found' });
    const files = gone.map(r => r.screenshot_path).filter(Boolean);
    await removeObjects(files).catch(e => console.error('advance: remove screenshot', e.message));
    return send(res, 200, { ok: true });
  }

  if (req.query?.file) {
    const id = clean(req.query.file, 60);
    if (!/^[0-9a-f-]{36}$/i.test(id)) return send(res, 400, { error: 'Invalid id' });
    const rows = await db('GET', `${T_ADVANCE}?select=screenshot_path&id=eq.${id}&env=eq.${DATA_ENV}`);
    const path = rows && rows[0] && rows[0].screenshot_path;
    if (!path) return send(res, 404, { error: 'No screenshot for this submission.' });
    return send(res, 200, { url: await signedDownloadUrl(path) });
  }

  const items = [];
  try {
    for (let from = 0; ; from += 1000) {
      const page = await db('GET', `${T_ADVANCE}?select=*&env=eq.${DATA_ENV}&order=created_at.desc`, undefined,
        { 'Range-Unit': 'items', Range: `${from}-${from + 999}` });
      items.push(...page);
      if (page.length < 1000) break;
    }
  } catch (e) {
    // table not created yet (migration 007 not run): say so instead of a generic failure
    if (e.status === 404 || /does not exist|PGRST205|schema cache/i.test(e.message)) {
      return send(res, 200, { items: [], setupNeeded: true });
    }
    throw e;
  }
  send(res, 200, { items: items.map(r => ({
    id: r.id, project: r.project, fullName: r.full_name, relation: r.relation, age: r.age, aadhaar: r.aadhaar, pan: r.pan,
    address: r.address, mobile: r.mobile, investorType: r.investor_type, referredBy: r.referred_by, unitSize: r.unit_size,
    bankAccount: r.bank_account, txnRef: r.txn_ref, transferDate: r.transfer_date, amount: r.amount, remarks: r.remarks,
    hasScreenshot: !!r.screenshot_path, sentToGoogle: r.sent_to_google, submittedAt: r.created_at
  })) });
});
