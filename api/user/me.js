/* GET /api/user/me — the signed-in investor, their tagged projects and their documents. */
import { send, onlyMethods, withErrors } from '../_lib/common.js';
import { db, T_USER_PROJECTS, T_PROJECTS, T_DOCUMENTS, DATA_ENV } from '../_lib/db.js';
import { requireUser } from '../_lib/investor.js';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET'])) return;
  const u = await requireUser(req, res); if (!u) return;

  const profile = { name: u.name, mobile: u.mobile, email: u.email, mustReset: u.usingDefault };
  if (u.usingDefault) return send(res, 200, { ...profile, projects: [], documents: [] });

  const [tags, docs] = await Promise.all([
    db('GET', `${T_USER_PROJECTS}?select=${T_PROJECTS}(id,name,location,status,description)&user_id=eq.${u.id}`),
    db('GET', `${T_DOCUMENTS}?select=id,title,file_name,content_type,size_bytes,uploaded_at,project_id,${T_PROJECTS}(name)&user_id=eq.${u.id}&env=eq.${DATA_ENV}&order=uploaded_at.desc`)
  ]);
  send(res, 200, {
    ...profile,
    projects: tags.map(t => t[T_PROJECTS]).filter(Boolean),
    documents: docs.map(d => ({ id: d.id, title: d.title, fileName: d.file_name, type: d.content_type, size: d.size_bytes, uploadedAt: d.uploaded_at, projectId: d.project_id, project: d[T_PROJECTS]?.name || null }))
  });
});
