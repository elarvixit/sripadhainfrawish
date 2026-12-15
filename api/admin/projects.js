/* /api/admin/projects
   GET              — all projects with how many investors are tagged (+ a short-lived photo link)
   GET    ?deleted=1 — projects in "Recently deleted"
   POST             — { name, location, status, description, imagePath? } create
                      also track { "<step>": "done"|"current"|"pending" } + announce (the detailed status) and
                      land { regDate, jda, jdaDate, sharing, sharingDate, surveys { "<survey number>": the same }, flats { "<investor id>": { "<survey number>": "A-101" } } }; same on PATCH ?id=
   POST             — { step:'image', contentType, size } → { uploadUrl, path }
                      the browser PUTs the photo straight to Supabase Storage, then saves the project with imagePath
   POST             — { step:'image', kind:'map', contentType, size } → upload link for a project map
   PATCH  ?id=<id>&action=map — { mapPath?, regions:[{ survey, points:[[x,y],…] }] } save the map and the marked survey numbers
          (regions may also be { kind:'project', points } — the project's land; a project can have several areas —
           and { kind:'project-geo', geo:[[lat,lng],…] } — the same land drawn on the satellite map)
                      (x,y are 0–1 fractions of the map's width/height; 1 point = a ring, 3+ points = an outlined plot;
                       optional ll:[lat,lng] = where that survey number is on the ground, for "Open in Google Maps";
                       optional geo:[[lat,lng],…] = the survey number's exact outline on the satellite map)
   PATCH  ?id=<id>  — same fields, update (imagePath: omit = keep, null = remove, path = replace)
   DELETE ?id=<id>  — move to "Recently deleted" (hidden everywhere, tags kept so a restore brings everything back)
           { kind:'entrance', ll:[lat,lng] } = the site entrance, { kind:'road', geo:[[lat,lng],…] } = the approach road (a line)
   PATCH  ?id=<id>&action=details — { info?, progress?, announce? } project information, stages and timeline (migration 020)
                      announce: tell the investors about a stage that started, finished or was delayed
   PATCH  ?id=<id>&action=restore — bring a deleted project back
   POST             — { step:'place', link } → { ll, places } what a Google Maps link points to, and the places near it (to look at before saving)
                      mapLink on create and PATCH ?id= : omit = keep, '' = remove, a link = the project's location (migration 025)
   DELETE ?id=<id>&forever=1      — permanently delete a project that is in "Recently deleted" */
import crypto from 'node:crypto';
import { send, onlyMethods, jsonBody, clean, withErrors, requireAdminReady, isUuid } from '../_lib/common.js';
import { db, ask, signedUploadUrl, signedDownloadUrl, objectExists, removeObjects, T_PROJECTS, T_USER_PROJECTS, T_UPDATES, DATA_ENV } from '../_lib/db.js';
import { readPlace, placesNear, SETUP_025 } from '../_lib/places.js';
import { SETUP_020, missing, readInfo, readProgress, stageNews, mergeSteps, readProjectLand, SETUP_022 } from '../_lib/project-info.js';

const STATUSES = ['upcoming', 'ongoing', 'completed'];
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_DIR = `${DATA_ENV}/projects/`;
const IMAGE_PATH = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const MAP_DIR = `${IMAGE_DIR}maps/`;

