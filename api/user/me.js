/* GET /api/user/me — the signed-in investor, their tagged projects and their documents. */
import { send, onlyMethods, withErrors, surveyGroups } from '../_lib/common.js';
import { db, ask, signedDownloadUrl, signedUrls, T_UPDATES, T_TICKETS, T_NEWS, T_USERS, T_USER_PROJECTS, T_PROJECTS, T_DOCUMENTS, T_PAYMENTS, T_REQUESTS, DATA_ENV } from '../_lib/db.js';
import '../../assets/validate.js';
import { placesNear } from '../_lib/places.js';
import { requireUser, sharedWith } from '../_lib/investor.js';

/* Investors only view documents in the portal's viewer; that works for PDFs and images. */
export const VIEWABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET'])) return;
  const u = await requireUser(req, res); if (!u) return;

  const profile = { name: u.name, mobile: u.mobile, email: u.email, surveyNumber: u.survey_number || null, mustReset: u.mustReset };
  if (u.mustReset) return send(res, 200, { ...profile, projects: [], documents: [] });
  // family details (migration 018): asked once after the first sign-in; until 018 is run nothing is asked
  const qFamily = ask(`${T_USERS}?select=family&id=eq.${u.id}`), qShared = sharedWith(u);
  try { const [f] = await qFamily; profile.needsFamily = !f?.family; } catch { profile.needsFamily = false; }

  // this login may also show other investors (a husband and wife on one mobile number)
  const people = [u, ...(await qShared)], shared = people.length > 1;
  const ids = people.map(p => p.id).join(','), nameOf = Object.fromEntries(people.map(p => [p.id, p.name]));
  if (shared) profile.people = people.map(p => ({ name: p.name, surveyNumber: p.survey_number || null }));

  // everything that only needs the investor's id is asked for together; each answer is read where it is used below
  const qOwn = ask(`${T_USERS}?select=investor_code,co_investors&id=in.(${ids})&env=eq.${DATA_ENV}`),
    qInvested = ask(`${T_USERS}?select=id,investments,notices_seen_at&id=in.(${ids})&env=eq.${DATA_ENV}`),
    qUserLand = ask(`${T_USER_PROJECTS}?select=user_id,project_id,land&user_id=in.(${ids})`),
    qPayments = ask(T_PAYMENTS + '?select=*&user_id=in.(' + ids + ')&env=eq.' + DATA_ENV + '&order=paid_on.desc,created_at.desc&limit=500'),
    qAsked = ask(T_REQUESTS + '?select=document_id,status,decided_at&user_id=eq.' + u.id + '&env=eq.' + DATA_ENV),
    qTypes = ask(`${T_DOCUMENTS}?select=id,doc_type&user_id=in.(${ids})&env=eq.${DATA_ENV}`),
    qTickets = ask(`${T_TICKETS}?select=*&user_id=eq.${u.id}&env=eq.${DATA_ENV}&order=updated_at.desc&limit=100`),
    qNews = ask(`${T_NEWS}?select=*&env=eq.${DATA_ENV}&order=happened_on.desc,created_at.desc&limit=500`);
  const [allTags, docs] = await Promise.all([
    db('GET', `${T_USER_PROJECTS}?select=${T_PROJECTS}(id,name,location,status,description,image_path,map_path,map_regions,deleted_at),user_id&user_id=in.(${ids})`),
    db('GET', `${T_DOCUMENTS}?select=id,title,content_type,size_bytes,uploaded_at,project_id,user_id,${T_PROJECTS}(name)&user_id=in.(${ids})&env=eq.${DATA_ENV}&order=uploaded_at.desc`)
  ]);
  const seenProject = new Set();
  const tags = allTags.filter(t => { const p = t[T_PROJECTS]; if (!p || seenProject.has(p.id)) return false; seenProject.add(p.id); return true; });   // a project both of them are in is listed once
  const live = tags.map(t => t[T_PROJECTS]).filter(p => !p.deleted_at), liveIds = live.map(p => p.id).join(',');
  // news for everyone, for one of their projects, or for them by name (migration 023); nothing else leaves the server
  const newsFor = a => !a ? '' : (a.users || []).some(x => people.some(p => p.id === x)) ? 'For you' : live.filter(p => (a.projects || []).includes(p.id)).map(p => p.name).join(', ') || null;
  const qMyNews = qNews.then(rows => rows.map(r => ({ ...r, to: newsFor(r.audience) })).filter(r => r.to !== null).slice(0, 40)),
    qNewsPics = qMyNews.then(rows => signedUrls(rows.flatMap(r => r.photos || [])));
  qNewsPics.catch(() => {});
  const link = path => path ? signedDownloadUrl(path, null, 3600).catch(() => null) : null;
  const qInfo = live.length ? ask(`${T_PROJECTS}?select=id,info,info_updated_at,progress,progress_updated_at&id=in.(${liveIds})&env=eq.${DATA_ENV}`) : null,
    qUpdates = live.length ? ask(`${T_UPDATES}?select=*&project_id=in.(${liveIds})&env=eq.${DATA_ENV}&order=happened_on.desc,created_at.desc&limit=80`) : null,
    qUpdatePics = qUpdates ? qUpdates.then(rows => signedUrls(rows.flatMap(r => r.photos || []))) : null,
    qLand = live.length ? ask(`${T_PROJECTS}?select=id,land&id=in.(${liveIds})&env=eq.${DATA_ENV}`) : null,
    qPlace = live.length ? ask(`${T_PROJECTS}?select=id,place&id=in.(${liveIds})&env=eq.${DATA_ENV}`) : null,
    pics = Object.fromEntries(live.map(p => [p.id, [link(p.image_path), link(p.map_path)]]));
  qUpdatePics?.catch(() => {});
  // co-investors: the investor sees their NAMES only (never a mobile, Aadhaar, PAN, land or documents),
  // each with the project they share (null when the office has not tied them to a project)
  let coInvestors = [];
  try {
    const own = await qOwn;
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
  // information, stages and news of these projects (migration 020; until it is run the portal simply has none to show)
  const extra = {}, news = {}, invested = {};
  if (live.length) {
    try { (await qInfo).forEach(x => { extra[x.id] = x; }); } catch (e) { console.error('me: project details', e.message); }
    try {
      const rows = await qUpdates, url = await qUpdatePics;
      rows.forEach(r => (news[r.project_id] ||= []).push({ id: r.id, kind: r.kind, title: r.title, body: r.body || '', video: r.video_url || '', date: r.happened_on, createdAt: r.created_at, photos: (r.photos || []).map(p => url[p]).filter(Boolean) }));
    } catch (e) { console.error('me: project updates', e.message); }
  }
  try {
    const rows = await qInvested;
    rows.forEach(r => Object.entries(r.investments || {}).forEach(([k, v]) => { if (Number(v) > 0) invested[k] = (invested[k] || 0) + Number(v); }));   // a family on one login: added up
    profile.noticesSeenAt = rows.find(r => r.id === u.id)?.notices_seen_at || null;
  } catch (e) { console.error('me: investments', e.message); }
  // land registration date, JDA, sharing agreement and flat number: this investor's own, else their survey number's, else the project's (migration 022)
  const lands = {};
  if (live.length) try {
    const [pl, ul] = await Promise.all([qLand, qUserLand]);
    pl.forEach(p => {
      const each = ul.filter(x => x.project_id === p.id).map(x => [nameOf[x.user_id] || null, globalThis.SIWCheck.lands(p.land, x.land, x.user_id, surveyGroups(people.find(q => q.id === x.user_id)?.survey_number), ul.filter(y => y.user_id === x.user_id).length > 1)
        .filter(l => l.regDate || l.jda || l.sharing || l.flat)]).filter(([, l]) => l.length);
      const same = new Set(each.map(([, l]) => JSON.stringify(l))).size === 1;
      lands[p.id] = same ? each[0][1] : each.flatMap(([owner, l]) => l.map(x => ({ owner, ...x })));        // a family on one login: named only when they differ
    });
  } catch (e) { console.error('me: land details', e.message); }
  // the location the team pasted in admin, and the places near it (migration 025)
  const around = {};
  if (live.length) try { for (const p of await qPlace) if (p.place?.ll) around[p.id] = { c: p.place.ll, p: await placesNear(p.place.ll) }; }
  catch (e) { console.error('me: map location', e.message); }
  const projects = await Promise.all(tags.map(t => t[T_PROJECTS]).filter(p => p && !p.deleted_at).map(async ({ image_path, map_path, map_regions, deleted_at, ...p }) => ({
    ...p, imageUrl: await pics[p.id][0], mapUrl: await pics[p.id][1],
    plots: map_path ? (map_regions || []).filter(r => !r.kind && mine.includes(norm(r.survey))) : [],
    // the project's land, as one or more outlined areas (shared by every investor in it; no survey numbers)
    areas: map_path ? (map_regions || []).filter(r => r.kind === 'project').map(r => r.points) : [],
    // the same land drawn on the satellite map, as [lat, lng] outlines
    geoAreas: map_path ? (map_regions || []).filter(r => r.kind === 'project-geo').map(r => r.geo) : [],
    entrances: map_path ? (map_regions || []).filter(r => r.kind === 'entrance').map(r => r.ll) : [],
    roads: map_path ? (map_regions || []).filter(r => r.kind === 'road').map(r => r.geo) : [],
    info: extra[p.id]?.info || null, infoUpdatedAt: extra[p.id]?.info_updated_at || null,
    progress: extra[p.id]?.progress || null, progressUpdatedAt: extra[p.id]?.progress_updated_at || null,
    updates: news[p.id] || [], place: around[p.id] || null, land: lands[p.id] || [], investment: invested[p.id] || null
  })));
  /* the project of a payment: the one the office chose; else the investor's only project; else the one project
     whose map has that survey number marked. If none of these settles it, it stays empty: never a guess. */
  const projectOf = row => {
    if (row.project_id) return live.some(p => p.id === row.project_id) ? row.project_id : null;
    const theirs = live.filter(p => allTags.some(t => t.user_id === row.user_id && t[T_PROJECTS]?.id === p.id));
    if (theirs.length === 1) return theirs[0].id;
    const want = norm(row.survey_number), hit = theirs.filter(p => (p.map_regions || []).some(r => !r.kind && norm(r.survey) === want));
    return hit.length === 1 ? hit[0].id : null;
  };
  const projName = Object.fromEntries(live.map(p => [p.id, p.name]));
  // payments the office has recorded for this investor (and the family members on this login)
  let payments = [];
  try {
    const rows = await qPayments;
    const num = v => v == null ? null : Number(v);
    payments = rows.map(p => ({ id: p.id, projectId: projectOf(p), project: projName[projectOf(p)] || null, createdAt: p.created_at, surveyNumber: p.survey_number, paidOn: p.paid_on, kind: p.kind || null, mode: p.mode || '', stampDuty: num(p.stamp_duty), invoiceNumber: p.invoice_number || '', invoiceAmount: num(p.invoice_amount), amount: num(p.amount),
      reference: p.reference || '', remarks: p.remarks || '', ...(shared ? { owner: nameOf[p.user_id] || null } : {}) }));
  } catch (e) { console.error('me: payments', e.message); }
  // which documents this login has asked to download, and what the office decided (null = the feature is not set up yet)
  let asked = null, allowed = [];
  try {
    const rows = await qAsked;
    asked = Object.fromEntries(rows.map(x => [x.document_id, x.status]));
    allowed = rows.filter(x => x.status === 'approved' && x.decided_at);
  } catch (e) { console.error('me: download requests', e.message); }
  let types = {};
  try { types = Object.fromEntries((await qTypes).map(x => [x.id, x.doc_type])); } catch { /* 020 not run yet */ }
  let tickets = null;                                   // null = raising a query is not set up yet
  try {
    tickets = (await qTickets).map(t => ({
      id: t.id, topic: t.topic, projectId: t.project_id, subject: t.subject, status: t.status, messages: t.messages || [], createdAt: t.created_at, updatedAt: t.updated_at }));
  } catch (e) { console.error('me: queries', e.message); }

  // news from the office (migration 021; until it is run there is none to show)
  let general = [];
  try {
    const rows = await qMyNews, url = await qNewsPics;
    general = rows.map(r => ({ id: r.id, to: r.to, topic: r.topic, title: r.title, body: r.body || '', source: r.source || '', link: r.link_url || '', date: r.happened_on, createdAt: r.created_at, photos: (r.photos || []).map(p => url[p]).filter(Boolean) }));
  } catch (e) { console.error('me: news', e.message); }

  // notifications: worked out from what the office added; nothing extra is stored
  const note = (type, at, title, text, o = {}) => ({ type, at, title, text, ...o }), docTitle = Object.fromEntries(docs.map(d => [d.id, d.title]));
  const notices = [
    ...projects.flatMap(p => p.updates.map(x => note(x.kind, x.createdAt, x.title, p.name, { projectId: p.id }))),
    ...general.slice(0, 10).map(x => note('news', x.createdAt, x.title, 'News · ' + (x.to || x.topic), { newsId: x.id })),
    ...docs.map(d => note('document', d.uploaded_at, 'New document: ' + d.title, d[T_PROJECTS]?.name || 'General', { documentId: d.id })),
    ...payments.map(p => note('payment', p.createdAt, 'Payment details added', [p.project, 'Survey no. ' + p.surveyNumber].filter(Boolean).join(' · '), { projectId: p.projectId })),
    ...(tickets || []).flatMap(t => t.messages.filter(m => m.by === 'team').slice(-1).map(m => note('query', m.at, 'Our team replied to your query', t.subject, { ticketId: t.id }))),
    ...allowed.filter(x => docTitle[x.document_id]).map(x => note('document', x.decided_at, 'Download approved: ' + docTitle[x.document_id], 'You can download it now', { documentId: x.document_id }))
  ].filter(n => n.at).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 40);

  send(res, 200, {
    ...profile,
    coInvestors,
    payments,
    projects,
    tickets,
    news: general,
    notices,
    documents: docs.map(d => ({
      id: d.id, title: d.title, type: d.content_type, size: d.size_bytes, uploadedAt: d.uploaded_at,
      docType: types[d.id] || null, projectId: d.project_id, project: d[T_PROJECTS]?.name || null, viewable: VIEWABLE.includes(d.content_type),
      ...(asked ? { download: asked[d.id] || 'none' } : {}),
      ...(shared ? { owner: nameOf[d.user_id] || null } : {})
    }))
  });
});
