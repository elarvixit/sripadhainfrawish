/* /api/admin/documents — files the admin uploads for one investor
   GET    ?user=<userId>               — that investor's documents
   POST   { step:'start', userId, projectId?, title, fileName, contentType, size }
            → { uploadUrl, path }   the browser PUTs the file straight to Supabase Storage
   POST   { step:'finish', userId, projectId?, title, fileName, contentType, size, path }
            → records the document once the file is in storage
   POST   { step:'bulk-start', userIds[], projectId?, title, fileName, contentType, size }
            → { uploadUrl, path }   one upload for a document that goes to many investors
   POST   { step:'bulk-finish', …same…, path }
            → every chosen investor gets their own copy of the file and a document record
   GET    ?id=<docId>&download=1       — short-lived download link
   DELETE ?id=<docId>                  — remove the file and its record
   GET    ?requests=1                  — investors' requests to download a document, newest first
   PATCH  ?request=<id> { status }     — 'approved' lets that investor download it, 'rejected' refuses
   PATCH  ?id=<docId> { docType, projectId } — change a document's type and project (migration 020)
   DELETE ?request=<id>                — remove a request (an approved download stops working) */
import crypto from 'node:crypto';
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid } from '../_lib/common.js';
import { SETUP_020, missing } from '../_lib/project-info.js';
import { db, signedUploadUrl, signedDownloadUrl, objectExists, removeObjects, copyObject, T_USERS, T_PROJECTS, T_DOCUMENTS, T_REQUESTS, DATA_ENV } from '../_lib/db.js';

export const ALLOWED_TYPES = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx'
};
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_SHARE = 300;   // investors per shared document
const DOC_COLS = `id,title,file_name,content_type,size_bytes,uploaded_at,project_id,${T_PROJECTS}(name)`;

