/* Minimal Supabase (PostgREST) client for the server functions.
   Needs two Vercel env vars:
     SUPABASE_URL               https://<project-ref>.supabase.co
     SUPABASE_SERVICE_ROLE_KEY  the project's service_role (secret) key — server only, never in the browser
   Tables: see supabase/migrations/002_sripadhainfrawish_backend.sql */

export const T_ENQUIRIES = 'sripadhainfrawish_enquiries';
export const T_ADMIN = 'sripadhainfrawish_admin_credentials';

/* Which slice of data this deployment uses: live site = production, preview links = preview. */
export const DATA_ENV = ['production', 'preview', 'development'].includes(process.env.DATA_ENV)
  ? process.env.DATA_ENV
  : (process.env.VERCEL_ENV === 'production' ? 'production' : process.env.VERCEL_ENV === 'preview' ? 'preview' : 'development');

function config() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) throw new Error('Supabase is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing)');
  return { url, key };
}

/* db('GET', 'table?select=*&env=eq.production') etc. Returns parsed JSON (or null for empty bodies). */
export async function db(method, pathAndQuery, body, extraHeaders = {}) {
  const { url, key } = config();
  const r = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: key,
      // legacy service_role keys are JWTs and also go in Authorization; new sb_secret_… keys go in apikey only
      ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...extraHeaders
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await r.text();
  if (!r.ok) {
    const err = new Error(`Supabase ${method} ${pathAndQuery.split('?')[0]} failed: ${r.status} ${text.slice(0, 300)}`);
    err.status = r.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}
