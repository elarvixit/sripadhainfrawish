/* /api/admin/payments — payments the admin records for investors, against a survey number
   GET                      — every payment, newest payment date first
   POST   { kind, surveyNumber, userIds[], paidOn, remarks?, ...the fields of that kind }
            kind 'advance' — mode (Online | Bank transfer), amount
            kind 'cheque'  — mode (Cheque | DD | NEFT | RTGS), reference (required: 6 digits for a cheque or DD, the UTR for NEFT / RTGS), amount
            kind 'gst'     — stampDuty, invoiceNumber, invoiceAmount; total amount = stamp duty share + GST invoice amount (worked out here)
                            — one payment for each chosen investor (the same details for all of them)
            projectId? — the project the payment is for (migration 020)
   PATCH  ?id=<id> { projectId | null, surveyNumber? }  — set or clear the project of a payment, and correct its survey number (one the investor holds)
   DELETE ?id=<id>          — remove one payment */
import { send, onlyMethods, jsonBody, clean, surveyGroups, withErrors, requireAdminReady, isUuid } from '../_lib/common.js';
import { db, T_USERS, T_PROJECTS, T_PAYMENTS, DATA_ENV } from '../_lib/db.js';
import { SETUP_020, missing } from '../_lib/project-info.js';

export const PAY_KINDS = { advance: ['Online', 'Bank transfer'], cheque: ['Cheque', 'DD', 'NEFT', 'RTGS'], gst: [] };
export const PAY_MODES = [...PAY_KINDS.advance, ...PAY_KINDS.cheque];
const MAX_AT_ONCE = 300;
export const noTable = e => e && (e.status === 404 || /does not exist|PGRST205|PGRST204|schema cache/i.test(e.message || ''));
const SETUP = 'Payments are not set up in the database yet. Run supabase/migrations/015_sripadhainfrawish_groups_payments_requests.sql in the Supabase SQL Editor.';
const SETUP17 = 'The three payment types are not set up in the database yet. Run supabase/migrations/017_sripadhainfrawish_payment_types.sql in the Supabase SQL Editor, then save again.';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!(await requireAdminReady(req, res))) return;
  const q = req.query || {};

  if (req.method === 'GET') {
    const rows = [];
    try {
      for (let from = 0; ; from += 1000) {
        const page = await db('GET', `${T_PAYMENTS}?select=*&env=eq.${DATA_ENV}&order=paid_on.desc,created_at.desc`, undefined,
          { 'Range-Unit': 'items', Range: `${from}-${from + 999}` });
        rows.push(...page);
        if (page.length < 1000) break;
      }
    } catch (e) { if (noTable(e)) return send(res, 200, { items: [], setupNeeded: true }); throw e; }
    const num = v => v == null ? null : Number(v);
    return send(res, 200, { items: rows.map(r => ({
      id: r.id, userId: r.user_id, projectId: r.project_id || null, surveyNumber: r.survey_number, paidOn: r.paid_on, kind: r.kind || null, mode: r.mode || '',
      stampDuty: num(r.stamp_duty), invoiceNumber: r.invoice_number || '', invoiceAmount: num(r.invoice_amount),
      amount: num(r.amount), reference: r.reference || '', remarks: r.remarks || '', createdAt: r.created_at
    })) });
  }

  if (req.method === 'DELETE') {
    if (!isUuid(q.id)) return send(res, 400, { error: 'Invalid id' });
    const gone = await db('DELETE', `${T_PAYMENTS}?id=eq.${q.id}&env=eq.${DATA_ENV}`, undefined, { Prefer: 'return=representation' });
    if (!gone || !gone.length) return send(res, 404, { error: 'Not found' });
    return send(res, 200, { ok: true });
  }

  const b = jsonBody(req, res); if (!b) return;
  const projectId = b.projectId || null;
  if (projectId) {
    const [p] = isUuid(projectId) ? await db('GET', `${T_PROJECTS}?select=id&id=eq.${projectId}&env=eq.${DATA_ENV}&deleted_at=is.null`) : [];
    if (!p) return send(res, 400, { error: 'That project was not found. Refresh the page and try again.' });
  }
  if (req.method === 'PATCH') {
    if (!isUuid(q.id)) return send(res, 400, { error: 'Invalid id' });
    const set = 'projectId' in b ? { project_id: projectId } : {};
    if ('surveyNumber' in b) {
      const [pay] = await db('GET', `${T_PAYMENTS}?select=user_id&id=eq.${q.id}&env=eq.${DATA_ENV}`);
      if (!pay) return send(res, 404, { error: 'Not found' });
      const [who] = await db('GET', `${T_USERS}?select=survey_number&id=eq.${pay.user_id}&env=eq.${DATA_ENV}`), key = s => String(s || '').toLowerCase().replace(/\s+/g, '');
      const held = surveyGroups(who?.survey_number).find(s => key(s) === key(b.surveyNumber));
      if (!held) return send(res, 400, { error: 'This investor does not have that survey number. Refresh the page and try again.' });
      set.survey_number = held;
    }
    if (!Object.keys(set).length) return send(res, 400, { error: 'Nothing to change.' });
    try {
      const rows = await db('PATCH', `${T_PAYMENTS}?id=eq.${q.id}&env=eq.${DATA_ENV}`, set, { Prefer: 'return=representation' });
      return rows && rows.length ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Not found' });
    } catch (e) { if (missing(e)) return send(res, 503, { error: SETUP_020, setupNeeded: true }); throw e; }
  }
  const kind = clean(b.kind, 10);
  const surveyNumber = clean(b.surveyNumber, 120);
  const userIds = [...new Set(Array.isArray(b.userIds) ? b.userIds : [])];
  const paidOn = clean(b.paidOn, 12), mode = clean(b.mode, 20);
  const remarks = clean(b.remarks, 1000) || null;
  if (!(kind in PAY_KINDS)) return send(res, 400, { error: 'Choose the payment type: Advance, DD / Cheque or GST.' });
  if (!surveyNumber) return send(res, 400, { error: 'Choose a survey number.' });
  if (!userIds.length) return send(res, 400, { error: 'Tick at least one investor.' });
  if (userIds.length > MAX_AT_ONCE || !userIds.every(isUuid)) return send(res, 400, { error: 'Invalid investors.' });
  const day = /^\d{4}-\d{2}-\d{2}$/.test(paidOn) ? new Date(paidOn + 'T00:00:00Z') : null;
  if (!day || isNaN(day) || day.toISOString().slice(0, 10) !== paidOn) return send(res, 400, { error: 'Choose the payment date.' });
  if (day.getUTCFullYear() < 2000 || day.getTime() > Date.now() + 36 * 3600 * 1000) return send(res, 400, { error: 'The payment date cannot be in the future.' });
  // money: empty is allowed; otherwise digits only (commas and ₹ are ignored)
  const money = (v, label) => {
    if (v === undefined || v === null || String(v).trim() === '') return null;
    const t = String(v).replace(/[,₹\s]/g, '');
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(t)) { send(res, 400, { error: `Enter the ${label} in numbers only.` }); return false; }
    return Number(t);
  };

  const row = { kind, mode: null, amount: null, reference: null };
  if (kind === 'gst') {
    const stampDuty = money(b.stampDuty, 'stamp duty share'); if (stampDuty === false) return;
    const invoiceAmount = money(b.invoiceAmount, 'GST invoice amount'); if (invoiceAmount === false) return;
    const invoiceNumber = clean(b.invoiceNumber, 60) || null;
    if (stampDuty === null && invoiceAmount === null) return send(res, 400, { error: 'Enter the stamp duty share or the GST invoice amount.' });
    if (invoiceAmount !== null && !invoiceNumber) return send(res, 400, { error: 'Enter the GST invoice number.' });
    Object.assign(row, { stamp_duty: stampDuty, invoice_amount: invoiceAmount, invoice_number: invoiceNumber,
      amount: Math.round(((stampDuty || 0) + (invoiceAmount || 0)) * 100) / 100 });   // total amount = stamp duty share + GST invoice amount
  } else {
    if (!PAY_KINDS[kind].includes(mode)) return send(res, 400, { error: kind === 'advance' ? 'Choose how it was paid: Online or Bank transfer.' : 'Choose how it was paid: Cheque, DD, NEFT or RTGS.' });
    const amount = money(b.amount, kind === 'advance' ? 'total amount' : 'amount'); if (amount === false) return;
    if (!amount) return send(res, 400, { error: kind === 'advance' ? 'Enter the total amount.' : 'Enter the amount.' });
    row.mode = mode; row.amount = amount;
    if (kind === 'cheque') {
      const ref = String(b.reference || '').replace(/\s+/g, '').toUpperCase();
      if (mode === 'Cheque' || mode === 'DD') {
        if (!/^\d{6}$/.test(ref)) return send(res, 400, { error: `Enter the ${mode === 'DD' ? 'DD' : 'cheque'} number: exactly 6 digits.` });
      } else if (!/^[A-Z0-9]{6,22}$/.test(ref)) return send(res, 400, { error: 'Enter the UTR number (letters and digits, 6 to 22 characters).' });
      row.reference = ref;
    }
  }

  const found = await db('GET', `${T_USERS}?select=id&id=in.(${userIds.join(',')})&env=eq.${DATA_ENV}&deleted_at=is.null`);
  if (found.length !== userIds.length) return send(res, 404, { error: 'One of the investors was not found. Refresh the page and try again.' });

  try {
    const add = extra => db('POST', T_PAYMENTS, userIds.map(id => ({
      env: DATA_ENV, user_id: id, survey_number: surveyNumber, paid_on: paidOn, ...row, remarks, ...extra
    })), { Prefer: 'return=representation' });
    let made;
    try { made = await add(projectId ? { project_id: projectId } : {}); }
    catch (e) { if (!projectId || !/project_id/.test(e.message || '')) throw e; made = await add({}); }   // 020 not run yet: saved without the project
    return send(res, 200, { ok: true, added: made.length });
  } catch (e) {
    if (/kind|invoice_number|stamp_duty|invoice_amount|mode_check|null value in column "mode"|23514|23502/i.test(e.message || '')) return send(res, 503, { error: SETUP17, setupNeeded: true });
    if (noTable(e)) return send(res, 503, { error: SETUP, setupNeeded: true });
    throw e;
  }
});