const typeOf = v => clean(v, 60) || null;                // Sale Deed, RTC, JDA, … (migration 020)
/* saves rows with their type; before 020 is run they are saved without it */
async function addDocs(rows, prefer) {
  try { return await db('POST', T_DOCUMENTS, rows, { Prefer: prefer }); }
  catch (e) {
    if (!/doc_type/.test(e.message || '')) throw e;
    return db('POST', T_DOCUMENTS, rows.map(({ doc_type, ...r }) => r), { Prefer: prefer });
  }
}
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
  if (!onlyMethods(req, res, ['GET', 'POST', 'DELETE', 'PATCH'])) return;
  if (!(await requireAdminReady(req, res))) return;
  const q = req.query || {};
  const noRequests = e => e && (e.status === 404 || /does not exist|PGRST205|schema cache/i.test(e.message || ''));
  const SETUP = 'Download requests are not set up in the database yet. Run supabase/migrations/015_sripadhainfrawish_groups_payments_requests.sql in the Supabase SQL Editor.';

  if (req.method === 'GET' && q.requests) {
    let rows;
    try { rows = await db('GET', T_REQUESTS + '?select=*&env=eq.' + DATA_ENV + '&order=requested_at.desc&limit=500'); }
    catch (e) { if (noRequests(e)) return send(res, 200, { items: [], setupNeeded: true }); throw e; }
    const ids = list => [...new Set(list.filter(Boolean))];
    const docIds = ids(rows.map(r => r.document_id));
    const docs = docIds.length ? await db('GET', T_DOCUMENTS + '?select=id,title,file_name,user_id&id=in.(' + docIds.join(',') + ')&env=eq.' + DATA_ENV) : [];
    const docOf = Object.fromEntries(docs.map(d => [d.id, d]));
    const userIds = ids([...rows.map(r => r.user_id), ...docs.map(d => d.user_id)]);
    const users = userIds.length ? await db('GET', T_USERS + '?select=id,name,mobile,investor_code,survey_number&id=in.(' + userIds.join(',') + ')&env=eq.' + DATA_ENV) : [];
    const userOf = Object.fromEntries(users.map(u => [u.id, u]));
    return send(res, 200, { items: rows.filter(r => docOf[r.document_id]).map(r => {
      const d = docOf[r.document_id], by = userOf[r.user_id] || {}, owner = userOf[d.user_id] || {};
      return { id: r.id, status: r.status, requestedAt: r.requested_at, decidedAt: r.decided_at, documentId: d.id, title: d.title, fileName: d.file_name,
        investor: by.name || '', investorId: by.investor_code || '', mobile: by.mobile || '', surveyNumber: owner.survey_number || by.survey_number || '',
        owner: d.user_id !== r.user_id ? owner.name || '' : '' };
    }) });
  }

  if (req.method === 'PATCH' && q.id) {
    if (!isUuid(q.id)) return send(res, 400, { error: 'Invalid id' });
    const b = jsonBody(req, res); if (!b) return;
    const patch = {};
    if ('docType' in b) patch.doc_type = typeOf(b.docType);
    if ('projectId' in b) {
      const [p] = isUuid(b.projectId) ? await db('GET', `${T_PROJECTS}?select=id&id=eq.${b.projectId}&env=eq.${DATA_ENV}&deleted_at=is.null`) : [];
      if (b.projectId && !p) return send(res, 404, { error: 'Project not found' });
      patch.project_id = b.projectId || null;
    }
    if (!Object.keys(patch).length) return send(res, 400, { error: 'Nothing to save.' });
    try {
      const rows = await db('PATCH', `${T_DOCUMENTS}?id=eq.${q.id}&env=eq.${DATA_ENV}`, patch, { Prefer: 'return=representation' });
      return rows && rows.length ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Not found' });
    } catch (e) { if (missing(e)) return send(res, 503, { error: SETUP_020, setupNeeded: true }); throw e; }
  }

  if (req.method === 'PATCH') {
    if (!isUuid(q.request)) return send(res, 400, { error: 'Invalid id' });
    const b = jsonBody(req, res); if (!b) return;
    if (!['approved', 'rejected'].includes(b.status)) return send(res, 400, { error: 'Choose approve or reject.' });
    try {
      const done = await db('PATCH', T_REQUESTS + '?id=eq.' + q.request + '&env=eq.' + DATA_ENV, { status: b.status, decided_at: new Date().toISOString() }, { Prefer: 'return=representation' });
      if (!done || !done.length) return send(res, 404, { error: 'Request not found' });
      return send(res, 200, { ok: true, status: b.status });
    } catch (e) { if (noRequests(e)) return send(res, 503, { error: SETUP }); throw e; }
  }

  if (req.method === 'DELETE' && q.request) {
    if (!isUuid(q.request)) return send(res, 400, { error: 'Invalid id' });
    const gone = await db('DELETE', T_REQUESTS + '?id=eq.' + q.request + '&env=eq.' + DATA_ENV, undefined, { Prefer: 'return=representation' });
    if (!gone || !gone.length) return send(res, 404, { error: 'Request not found' });
    return send(res, 200, { ok: true });
  }

  if (req.method === 'GET' && q.id) {
    if (!isUuid(q.id)) return send(res, 400, { error: 'Invalid id' });
    const [d] = await db('GET', `${T_DOCUMENTS}?select=file_path,file_name&id=eq.${q.id}&env=eq.${DATA_ENV}`);
    if (!d) return send(res, 404, { error: 'Not found' });
    return send(res, 200, { url: await signedDownloadUrl(d.file_path, q.download ? d.file_name : null) });
  }

  if (req.method === 'GET') {
    if (!isUuid(q.user)) return send(res, 400, { error: 'Choose an investor.' });
    const rows = await db('GET', `${T_DOCUMENTS}?select=${DOC_COLS}&user_id=eq.${q.user}&env=eq.${DATA_ENV}&order=uploaded_at.desc`);
    let types = {};
    try { types = Object.fromEntries((await db('GET', `${T_DOCUMENTS}?select=id,doc_type&user_id=eq.${q.user}&env=eq.${DATA_ENV}`)).map(x => [x.id, x.doc_type])); } catch { /* 020 not run yet */ }
    return send(res, 200, { items: rows.map(r => ({ ...r, docType: types[r.id] || null, project: r[T_PROJECTS]?.name || null, [T_PROJECTS]: undefined })) });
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
  if (!/\p{L}/u.test(title)) return send(res, 400, { error: 'Give the document a title in words.' });
  if (!ALLOWED_TYPES[contentType]) return send(res, 400, { error: 'Only PDF, JPG, PNG, WEBP, Word or Excel files can be uploaded.' });
  if (size <= 0 || size > MAX_BYTES) return send(res, 400, { error: 'Files must be smaller than 50 MB.' });

  // one document shared with many investors
  if (b.step === 'bulk-start' || b.step === 'bulk-finish') {
    const ids = [...new Set((Array.isArray(b.userIds) ? b.userIds : []).filter(isUuid))];
    if (!ids.length) return send(res, 400, { error: 'Choose at least one investor.' });
    if (ids.length > MAX_SHARE) return send(res, 400, { error: `Share with at most ${MAX_SHARE} investors at a time.` });
    const found = await db('GET', `${T_USERS}?select=id&env=eq.${DATA_ENV}&deleted_at=is.null&id=in.(${ids.join(',')})`);
    if (found.length !== ids.length) return send(res, 400, { error: 'Some of the chosen investors no longer exist. Refresh and try again.' });
    if (projectId) {
      if (!isUuid(projectId)) return send(res, 400, { error: 'Invalid project' });
      const [p] = await db('GET', `${T_PROJECTS}?select=id&id=eq.${projectId}&env=eq.${DATA_ENV}&deleted_at=is.null`);
      if (!p) return send(res, 404, { error: 'Project not found' });
    }
    const shared = `${DATA_ENV}/shared/`;
    if (b.step === 'bulk-start') {
      const path = `${shared}${crypto.randomUUID()}-${safeName(b.fileName)}`;
      return send(res, 200, { path, uploadUrl: await signedUploadUrl(path) });
    }
    const path = clean(b.path, 400);
    if (!path.startsWith(shared) || path.includes('..')) return send(res, 400, { error: 'Invalid upload' });
    if (!(await objectExists(path))) return send(res, 400, { error: 'The file did not finish uploading. Please try again.' });
    const name = safeName(b.fileName);
    const rows = [];
    for (let i = 0; i < ids.length; i += 5) {          // a few copies at a time
      await Promise.all(ids.slice(i, i + 5).map(async uid => {
        const dest = `${DATA_ENV}/${uid}/${crypto.randomUUID()}-${name}`;
        await copyObject(path, dest);
        rows.push({ env: DATA_ENV, user_id: uid, project_id: projectId, title, file_path: dest, file_name: name, content_type: contentType, size_bytes: size, doc_type: typeOf(b.docType) });
      }));
    }
    await addDocs(rows, 'return=minimal');
    await removeObjects([path]).catch(() => {});
    return send(res, 200, { shared: rows.length });
  }

  if (!(await checkTargets(res, userId, projectId))) return;

  if (b.step === 'start') {
    const path = `${DATA_ENV}/${userId}/${crypto.randomUUID()}-${safeName(b.fileName)}`;
    return send(res, 200, { path, uploadUrl: await signedUploadUrl(path) });
  }

  if (b.step === 'finish') {
    const path = clean(b.path, 400);
    if (!path.startsWith(`${DATA_ENV}/${userId}/`) || path.includes('..')) return send(res, 400, { error: 'Invalid upload' });
    if (!(await objectExists(path))) return send(res, 400, { error: 'The file did not finish uploading. Please try again.' });
    const [row] = await addDocs([{
      env: DATA_ENV, user_id: userId, project_id: projectId, title,
      file_path: path, file_name: safeName(b.fileName), content_type: contentType, size_bytes: size, doc_type: typeOf(b.docType)
    }], 'return=representation');
    return send(res, 200, { item: row });
  }

  send(res, 400, { error: 'Unsupported request' });
});
