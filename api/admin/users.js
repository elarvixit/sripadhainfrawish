/* /api/admin/users — investor accounts
   GET                               — all investors with their project tags and document counts
   POST                              — { name, mobile, email, notes, projectIds[], password, mustChange } create
   PATCH  ?id=<id>                   — { name, mobile, email, notes, active, projectIds[] } update and re-tag
   POST   ?id=<id>&action=password   — { password, mustChange } set a new password chosen by the admin
   GET    ?deleted=1                 — investors in "Recently deleted"
   DELETE ?id=<id>                   — move to "Recently deleted" (cannot sign in; documents kept)
   PATCH  ?id=<id>&action=restore    — bring a deleted investor back
   DELETE ?id=<id>&forever=1         — permanently delete a deleted investor and all of their documents
   The admin shares the mobile number and password with the investor. With mustChange the investor
   must replace it with their own password at their first sign-in. */
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid, normalizeMobile, hashPassword, passwordProblem } from '../_lib/common.js';
import { db, removeObjects, T_USERS, T_USER_PROJECTS, T_DOCUMENTS, T_PROJECTS, DATA_ENV } from '../_lib/db.js';

const PUBLIC_COLS = `id,name,mobile,email,notes,survey_number,active,password_set_at,last_login_at,created_at,deleted_at,${T_USER_PROJECTS}(project_id),${T_DOCUMENTS}(count)`;

function shape(u) {
  return {
    id: u.id, name: u.name, mobile: u.mobile, email: u.email, notes: u.notes, surveyNumber: u.survey_number, active: u.active,
    mustChangePassword: !u.password_set_at, passwordSetAt: u.password_set_at,
    lastLoginAt: u.last_login_at, createdAt: u.created_at, deletedAt: u.deleted_at || null,
    projectIds: (u[T_USER_PROJECTS] || []).map(x => x.project_id),
    documents: u[T_DOCUMENTS]?.[0]?.count || 0
  };
}

function readUser(b, res, requireSurvey = false) {
  const u = { name: clean(b.name, 150), mobile: normalizeMobile(b.mobile), email: clean(b.email, 200) || null, notes: clean(b.notes, 1000) || null };
  // survey number is required on create; on edits it is only touched when the request includes it
  if ('surveyNumber' in b || requireSurvey) {
    u.survey_number = clean(b.surveyNumber, 300) || null;
    if (!u.survey_number) { send(res, 400, { error: 'Survey number(s) are required.' }); return null; }
  }
  if (!u.name) { send(res, 400, { error: 'Name is required.' }); return null; }
  if (!u.mobile) { send(res, 400, { error: 'Enter a valid mobile number (digits only, e.g. 9876543210).' }); return null; }
  if (u.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email)) { send(res, 400, { error: 'Enter a valid email or leave it empty.' }); return null; }
  return u;
}

/* Replace an investor's project tags with exactly `projectIds` (only projects of this environment). */
async function setTags(userId, projectIds) {
  const wanted = [...new Set((Array.isArray(projectIds) ? projectIds : []).filter(isUuid))];
  // tags to projects sitting in "Recently deleted" are left alone, so restoring the project brings them back
  const hidden = (await db('GET', `${T_PROJECTS}?select=id&env=eq.${DATA_ENV}&deleted_at=not.is.null`)).map(p => p.id);
  await db('DELETE', `${T_USER_PROJECTS}?user_id=eq.${userId}${hidden.length ? `&project_id=not.in.(${hidden.join(',')})` : ''}`, undefined, { Prefer: 'return=minimal' });
  if (!wanted.length) return;
  const valid = await db('GET', `${T_PROJECTS}?select=id&env=eq.${DATA_ENV}&deleted_at=is.null&id=in.(${wanted.join(',')})`);
  if (valid.length) await db('POST', T_USER_PROJECTS, valid.map(p => ({ user_id: userId, project_id: p.id })), { Prefer: 'return=minimal' });
}

const duplicate = err => err.status === 409 || /23505|duplicate key/.test(String(err.message));

