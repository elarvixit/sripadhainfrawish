/* Project information, stages and timeline (migration 020): the rules for what the admin can save,
   and small helpers shared by the admin and investor endpoints. */
import { clean, isUuid } from './common.js';
import '../../assets/validate.js';

export const SETUP_020 = 'This is not set up in the database yet. Run supabase/migrations/020_sripadhainfrawish_investor_portal.sql in the Supabase SQL Editor, then try again.';
/* true when a table or column of a migration that has not been run yet is missing */
export const missing = e => !!e && (e.status === 404 || /does not exist|PGRST205|PGRST204|schema cache|42703|42P01/i.test(e.message || ''));

export const day = v => {
  const s = clean(v, 12);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + 'T00:00:00Z');
  return isNaN(d) || d.toISOString().slice(0, 10) !== s || s < '2000-01-01' || s > '2100-12-31' ? null : s;
};
/* text of several lines: control characters out, line breaks kept */
export const longText = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const lines = v => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map(x => clean(x, 200)).filter(Boolean).slice(0, 20);

/* → { value } or { error } */
export function readInfo(b) {
  const c = b.coordinator && typeof b.coordinator === 'object' ? b.coordinator : {};
  const value = {
    landExtent: clean(b.landExtent, 120), surveyNumbers: longText(b.surveyNumbers, 1000), acquisition: longText(b.acquisition, 1000),
    approvals: longText(b.approvals, 2000), legal: longText(b.legal, 2000), future: longText(b.future, 2000),
    coordinator: { name: clean(c.name, 100), role: clean(c.role, 100), phone: clean(c.phone, 20), email: clean(c.email, 200) }
  };
  if (value.coordinator.phone && !/^\+?[\d\s-]{8,18}$/.test(value.coordinator.phone)) return { error: 'Enter the coordinator’s phone number in numbers only.' };
  if (value.coordinator.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.coordinator.email)) return { error: 'Enter a correct email address for the coordinator.' };
  if ((value.coordinator.phone || value.coordinator.email) && !value.coordinator.name) return { error: 'Enter the coordinator’s name.' };
  return { value };
}

export const STAGE_STATUS = ['done', 'current', 'pending'];
export function readProgress(b) {
  if (!Array.isArray(b.stages) || b.stages.length > 30) return { error: 'The stages could not be read. Refresh the page and try again.' };
  const stages = [];
  for (const [i, s] of b.stages.entries()) {
    const name = clean(s?.name, 120), at = `Stage ${i + 1}`;
    if (!/\p{L}/u.test(name)) return { error: `${at}: enter the name of the stage.` };
    const dates = {};
    for (const [k, label] of [['start', 'start date'], ['end', 'finish date'], ['doneOn', 'completed date']]) {
      dates[k] = s[k] ? day(s[k]) : null;
      if (s[k] && !dates[k]) return { error: `${at} (${name}): enter the correct ${label}.` };
    }
    if (dates.start && dates.end && dates.end < dates.start) return { error: `${at} (${name}): the finish date is before the start date.` };
    const status = STAGE_STATUS.includes(s.status) ? s.status : 'pending';
    stages.push({ name, status, start: dates.start, end: dates.end, doneOn: status === 'done' ? dates.doneOn : null,
      done: lines(s.done), pending: lines(s.pending), delay: longText(s.delay, 500) });
  }
  const completion = b.completion ? day(b.completion) : null, nextDate = b.nextDate ? day(b.nextDate) : null;
  if (b.completion && !completion) return { error: 'Enter the correct expected completion date.' };
  if (b.nextDate && !nextDate) return { error: 'Enter the correct date for the next milestone.' };
  return { value: { stages, completion, nextTitle: clean(b.nextTitle, 200), nextDate } };
}

/* what changed between two saved timelines, as project updates for the investors.
   Nothing is announced the first time a timeline is written: those stages are history, not news. */
