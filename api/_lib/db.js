/* Minimal Supabase (PostgREST) client for the server functions.
   Needs two Vercel env vars:
     SUPABASE_URL               https://<project-ref>.supabase.co
     SUPABASE_SERVICE_ROLE_KEY  the project's service_role (secret) key — server only, never in the browser
   Tables: see supabase/migrations/002_sripadhainfrawish_backend.sql */

export const T_ENQUIRIES = 'sripadhainfrawish_enquiries';
export const T_ADMIN = 'sripadhainfrawish_admin_credentials';
export const T_PROJECTS = 'sripadhainfrawish_projects';
export const T_USERS = 'sripadhainfrawish_users';
export const T_USER_PROJECTS = 'sripadhainfrawish_user_projects';
export const T_DOCUMENTS = 'sripadhainfrawish_documents';
export const T_ADVANCE = 'sripadhainfrawish_advance_payments';
export const T_PUSH = 'sripadhainfrawish_push_devices';
export const T_PAYMENTS = 'sripadhainfrawish_payments';
export const T_REQUESTS = 'sripadhainfrawish_download_requests';
export const T_UPDATES = 'sripadhainfrawish_project_updates';
export const T_NEWS = 'sripadhainfrawish_news';
export const T_UPCOMING = 'sripadhainfrawish_upcoming';
export const T_TICKETS = 'sripadhainfrawish_support_tickets';
export const BUCKET = 'sripadhainfrawish-documents';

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

function authHeaders(key) {
  // legacy service_role keys are JWTs and also go in Authorization; new sb_secret_… keys go in apikey only
  return { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };
}

async function call(base, method, pathAndQuery, body, extraHeaders) {
  const { url, key } = config();
  const r = await fetch(`${url}/${base}/${pathAndQuery}`, {
    method,
    headers: { ...authHeaders(key), 'Content-Type': 'application/json', Accept: 'application/json', ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await r.text();
  if (!r.ok) {
    const err = new Error(`Supabase ${method} ${base}/${pathAndQuery.split('?')[0]} failed: ${r.status} ${text.slice(0, 300)}`);
    err.status = r.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

/* db('GET', 'table?select=*&env=eq.production') etc. Returns parsed JSON (or null for empty bodies). */
export const db = (method, pathAndQuery, body, extraHeaders = {}) => call('rest/v1', method, pathAndQuery, body, extraHeaders);

/* The same, started now and awaited later: several questions travel to the database together.
   (An error still reaches whoever awaits it; it only isn't reported as "unhandled" meanwhile.) */
export const ask = pathAndQuery => { const p = db('GET', pathAndQuery); p.catch(() => {}); return p; };

/* ---------- Storage (private bucket) ---------- */
const enc = p => p.split('/').map(encodeURIComponent).join('/');

/* A one-time URL the browser can PUT the file to directly (keeps big files off our functions). */
export async function signedUploadUrl(path) {
  const { url } = config();
  const r = await call('storage/v1', 'POST', `object/upload/sign/${BUCKET}/${enc(path)}`, {});
  return `${url}/storage/v1${r.url}`;
}

/* A short-lived download link; `downloadName` makes the browser save it under that name. */
export async function signedDownloadUrl(path, downloadName, seconds = 300) {
  const { url } = config();
  const r = await call('storage/v1', 'POST', `object/sign/${BUCKET}/${enc(path)}`, { expiresIn: seconds });
  const link = `${url}/storage/v1${r.signedURL || r.signedUrl}`;
  return downloadName ? `${link}&download=${encodeURIComponent(downloadName)}` : link;
}

/* Links for many files in one call: { path: url }. A file that is gone is simply not in the answer. */
export async function signedUrls(paths, seconds = 3600) {
  const list = [...new Set(paths.filter(Boolean))], out = {};
  if (!list.length) return out;
  const { url } = config();
  try {
    const r = await call('storage/v1', 'POST', `object/sign/${BUCKET}`, { expiresIn: seconds, paths: list });
    if (Array.isArray(r)) r.forEach(x => { const s = x.signedURL || x.signedUrl; if (s && x.path) out[x.path] = `${url}/storage/v1${s}`; });
  } catch (e) { console.error('signedUrls:', e.message); }
  return out;
}

/* Upload bytes straight from a server function (small files only, e.g. a payment screenshot). */
export async function uploadObject(path, bytes, contentType) {
  const { url, key } = config();
  const r = await fetch(`${url}/storage/v1/object/${BUCKET}/${enc(path)}`, {
    method: 'POST',
    headers: { ...authHeaders(key), 'Content-Type': contentType, 'x-upsert': 'false' },
    body: bytes
  });
  if (!r.ok) throw new Error(`Supabase upload ${path} failed: ${r.status} ${(await r.text()).slice(0, 300)}`);
}

/* True when the object exists in the bucket. */
export async function objectExists(path) {
  const dir = path.split('/').slice(0, -1).join('/');
  const name = path.split('/').pop();
  const list = await call('storage/v1', 'POST', `object/list/${BUCKET}`, { prefix: dir, search: name, limit: 5 });
  return Array.isArray(list) && list.some(o => o.name === name);
}

/* Copy an object inside the bucket (used to give each investor their own copy of a shared document). */
export async function copyObject(from, to) {
  await call('storage/v1', 'POST', 'object/copy', { bucketId: BUCKET, sourceKey: from, destinationKey: to });
}

export async function removeObjects(paths) {
  if (!paths.length) return;
  await call('storage/v1', 'DELETE', `object/${BUCKET}`, { prefixes: paths });
}