/* Password fields for a password the admin chose. Returns null (and sends 400) if it is too weak. */
function passwordFields(b, res) {
  const problem = passwordProblem(typeof b.password === 'string' ? b.password : '', '', '');
  if (problem) { send(res, 400, { error: problem.replace('New password', 'Password') }); return null; }
  const rec = hashPassword(b.password);
  const now = new Date().toISOString();
  return { password_salt: rec.salt, password_hash: rec.hash, password_set_at: b.mustChange === false ? now : null, updated_at: now };
}

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!(await requireAdminReady(req, res))) return;

  const id = clean(req.query?.id, 60);

  if (req.method === 'GET') {
    const deleted = !!req.query?.deleted;
    const rows = await db('GET', `${T_USERS}?select=${PUBLIC_COLS}&env=eq.${DATA_ENV}&deleted_at=${deleted ? 'not.is.null' : 'is.null'}&order=${deleted ? 'deleted_at' : 'created_at'}.desc`);
    return send(res, 200, { items: rows.map(shape) });
  }

  if (req.method === 'POST' && !id) {
    const b = jsonBody(req, res); if (!b) return;
    const u = readUser(b, res, true); if (!u) return;
    const pw = passwordFields(b, res); if (!pw) return;
    let row;
    try { [row] = await db('POST', T_USERS, { ...u, ...pw, env: DATA_ENV }, { Prefer: 'return=representation' }); }
    catch (err) { if (duplicate(err)) return send(res, 409, { error: 'An investor with this mobile number already exists. If you deleted them earlier, restore them from Recently deleted.' }); throw err; }
    await setTags(row.id, b.projectIds);
    const [full] = await db('GET', `${T_USERS}?select=${PUBLIC_COLS}&id=eq.${row.id}`);
    return send(res, 200, { item: shape(full) });
  }

  if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
  const [existing] = await db('GET', `${T_USERS}?select=id,deleted_at&id=eq.${id}&env=eq.${DATA_ENV}`);
  if (!existing) return send(res, 404, { error: 'Investor not found' });

  // investors in "Recently deleted" can only be restored or permanently deleted
  if (existing.deleted_at) {
    if (req.method === 'PATCH' && req.query?.action === 'restore') {
      await db('PATCH', `${T_USERS}?id=eq.${id}`, { deleted_at: null, updated_at: new Date().toISOString() }, { Prefer: 'return=minimal' });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'DELETE' && req.query?.forever) {
      const docs = await db('GET', `${T_DOCUMENTS}?select=file_path&user_id=eq.${id}`);
      await removeObjects(docs.map(d => d.file_path));
      await db('DELETE', `${T_USERS}?id=eq.${id}`, undefined, { Prefer: 'return=minimal' });
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'Investor not found' });
  }

  if (req.method === 'POST' && req.query?.action === 'password') {
    const b = jsonBody(req, res); if (!b) return;
    const pw = passwordFields(b, res); if (!pw) return;
    await db('PATCH', `${T_USERS}?id=eq.${id}`, pw, { Prefer: 'return=minimal' });
    return send(res, 200, { ok: true });
  }

  if (req.method === 'PATCH') {
    const b = jsonBody(req, res); if (!b) return;
    const u = readUser(b, res); if (!u) return;
    if (typeof b.active === 'boolean') u.active = b.active;
    try { await db('PATCH', `${T_USERS}?id=eq.${id}`, { ...u, updated_at: new Date().toISOString() }, { Prefer: 'return=minimal' }); }
    catch (err) { if (duplicate(err)) return send(res, 409, { error: 'Another investor already uses this mobile number.' }); throw err; }
    if (Array.isArray(b.projectIds)) await setTags(id, b.projectIds);
    const [full] = await db('GET', `${T_USERS}?select=${PUBLIC_COLS}&id=eq.${id}`);
    return send(res, 200, { item: shape(full) });
  }

  if (req.method === 'DELETE') {
    if (req.query?.forever) return send(res, 400, { error: 'Delete the investor first; it can then be removed permanently from Recently deleted.' });
    await db('PATCH', `${T_USERS}?id=eq.${id}`, { deleted_at: new Date().toISOString() }, { Prefer: 'return=minimal' });
    return send(res, 200, { ok: true });
  }

  send(res, 400, { error: 'Unsupported request' });
});
