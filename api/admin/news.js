/* /api/admin/news — general news for every investor: other companies' projects, roads, the market (migration 021)
   GET                 — every item, newest first (+ one-hour photo links)
   POST { step:'image', contentType, size } → { uploadUrl, path }
   POST { topic, title, body, source, linkUrl, photos[], happenedOn }   post an item: a title and at least one of text, photo, link
   PATCH  ?id=<id>     — same fields
   DELETE ?id=<id>     — remove the item and its photos
   audience (migration 023): null = every investor, else { projects: [ids], users: [ids] } */
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid } from '../_lib/common.js';
import { db, signedUrls, removeObjects, T_NEWS, DATA_ENV } from '../_lib/db.js';
import { missing, day, longText } from '../_lib/project-info.js';
import { photoUpload, readPhotos, uploaded, today, LOST } from '../_lib/photos.js';

export const TOPICS = ['New project', 'Roads and transport', 'Property market', 'Government', 'General'];
const SETUP_021 = 'News is not set up in the database yet. Run supabase/migrations/021_sripadhainfrawish_news.sql in the Supabase SQL Editor, then try again.';
const SETUP_023 = 'To send news to chosen projects or investors, run supabase/migrations/023_sripadhainfrawish_news_audience.sql once in the Supabase SQL Editor. News for all investors works without it.';
const DIR = `${DATA_ENV}/news/`, MAX_PHOTOS = 6;

/* "www.thehindu.com/…" is accepted as typed; only ordinary web addresses are kept */
function webLink(v) {
  let s = clean(v, 500); if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && /\.[a-z]{2,}$/i.test(u.hostname) && !u.username && u.href.length <= 500 ? u.href : null; } catch { return null; }
}
/* who sees it: nothing sent = every investor */
function readAudience(a) {
  if (a == null) return { audience: null };
  const ids = v => [...new Set(Array.isArray(v) ? v.map(x => clean(x, 60)) : [])], projects = ids(a.projects), users = ids(a.users);
  if (!projects.length && !users.length) return { error: 'Choose at least one project or investor, or choose All investors.' };
  if (projects.length + users.length > 1000 || ![...projects, ...users].every(isUuid)) return { error: 'Choose the projects or investors again.' };
  return { audience: { projects, users } };
}
function read(b) {
  const title = clean(b.title, 200), body = longText(b.body, 4000), link = webLink(b.linkUrl), on = b.happenedOn ? day(b.happenedOn) : today();
  if (!/\p{L}/u.test(title)) return { error: 'Give the news a title in words.' };
  if (link === null) return { error: 'That link is not correct. Copy the full address from the browser and paste it here.' };
  if (!on || on > today()) return { error: 'Choose the date of the news. It cannot be in the future.' };
  const { photos, error } = readPhotos(b.photos, DIR, MAX_PHOTOS); if (error) return { error };
  if (!body && !link && !photos.length) return { error: 'Add some text, a picture or a link.' };
  const { audience, error: who } = readAudience(b.audience); if (who) return { error: who };
  return { audience, row: { topic: TOPICS.includes(b.topic) ? b.topic : 'General', title, body: body || null, source: clean(b.source, 100) || null, link_url: link || null, photos, happened_on: on } };
}

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!(await requireAdminReady(req, res))) return;
  const id = clean(req.query?.id, 60), one = `${T_NEWS}?id=eq.${id}&env=eq.${DATA_ENV}`;
  try {
    if (req.method === 'GET') {
      const rows = await db('GET', `${T_NEWS}?select=*&env=eq.${DATA_ENV}&order=happened_on.desc,created_at.desc&limit=300`);
      const url = await signedUrls(rows.flatMap(r => r.photos || []));
      return send(res, 200, { items: rows.map(r => ({ id: r.id, topic: r.topic, title: r.title, body: r.body || '', source: r.source || '', linkUrl: r.link_url || '',
        happenedOn: r.happened_on, createdAt: r.created_at, audience: r.audience || null, photos: (r.photos || []).map(p => ({ path: p, url: url[p] || null })) })) });
    }
    if (req.method === 'POST') {
      const b = jsonBody(req, res); if (!b) return;
      if (b.step === 'image') return photoUpload(b, res, DIR);
      const { row, audience, error } = read(b); if (error) return send(res, 400, { error });
      if (audience) row.audience = audience;                              // the column is only named when it is needed
      if (!(await uploaded(row.photos))) return send(res, 400, { error: LOST });
      const [made] = await db('POST', T_NEWS, { ...row, env: DATA_ENV }, { Prefer: 'return=representation' });
      return send(res, 200, { ok: true, id: made?.id });
    }
    if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
    const [old] = await db('GET', `${one}&select=*`);
    if (!old) return send(res, 404, { error: 'Not found' });
    const had = old.photos || [];
    if (req.method === 'PATCH') {
      const b = jsonBody(req, res); if (!b) return;
      const { row, audience, error } = read(b); if (error) return send(res, 400, { error });
      if (audience || 'audience' in old) row.audience = audience;
      if (!(await uploaded(row.photos.filter(p => !had.includes(p))))) return send(res, 400, { error: LOST });
      await db('PATCH', one, row, { Prefer: 'return=minimal' });
      await removeObjects(had.filter(p => !row.photos.includes(p))).catch(() => {});
      return send(res, 200, { ok: true });
    }
    await db('DELETE', one, undefined, { Prefer: 'return=minimal' });
    await removeObjects(had).catch(() => {});
    return send(res, 200, { ok: true });
  } catch (e) {
    if (!missing(e)) throw e;
    if (/audience/.test(e.message)) return send(res, 503, { error: SETUP_023, setupNeeded: true });
    return req.method === 'GET' ? send(res, 200, { items: [], setupNeeded: true }) : send(res, 503, { error: SETUP_021, setupNeeded: true });
  }
});
