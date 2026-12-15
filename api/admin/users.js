/* /api/admin/users — investor accounts
   GET                               — all investors with their project tags and document counts
   POST                              — { name, mobile, email, notes, projectIds[], password, mustChange } create
   PATCH  ?id=<id>                   — { name, mobile, email, notes, active, projectIds[] } update and re-tag
   POST   ?id=<id>&action=password   — { password, mustChange } set a new password chosen by the admin
   POST   ?action=import             — { rows:[{ investorId, name, mobile, aadhaar, pan, projectId, surveyNumber, totalArea,
                                        coInvestors[], password? }] } add or update up to 40 investors from an Excel sheet.
                                        A row matches an existing investor by Investor ID, else by mobile. A row without
                                        a mobile is kept as a record with no login.
   GET    ?deleted=1                 — investors in "Recently deleted"
   DELETE ?id=<id>                   — move to "Recently deleted" (cannot sign in; documents kept)
   PATCH  ?id=<id>&action=restore    — bring a deleted investor back
   DELETE ?id=<id>&forever=1         — permanently delete a deleted investor and all of their documents
   POST   ?action=bulk { op, ids }   — op "restore" or "forever" for many investors in Recently deleted at once
   GET    ?id=<id>&action=login      — the login details to send to this investor: { name, mobile, state, password }.
                                        state 'temp' = still on the first password (password is included),
                                        'unknown' = on a first password that was never kept, 'own' = they set their own,
                                        'none' = no login yet.

   The admin shares the mobile number and password with the investor. With mustChange the investor
   must replace it with their own password at their first sign-in. */
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid, normalizeMobile, hashPassword, verifyPassword, passwordProblem, lockSecret, unlockSecret, surveyGroups } from '../_lib/common.js';
import { db, ask, removeObjects, T_USERS, T_USER_PROJECTS, T_DOCUMENTS, T_PROJECTS, DATA_ENV } from '../_lib/db.js';
import { SETUP_020, SETUP_022, readLand, missing } from '../_lib/project-info.js';
import '../../assets/validate.js';

const PUBLIC_COLS = `id,name,mobile,email,notes,survey_number,investor_code,aadhaar,pan,total_area,co_investors,password_hash,active,password_set_at,last_login_at,created_at,deleted_at,${T_USER_PROJECTS}(project_id),${T_DOCUMENTS}(count)`;

/* family details live in their own column (migration 018), read separately so the page works before 018 is run */
async function addFamily(rows, one){
  if (!rows.length) return rows;
  return addExtras(rows, askExtras(one ? rows[0].id : null));
}
/* the three extra questions, sent together */
const askExtras = id => [
  ask(`${T_USERS}?select=id,family&${id ? 'id=eq.' + id : 'env=eq.' + DATA_ENV + '&family=not.is.null'}`),
  ask(`${T_USERS}?select=id,investments&${id ? 'id=eq.' + id : 'env=eq.' + DATA_ENV + '&investments=not.is.null'}`),
  ask(`${T_USER_PROJECTS}?select=user_id,project_id,land&${id ? 'user_id=eq.' + id + '&' : ''}land=not.is.null`)
];
async function addExtras(rows, [qFamily, qInvested, qLand]){
  try {
    const f = await qFamily;
    const m = Object.fromEntries(f.map(x => [x.id, x.family]));
    rows.forEach(r => { r.family = m[r.id] || null; });
  } catch { /* 018 not run yet */ }
  try {                                                    // total investment per project (migration 020)
    const f = await qInvested;
    const m = Object.fromEntries(f.map(x => [x.id, x.investments]));
    rows.forEach(r => { r.investments = m[r.id] || null; });
  } catch { /* 020 not run yet */ }
  try {                                                    // land dates that differ from the project's (migration 022)
    const f = await qLand;
    const m = {}; f.forEach(x => { (m[x.user_id] ||= {})[x.project_id] = x.land; });
    rows.forEach(r => { r.lands = m[r.id] || null; });
  } catch { /* 022 not run yet */ }
  return rows;
}
function shape(u) {
  return {
    id: u.id, name: u.name, mobile: u.mobile, email: u.email, notes: u.notes, surveyNumber: u.survey_number, active: u.active,
    investorId: u.investor_code || '', aadhaar: u.aadhaar || '', pan: u.pan || '', totalArea: u.total_area || '', coInvestors: coAll(u.co_investors), coByProject: coMap(u.co_investors),
    canLogin: !!(u.mobile && u.password_hash),        // the hash itself never leaves the server
    mustChangePassword: !u.password_set_at, passwordSetAt: u.password_set_at,
    lastLoginAt: u.last_login_at, createdAt: u.created_at, deletedAt: u.deleted_at || null,
    projectIds: (u[T_USER_PROJECTS] || []).map(x => x.project_id),
    documents: u[T_DOCUMENTS]?.[0]?.count || 0,
    investments: u.investments || {},                // { "<project id>": total investment agreed } (migration 020)
    lands: u.lands || {},                            // { "<project id>": land dates of this investor, where they differ from the project's } (migration 022)
    family: u.family || null                         // filled in by the investor after their first sign-in (migration 018)
  };
}

