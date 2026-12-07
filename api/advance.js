/* POST /api/advance — "Paid advance? Submit details" form (/advance-payment).
   Saves the details in Supabase (shown in /admin → Advance payments) AND forwards them to the
   existing Google Form, so its Responses sheet keeps working as before.
   Succeeds when at least one of the two stores the submission. */
import crypto from 'node:crypto';
import { send, onlyMethods, jsonBody, clean, sleep, withErrors } from './_lib/common.js';
import { db, T_ADVANCE, DATA_ENV, uploadObject } from './_lib/db.js';
import { notifyAdmins } from './_lib/push.js';

const GOOGLE_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSdlzVioNvdtBNE8b5YQDp6_P3VKyrBgJVdlP4AAmJDGgEpisA/formResponse';
/* Google Form question ids (read from the form, Dec 2026). If a question in the Google Form is
   edited or recreated its id changes, and forwarding fails until this list is updated. */
const ENTRY = {
  full_name: 'entry.126719394', relation: 'entry.800130496', age: 'entry.288467956', aadhaar: 'entry.473354825',
  pan: 'entry.737855857', address: 'entry.2033952152', mobile: 'entry.1606467168', investor_type: 'entry.231805962',
  referred_by: 'entry.793857479', unit_size: 'entry.1521336648', bank_account: 'entry.1391019153',
  txn_ref: 'entry.1822661190', transfer_date: 'entry.2132798536', amount: 'entry.84889857', remarks: 'entry.207150979'
};

/* Payment screenshot: sent as base64 inside the JSON body (the page shrinks photos first).
   Vercel caps request bodies at 4.5 MB, so the file itself must stay under ~3.2 MB. */
