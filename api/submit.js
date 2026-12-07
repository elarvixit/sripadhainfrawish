/* POST /api/submit — saves an investor, landowner or quick "I'm Interested" enquiry from the website. */
import { send, onlyMethods, jsonBody, clean, sleep, withErrors } from './_lib/common.js';
import { db, T_ENQUIRIES, DATA_ENV } from './_lib/db.js';
import { notifyAdmins } from './_lib/push.js';

const FIELDS = {
  // investor `location` = preferred location; landowner `location` = where their land is (same column)
  investor: { required: ['name', 'mobile', 'email'], optional: ['city', 'interest', 'range', 'location', 'message'] },
  landowner: { required: ['name', 'mobile', 'location'], optional: ['size', 'ownership', 'discussion', 'message'] },
  // quick "I'm Interested" pop-up (Ajna section): just name + mobile; project details are filled in below
  interested: { required: ['name', 'mobile'], optional: ['interest', 'location'] }
};
const INTERESTED_PROJECTS = { 'Ajna – Chikkaballapur': 'Farm Land', 'Upcoming Villa Project': 'Villa' };

const REFERRED_BY = ['Friend', 'Existing Investor', 'Others'];

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  const b = jsonBody(req, res);
  if (!b) return;

  // honeypot: real visitors never see or fill this field
  if (clean(b.website)) return send(res, 200, { ok: true });

  const type = clean(b.type, 20);
  const spec = FIELDS[type];
  if (!spec) return send(res, 400, { error: 'Unknown form' });

  const row = { env: DATA_ENV, type };
  for (const f of [...spec.required, ...spec.optional]) row[f] = clean(b[f], f === 'message' ? 2000 : 200) || null;
  const missing = spec.required.filter(f => !row[f]);
  if (missing.length) return send(res, 400, { error: 'Please fill in: ' + missing.join(', ') });
  if (row.mobile.replace(/\D/g, '').length < 7) return send(res, 400, { error: 'Please enter a valid mobile number' });
  if (type === 'investor' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) return send(res, 400, { error: 'Please enter a valid email' });
  if (type === 'interested') {
    row.mobile = row.mobile.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
    if (!/^[0-9]{10}$/.test(row.mobile)) return send(res, 400, { error: 'Please enter a 10-digit mobile number' });
    row.location = INTERESTED_PROJECTS[row.location] ? row.location : 'Ajna – Chikkaballapur';
    row.interest = INTERESTED_PROJECTS[row.location];
  }
  if (b.consent !== true) return send(res, 400, { error: 'Consent is required' });

  // "Referred By" (investor form). Only written when chosen, so plain enquiries never touch these columns.
  if (type === 'investor' && clean(b.referredBy)) {
    const by = clean(b.referredBy, 40);
    if (!REFERRED_BY.includes(by)) return send(res, 400, { error: 'Please choose who referred you.' });
    row.referred_by = by;
    if (by === 'Others') {
      row.heard_from = clean(b.heardFrom, 200);
      if (!row.heard_from) return send(res, 400, { error: 'Please tell us where you heard about us.' });
    } else {
      row.referrer_name = clean(b.referrerName, 200);
      row.referrer_mobile = clean(b.referrerMobile, 20).replace(/\D/g, '');
      if (!row.referrer_name) return send(res, 400, { error: `Please enter the ${by === 'Friend' ? "friend's" : "investor's"} name.` });
      if (!/^[0-9]{10}$/.test(row.referrer_mobile)) return send(res, 400, { error: `Please enter the ${by === 'Friend' ? "friend's" : "investor's"} 10-digit mobile number.` });
    }
  }

  row.consent = true;
  row.page = clean(b.page, 300) || null;
  row.user_agent = clean(req.headers['user-agent'], 300) || null;

  await db('POST', T_ENQUIRIES, row, { Prefer: 'return=minimal' });

  // tell the admin's phone (Android app). Short line only; it never delays or fails the form.
  const what = type === 'landowner' ? `Landowner · ${row.location}` : type === 'interested' ? `Interested in ${row.location}` : `Investor${row.interest ? ' · ' + row.interest : ''}`;
  await Promise.race([notifyAdmins({ title: 'New enquiry', body: `${row.name} — ${what}`, url: '/admin#enquiries' }), sleep(5000)]);
  send(res, 200, { ok: true });
});