/* { "<project id>": "25,00,000" } → clean numbers; an empty amount is left out. null = something is not a number. */
function readInvestments(v) {
  const out = {};
  for (const [k, x] of Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {}).slice(0, 50)) {
    const t = String(x ?? '').replace(/[,₹\s]/g, '');
    if (!t || !isUuid(k)) continue;
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(t)) return null;
    if (Number(t) > 0) out[k] = Number(t);
  }
  return out;
}
/* Investor ID (e.g. SIW01), Aadhaar, PAN, total area and co-investors: only the ones present in the request are touched. */
const codeOf = v => clean(v, 40).toUpperCase().replace(/\s+/g, '');
/* co-investors are stored as a list (not tied to a project, e.g. from the Excel import) or, once they are set
   per project in Manage, as { "<project id>": [IDs], "": [IDs not tied to a project] } */
const coMap = c => Array.isArray(c) ? (c.length ? { '': c } : {}) : c && typeof c === 'object' ? Object.fromEntries(Object.entries(c).filter(([, v]) => Array.isArray(v) && v.length)) : {};
const coAll = c => [...new Set(Object.values(coMap(c)).flat())];
const codesOf = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[,;]+/)).map(codeOf).filter(Boolean))].slice(0, 400);   // a large project can have well over a hundred co-investors
function readExtras(b) {
  const x = {};
  if ('investorId' in b) x.investor_code = codeOf(b.investorId) || null;
  if ('aadhaar' in b) x.aadhaar = String(b.aadhaar ?? '').replace(/\D/g, '').slice(0, 16) || null;
  if ('pan' in b) x.pan = clean(b.pan, 20).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || null;
  if ('totalArea' in b) x.total_area = clean(b.totalArea, 60) || null;
  if (b.coByProject && typeof b.coByProject === 'object' && !Array.isArray(b.coByProject)) {
    const m = {};
    for (const [k, v] of Object.entries(b.coByProject).slice(0, 60)) { if (k && !isUuid(k)) continue; const codes = codesOf(v); if (codes.length) m[k] = codes; }
    const keys = Object.keys(m);
    x.co_investors = !keys.length ? [] : keys.length === 1 && keys[0] === '' ? m[''] : m;
  } else if ('coInvestors' in b) x.co_investors = codesOf(b.coInvestors);
  return x;
}

/* The same field rules as the admin page (assets/validate.js). `was` is the investor as saved: a value that was not
   changed is never refused, so investors who came from the Excel import can always be edited. */
function fieldProblem(b, was = {}) {
  const V = globalThis.SIWCheck, changed = (k, old) => k in b && V.tidy(b[k]) && V.tidy(b[k]) !== V.tidy(old);
  const digits = v => String(v ?? '').replace(/\D/g, '');
  return (changed('name', was.name) && V.party(b.name))
    || (changed('mobile', was.mobile) && normalizeMobile(b.mobile) !== was.mobile && V.mobileAny(b.mobile))
    || (changed('email', was.email) && V.email(b.email))
    || (changed('aadhaar', was.aadhaar) && digits(b.aadhaar) !== digits(was.aadhaar) && V.aadhaar(b.aadhaar))
    || (changed('pan', was.pan) && V.pan(b.pan))
    || (changed('surveyNumber', was.survey_number) && !/\d/.test(b.surveyNumber) && 'Enter the survey number, for example 45/2.')
    || (changed('totalArea', was.total_area) && !/\d/.test(b.totalArea) && 'Enter the total area in numbers, for example 5400.')
    || '';
}

