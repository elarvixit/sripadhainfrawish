/* POST /api/submit — saves an investor, landowner or quick "I'm Interested" enquiry from the website. */
import { send, onlyMethods, jsonBody, clean, sleep, withErrors, isUuid } from './_lib/common.js';
import { db, T_ENQUIRIES, T_UPCOMING, DATA_ENV } from './_lib/db.js';
import { notifyAdmins } from './_lib/push.js';
import { resolveMx } from 'node:dns/promises';
import '../assets/validate.js';            // the same field rules the page uses

const V = globalThis.SIWCheck;
/* Does the part after the @ exist at all? Only a clear "no such domain" answer refuses it; a slow or failed lookup lets the form through. */
async function noSuchDomain(email) {
  try {
    return await Promise.race([resolveMx(email.split('@').pop()).then(() => false, e => e?.code === 'ENOTFOUND'), sleep(2500).then(() => false)]);
  } catch { return false; }
}

const FIELDS = {
  // investor `location` = preferred location; landowner `location` = where their land is (same column)
  investor: { required: ['name', 'mobile', 'email'], optional: ['city', 'interest', 'range', 'location', 'message'] },
  landowner: { required: ['name', 'mobile', 'location'], optional: ['size', 'ownership', 'discussion', 'message'] },
  // quick "I'm Interested" pop-up (Ajna section): just name + mobile; project details are filled in below
  interested: { required: ['name', 'mobile'], optional: ['interest', 'location'] }
};
const INTERESTED_PROJECTS = { 'Ajna – Chikkaballapur': 'Farm Land', 'Upcoming Villa Project': 'Villa' };
// projects added in admin (Upcoming projects) are sent by their id; the enquiry keeps the name and the same words as the Interest box
const INTEREST_OF = { Farmland: 'Farm Land', Villas: 'Villa', Apartments: 'Apartment', 'Villa plots': 'Villa Plots' };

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
  // the page shows `error` under the box named in `field`
  const checks = { name: V.name(row.name, 'your name'), mobile: V.mobile(row.mobile), message: V.optional(v => V.words(v, 'message', 3))(row.message) };
  if (type === 'investor') Object.assign(checks, { email: V.email(row.email), city: V.optional(v => V.place(v, 'city', false))(row.city) });
  if (type === 'landowner') Object.assign(checks, { location: V.place(row.location, 'land location'), size: V.optional(V.size)(row.size) });
  const wrong = Object.keys(checks).find(k => checks[k]);
  if (wrong) return send(res, 400, { error: checks[wrong], field: wrong });
  row.name = V.tidy(row.name); row.mobile = V.indian(row.mobile);
  if (type === 'interested') {
    if (isUuid(row.location)) {
      const [p] = await db('GET', `${T_UPCOMING}?select=name,kind&id=eq.${row.location}&env=eq.${DATA_ENV}`);
      if (!p) return send(res, 400, { error: 'This project is no longer on our list. Please refresh the page.' });
      row.location = p.name; row.interest = INTEREST_OF[p.kind] || p.kind;
    } else {
      row.location = INTERESTED_PROJECTS[row.location] ? row.location : 'Ajna – Chikkaballapur';
      row.interest = INTERESTED_PROJECTS[row.location];
    }
  }
  const brochure = type === 'interested' && b.brochure === true && row.location === 'Ajna – Chikkaballapur';      // "Register for Brochure": the team sends it from admin
  if (brochure) row.message = 'Asked for the brochure';
  if (b.consent !== true) return send(res, 400, { error: 'Consent is required' });

  // "Referred By" (investor form). Only written when chosen, so plain enquiries never touch these columns.
  if (type === 'investor' && clean(b.referredBy)) {
    const by = clean(b.referredBy, 40);
    if (!REFERRED_BY.includes(by)) return send(res, 400, { error: 'Please choose who referred you.' });
    row.referred_by = by;
    if (by === 'Others') {
      row.heard_from = clean(b.heardFrom, 200);
      if (!row.heard_from || V.words(row.heard_from)) return send(res, 400, { error: 'Please tell us where you heard about us.', field: 'heardFrom' });
    } else {
      row.referrer_name = V.tidy(clean(b.referrerName, 200));
      row.referrer_mobile = V.indian(clean(b.referrerMobile, 20));
      const badName = V.name(row.referrer_name, (by === 'Friend' ? "friend's" : "investor's") + ' name'), badMobile = V.mobile(b.referrerMobile);
      if (badName) return send(res, 400, { error: badName, field: 'referrerName' });
      if (badMobile) return send(res, 400, { error: badMobile, field: 'referrerMobile' });
      if (row.referrer_mobile === row.mobile) return send(res, 400, { error: 'This is your own number. Enter the mobile number of the person who referred you.', field: 'referrerMobile' });
    }
  }

  if (type === 'investor' && await noSuchDomain(row.email)) return send(res, 400, { error: 'This email address does not exist. Please check the part after the @.', field: 'email' });

  row.consent = true;
  row.page = clean(b.page, 300) || null;
  row.user_agent = clean(req.headers['user-agent'], 300) || null;

  await db('POST', T_ENQUIRIES, row, { Prefer: 'return=minimal' });

  // tell the admin's phone (Android app). Short line only; it never delays or fails the form.
  const what = type === 'landowner' ? `Landowner · ${row.location}` : brochure ? 'Asked for the Ajna brochure' : type === 'interested' ? `Interested in ${row.location}` : `Investor${row.interest ? ' · ' + row.interest : ''}`;
  await Promise.race([notifyAdmins({ title: 'New enquiry', body: `${row.name} — ${what}`, url: '/admin#enquiries' }), sleep(5000)]);
  send(res, 200, { ok: true });
});
