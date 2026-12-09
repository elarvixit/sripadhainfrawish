/* GET /api/user/me — the signed-in investor, their tagged projects and their documents. */
import { send, onlyMethods, withErrors } from '../_lib/common.js';
import { db, signedDownloadUrl, T_USER_PROJECTS, T_PROJECTS, T_DOCUMENTS, DATA_ENV } from '../_lib/db.js';
import { requireUser, sharedWith } from '../_lib/investor.js';

/* Investors only view documents in the portal's viewer; that works for PDFs and images. */
export const VIEWABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET'])) return;
  const u = await requireUser(req, res); if (!u) return;

  const profile = { name: u.name, mobile: u.mobile, email: u.email, surveyNumber: u.survey_number || null, mustReset: u.mustReset };
  if (u.mustReset) return send(res, 200, { ...profile, projects: [], documents: [] });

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
  // project photos live in the private bucket; hand the page a one-hour link for each
  // the investor only ever receives the plots marked with their own survey number(s)
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '').replace(/^[^0-9]+(?=[0-9])/, '');   // "Sy. No. 54/5" → "54/5"
  const mine = people.flatMap(p => String(p.survey_number || '').split(/[,;]+/)).map(norm).filter(Boolean);
  const link = path => path ? signedDownloadUrl(path, null, 3600).catch(() => null) : null;
  const projects = await Promise.all(tags.map(t => t[T_PROJECTS]).filter(p => p && !p.deleted_at).map(async ({ image_path, map_path, map_regions, deleted_at, ...p }) => ({
    ...p, imageUrl: await link(image_path), mapUrl: await link(map_path),
    plots: map_path ? (map_regions || []).filter(r => !r.kind && mine.includes(norm(r.survey))) : [],
    // the project's land, as one or more outlined areas (shared by every investor in it; no survey numbers)
    areas: map_path ? (map_regions || []).filter(r => r.kind === 'project').map(r => r.points) : [],
    // the same land drawn on the satellite map, as [lat, lng] outlines
    geoAreas: map_path ? (map_regions || []).filter(r => r.kind === 'project-geo').map(r => r.geo) : []
  })));
  send(res, 200, {
    ...profile,
    projects,
    documents: docs.map(d => ({
      id: d.id, title: d.title, type: d.content_type, size: d.size_bytes, uploadedAt: d.uploaded_at,
      projectId: d.project_id, project: d[T_PROJECTS]?.name || null, viewable: VIEWABLE.includes(d.content_type),
      ...(shared ? { owner: nameOf[d.user_id] || null } : {})
    }))
  });
});