function readUser(b, res, requireSurvey = false, allowNoMobile = false) {
  const u = { name: clean(b.name, 150), mobile: normalizeMobile(b.mobile), email: clean(b.email, 200) || null, notes: clean(b.notes, 1000) || null };
  // survey number is required on create; on edits it is only touched when the request includes it
  if ('surveyNumber' in b || requireSurvey) {
    u.survey_number = clean(b.surveyNumber, 300) || null;
    if (!u.survey_number) { send(res, 400, { error: 'Survey number(s) are required.' }); return null; }
  }
  if (!u.name) { send(res, 400, { error: 'Name is required.' }); return null; }
  if (!u.mobile) {
    // an imported investor may have no mobile yet (no login); it can stay empty until one is known
    if (allowNoMobile && !String(b.mobile ?? '').trim()) u.mobile = null;
    else { send(res, 400, { error: 'Enter a valid mobile number (digits only, e.g. 9876543210).' }); return null; }
  }
  if (u.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email)) { send(res, 400, { error: 'Enter a valid email or leave it empty.' }); return null; }
  return { ...u, ...readExtras(b) };
}

/* Make an investor's project tags exactly `projectIds` (only projects of this environment). Tags that stay are not touched: they carry the land dates. */
async function setTags(userId, projectIds) {
  const wanted = [...new Set((Array.isArray(projectIds) ? projectIds : []).filter(isUuid))];
  // tags to projects sitting in "Recently deleted" are left alone, so restoring the project brings them back
  const hidden = (await db('GET', `${T_PROJECTS}?select=id&env=eq.${DATA_ENV}&deleted_at=not.is.null`)).map(p => p.id);
  const keep = [...new Set([...hidden, ...wanted])];
  await db('DELETE', `${T_USER_PROJECTS}?user_id=eq.${userId}${keep.length ? `&project_id=not.in.(${keep.join(',')})` : ''}`, undefined, { Prefer: 'return=minimal' });
  if (!wanted.length) return;
  const has = new Set((await db('GET', `${T_USER_PROJECTS}?select=project_id&user_id=eq.${userId}`)).map(t => t.project_id));
  const valid = (await db('GET', `${T_PROJECTS}?select=id&env=eq.${DATA_ENV}&deleted_at=is.null&id=in.(${wanted.join(',')})`)).filter(p => !has.has(p.id));
  if (valid.length) await db('POST', T_USER_PROJECTS, valid.map(p => ({ user_id: userId, project_id: p.id })), { Prefer: 'return=minimal' });
}

/* Keep (or wipe) the first password, locked. Kept only while the investor must still change it.
   Best effort: saving the investor never fails because of this (e.g. before migration 011 is run). */
async function rememberTemp(id, password, keep) {
  try { await db('PATCH', `${T_USERS}?id=eq.${id}`, { temp_password_enc: keep && password ? lockSecret(password) : null }, { Prefer: 'return=minimal' }); }
  catch { /* the column is added by migration 011 */ }
}

const duplicate = err => err.status === 409 || /23505|duplicate key/.test(String(err.message));
const duplicateCode = err => /investor_code/.test(String(err.message));

/* Shared logins (migration 014): investor → the investor whose login they use. Empty until that SQL is run. */
const NO_014 = 'Sharing a login is not switched on yet. Run the SQL file 014 in Supabase, then try again.';
const missing014 = err => /login_with|PGRST204|42703/.test(String(err.message));
async function loginLinks() {
  try { return { on: true, map: Object.fromEntries((await db('GET', `${T_USERS}?select=id,login_with&env=eq.${DATA_ENV}&login_with=not.is.null`)).map(r => [r.id, r.login_with])) }; }
  catch { return { on: false, map: {} }; }
}

const splitList = surveyGroups;
const plainNumber = s => { const t = String(s ?? '').replace(/,/g, '').trim(); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };

