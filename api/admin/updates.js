/* /api/admin/updates — project news for the investors of a project (migration 020)
   GET                 — every update, newest first (+ one-hour photo links)
   POST { step:'image', contentType, size } → { uploadUrl, path }   the browser PUTs each site photo straight to storage
   POST { projectId, kind, title, body, photos[], videoUrl, happenedOn }   post an update
   PATCH  ?id=<id>     — same fields
   DELETE ?id=<id>     — remove the update and its photos */
import crypto from 'node:crypto';
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid } from '../_lib/common.js';
import { db, signedUploadUrl, signedUrls, objectExists, removeObjects, T_PROJECTS, T_UPDATES, DATA_ENV } from '../_lib/db.js';
import { SETUP_020, missing, day, longText } from '../_lib/project-info.js';

const KINDS = ['update', 'milestone', 'delay'];
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const DIR = `${DATA_ENV}/projects/updates/`, PATH = /^[0-9a-f-]{36}\.(jpg|png|webp)$/, MAX_PHOTOS = 12;
const today = () => new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);            // the date in India

async function read(b, res) {
  const no = m => { send(res, 400, { error: m }); return null; };
  const title = clean(b.title, 200), videoUrl = clean(b.videoUrl, 500), happened = b.happenedOn ? day(b.happenedOn) : today();
  if (!isUuid(b.projectId)) return no('Choose the project.');
  if (!/\p{L}/u.test(title)) return no('Give the update a title in words.');
  if (!happened || happened > today()) return no('Choose the date of the update. It cannot be in the future.');
  if (videoUrl) { try { if (new URL(videoUrl).protocol !== 'https:') throw 0; } catch { return no('Paste the full video link, starting with https://'); } }
  const photos = [...new Set(Array.isArray(b.photos) ? b.photos.map(p => clean(p, 200)) : [])];
  if (photos.length > MAX_PHOTOS) return no(`Add at most ${MAX_PHOTOS} photos to one update.`);
  if (!photos.every(p => p.startsWith(DIR) && PATH.test(p.slice(DIR.length)))) return no('Invalid photo');
  const [p] = await db('GET', `${T_PROJECTS}?select=id&id=eq.${b.projectId}&env=eq.${DATA_ENV}&deleted_at=is.null`);
  if (!p) return no('That project was not found. Refresh the page and try again.');
  return { project_id: b.projectId, kind: KINDS.includes(b.kind) ? b.kind : 'update', title, body: longText(b.body, 4000) || null, photos, video_url: videoUrl || null, happened_on: happened };
}
const uploaded = async paths => (await Promise.all(paths.map(objectExists))).every(Boolean);
const LOST = 'A photo did not finish uploading. Please try again.';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!(await requireAdminReady(req, res))) return;
  const id = clean(req.query?.id, 60);
  try {
    if (req.method === 'GET') {
      const rows = await db('GET', `${T_UPDATES}?select=*&env=eq.${DATA_ENV}&order=happened_on.desc,created_at.desc&limit=300`);
      const url = await signedUrls(rows.flatMap(r => r.photos || []));
      return send(res, 200, { items: rows.map(r => ({ id: r.id, projectId: r.project_id, kind: r.kind, title: r.title, body: r.body || '', videoUrl: r.video_url || '',
        happenedOn: r.happened_on, createdAt: r.created_at, photos: (r.photos || []).map(p => ({ path: p, url: url[p] || null })) })) });
    }

    if (req.method === 'POST') {
      const b = jsonBody(req, res); if (!b) return;
      if (b.step === 'image') {
        const ext = TYPES[clean(b.contentType, 60)], size = Number(b.size) || 0;
        if (!ext) return send(res, 400, { error: 'Site photos must be JPG, PNG or WEBP.' });
        if (size <= 0 || size > 8 * 1024 * 1024) return send(res, 400, { error: 'Photos must be smaller than 8 MB.' });
        const path = `${DIR}${crypto.randomUUID()}.${ext}`;
        return send(res, 200, { path, uploadUrl: await signedUploadUrl(path) });
      }
      const row = await read(b, res); if (!row) return;
      if (!(await uploaded(row.photos))) return send(res, 400, { error: LOST });
      const [made] = await db('POST', T_UPDATES, { ...row, env: DATA_ENV }, { Prefer: 'return=representation' });
      return send(res, 200, { ok: true, id: made?.id });
    }

    if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
    const [old] = await db('GET', `${T_UPDATES}?select=photos&id=eq.${id}&env=eq.${DATA_ENV}`);
    if (!old) return send(res, 404, { error: 'Not found' });
    if (req.method === 'PATCH') {
      const b = jsonBody(req, res); if (!b) return;
      const row = await read(b, res); if (!row) return;
      const had = old.photos || [];
      if (!(await uploaded(row.photos.filter(p => !had.includes(p))))) return send(res, 400, { error: LOST });
      await db('PATCH', `${T_UPDATES}?id=eq.${id}&env=eq.${DATA_ENV}`, row, { Prefer: 'return=minimal' });
      await removeObjects(had.filter(p => !row.photos.includes(p))).catch(() => {});
      return send(res, 200, { ok: true });
    }
    await db('DELETE', `${T_UPDATES}?id=eq.${id}&env=eq.${DATA_ENV}`, undefined, { Prefer: 'return=minimal' });
    await removeObjects(old.photos || []).catch(() => {});
    return send(res, 200, { ok: true });
  } catch (e) {
    if (!missing(e)) throw e;
    return req.method === 'GET' ? send(res, 200, { items: [], setupNeeded: true }) : send(res, 503, { error: SETUP_020, setupNeeded: true });
  }
});