/* Marked survey numbers on the map. Returns a clean list, or null if the request is malformed. */
function readRegions(list) {
  if (!Array.isArray(list) || list.length > 400) return null;
  const out = [];
  let boundaries = 0, geoAreas = 0, marks = 0;
  for (const r of list) {
    if (r?.kind === 'entrance' || r?.kind === 'road') {                      // site entrance (a point) and approach road (a line)
      const road = r.kind === 'road', g = road ? (Array.isArray(r.geo) ? r.geo : []) : [r.ll];
      if (road && (g.length < 2 || g.length > 200) || ++marks > 40) return null;
      const ll = g.map(p => [Number(p?.[0]), Number(p?.[1])]);
      if (ll.some(([a, b]) => !(a >= -90 && a <= 90 && b >= -180 && b <= 180))) return null;
      const pts = ll.map(([a, b]) => [+a.toFixed(6), +b.toFixed(6)]);
      out.push(road ? { kind: 'road', survey: 'Approach road', geo: pts } : { kind: 'entrance', survey: 'Site entrance', ll: pts[0] });
      continue;
    }
    if (r?.kind === 'project-geo') {                                         // land drawn on the satellite map
      const g = Array.isArray(r.geo) ? r.geo : [];
      if (g.length < 3 || g.length > 200 || ++geoAreas > 40) return null;
      const geo = g.map(p => [Number(p?.[0]), Number(p?.[1])]);
      if (geo.some(([a, b]) => !(a >= -90 && a <= 90 && b >= -180 && b <= 180))) return null;
      out.push({ kind: 'project-geo', survey: 'Project land (satellite)', geo: geo.map(([a, b]) => [+a.toFixed(6), +b.toFixed(6)]) });
      continue;
    }
    const isProject = r?.kind === 'project';
    const survey = isProject ? 'Project area' : clean(r?.survey, 60);
    const pts = Array.isArray(r?.points) ? r.points : [];
    if (!survey || !pts.length || pts.length > 60) return null;
    if (isProject && (pts.length < 3 || ++boundaries > 40)) return null;    // an area needs 3+ corners; up to 40 areas
    const points = pts.map(p => [Number(p?.[0]), Number(p?.[1])]);
    if (points.some(([x, y]) => !(x >= 0 && x <= 1 && y >= 0 && y <= 1))) return null;
    const region = { survey, points: points.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]) };
    if (isProject) { region.kind = 'project'; out.push(region); continue; }
    if (r.ll != null) {
      const lat = Number(r.ll?.[0]), lng = Number(r.ll?.[1]);
      if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) || (lat === 0 && lng === 0)) return null;
      region.ll = [+lat.toFixed(6), +lng.toFixed(6)];
    }
    if (r.geo != null) {                                                      // exact outline on the satellite map
      const g = Array.isArray(r.geo) ? r.geo : [];
      if (g.length < 3 || g.length > 200) return null;
      const geo = g.map(p => [Number(p?.[0]), Number(p?.[1])]);
      if (geo.some(([a, b]) => !(a >= -90 && a <= 90 && b >= -180 && b <= 180))) return null;
      region.geo = geo.map(([a, b]) => [+a.toFixed(6), +b.toFixed(6)]);
    }
    out.push(region);
  }
  return out;
}

function readProject(b, res) {
  const p = {
    name: clean(b.name, 150),
    location: clean(b.location, 200) || null,
    status: STATUSES.includes(b.status) ? b.status : 'upcoming',
    description: clean(b.description, 2000) || null
  };
  if (!/\p{L}/u.test(p.name || '')) { send(res, 400, { error: 'Enter the project name in words.' }); return null; }
  return p;
}