/* One row of an imported sheet → created / updated / error. Never throws for a bad row. */
async function importRow(r) {
  const name = clean(r?.name, 150), mobile = normalizeMobile(r?.mobile), x = readExtras({ investorId: r?.investorId, aadhaar: r?.aadhaar, pan: r?.pan, totalArea: r?.totalArea, coInvestors: r?.coInvestors });
  if (!name) return { status: 'error', error: 'Name is missing.' };
  if (String(r?.mobile ?? '').trim() && !mobile) return { status: 'error', error: 'The mobile number is not valid.' };
  const fields = { name, ...x, survey_number: clean(r?.surveyNumber, 300) || null };
  if (mobile) fields.mobile = mobile;
  // one investor can be in several projects: the sheet's rows for the same person arrive as one row with all their projects
  const projectIds = [...new Set([...(Array.isArray(r?.projectIds) ? r.projectIds : []), r?.projectId].filter(isUuid))].slice(0, 30);
  try {
    let existing = null;
    if (x.investor_code) [existing] = await db('GET', `${T_USERS}?select=id,mobile,password_salt,password_hash,password_set_at,survey_number,total_area,co_investors&env=eq.${DATA_ENV}&deleted_at=is.null&investor_code=eq.${encodeURIComponent(x.investor_code)}&limit=1`);
    if (!existing && mobile) [existing] = await db('GET', `${T_USERS}?select=id,mobile,password_salt,password_hash,password_set_at,survey_number,total_area,co_investors&env=eq.${DATA_ENV}&deleted_at=is.null&mobile=eq.${mobile}&limit=1`);
    // a sheet for ONE project files its co-investors under that project, next to the ones saved for other projects
    if (Array.isArray(fields.co_investors)) {
      const codes = fields.co_investors, key = projectIds.length === 1 ? projectIds[0] : '', m = coMap(existing?.co_investors);
      if (!codes.length) { if (existing) delete fields.co_investors; }
      else if (key || Object.keys(m).some(k => k)) { m[key] = codes; const keys = Object.keys(m); fields.co_investors = keys.length === 1 && keys[0] === '' ? m[''] : m; }
    }
    let id, status, passwordSet = false, firstPassword = null;
    // A login password is created only for someone who has a mobile number and no password yet, so an
    // investor who already signs in is never locked out by a second import.
    const wantsPw = typeof r?.password === 'string' && r.password;
    const newPw = () => {
      if (passwordProblem(r.password, '', '')) return null;
      const rec = hashPassword(r.password);
      return verifyPassword(r.password, rec) ? rec : null;                       // prove it before saving it
    };
    if (existing) {
      if (!fields.survey_number) delete fields.survey_number;                      // an empty cell never wipes what is already saved
      for (const k of ['aadhaar', 'pan', 'total_area']) if (!fields[k]) delete fields[k];
      // A sheet for a project this investor is not in yet ADDS its survey numbers and area to what is saved
      // (the same person joining a second project); a sheet for a project they are already in replaces them.
      if (projectIds.length && (fields.survey_number || fields.total_area)) {
        const tagged = (await db('GET', `${T_USER_PROJECTS}?select=project_id&user_id=eq.${existing.id}`)).map(t => t.project_id);
        if (tagged.length && projectIds.every(p => !tagged.includes(p))) {
          if (fields.survey_number && existing.survey_number) fields.survey_number = clean([...new Set([...splitList(existing.survey_number), ...splitList(fields.survey_number)])].join('; '), 300);
          if (fields.total_area && existing.total_area) { const a = plainNumber(existing.total_area), b = plainNumber(fields.total_area); if (a !== null && b !== null) fields.total_area = String(Math.round((a + b) * 100) / 100); }
        }
      }
      const loginMobile = mobile || existing.mobile;
      let rec = null;
      if (wantsPw && loginMobile && !existing.password_hash) { rec = newPw(); if (!rec) return { status: 'error', error: 'The password is too weak.' }; }
      const [saved] = await db('PATCH', `${T_USERS}?id=eq.${existing.id}`, { ...fields, ...(rec ? { password_salt: rec.salt, password_hash: rec.hash, password_set_at: null } : {}), updated_at: new Date().toISOString() }, { Prefer: 'return=representation' });
      if (rec) { if (!saved || saved.password_hash !== rec.hash) return { status: 'error', error: 'The password could not be saved. Import this row again.' }; passwordSet = true; await rememberTemp(existing.id, r.password, true); }
      id = existing.id; status = 'updated';
      // Importing the same sheet again (for example after an import that was interrupted before its password
      // sheet downloaded): an investor who is still on their first password gets that SAME password back in
      // the new sheet. Nothing is changed for them; a password the investor chose themselves is never shown.
      if (!rec && wantsPw && loginMobile && existing.password_hash && !existing.password_set_at) {
        try {
          const enc = (await db('GET', `${T_USERS}?select=temp_password_enc&id=eq.${existing.id}`))[0]?.temp_password_enc;
          const pw = enc ? unlockSecret(enc) : null;
          if (pw && verifyPassword(pw, { algo: 'scrypt', salt: existing.password_salt, hash: existing.password_hash })) firstPassword = pw;
        } catch { /* migration 011 not run: the first password was never kept */ }
      }
    } else {
      let pw = {}, rec = null;
      if (mobile && wantsPw) {
        rec = newPw(); if (!rec) return { status: 'error', error: 'The password is too weak.' };
        pw = { password_salt: rec.salt, password_hash: rec.hash, password_set_at: null };   // must change it at first sign-in
      }
      const [row] = await db('POST', T_USERS, { ...fields, ...pw, env: DATA_ENV }, { Prefer: 'return=representation' });
      if (rec) { if (row.password_hash !== rec.hash) return { status: 'error', error: 'The password could not be saved. Import this row again.' }; passwordSet = true; await rememberTemp(row.id, r.password, true); }
      id = row.id; status = 'created';
    }
    if (projectIds.length) {
      const live = await db('GET', `${T_PROJECTS}?select=id&id=in.(${projectIds.join(',')})&env=eq.${DATA_ENV}&deleted_at=is.null`);
      for (const p of live) await db('POST', `${T_USER_PROJECTS}?on_conflict=user_id,project_id`, { user_id: id, project_id: p.id }, { Prefer: 'resolution=ignore-duplicates,return=minimal' });
    }
    // the same mobile number as another investor (husband and wife): no login of their own, they share that investor's
    let shared = false;
    const shareMobile = normalizeMobile(r?.shareLoginMobile);
    if (shareMobile && !mobile && !existing?.mobile) {
      try {
        const [owner] = await db('GET', `${T_USERS}?select=id,login_with&mobile=eq.${shareMobile}&env=eq.${DATA_ENV}&deleted_at=is.null&limit=1`);
        if (owner && owner.id !== id && !owner.login_with) { await db('PATCH', `${T_USERS}?id=eq.${id}`, { login_with: owner.id }, { Prefer: 'return=minimal' }); shared = true; }
      } catch { /* migration 014 not run yet: saved without a login */ }
    }
    return { status, id, login: !!(mobile || existing?.mobile), passwordSet, shared, ...(firstPassword ? { firstPassword } : {}) };
  } catch (err) {
    if (duplicate(err)) return { status: 'error', error: duplicateCode(err) ? 'Another investor already has this Investor ID.' : 'This mobile number is already used by another investor (check Recently deleted too).' };
    return { status: 'error', error: 'Could not save this row.' };
  }
}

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

  if (req.method === 'GET' && req.query?.action === 'login') {
    if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
    const [u] = await db('GET', `${T_USERS}?select=id,name,mobile,password_salt,password_hash,password_set_at&id=eq.${id}&env=eq.${DATA_ENV}&deleted_at=is.null`);
    if (!u) return send(res, 404, { error: 'Investor not found' });
    let state = !(u.mobile && u.password_hash) ? 'none' : u.password_set_at ? 'own' : 'unknown', password = null;
    if (state === 'unknown') {
      let enc = null;
      try { enc = (await db('GET', `${T_USERS}?select=temp_password_enc&id=eq.${id}`))[0]?.temp_password_enc; } catch { /* migration 011 not run yet */ }
      const pw = enc ? unlockSecret(enc) : null;
      // only a password that still opens the account is ever handed back
      if (pw && verifyPassword(pw, { algo: 'scrypt', salt: u.password_salt, hash: u.password_hash })) { state = 'temp'; password = pw; }
    }
    return send(res, 200, { name: u.name, mobile: u.mobile || '', state, password });
  }

  if (req.method === 'GET') {
    const deleted = !!req.query?.deleted;
    const extras = askExtras(null), qLinks = loginLinks();                  // asked together with the list itself
    const rows = await db('GET', `${T_USERS}?select=${PUBLIC_COLS}&env=eq.${DATA_ENV}&deleted_at=${deleted ? 'not.is.null' : 'is.null'}&order=${deleted ? 'deleted_at' : 'created_at'}.desc`);
    const links = await qLinks;
    await addExtras(rows, extras);
    return send(res, 200, { items: rows.map(r => ({ ...shape(r), loginWith: links.map[r.id] || null })), sharedLogin: links.on });
  }

  if (req.method === 'POST' && !id && req.query?.action === 'import') {
    const b = jsonBody(req, res); if (!b) return;
    const rows = Array.isArray(b.rows) ? b.rows : [];
    if (!rows.length) return send(res, 400, { error: 'There are no rows to import.' });
    if (rows.length > 40) return send(res, 400, { error: 'Send at most 40 rows at a time.' });
    const results = [];
    for (const r of rows) results.push(await importRow(r));      // one at a time, so two rows for the same person cannot collide
    return send(res, 200, { results });
  }

  // several investors in "Recently deleted" at once: restore them, or delete them for good.
  // Only rows that are already in Recently deleted are touched, whatever ids are sent.
  if (req.method === 'POST' && !id && req.query?.action === 'bulk') {
    const b = jsonBody(req, res); if (!b) return;
    const op = b.op === 'restore' || b.op === 'forever' ? b.op : '';
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).filter(isUuid))];
    if (!op) return send(res, 400, { error: 'Unsupported request' });
    if (!ids.length) return send(res, 400, { error: 'Select at least one investor.' });
    if (ids.length > 500) return send(res, 400, { error: 'Select at most 500 investors at a time.' });
    let done = 0, failed = 0;
    for (let i = 0; i < ids.length; i += 50) {
      const part = ids.slice(i, i + 50);
      const gone = (await db('GET', `${T_USERS}?select=id&env=eq.${DATA_ENV}&deleted_at=not.is.null&id=in.(${part.join(',')})`)).map(r => r.id);
      if (!gone.length) continue;
      if (op === 'forever') {
        const docs = await db('GET', `${T_DOCUMENTS}?select=file_path&user_id=in.(${gone.join(',')})`);
        await removeObjects(docs.map(d => d.file_path));
        await db('DELETE', `${T_USERS}?env=eq.${DATA_ENV}&deleted_at=not.is.null&id=in.(${gone.join(',')})`, undefined, { Prefer: 'return=minimal' });
        done += gone.length;
      } else {
        // one at a time: a restored investor whose mobile number is now used by someone else must not stop the others
        for (const g of gone) {
          try { await db('PATCH', `${T_USERS}?id=eq.${g}`, { deleted_at: null, updated_at: new Date().toISOString() }, { Prefer: 'return=minimal' }); done++; }
          catch (err) { if (!duplicate(err)) throw err; failed++; }
        }
      }
    }
    return send(res, 200, { ok: true, done, failed });
  }

  if (req.method === 'POST' && !id) {
    const b = jsonBody(req, res); if (!b) return;
    const u = readUser(b, res, true); if (!u) return;
    const wrong = fieldProblem(b); if (wrong) return send(res, 400, { error: wrong });
    const pw = passwordFields(b, res); if (!pw) return;
    let row;
    try { [row] = await db('POST', T_USERS, { ...u, ...pw, env: DATA_ENV }, { Prefer: 'return=representation' }); }
    catch (err) { if (duplicate(err)) return send(res, 409, { error: duplicateCode(err) ? 'Another investor already has this Investor ID.' : 'An investor with this mobile number already exists. If you deleted them earlier, restore them from Recently deleted.' }); throw err; }
    await rememberTemp(row.id, b.password, b.mustChange !== false);
    await setTags(row.id, b.projectIds);
    const [full] = await db('GET', `${T_USERS}?select=${PUBLIC_COLS}&id=eq.${row.id}`);
    return send(res, 200, { item: shape(full) });
  }

  if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
  const [existing] = await db('GET', `${T_USERS}?select=id,deleted_at,name,mobile,email,survey_number,aadhaar,pan,total_area&id=eq.${id}&env=eq.${DATA_ENV}`);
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
    await rememberTemp(id, b.password, b.mustChange !== false);
    return send(res, 200, { ok: true });
  }

  if (req.method === 'PATCH') {
    const b = jsonBody(req, res); if (!b) return;
    // "signs in with another investor's login": this investor then has no mobile number of their own
    const linking = 'loginWith' in b, link = isUuid(b.loginWith) ? b.loginWith : null;
    if (link) {
      if (link === id) return send(res, 400, { error: 'An investor cannot share their own login.' });
      try {
        const [owner] = await db('GET', `${T_USERS}?select=id,mobile,login_with&id=eq.${link}&env=eq.${DATA_ENV}&deleted_at=is.null`);
        if (!owner || !owner.mobile) return send(res, 400, { error: 'Choose an investor who has a mobile number to sign in with.' });
        if (owner.login_with) return send(res, 400, { error: 'That investor already shares someone else’s login. Choose the investor who owns the mobile number.' });
        const [dependant] = await db('GET', `${T_USERS}?select=id&login_with=eq.${id}&env=eq.${DATA_ENV}&deleted_at=is.null&limit=1`);
        if (dependant) return send(res, 400, { error: 'Other investors sign in with this investor’s login, so this one must keep their own mobile number.' });
      } catch (err) { if (missing014(err)) return send(res, 409, { error: NO_014 }); throw err; }
      b.mobile = '';
    }
    const u = readUser(b, res, false, !existing.mobile || !!link); if (!u) return;
    const wrong = fieldProblem(b, existing); if (wrong) return send(res, 400, { error: wrong });
    const invest = 'investments' in b ? readInvestments(b.investments) : undefined;
    if (invest === null) return send(res, 400, { error: 'Enter the total investment in numbers only, for example 2500000.' });
    if (invest) {                                          // saved first, on its own, so nothing is half saved when 020 has not been run
      try { await db('PATCH', `${T_USERS}?id=eq.${id}`, { investments: invest }, { Prefer: 'return=minimal' }); }
      catch (err) { if (!missing(err)) throw err; if (Object.keys(invest).length) return send(res, 409, { error: SETUP_020 }); }
    }
    const lands = {};                                      // { "<project id>": land dates of this investor in that project, null = same as the project }
    for (const [pid, v] of Object.entries(b.lands && typeof b.lands === 'object' ? b.lands : {}).slice(0, 50)) {
      if (!isUuid(pid)) continue;
      const l = readLand(v, 'Land details'); if (l.error) return send(res, 400, { error: l.error }); lands[pid] = l.value;
    }
    if (Object.values(lands).some(Boolean)) {
      try { await db('GET', `${T_USER_PROJECTS}?select=land&user_id=eq.${id}&limit=1`); } catch (err) { if (missing(err)) return send(res, 409, { error: SETUP_022 }); throw err; }
    }
    if (linking) u.login_with = link;
    if (typeof b.active === 'boolean') u.active = b.active;
    try { await db('PATCH', `${T_USERS}?id=eq.${id}`, { ...u, updated_at: new Date().toISOString() }, { Prefer: 'return=minimal' }); }
    catch (err) {
      if (duplicate(err)) return send(res, 409, { error: duplicateCode(err) ? 'Another investor already has this Investor ID.' : 'Another investor already uses this mobile number. If they are family and share one number, choose that investor under “Signs in with another investor’s login” instead.' });
      if (linking && missing014(err)) return send(res, 409, { error: NO_014 });
      throw err;
    }
    if (Array.isArray(b.projectIds)) await setTags(id, b.projectIds);
    try { for (const [pid, land] of Object.entries(lands)) await db('PATCH', `${T_USER_PROJECTS}?user_id=eq.${id}&project_id=eq.${pid}`, { land }, { Prefer: 'return=minimal' }); }
    catch (err) { if (!missing(err)) throw err; }          // 022 not run yet, and there was nothing to keep
    const [full] = await db('GET', `${T_USERS}?select=${PUBLIC_COLS}&id=eq.${id}`);
    await addFamily([full], true);
    return send(res, 200, { item: { ...shape(full), loginWith: (await loginLinks()).map[id] || null } });
  }

  if (req.method === 'DELETE') {
    if (req.query?.forever) return send(res, 400, { error: 'Delete the investor first; it can then be removed permanently from Recently deleted.' });
    await db('PATCH', `${T_USERS}?id=eq.${id}`, { deleted_at: new Date().toISOString() }, { Prefer: 'return=minimal' });
    return send(res, 200, { ok: true });
  }

  send(res, 400, { error: 'Unsupported request' });
});
