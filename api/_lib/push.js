/* Phone notifications for the admin (Android app), sent through Firebase Cloud Messaging.

   Needs one Vercel env var:
     FIREBASE_SERVICE_ACCOUNT   the whole "service account" JSON file from the Firebase project
                                (Project settings → Service accounts → Generate new private key),
                                pasted as one value. Server only; never in the browser or the APK.
   Without it, notifications are simply switched off and everything else works as before.

   Phones are listed in sripadhainfrawish_push_devices (supabase/migrations/013_*.sql).
   A notification never carries more than a short line (who sent what); the details stay in /admin. */
import crypto from 'node:crypto';
import { db, T_PUSH, DATA_ENV } from './db.js';

function account() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || '';
  if (!raw) return null;
  try {
    const a = JSON.parse(raw);
    if (!a.client_email || !a.private_key || !a.project_id) throw new Error('missing fields');
    return { email: a.client_email, key: String(a.private_key).replace(/\\n/g, '\n'), project: a.project_id };
  } catch (e) {
    console.error('push: FIREBASE_SERVICE_ACCOUNT is not a valid service account file:', e.message);
    return null;
  }
}
export const pushConfigured = () => !!account();

/* Google access token for the service account (cached while this function instance stays warm). */
let cached = { token: '', exp: 0, email: '' };
async function accessToken(a) {
  const now = Math.floor(Date.now() / 1000);
  if (cached.token && cached.email === a.email && cached.exp - 60 > now) return cached.token;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: a.email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  });
  const jwt = unsigned + '.' + crypto.createSign('RSA-SHA256').update(unsigned).sign(a.key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.access_token) throw new Error(`Google sign-in for notifications failed: ${r.status} ${String(data.error_description || data.error || '').slice(0, 200)}`);
  cached = { token: data.access_token, exp: now + (data.expires_in || 3600), email: a.email };
  return cached.token;
}

const short = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/* Sends one notification to every registered admin phone of this environment.
   Never throws and never takes long: a form submission must not fail or hang because of it.
   `url` is the page the app opens when the notification is tapped (a path on this site). */
export async function notifyAdmins({ title, body, url = '/admin' }) {
  try {
    const a = account();
    if (!a) return { sent: 0, skipped: 'not configured' };
    const rows = await db('GET', `${T_PUSH}?select=token&env=eq.${DATA_ENV}&order=last_seen_at.desc&limit=20`);
    if (!rows || !rows.length) return { sent: 0 };
    const token = await accessToken(a);
    const dead = [];
    let sent = 0;
    await Promise.all(rows.map(async row => {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 4000);
      try {
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(a.project)}/messages:send`, {
          method: 'POST', signal: ctl.signal,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: {
            token: row.token,
            notification: { title: short(title, 60), body: short(body, 140) },
            data: { url: String(url) },
            android: { priority: 'HIGH', notification: { channel_id: 'admin_alerts' } }
          } })
        });
        if (r.ok) sent++;
        else {
          const text = (await r.text()).slice(0, 300);
          if (r.status === 404 || /UNREGISTERED/.test(text)) dead.push(row.token);   // app removed or its data cleared
          else console.error('push: send failed', r.status, text);
        }
      } catch (e) { console.error('push: send error', e.message); }
      finally { clearTimeout(timer); }
    }));
    if (dead.length) await db('DELETE', `${T_PUSH}?env=eq.${DATA_ENV}&token=in.(${dead.map(t => `"${t.replace(/["\\]/g, '')}"`).join(',')})`).catch(e => console.error('push: cleanup', e.message));
    return { sent };
  } catch (e) {
    console.error('push:', e.message);
    return { sent: 0, error: true };
  }
}