/* detailed status and land dates, saved after the project itself. Returns a message when the database is not ready for them. */
async function saveExtras(id, b, land, place) {
  let warning = '';
  if (b.track && typeof b.track === 'object') try {
    const [old] = await db('GET', `${T_PROJECTS}?select=id,progress&id=eq.${id}&env=eq.${DATA_ENV}`), next = mergeSteps(old?.progress, b.track);
    if (next) {
      await db('PATCH', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}`, { progress: next, progress_updated_at: new Date().toISOString() }, { Prefer: 'return=minimal' });
      if (b.announce) await postNews(id, stageNews(old?.progress, next));
    }
  } catch (e) { if (!missing(e)) throw e; if (Object.values(b.track).some(s => s !== 'pending')) warning = SETUP_020; }
  if (land !== undefined) try {
    if (b.land && !('surveys' in b.land)) {                // sent by a page opened before survey numbers had their own dates: keep those and the flat numbers
      const [old] = await db('GET', `${T_PROJECTS}?select=land&id=eq.${id}&env=eq.${DATA_ENV}`), { surveys, flats } = old?.land || {};
      if (surveys || flats) land = { ...land, ...(surveys && { surveys }), ...(flats && { flats }) };
    }
    await db('PATCH', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}`, { land }, { Prefer: 'return=minimal' });
  } catch (e) { if (!missing(e)) throw e; if (land) warning = SETUP_022; }
  if (place !== undefined) try { await db('PATCH', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}`, { place }, { Prefer: 'return=minimal' }); }
  catch (e) { if (!missing(e)) throw e; if (place) warning = SETUP_025; }
  return warning;
}
async function postNews(id, news) {
  if (news.length) await db('POST', T_UPDATES, news.map(n => ({ ...n, env: DATA_ENV, project_id: id, photos: [], happened_on: new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10) })), { Prefer: 'return=minimal' });
}

/* the Google Maps link: undefined = leave it, null = remove it. false = not understood (the answer is sent) */
async function readLink(b, res) {
  if (!('mapLink' in b)) return undefined;
  if (!clean(b.mapLink, 1500)) return null;
  const p = await readPlace(b.mapLink);
  if (p.error) { send(res, 400, { error: p.error }); return false; }
  return p.value;
}

/* undefined = leave the photo alone, null = remove it, string = a freshly uploaded photo. false = rejected. */
async function readImage(b, res, key = 'imagePath', dir = IMAGE_DIR) {
  if (!(key in b)) return undefined;
  if (!b[key]) return null;
  const path = clean(b[key], 200);
  if (!path.startsWith(dir) || !IMAGE_PATH.test(path.slice(dir.length))) { send(res, 400, { error: 'Invalid photo' }); return false; }
  if (!(await objectExists(path))) { send(res, 400, { error: 'The photo did not finish uploading. Please try again.' }); return false; }
  return path;
}

const photoUrl = path => path ? signedDownloadUrl(path, null, 3600).catch(() => null) : null;
const dropPhoto = path => path ? removeObjects([path]).catch(() => {}) : null;

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!(await requireAdminReady(req, res))) return;

  if (req.method === 'GET') {
    const deleted = !!req.query?.deleted;
    // asked together with the list itself
    const qExtra = ask(`${T_PROJECTS}?select=id,info,info_updated_at,progress,progress_updated_at&env=eq.${DATA_ENV}`), qLand = ask(`${T_PROJECTS}?select=id,land&env=eq.${DATA_ENV}`), qPlace = ask(`${T_PROJECTS}?select=id,place&env=eq.${DATA_ENV}`);
    const projects = await db('GET', `${T_PROJECTS}?select=id,name,location,status,description,image_path,map_path,map_regions,created_at,deleted_at,${T_USER_PROJECTS}(count)&env=eq.${DATA_ENV}&deleted_at=${deleted ? 'not.is.null' : 'is.null'}&order=${deleted ? 'deleted_at' : 'created_at'}.desc`);
    let extra = {}, ready = true;                                             // information and timeline (migration 020)
    try { extra = Object.fromEntries((await qExtra).map(x => [x.id, x])); }
    catch (e) { if (!missing(e)) throw e; ready = false; }
    let lands = {};                                                          // land dates (migration 022)
    try { lands = Object.fromEntries((await qLand).map(x => [x.id, x.land])); } catch (e) { if (!missing(e)) throw e; }
    let places = {};                                                         // map locations (migration 025)
    try { places = Object.fromEntries((await qPlace).map(x => [x.id, x.place])); } catch (e) { if (!missing(e)) throw e; }
    const [urls, maps] = await Promise.all([Promise.all(projects.map(p => photoUrl(p.image_path))), Promise.all(projects.map(p => photoUrl(p.map_path)))]);
    return send(res, 200, { items: projects.map((p, i) => ({ ...p, imageUrl: urls[i], mapUrl: maps[i], map_regions: p.map_regions || [],
      info: extra[p.id]?.info || null, infoUpdatedAt: extra[p.id]?.info_updated_at || null, progress: extra[p.id]?.progress || null, progressUpdatedAt: extra[p.id]?.progress_updated_at || null, land: lands[p.id] || null, place: places[p.id] || null, investors: p[T_USER_PROJECTS]?.[0]?.count || 0, [T_USER_PROJECTS]: undefined })), detailsReady: ready });
  }

  if (req.method === 'POST') {
    const b = jsonBody(req, res); if (!b) return;

    if (b.step === 'image') {
      const ext = IMAGE_TYPES[clean(b.contentType, 60)], size = Number(b.size) || 0;
      if (!ext) return send(res, 400, { error: 'Project photos must be JPG, PNG or WEBP.' });
      if (size <= 0 || size > MAX_IMAGE_BYTES) return send(res, 400, { error: 'Photos must be smaller than 8 MB.' });
      const path = `${b.kind === 'map' ? MAP_DIR : IMAGE_DIR}${crypto.randomUUID()}.${ext}`;
      return send(res, 200, { path, uploadUrl: await signedUploadUrl(path) });
    }

    if (b.step === 'place') {
      const p = await readPlace(b.link); if (p.error) return send(res, 400, { error: p.error });
      return send(res, 200, { ll: p.value.ll, places: await placesNear(p.value.ll) });
    }

    const p = readProject(b, res); if (!p) return;
    const land = b.land ? readProjectLand(b.land) : {}; if (land.error) return send(res, 400, { error: land.error[0].toUpperCase() + land.error.slice(1) });
    const place = await readLink(b, res); if (place === false) return;
    const image = await readImage(b, res); if (image === false) return;
    const [row] = await db('POST', T_PROJECTS, { ...p, ...(image ? { image_path: image } : {}), env: DATA_ENV }, { Prefer: 'return=representation' });
    return send(res, 200, { item: row, warning: await saveExtras(row.id, b, land.value || undefined, place || undefined) });
  }

  const id = clean(req.query?.id, 60);
  if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });

  if (req.method === 'PATCH' && req.query?.action === 'map') {
    const b = jsonBody(req, res); if (!b) return;
    const regions = readRegions(b.regions);
    if (!regions) return send(res, 400, { error: 'The marked survey numbers could not be saved. Please mark them again.' });
    const map = await readImage(b, res, 'mapPath', MAP_DIR); if (map === false) return;
    const [old] = await db('GET', `${T_PROJECTS}?select=map_path&id=eq.${id}&env=eq.${DATA_ENV}&deleted_at=is.null`);
    if (!old) return send(res, 404, { error: 'Not found' });
    const keeps = map === undefined ? old.map_path : map;
    const rows = await db('PATCH', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}`, { map_path: keeps, map_regions: keeps ? regions : [], updated_at: new Date().toISOString() }, { Prefer: 'return=representation' });
    if (old.map_path && old.map_path !== keeps) await dropPhoto(old.map_path);
    return send(res, 200, { item: rows[0] });
  }

  if (req.method === 'PATCH' && req.query?.action === 'details') {
    const b = jsonBody(req, res); if (!b) return;
    const now = new Date().toISOString(), patch = {};
    if (b.info) { const i = readInfo(b.info); if (i.error) return send(res, 400, { error: i.error }); patch.info = i.value; patch.info_updated_at = now; }
    if (b.progress) { const p = readProgress(b.progress); if (p.error) return send(res, 400, { error: p.error }); patch.progress = p.value; patch.progress_updated_at = now; }
    if (!Object.keys(patch).length) return send(res, 400, { error: 'Nothing to save.' });
    try {
      const [old] = await db('GET', `${T_PROJECTS}?select=id,progress&id=eq.${id}&env=eq.${DATA_ENV}&deleted_at=is.null`);
      if (!old) return send(res, 404, { error: 'Not found' });
      await db('PATCH', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}`, patch, { Prefer: 'return=minimal' });
      const news = patch.progress && b.announce ? stageNews(old.progress, patch.progress) : [];
      await postNews(id, news);
      return send(res, 200, { ok: true, announced: news.length });
    } catch (e) { if (missing(e)) return send(res, 503, { error: SETUP_020, setupNeeded: true }); throw e; }
  }

  if (req.method === 'PATCH' && req.query?.action === 'restore') {
    const rows = await db('PATCH', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}&deleted_at=not.is.null`, { deleted_at: null, updated_at: new Date().toISOString() }, { Prefer: 'return=representation' });
    return rows.length ? send(res, 200, { item: rows[0] }) : send(res, 404, { error: 'Not found' });
  }

  if (req.method === 'PATCH') {
    const b = jsonBody(req, res); if (!b) return;
    const p = readProject(b, res); if (!p) return;
    const land = b.land ? readProjectLand(b.land) : {}; if (land.error) return send(res, 400, { error: land.error[0].toUpperCase() + land.error.slice(1) });
    const place = await readLink(b, res); if (place === false) return;
    const image = await readImage(b, res); if (image === false) return;
    const [old] = image === undefined ? [] : await db('GET', `${T_PROJECTS}?select=image_path&id=eq.${id}&env=eq.${DATA_ENV}`);
    const rows = await db('PATCH', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}&deleted_at=is.null`, { ...p, ...(image === undefined ? {} : { image_path: image }), updated_at: new Date().toISOString() }, { Prefer: 'return=representation' });
    if (!rows.length) return send(res, 404, { error: 'Not found' });
    if (old?.image_path && old.image_path !== image) await dropPhoto(old.image_path);
    return send(res, 200, { item: rows[0], warning: await saveExtras(id, b, b.land ? land.value : undefined, place) });
  }

  if (!req.query?.forever) {
    const rows = await db('PATCH', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}&deleted_at=is.null`, { deleted_at: new Date().toISOString() }, { Prefer: 'return=representation' });
    return rows.length ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Not found' });
  }
  // permanent: only from "Recently deleted"
  let news = [];                                                             // site photos of its updates
  try { news = (await db('GET', `${T_UPDATES}?select=photos&project_id=eq.${id}&env=eq.${DATA_ENV}`)).flatMap(x => x.photos || []); } catch { /* 020 not run yet */ }
  const gone = await db('DELETE', `${T_PROJECTS}?id=eq.${id}&env=eq.${DATA_ENV}&deleted_at=not.is.null`, undefined, { Prefer: 'return=representation' });
  if (!gone.length) return send(res, 404, { error: 'Not found' });
  try { await removeObjects(news); } catch { /* photos of updates that could not be removed do no harm */ }
  await dropPhoto(gone[0].image_path);
  await dropPhoto(gone[0].map_path);
  return send(res, 200, { ok: true });
});