export function stageNews(before, after) {
  if (!before?.stages?.length) return [];
  const old = new Map(before.stages.map(s => [s.name.toLowerCase(), s])), news = [];
  for (const s of after.stages) {
    const was = old.get(s.name.toLowerCase());
    if (!was) continue;
    if (s.status === 'done' && was.status !== 'done') news.push({ kind: 'milestone', title: `Stage completed: ${s.name}`, body: null });
    else if (s.status === 'current' && was.status === 'pending') news.push({ kind: 'update', title: `Stage started: ${s.name}`, body: null });
    if (s.delay && s.delay !== was.delay) news.push({ kind: 'delay', title: `Delay in: ${s.name}`, body: s.delay });
  }
  return news;
}

/* ---------- detailed project status: the eight steps every project goes through ----------
   They are kept as stages of the project's timeline, so the investor's portal shows them without anything extra. */
export const STEPS = ['Land acquisition', 'Change of land use', 'Development plan', 'NOCs', 'Building plan approval', 'RERA', 'Under construction', 'Ready to occupy'];
/* track = { "<step>": "done" | "current" | "pending" } → the new progress, or null when nothing has changed.
   Dates and notes already written for a step are kept, and so are the team's own extra stages. */
export function mergeSteps(progress, track) {
  const old = progress || { stages: [], completion: null, nextTitle: '', nextDate: null }, had = old.stages || [];
  const find = n => had.find(s => s.name.toLowerCase() === n.toLowerCase()), want = n => STAGE_STATUS.includes(track?.[n]) ? track[n] : find(n)?.status || 'pending';
  if (!STEPS.some(n => find(n) ? find(n).status !== want(n) : want(n) !== 'pending')) return null;
  const steps = STEPS.map(n => { const s = find(n) || { name: n, start: null, end: null, doneOn: null, done: [], pending: [], delay: '' }, status = want(n); return { ...s, status, doneOn: status === 'done' ? s.doneOn : null }; });
  return { ...old, stages: [...steps, ...had.filter(s => !STEPS.some(n => n.toLowerCase() === s.name.toLowerCase()))] };
}

/* ---------- land registration date, JDA and sharing agreement (migration 022) ---------- */
export const SETUP_022 = 'The land registration date, JDA and sharing agreement are not set up in the database yet. Run supabase/migrations/022_sripadhainfrawish_land_details.sql in the Supabase SQL Editor, then save again.';
/* → { value } (null when everything is empty) or { error } */
export function readLand(b, whose = '') {
  const v = {}, at = whose ? whose + ': ' : '';
  if (b?.regDate) { v.regDate = day(b.regDate); if (!v.regDate) return { error: at + 'enter the correct land registration date.' }; }
  for (const [k, label] of [['jda', 'JDA'], ['sharing', 'sharing agreement']]) {
    if (b?.[k] !== 'yes' && b?.[k] !== 'no') continue;
    v[k] = b[k];
    if (b[k] === 'no') continue;
    v[k + 'Date'] = day(b[k + 'Date']);
    if (!v[k + 'Date']) return { error: `${at}enter the date of the ${label}.` };
  }
  return { value: Object.keys(v).length ? v : null };
}
/* the project's: the common dates, the dates of each survey number, and the flat numbers given to its investors. → { value } or { error } */
export function readProjectLand(b) {
  const r = readLand(b); if (r.error) return r;
  const v = { ...r.value }, surveys = {}, flats = {}, rows = x => Object.entries(x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  for (const [s, x] of rows(b.surveys).slice(0, 1000)) {
    const name = clean(s, 300), l = readLand(x, 'Survey number ' + name); if (l.error) return l;
    if (name && l.value) surveys[name] = l.value;
  }
  for (const [id, m] of rows(b.flats).slice(0, 2000)) {
    if (!isUuid(id)) continue;
    for (const [s, x] of rows(m).slice(0, 50)) {
      const name = clean(s, 300), no = clean(x, 100), wrong = globalThis.SIWCheck.flat(no); if (wrong) return { error: `Survey number ${name}: ${wrong[0].toLowerCase() + wrong.slice(1)}` };
      if (name && no) (flats[id] ||= {})[name] = no.toUpperCase();
    }
  }
  if (Object.keys(surveys).length) v.surveys = surveys;
  if (Object.keys(flats).length) v.flats = flats;
  return { value: Object.keys(v).length ? v : null };
}
