/* Where a project is (from a Google Maps link) and what is near it.
   The places are our own copy of OpenStreetMap for Bengaluru and around it (places-data.js), so a project's location is not sent to any place-search service. */
import { clean } from './common.js';

export const SETUP_025 = 'The map location is not set up in the database yet. Run supabase/migrations/025_sripadhainfrawish_map_link.sql in the Supabase SQL Editor, then save again.';

const N = '(-?\\d{1,3}\\.\\d{2,})', SEP = '\\s*,\\s*';
const FORMS = [                                                    // the marked place comes before the centre of the screen (@…)
  new RegExp(`!3d${N}!4d${N}`), new RegExp(`[?&](?:q|query|ll|destination|daddr)=(?:loc:)?${N}${SEP}${N}`, 'i'),
  new RegExp(`/maps/(?:search|place|dir/[^/]*)/${N}${SEP}${N}`), new RegExp(`^${N}${SEP}${N}$`), new RegExp(`@${N},${N}`)
];
/* "12.98, 77.80" or the text of a Google Maps address → [lat, lng], or null */
export function readLL(text) {
  let t = String(text || '').trim(); try { t = decodeURIComponent(t); } catch { /* read as it is */ }
  t = t.replace(/\+/g, ' ');
  for (const f of FORMS) { const m = t.match(f); if (m) return [+(+m[1]).toFixed(6), +(+m[2]).toFixed(6)]; }
  return null;
}
const isGoogle = u => u.protocol === 'https:' && !u.port && !u.username && (/^(maps\.app\.goo\.gl|goo\.gl|g\.co)$/.test(u.hostname) || /^(www\.|maps\.)?google\.(com|co\.in|co\.uk|ae)$/.test(u.hostname));

/* → { value: { url, ll } } or { error }. A short link is opened step by step, and only ever at Google. */
export async function readPlace(text) {
  const url = clean(text, 1500), bad = { error: 'This map link was not understood. In Google Maps, press and hold (or right-click) on the project’s land, then use Share and copy the link. You can also paste the two numbers, like 12.9828, 77.7999.' };
  let ll = /^[-\d.,\s]+$/.test(url) ? readLL(url) : null;
  if (!ll) {
    let at; try { at = new URL(/^https?:/i.test(url) ? url.replace(/^http:/i, 'https:') : 'https://' + url); } catch { return bad; }
    for (let i = 0; i < 6 && !ll; i++) {
      if (!isGoogle(at)) return bad;
      if ((ll = readLL(at.href))) break;
      const inner = at.searchParams.get('continue') || at.searchParams.get('link'); if (inner && (ll = readLL(inner))) break;
      let next; try { next = (await fetch(at, { redirect: 'manual', signal: AbortSignal.timeout(6000) })).headers.get('location'); } catch { return { error: 'Google Maps did not answer. Please try again in a minute.' }; }
      if (!next) return bad;
      try { at = new URL(next, at); } catch { return bad; }
    }
  }
  if (!ll) return bad;
  if (!(ll[0] > 6 && ll[0] < 38 && ll[1] > 68 && ll[1] < 98)) return { error: 'This location is not in India. Please check the link.' };
  return { value: { url, ll } };
}

export const kmBetween = ([a, b], [c, d]) => { const r = Math.PI / 180, h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
/* what is shown, how many of each, and how far away it may be (km) */
const SHOWN = [['hospital', 5, 15], ['school', 10, 10], ['college', 3, 20], ['mall', 3, 25], ['apt', 12, 10]];
let data = null;
export async function placesNear(ll) {
  data = data || (await import('./places-data.js')).default;
  return SHOWN.flatMap(([t, many, max]) => data[t].map(([n, a, b, d]) => ({ t, n, a: [a, b], k: kmBetween(ll, [a, b]), ...(d ? { d } : {}) }))
    .filter(x => x.k <= max && x.k > .03).sort((x, y) => x.k - y.k).slice(0, many).map(x => ({ ...x, k: +x.k.toFixed(1) })));
}
