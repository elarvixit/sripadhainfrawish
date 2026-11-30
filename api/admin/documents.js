/* /api/admin/documents — files the admin uploads for one investor
   GET    ?user=<userId>               — that investor's documents
   POST   { step:'start', userId, projectId?, title, fileName, contentType, size }
            → { uploadUrl, path }   the browser PUTs the file straight to Supabase Storage
   POST   { step:'finish', userId, projectId?, title, fileName, contentType, size, path }
            → records the document once the file is in storage
   GET    ?id=<docId>&download=1       — short-lived download link
   DELETE ?id=<docId>                  — remove the file and its record */
import crypto from 'node:crypto';
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid } from '../_lib/common.js';
import { db, signedUploadUrl, signedDownloadUrl, objectExists, removeObjects, T_USERS, T_PROJECTS, T_DOCUMENTS, DATA_ENV } from '../_lib/db.js';

export const ALLOWED_TYPES = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx'
};
const MAX_BYTES = 25 * 1024 * 1024;
const DOC_COLS = `id,title,file_name,content_type,size_bytes,uploaded_at,project_id,${T_PROJECTS}(name)`;

const safeName = n => clean(n, 150).replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_') || 'document';

async function checkTargets(res, userId, projectId) {
  if (!isUuid(userId)) { send(res, 400, { error: 'Choose an investor.' }); return false; }
  const [u] = await db('GET', `${T_USERS}?select=id&id=eq.${userId}&env=eq.${DATA_ENV}&deleted_at=is.null`);
  if (!u) { send(res, 404, { error: 'Investor not found' }); return false; }
  if (projectId) {
    if (!isUuid(projectId)) { send(res, 400, { error: 'Invalid project' }); return false; }
    const [p] = await db('GET', `${T_PROJECTS}?select=id&id=eq.${projectId}&env=eq.${DATA_ENV}&deleted_at=is.null`);
    if (!p) { send(res, 404, { error: 'Project not found' }); return false; }
  }
  return true;
}

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  if (!(await requireAdminReady(req, res))) return;
  const q = req.query || {};

  if (req.method === 'GET' && q.id) {
    if (!isUuid(q.id)) return send(res, 400, { error: 'Invalid id' });
    const [d] = await db('GET', `${T_DOCUMENTS}?select=file_path,file_name&id=eq.${q.id}&env=eq.${DATA_ENV}`);
    if (!d) return send(res, 404, { error: 'Not found' });
    return send(res, 200, { url: await signedDownloadUrl(d.file_path, q.download ? d.file_name : null) });
  }

  if (req.method === 'GET') {
    if (!isUuid(q.user)) return send(res, 400, { error: 'Choose an investor.' });
    const rows = await db('GET', `${T_DOCUMENTS}?select=${DOC_COLS}&user_id=eq.${q.user}&env=eq.${DATA_ENV}&order=uploaded_at.desc`);
    return send(res, 200, { items: rows.map(r => ({ ...r, project: r[T_PROJECTS]?.name || null, [T_PROJECTS]: undefined })) });
  }

  if (req.method === 'DELETE') {
    if (!isUuid(q.id)) return send(res, 400, { error: 'Invalid id' });
    const [d] = await db('GET', `${T_DOCUMENTS}?select=file_path&id=eq.${q.id}&env=eq.${DATA_ENV}`);
    if (!d) return send(res, 404, { error: 'Not found' });
    await removeObjects([d.file_path]);
    await db('DELETE', `${T_DOCUMENTS}?id=eq.${q.id}`, undefined, { Prefer: 'return=minimal' });
    return send(res, 200, { ok: true });
  }

  // POST: two-step upload
  const b = jsonBody(req, res); if (!b) return;
  const userId = clean(b.userId, 60), projectId = clean(b.projectId, 60) || null;
  const title = clean(b.title, 200), contentType = clean(b.contentType, 120), size = Number(b.size) || 0;
  if (!title) return send(res, 400, { error: 'Give the document a title.' });
  if (!ALLOWED_TYPES[contentType]) return send(res, 400, { error: 'Only PDF, JPG, PNG, WEBP, Word or Excel files can be uploaded.' });
  if (size <= 0 || size > MAX_BYTES) return send(res, 400, { error: 'Files must be smaller than 25 MB.' });
  if (!(await checkTargets(res, userId, projectId))) return;

  if (b.step === 'start') {
    const path = `${DATA_ENV}/${userId}/${crypto.randomUUID()}-${safeName(b.fileName)}`;
    return send(res, 200, { path, uploadUrl: await signedUploadUrl(path) });
  }

  if (b.step === 'finish') {
    const path = clean(b.path, 400);
    if (!path.startsWith(`${DATA_ENV}/${userId}/`) || path.includes('..')) return send(res, 400, { error: 'Invalid upload' });
    if (!(await objectExists(path))) return send(res, 400, { error: 'The file did not finish uploading. Please try again.' });
    const [row] = await db('POST', T_DOCUMENTS, {
      env: DATA_ENV, user_id: userId, project_id: projectId, title,
      file_path: path, file_name: safeName(b.fileName), content_type: contentType, size_bytes: size
    }, { Prefer: 'return=representation' });
    return send(res, 200, { item: row });
  }

  send(res, 400, { error: 'Unsupported request' });
});
