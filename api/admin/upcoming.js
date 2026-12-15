/* /api/admin/upcoming — upcoming projects on the website and in the investor portal (migration 024)
   GET                 — all of them, shown and hidden, oldest first (the order on the website)
   POST { step:'image', contentType, size } → { uploadUrl, path }
   POST { name, kind, location, summary, about, photo, poster, impression, shown }
   PATCH  ?id=<id>     — same fields, or only { shown } to show or hide it
   DELETE ?id=<id>     — remove it and its picture. The two designed into the website (slug) can only be shown or hidden. */
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid } from '../_lib/common.js';
import { db, removeObjects, T_UPCOMING, DATA_ENV } from '../_lib/db.js';
import { missing, longText } from '../_lib/project-info.js';
import { photoUpload, readPhotos, uploaded, LOST } from '../_lib/photos.js';
import { DIR, photoLink } from '../upcoming.js';

export const KINDS = ['Apartments', 'Villas', 'Villa plots', 'Farmland', 'Commercial', 'Land'];
const SETUP_024 = 'Upcoming projects are not set up in the database yet. Run supabase/migrations/024_sripadhainfrawish_upcoming.sql in the Supabase SQL Editor, then try again.';

function read(b) {
  const row = { name: clean(b.name, 120), kind: clean(b.kind, 60), location: clean(b.location, 120), summary: longText(b.summary, 300).replace(/\s*\n\s*/g, ' '), about: longText(b.about, 4000) || null,
    poster: b.poster === true, impression: b.impression !== false, shown: b.shown !== false };
  const word = v => /\p{L}/u.test(v);
  if (!word(row.name)) return { error: 'Give the project a name in words.' };
  if (!KINDS.includes(row.kind)) return { error: 'Choose the type of project.' };
  if (!word(row.location)) return { error: 'Enter the location in words, for example Devanahalli, Bengaluru.' };
  if (!word(row.summary)) return { error: 'Write one or two lines about the project.' };
  const { photos, error } = readPhotos(b.photo ? [b.photo] : [], DIR, 1); if (error) return { error };
  if (!photos.length) return { error: 'Add a picture of the project.' };
  return { row: { ...row, photo: photos[0] } };
}

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!(await requireAdminReady(req, res))) return;
  const id = clean(req.query?.id, 60), one = `${T_UPCOMING}?id=eq.${id}&env=eq.${DATA_ENV}`;
  try {
    if (req.method === 'GET') {
      const rows = await db('GET', `${T_UPCOMING}?select=*&env=eq.${DATA_ENV}&order=created_at.asc&limit=100`);
      return send(res, 200, { items: rows.map(r => ({ id: r.id, slug: r.slug || '', name: r.name, kind: r.kind, location: r.location, summary: r.summary, about: r.about || '',
        photo: r.photo || '', photoUrl: photoLink(r.photo), poster: !!r.poster, impression: r.impression !== false, shown: !!r.shown, createdAt: r.created_at })) });
    }
    if (req.method === 'POST') {
      const b = jsonBody(req, res); if (!b) return;
      if (b.step === 'image') return Number(b.size) > 4e6 ? send(res, 400, { error: 'Choose a picture smaller than 4 MB.' }) : photoUpload(b, res, DIR);   // our own function hands it out, and it can send 4.5 MB
      const { row, error } = read(b); if (error) return send(res, 400, { error });
      if (!(await uploaded([row.photo]))) return send(res, 400, { error: LOST });
      const [made] = await db('POST', T_UPCOMING, { ...row, env: DATA_ENV }, { Prefer: 'return=representation' });
      return send(res, 200, { ok: true, id: made?.id });
    }
    if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
    const [old] = await db('GET', `${one}&select=*`);
    if (!old) return send(res, 404, { error: 'Not found' });
    if (req.method === 'PATCH') {
      const b = jsonBody(req, res); if (!b) return;
      if (typeof b.shown === 'boolean' && Object.keys(b).length === 1) { await db('PATCH', one, { shown: b.shown }, { Prefer: 'return=minimal' }); return send(res, 200, { ok: true }); }
      if (old.slug) return send(res, 400, { error: 'This project is part of the website design. It can only be shown or hidden here.' });
      const { row, error } = read(b); if (error) return send(res, 400, { error });
      if (row.photo !== old.photo && !(await uploaded([row.photo]))) return send(res, 400, { error: LOST });
      await db('PATCH', one, row, { Prefer: 'return=minimal' });
      if (old.photo && old.photo !== row.photo) await removeObjects([old.photo]).catch(() => {});
      return send(res, 200, { ok: true });
    }
    if (old.slug) return send(res, 400, { error: 'This project is part of the website design. Hide it instead.' });
    await db('DELETE', one, undefined, { Prefer: 'return=minimal' });
    if (old.photo) await removeObjects([old.photo]).catch(() => {});
    return send(res, 200, { ok: true });
  } catch (e) {
    if (!missing(e)) throw e;
    return req.method === 'GET' ? send(res, 200, { items: [], setupNeeded: true }) : send(res, 503, { error: SETUP_024, setupNeeded: true });
  }
});
