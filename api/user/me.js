/* GET /api/user/me — the signed-in investor, their tagged projects and their documents. */
import { send, onlyMethods, withErrors, surveyGroups } from '../_lib/common.js';
import { db, signedDownloadUrl, T_USERS, T_USER_PROJECTS, T_PROJECTS, T_DOCUMENTS, T_PAYMENTS, T_REQUESTS, DATA_ENV } from '../_lib/db.js';
import { requireUser, sharedWith } from '../_lib/investor.js';

/* Investors only view documents in the portal's viewer; that works for PDFs and images. */
export const VIEWABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET'])) return;
  const u = await requireUser(req, res); if (!u) return;

  const profile = { name: u.name, mobile: u.mobile, email: u.email, surveyNumber: u.survey_number || null, mustReset: u.mustReset };
  if (u.mustReset) return send(res, 200, { ...profile, projects: [], documents: [] });
  // family details (migration 018): asked once after the first sign-in; until 018 is run nothing is asked
  try { const [f] = await db('GET', `${T_USERS}?select=family&id=eq.${u.id}`); profile.needsFamily = !f?.family; } catch { profile.needsFamily = false; }

  // this login may also show other investors (a husband and wife on one mobile number)
  const people = [u, ...(await sharedWith(u))], shared = people.length > 1;
  const ids = people.map(p => p.id).join(','), nameOf = Object.fromEntries(people.map(p => [p.id, p.name]));
  if (shared) profile.people = people.map(p => ({ name: p.name, surveyNumber: p.survey_number || null }));

  const [allTags, docs] = await Promise.all([
    db('GET', `${T_USER_PROJECTS}?select=${T_PROJECTS}(id,name,location,status,description,image_path,map_path,map_regions,deleted_at)&user_id=in.(${ids})`),
    db('GET', `${T_DOCUMENTS}?select=id,title,content_type,size_bytes,uploaded_at,project_id,user_id,${T_PROJECTS}(name)&user_id=in.(${ids})&env=eq.${DATA_ENV}&order=uploaded_at.desc`)
  ]);
  const seenProject = new Set();
  const tags = allTags.filter(t => { const p = t[T_PROJECTS]; if (!p || seenProject.has(p.id)) return false; seenProject.add(p.id); return true; });   // a project both of them are in is listed once
  // co-investors: the investor sees their NAMES only (never a mobile, Aadhaar, PAN, land or documents),
  // each with the project they share (null when the office has not tied them to a project)
  let coInvestors = [];
  try {
    const own = await db('GET', `${T_USERS}?select=investor_code,co_investors&id=in.(${ids})&env=eq.${DATA_ENV}`);
    const mineCodes = new Set(own.map(o => o.investor_code).filter(Boolean));
    const projName = Object.fromEntries(tags.map(t => [t[`${T_PROJECTS}`].id, t[`${T_PROJECTS}`].name]));
    const ok = c => typeof c === 'string' && /^[A-Za-z0-9_-]{1,30}$/.test(c) && !mineCodes.has(c);
    const groups = new Map();                         // project id ('' = no project) → codes
    const add = (k, list) => { if (k && !projName[k]) return; const g = groups.get(k) || []; list.filter(ok).forEach(c => { if (!g.includes(c)) g.push(c); }); groups.set(k, g); };
    own.forEach(o => { const c = o.co_investors; if (Array.isArray(c)) add('', c); else if (c && typeof c === 'object') Object.entries(c).forEach(([k, v]) => Array.isArray(v) && add(k, v)); });
    const codes = [...new Set([...groups.values()].flat())].slice(0, 400);
    if (codes.length) {
      const rows = await db('GET', `${T_USERS}?select=name,investor_code&investor_code=in.(${codes.map(c => `"${c}"`).join(',')})&env=eq.${DATA_ENV}&deleted_at=is.null`);
      const nameOf = Object.fromEntries(rows.map(r => [r.investor_code, r.name]));
      const keys = [...groups.keys()].sort((a, b) => !a ? 1 : !b ? -1 : projName[a].localeCompare(projName[b]));
      coInvestors = keys.flatMap(k => groups.get(k).filter(c => nameOf[c]).map(c => ({ name: nameOf[c], project: k ? projName[k] : null })));
    }
  } catch { /* the import columns (migration 010) are not there: no co-investors to show */ }
  // project photos live in the private bucket; hand the page a one-hour link for each
  // the investor only ever receives the plots marked with their own survey number(s)
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '').replace(/^[^0-9]+(?=[0-9])/, '');   // "Sy. No. 54/5" → "54/5"
  // a plot is the investor's when it is marked with one of their survey numbers ("139-13, 14, 18" as a whole);
  // plots marked earlier with a single piece of it ("139-13") still count
  const mine = people.flatMap(p => [...surveyGroups(p.survey_number), ...String(p.survey_number || '').split(/[,;]+/)]).map(norm).filter(Boolean);
  const link = path => path ? signedDownloadUrl(path, null, 3600).catch(() => null) : null;
  const projects = await Promise.all(tags.map(t => t[T_PROJECTS]).filter(p => p && !p.deleted_at).map(async ({ image_path, map_path, map_regions, deleted_at, ...p }) => ({
    ...p, imageUrl: await link(image_path), mapUrl: await link(map_path),
    plots: map_path ? (map_regions || []).filter(r => !r.kind && mine.includes(norm(r.survey))) : [],
    // the project's land, as one or more outlined areas (shared by every investor in it; no survey numbers)
    areas: map_path ? (map_regions || []).filter(r => r.kind === 'project').map(r => r.points) : [],
    // the same land drawn on the satellite map, as [lat, lng] outlines
    geoAreas: map_path ? (map_regions || []).filter(r => r.kind === 'project-geo').map(r => r.geo) : []
  })));
  // payments the office has recorded for this investor (and the family members on this login)
  let payments = [];
  try {
    const rows = await db('GET', T_PAYMENTS + '?select=*&user_id=in.(' + ids + ')&env=eq.' + DATA_ENV + '&order=paid_on.desc,created_at.desc&limit=500');
    const num = v => v == null ? null : Number(v);
    payments = rows.map(p => ({ id: p.id, surveyNumber: p.survey_number, paidOn: p.paid_on, kind: p.kind || null, mode: p.mode || '', stampDuty: num(p.stamp_duty), invoiceNumber: p.invoice_number || '', invoiceAmount: num(p.invoice_amount), amount: num(p.amount),
      reference: p.reference || '', remarks: p.remarks || '', ...(shared ? { owner: nameOf[p.user_id] || null } : {}) }));
  } catch (e) { console.error('me: payments', e.message); }
  // which documents this login has asked to download, and what the office decided (null = the feature is not set up yet)
  let asked = null;
  try {
    const rows = await db('GET', T_REQUESTS + '?select=document_id,status&user_id=eq.' + u.id + '&env=eq.' + DATA_ENV);
    asked = Object.fromEntries(rows.map(x => [x.document_id, x.status]));
  } catch (e) { console.error('me: download requests', e.message); }

  send(res, 200, {
    ...profile,
    coInvestors,
    payments,
    projects,
    documents: docs.map(d => ({
      id: d.id, title: d.title, type: d.content_type, size: d.size_bytes, uploadedAt: d.uploaded_at,
      projectId: d.project_id, project: d[T_PROJECTS]?.name || null, viewable: VIEWABLE.includes(d.content_type),
      ...(asked ? { download: asked[d.id] || 'none' } : {}),
      ...(shared ? { owner: nameOf[d.user_id] || null } : {})
    }))
  });
});
