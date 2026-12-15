/* GET /api/upcoming — the upcoming projects the admin added and chose to show (migration 024). Open to everyone: it is website content.
   → { items: [{ id, name, kind, location, summary, about, photo, poster, impression }], hidden: ['ajna'|'villa'] }   hidden = designed-in projects switched off
   GET /api/upcoming?photo=<uuid>.jpg — one picture, kept by the CDN, so it loads fast and its address never runs out */
import { send, onlyMethods, clean, withErrors } from './_lib/common.js';
import { db, signedUrls, T_UPCOMING, DATA_ENV } from './_lib/db.js';
import { missing } from './_lib/project-info.js';

export const DIR = `${DATA_ENV}/upcoming/`;
const FILE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/, TYPE = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export const photoLink = path => path ? '/api/upcoming?photo=' + path.slice(DIR.length) : null;

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET'])) return;
  const file = clean(req.query?.photo, 60);
  if (file) {
    const path = DIR + file, url = FILE.test(file) ? (await signedUrls([path], 60))[path] : null;
    const r = url ? await fetch(url) : null;
    if (!r?.ok) return send(res, 404, { error: 'Not found' });
    const bytes = Buffer.from(await r.arrayBuffer());
    res.statusCode = 200;
    res.setHeader('Content-Type', TYPE[file.split('.').pop()]);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');    // a new picture gets a new name
    return res.end(bytes);
  }
  let rows = [];
  try { rows = await db('GET', `${T_UPCOMING}?select=*&env=eq.${DATA_ENV}&order=created_at.asc&limit=100`); }
  catch (e) { if (!missing(e)) throw e; return send(res, 200, { items: [], hidden: [] }); }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');                              // browsers always ask
  res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');      // the CDN answers at once and checks the database in the background
  res.end(JSON.stringify({
    items: rows.filter(r => !r.slug && r.shown && r.photo).map(r => ({ id: r.id, name: r.name, kind: r.kind, location: r.location, summary: r.summary, about: r.about || '', photo: photoLink(r.photo), poster: !!r.poster, impression: r.impression !== false })),
    hidden: rows.filter(r => r.slug && !r.shown).map(r => r.slug)
  }));
});
