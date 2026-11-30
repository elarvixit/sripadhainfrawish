/* /api/admin/projects
   GET              — all projects with how many investors are tagged
   POST             — { name, location, status, description } create
   PATCH  ?id=<id>  — same fields, update
   DELETE ?id=<id>  — delete (untags investors; their documents stay, just without a project) */
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid } from '../_lib/common.js';
import { db, T_PROJECTS, T_USER_PROJECTS, DATA_ENV } from '../_lib/db.js';

const STATUSES = ['upcoming', 'ongoing', 'completed'];

function readProject(b, res) {
  const p = {
    name: clean(b.name, 150),
    location: clean(b.location, 200) || null,
    status: STATUSES.includes(b.status) ? b.status : 'upcoming',
    description: clean(b.description, 2000) || null
  };
  if (!p.name) { send(res, 400, { error: 'Project name is required.' }); return null; }
  return p;
}

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!(await requireAdminReady(req, res))) return;

  if (req.method === 'GET') {
    const projects = await db('GET', `${T_PROJECTS}?select=id,name,location,status,description,created_at,${T_USER_PROJECTS}(count)&env=eq.${DATA_ENV}&order=created_at.desc`);
    return send(res, 200, { items: projects.map(p => ({ ...p, investors: p[T_USER_PROJECTS]?.[0]?.count || 0, [T_USER_PROJECTS]: undefined })) });
  }

  if (req.method === 'POST') {
    const b = jsonBody(req, res); if (!b) return;
    const p = readProject(b, res); if (!p) return;
    const [row] = await db('POST', T_PROJECTS, { ...p, env: DATA_ENV }, { Prefer: 'return=representation' });
    return send(res, 200, { item: row });
  }

  const id = clean(req.query?.id, 60);
  if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });

  if (req.method === 'PATCH') {
    const b = jsonBody(req, res); if (!b) return;
    const p = readProject(b, res); if (!p) return;
    const rows = await db('PATCH', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}`, { ...p, updated_at: new Date().toISOString() }, { Prefer: 'return=representation' });
    return rows.length ? send(res, 200, { item: rows[0] }) : send(res, 404, { error: 'Not found' });
  }

  const gone = await db('DELETE', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}`, undefined, { Prefer: 'return=representation' });
  return gone.length ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Not found' });
});
