/* POST /api/submit — saves an investor or landowner enquiry from the website forms. */
import crypto from 'node:crypto';
import { send, onlyMethods, jsonBody, clean, writeJson, SUBMISSIONS } from './_lib/common.js';

const FIELDS = {
  investor: { required: ['name', 'mobile', 'email'], optional: ['city', 'interest', 'range', 'message'] },
  landowner: { required: ['name', 'mobile', 'location'], optional: ['size', 'ownership', 'discussion', 'message'] }
};

export default async function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  const b = jsonBody(req, res);
  if (!b) return;

  // honeypot: real visitors never see or fill this field
  if (clean(b.website)) return send(res, 200, { ok: true });

  const type = clean(b.type, 20);
  const spec = FIELDS[type];
  if (!spec) return send(res, 400, { error: 'Unknown form' });

  const entry = { type };
  for (const f of [...spec.required, ...spec.optional]) entry[f] = clean(b[f], f === 'message' ? 2000 : 200);
  const missing = spec.required.filter(f => !entry[f]);
  if (missing.length) return send(res, 400, { error: 'Please fill in: ' + missing.join(', ') });
  if (entry.mobile.replace(/\D/g, '').length < 7) return send(res, 400, { error: 'Please enter a valid mobile number' });
  if (type === 'investor' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry.email)) return send(res, 400, { error: 'Please enter a valid email' });
  if (b.consent !== true) return send(res, 400, { error: 'Consent is required' });

  const now = new Date();
  entry.id = crypto.randomUUID();
  entry.consent = true;
  entry.submittedAt = now.toISOString();
  entry.page = clean(b.page, 300);
  entry.userAgent = clean(req.headers['user-agent'], 300);

  try {
    await writeJson(`${SUBMISSIONS}${type}/${now.toISOString().replace(/[:.]/g, '-')}-${entry.id}.json`, entry);
    send(res, 200, { ok: true });
  } catch (err) {
    console.error('submit failed', err);
    send(res, 500, { error: 'Could not save right now. Please try again or contact us on WhatsApp.' });
  }
}