const MAX_FILE = 3.2 * 1024 * 1024;
const FILE_TYPES = {
  'image/jpeg': { ext: 'jpg', magic: b => b[0] === 0xff && b[1] === 0xd8 },
  'image/png':  { ext: 'png', magic: b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  'image/webp': { ext: 'webp', magic: b => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
  'application/pdf': { ext: 'pdf', magic: b => b.toString('ascii', 0, 5) === '%PDF-' }
};

function readScreenshot(f) {
  if (!f || typeof f !== 'object' || typeof f.data !== 'string') return { error: 'Please attach the payment screenshot.' };
  const type = clean(f.type, 60).toLowerCase();
  const spec = FILE_TYPES[type];
  if (!spec) return { error: 'The screenshot must be a JPG, PNG, WebP image or a PDF.' };
  if (f.data.length > Math.ceil(MAX_FILE / 3) * 4 + 8) return { error: 'The screenshot is too large. Please attach a file under 3 MB.' };
  const bytes = Buffer.from(f.data, 'base64');
  if (!bytes.length || bytes.length > MAX_FILE) return { error: 'The screenshot is too large. Please attach a file under 3 MB.' };
  if (!spec.magic(bytes)) return { error: 'The screenshot file looks damaged. Please attach it again.' };
  return { file: { bytes, type, ext: spec.ext } };
}

const INVESTOR_TYPES = ['Existing Investor', 'New Investor'];
const SIZES = ['6860', '10000', '13720'];

function validate(b) {
  const r = {
    full_name: clean(b.fullName, 200).toUpperCase(),
    relation: clean(b.relation, 200),
    age: parseInt(clean(b.age, 3), 10),
    aadhaar: clean(b.aadhaar, 20).replace(/\D/g, ''),
    pan: clean(b.pan, 20).toUpperCase().replace(/\s/g, ''),
    address: clean(b.address, 600),
    mobile: clean(b.mobile, 20).replace(/\D/g, '').replace(/^91(?=\d{10}$)/, ''),
    investor_type: clean(b.investorType, 40),
    referred_by: clean(b.referredBy, 200),
    unit_size: clean(b.unitSize, 10),
    bank_account: clean(b.bankAccount, 300),
    txn_ref: clean(b.txnRef, 100),
    transfer_date: clean(b.transferDate, 10),
    amount: clean(b.amount, 60),
    remarks: clean(b.remarks, 1000) || null
  };
  const need = [['full_name', 'your name'], ['relation', 'S/o, W/o or D/o'], ['address', 'your address'], ['referred_by', 'who referred you'],
                ['bank_account', 'the bank and account holder name'], ['txn_ref', 'the transaction reference number'], ['amount', 'the amount transferred']];
  for (const [k, label] of need) if (!r[k]) return { error: `Please enter ${label}.` };
  if (!(r.age >= 18 && r.age <= 120)) return { error: 'Please enter a valid age (18 or above).' };
  if (!/^[0-9]{12}$/.test(r.aadhaar)) return { error: 'Please enter the 12-digit Aadhaar number.' };
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(r.pan)) return { error: 'Please enter a valid PAN (e.g. ABCDE1234F).' };
  if (!/^[0-9]{10}$/.test(r.mobile)) return { error: 'Please enter a 10-digit mobile number.' };
  if (!INVESTOR_TYPES.includes(r.investor_type)) return { error: 'Please choose the investor type.' };
  if (!SIZES.includes(r.unit_size)) return { error: 'Please choose the size.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.transfer_date) || isNaN(Date.parse(r.transfer_date))) return { error: 'Please enter the date of transfer.' };
  if (Date.parse(r.transfer_date) > Date.now() + 864e5) return { error: 'The date of transfer cannot be in the future.' };
  if (!/\d/.test(r.amount)) return { error: 'Please enter the amount transferred.' };
  return { row: r };
}

async function sendToGoogle(r, hasShot) {
  const f = new URLSearchParams();
  for (const [k, id] of Object.entries(ENTRY)) {
    if (k === 'transfer_date') {
      const [y, m, d] = r.transfer_date.split('-');
      f.set(id + '_year', y); f.set(id + '_month', String(+m)); f.set(id + '_day', String(+d));
    } else if (k === 'remarks') {
      // required in the Google Form, optional on the website; Google Forms cannot take the file itself
      const shot = hasShot ? 'Payment screenshot uploaded on the website (see admin panel).' : 'Payment screenshot could not be saved — ask the investor for it.';
      f.set(id, [r.remarks, shot].filter(Boolean).join(' | '));
    } else {
      f.set(id, String(r[k]));
    }
  }
  f.set('pageHistory', '0,1');
  f.set('fvv', '1');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(GOOGLE_FORM, { method: 'POST', body: f, signal: ctl.signal, redirect: 'follow' });
    if (res.status !== 200) throw new Error(`Google Form answered ${res.status}`);
    return true;
  } finally { clearTimeout(t); }
}

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  const b = jsonBody(req, res);
  if (!b) return;
  if (clean(b.website)) return send(res, 200, { ok: true });          // honeypot
  if (b.consent !== true) return send(res, 400, { error: 'Please confirm the declaration to continue.' });

  const v = validate(b);
  if (v.error) return send(res, 400, { error: v.error });
  const r = v.row;
  const shot = readScreenshot(b.screenshot);
  if (shot.error) return send(res, 400, { error: shot.error });

  // store the screenshot privately first, so both the database row and the Google copy can mention it
  const path = `advance-payments/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${shot.file.ext}`;
  r.screenshot_path = await uploadObject(path, shot.file.bytes, shot.file.type)
    .then(() => path, e => { console.error('advance: screenshot', e.message); return null; });

  const google = await sendToGoogle(r, !!r.screenshot_path).then(() => true, e => { console.error('advance: google form', e.message); return false; });
  const saved = await db('POST', T_ADVANCE, {
    ...r, env: DATA_ENV, consent: true, sent_to_google: google, user_agent: clean(req.headers['user-agent'], 300) || null
  }, { Prefer: 'return=minimal' }).then(() => true, e => { console.error('advance: supabase', e.message); return false; });

  if (!saved && !google) return send(res, 502, { error: 'We could not save your details just now. Please try again in a minute, or contact us on WhatsApp.' });
  // tell the admin's phone (Android app); only when it is in the admin list, and it never delays the form for long
  if (saved) await Promise.race([notifyAdmins({ title: 'New advance payment', body: `${r.full_name} submitted advance payment details`, url: '/admin#advance' }), sleep(5000)]);
  send(res, 200, { ok: true });
});
