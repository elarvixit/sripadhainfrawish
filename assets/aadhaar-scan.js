/* Fill the advance-payment form from an Aadhaar card and a PAN card — by camera or from a photo.
   Everything here runs in the visitor's browser: the card image is never uploaded or stored.
   Two ways of reading the card, tried in this order:
     1. the QR code printed on the card (exact data: name, date of birth, care-of, address),
     2. the printed text, read with on-device OCR (name, date of birth, Aadhaar number, address).
   Nothing is submitted from here; it only types into the form, and the visitor checks it. */
(() => {
'use strict';
const LIB = {
  jsqr: 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js',
  ocr: 'https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.1.1/tesseract.min.js',
  pako: 'https://cdnjs.cloudflare.com/ajax/libs/pako/2.1.0/pako.min.js'
};
const loads = {};
const loadLib = src => loads[src] || (loads[src] = new Promise((ok, no) => {
  const el = document.createElement('script'); el.src = src; el.async = true; el.onload = ok;
  el.onerror = () => { delete loads[src]; no(new Error('Could not load the card reader. Check your internet connection and try again.')); };
  document.head.appendChild(el);
}));

/* ───────────── Aadhaar number checksum (Verhoeff) — rejects misread digits ───────────── */
const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
function validAadhaar(num) {
  if (!/^[2-9]\d{11}$/.test(num)) return false;
  let c = 0;
  num.split('').reverse().forEach((d, i) => { c = VD[c][VP[i % 8][+d]]; });
  return c === 0;
}

/* ───────────── helpers ───────────── */
const tidy = s => String(s || '').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
function ageFrom(dob, yob) {
  const now = new Date();
  const m = String(dob || '').match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/) || String(dob || '').match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (m) {
    const [d, mo, y] = m[1].length === 4 ? [+m[3], +m[2], +m[1]] : [+m[1], +m[2], +m[3]];
    if (y > 1900 && y <= now.getFullYear() && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      let a = now.getFullYear() - y; if (now.getMonth() + 1 < mo || (now.getMonth() + 1 === mo && now.getDate() < d)) a--;
      return a > 0 && a < 121 ? a : null;
    }
  }
  const y = +String(yob || '').slice(0, 4);
  return y > 1900 && y <= now.getFullYear() ? now.getFullYear() - y : null;
}
/* "S/O: Ramesh Kumar" / "C/O Ramesh" / "W/O. Ramesh" → "S/o Ramesh Kumar" */
function relationFrom(careOf) {
  const t = tidy(careOf); if (!t) return '';
  const m = t.match(/^([SDWC])\s*[\/\\|]\s*O\b[\s:.,-]*(.+)$/i);
  return m ? `${m[1].toUpperCase()}/o ${tidy(m[2])}` : t;
}
const joinAddress = parts => tidy(parts.map(tidy).filter(Boolean).filter((p, i, a) => a.findIndex(x => x.toLowerCase() === p.toLowerCase()) === i).join(', '));

/* ───────────── 1. the QR code ───────────── */
/* Older cards: the QR is a small XML snippet that includes the full Aadhaar number. */
function parseXmlQr(text) {
  const attr = k => { const m = text.match(new RegExp('\\b' + k + '\\s*=\\s*"([^"]*)"', 'i')); return m ? m[1].replace(/&amp;/g, '&').trim() : ''; };
  const name = attr('name'); if (!name) return null;
  const uid = attr('uid').replace(/\D/g, '');
  return {
    source: 'qr', name, dob: attr('dob'), yob: attr('yob'), gender: attr('gender'), careOf: attr('co') || attr('gname'),
    aadhaar: /^\d{12}$/.test(uid) ? uid : '', last4: uid.slice(-4),
    address: joinAddress([attr('house'), attr('street'), attr('lm'), attr('loc'), attr('vtc'), attr('po'), attr('subdist'), attr('dist'), attr('state'), attr('pc')])
  };
}
/* Newer cards ("Secure QR"): one very long number → bytes → gzip → fields separated by byte 255.
   It carries only the LAST FOUR digits of the Aadhaar number, by UIDAI's design. */
function bigNumberToBytes(dec) {
  let hex = BigInt(dec).toString(16); if (hex.length % 2) hex = '0' + hex;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
async function gunzip(bytes) {
  if (typeof DecompressionStream === 'function') {
    try { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); } catch (e) { /* fall through */ }
  }
  if (typeof pako === 'undefined') await loadLib(LIB.pako);
  return pako.inflate(bytes);
}
function parseSecureFields(bytes) {
  const fields = []; let start = 0;
  for (let i = 0; i < bytes.length && fields.length < 20; i++) {
    if (bytes[i] === 255) { fields.push(bytes.subarray(start, i)); start = i + 1; }
  }
  const txt = b => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); try { return decodeURIComponent(escape(s)); } catch (e) { return s; } };
  let f = fields.map(txt);
  if (/^V\d$/i.test(f[0] || '')) f = f.slice(1);            // newer cards put a version marker first
  // f: 0 email/mobile flag, 1 reference id, 2 name, 3 dob, 4 gender, 5 care of, 6 district, 7 landmark,
  //    8 house, 9 location, 10 pin code, 11 post office, 12 state, 13 street, 14 sub-district, 15 village/town/city
  if (f.length < 16 || !f[2] || !/^\d/.test(f[1] || '')) return null;
  return {
    source: 'qr', name: tidy(f[2]), dob: tidy(f[3]), yob: '', gender: tidy(f[4]), careOf: tidy(f[5]),
    aadhaar: '', last4: (f[1].match(/^\d{4}/) || [''])[0],
    address: joinAddress([f[8], f[13], f[7], f[9], f[15], f[11], f[14], f[6], f[12], f[10]])
  };
}
async function parseAadhaarQr(text) {
  const t = String(text || '').trim();
  if (/<\s*PrintLetterBarcodeData|<\?xml/i.test(t)) return parseXmlQr(t);
  if (/^\d{300,}$/.test(t)) { try { return parseSecureFields(await gunzip(bigNumberToBytes(t))); } catch (e) { return null; } }
  return null;
}

/* ───────────── 2. the printed text (OCR) ───────────── */
/* Picks a person's name out of a line of read text, ignoring stray marks around it. */
const SKIP = /^(government|govt|india|indian|union|bharat|sarkar|aadhaar|aadhar|unique|identification|authority|issue|issued|date|download|enrol\w*|male|female|address|help|www|uidai|vid|dob|yob|birth|year|of|the|to|no|mera|meri|pehchan|father|fathers|husband|husbands|name|holder|holders|son|daughter|wife|driving|licence|license|transport|department|state|karnataka|blood|group|valid|validity|till|signature|form|rule|motor|vehicle|vehicles|cov|mcwg|lmv|non|badge|ref|dl|rto)$/i;
function nameIn(line) {
  // letters only; drop anything glued to digits or symbols (OCR noise)
  const unslip = w => (/^[A-Za-z.'-]*[0158][A-Za-z.'-]*$/.test(w) && w.replace(/[^A-Za-z]/g, '').length >= 3)      // "Rav1" → "RavI", "KUMAR0" stays out
    ? w.replace(/0/g, 'O').replace(/1/g, /[a-z]/.test(w) ? 'l' : 'I').replace(/5/g, 'S').replace(/8/g, 'B') : w;
  const words = line.split(/\s+/).map(unslip).filter(w => /^[A-Za-z.'-]+$/.test(w))                         // a token with digits or symbols is noise
    .map(w => w.replace(/^[.'-]+|['-]+$/g, '').replace(/^([A-Za-z]{3,})\.+$/, '$1')).filter(w => /[A-Za-z]/.test(w));
  let best = [], run = [];
  const flush = () => { if (run.join('').length > best.join('').length) best = run; run = []; };
  for (const w of words) {
    const ok = /^[A-Z][A-Za-z.'-]*$/.test(w) && !SKIP.test(w.replace(/\./g, ''));   // names are Title Case or CAPITALS; initials allowed
    if (ok) run.push(w); else flush();
  }
  flush();
  while (best.length && best[0].length === 1 && best.length > 3) best.shift();            // stray leading capitals
  const only = w => w.replace(/[^A-Za-z]/g, '');
  const letters = only(best.join('')).length, real = best.filter(w => only(w).length >= 3).length;
  return (real >= 1 && letters >= 4 && best.length <= 6) ? best.join(' ') : '';
}
function parseAadhaarText(raw) {
  const text = String(raw || '').replace(/[|]/g, ' ');      // a stray "|" is the card edge or the portrait, never a letter
  const lines = text.split(/\r?\n/).map(tidy).filter(Boolean);
  const out = { source: 'text', name: '', dob: '', yob: '', gender: '', careOf: '', aadhaar: '', last4: '', address: '' };

  // Aadhaar number: 12 digits in groups of four, must pass the checksum (so a misread never gets typed in)
  for (const m of text.matchAll(/(?<!\d[ -]?)(\d{4})[ -]?(\d{4})[ -]?(\d{4})(?![ -]?\d)/g)) {
    const n = m[1] + m[2] + m[3];
    if (validAadhaar(n)) { out.aadhaar = n; out.last4 = n.slice(-4); break; }
  }
  const dob = text.match(/(?:D\s*[O0]\s*B|D\.O\.B|Date\s*of\s*Birth|Birth)\D{0,8}(\d{1,2}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*\d{4})/i)
    || text.match(/\b(\d{1,2}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*(?:19|20)\d{2})\b/);      // the only date on the front is the date of birth
  if (dob) out.dob = dob[1].replace(/\s+/g, '');
  const yob = text.match(/(?:Year\s*of\s*Birth|YoB)\D{0,8}(\d{4})/i);
  if (yob) out.yob = yob[1];
  const g = text.match(/\b(FEMALE|MALE|TRANSGENDER)\b/i);
  if (g) out.gender = g[1][0].toUpperCase() + g[1].slice(1).toLowerCase();

  // Name: printed in English just above the date of birth. A real photo adds stray marks around it
  // (the portrait, the regional-language line, the card edge), so the name is picked OUT of the line
  // rather than requiring the whole line to be clean.
  let anchor = lines.findIndex(l => /(D\s*[O0]\s*B\b|D\.O\.B|Date\s*of\s*Birth|Year\s*of\s*Birth|\bYoB\b)/i.test(l));
  if (anchor < 0) anchor = lines.findIndex(l => /\b\d{1,2}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*(19|20)\d{2}\b/.test(l));
  if (anchor < 0) anchor = lines.findIndex(l => /\b(FEMALE|MALE|TRANSGENDER)\b/i.test(l));
  if (anchor > 0) {
    let single = '';
    for (let i = anchor - 1; i >= Math.max(0, anchor - 5) && !out.name; i--) {
      const n = nameIn(lines[i]);
      if (!n) continue;
      if (n.includes(' ')) out.name = n; else if (!single) single = n;      // prefer a full name over a lone word
    }
    if (!out.name) out.name = single;
  }
  // some cards print "Name: Ravi Kumar"
  if (!out.name) { const nm = text.match(/\bName\s*[:\-]\s*([A-Za-z][A-Za-z .']{2,60})/); if (nm) out.name = nameIn(nm[1]); }

  // Back of the card: "Address: S/O Ramesh Kumar, 12, 3rd Cross, … Karnataka - 560066"
  const flat = tidy(text.replace(/\r?\n/g, ', ').replace(/,\s*,/g, ','));
  const co = flat.match(/\b([SDWC])\s*[\/\\]\s*[O0]\b[\s:.,-]*([A-Za-z][A-Za-z .']{2,60}?)\s*(?:,|$)/i);
  if (co) out.careOf = `${co[1].toUpperCase()}/O ${tidy(co[2])}`;
  const ad = flat.match(/Address\s*[:;.-]?\s*(.{12,420}?\b\d{6}\b)/i);
  if (ad) {
    let a = ad[1];
    if (co) a = a.replace(co[0], ' ');
    a = a.split(/\s+/).filter(w => w === '-' || /^[A-Za-z0-9][A-Za-z0-9.,/#()'&:-]*$/.test(w)).join(' ');     // drop marks left by the regional-language lines
    a = a.replace(/\b(?:Address|Addr)\b[:\s]*/gi, ' ').replace(/(?:\s*,){2,}/g, ',');
    out.address = tidy(a.replace(/^[\s,.:;-]+/, '').replace(/\s*[-–]\s*(\d{6})$/, ' - $1').replace(/,\s*,/g, ',').replace(/\s+([,.])/g, '$1'));
  }
  return (out.name || out.aadhaar || out.dob || out.yob || out.address) ? out : null;
}
/* Driving licence: labelled fields — "Name", "S/D/W of" (or Son/Daughter/Wife of), "Date of Birth",
   "Address". It has several dates (issue, validity), so only a date next to a birth label is used. */
function isLicence(raw) {
  return /DRIVING\s*LICEN[CS]E|DRIVING\s*LIC\b|\bDL\s*No|LICEN[CS]E\s*N(?:o|umber)|UNION\s*OF\s*INDIA|MOTOR\s*VEHICLE|Blood\s*Group|S\s*\/\s*[DW]\s*\/\s*[DW]\s*of/i.test(String(raw || ''));
}
function parseLicenceText(raw) {
  const text = String(raw || '').replace(/[|]/g, ' ');
  const lines = text.split(/\r?\n/).map(tidy).filter(Boolean);
  const out = { source: 'licence', name: '', dob: '', yob: '', gender: '', careOf: '', aadhaar: '', last4: '', address: '' };
  const REL = /(?:S\s*\/\s*D\s*\/\s*W|S\s*\/\s*W\s*\/\s*D|D\s*\/\s*S\s*\/\s*W|Son\s*\/?\s*Daughter\s*\/?\s*Wife|[SDW]\s*\/\s*[O0]|Father(?:'?s)?(?:\s*Name)?|Husband(?:'?s)?(?:\s*Name)?)(?:\s*of\b)?/i;
  const after = (i, m) => {                                 // the value sits after the label, or on the next line
    const rest = lines[i].slice(m.index + m[0].length).replace(/^[\s:;.,-]+/, '');
    return nameIn(rest) || (lines[i + 1] && !REL.test(lines[i + 1]) && !/\bName\b/i.test(lines[i + 1]) ? nameIn(lines[i + 1]) : '');
  };
  let relAt = -1;
  for (let i = 0; i < lines.length; i++) {
    const r = lines[i].match(REL);
    if (r) {
      if (!out.careOf) {
        const v = after(i, r);
        if (v) {
          const k = r[0].replace(/\s+/g, '').toUpperCase();
          const pre = /^S\/[O0]/.test(k) ? 'S/o' : /^D\/[O0]/.test(k) ? 'D/o' : (/^W\/[O0]/.test(k) || /^HUSBAND/.test(k)) ? 'W/o' : 'S/D/W of';
          out.careOf = pre + ' ' + v; relAt = i;
        }
      }
      continue;
    }
    const n = lines[i].match(/\bName\b/i);
    if (n && !out.name) { const v = after(i, n); if (v) out.name = v; }
  }
  // no "Name" label read: on most licences the holder's name is the line just above "S/D/W of"
  if (!out.name && relAt > 0) for (let i = relAt - 1; i >= Math.max(0, relAt - 2) && !out.name; i--) out.name = nameIn(lines[i]);
  const dob = text.match(/(?:D\.?\s*[O0]\.?\s*B\.?|Date\s*of\s*Birth|Birth)\D{0,12}(\d{1,2}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*\d{4})/i);
  if (dob) out.dob = dob[1].replace(/\s+/g, '');
  const flat = tidy(text.replace(/\r?\n/g, ', ').replace(/,\s*,/g, ','));
  const ad = flat.match(/Address\s*[:;.-]?\s*(.{12,420}?\b\d{6}\b)/i)
    || flat.match(/Address\s*[:;.-]?\s*(.{12,220}?)(?=,?\s*(?:Date\b|D\.?O\.?B|Issue|Valid|Blood|B\.?G\b|DL\b|Licen|Sign|$))/i);
  if (ad) {
    let a = ad[1].split(/\s+/).filter(w => w === '-' || /^[A-Za-z0-9][A-Za-z0-9.,/#()'&:-]*$/.test(w)).join(' ');
    out.address = tidy(a.replace(/^[\s,.:;-]+/, '').replace(/(?:\s*,){2,}/g, ',').replace(/\s+([,.])/g, '$1').replace(/[,\s]+$/, ''));
  }
  return (out.name || out.dob || out.address) ? out : null;
}
/* PAN card: ten characters — five letters, four digits, one letter (the fourth letter is the holder type,
   P for a person). The shape is strict, so the usual slips (O/0, I/1, S/5, B/8, Z/2) can be put right. */
function parsePan(raw) {
  const text = String(raw || '').toUpperCase();
  const isPanCard = /INCOME\s*TAX|PERMANENT\s*ACCOUNT|\bPAN\s*CARD/.test(text);
  const toL = { 0: 'O', 1: 'I', 5: 'S', 8: 'B', 2: 'Z', 6: 'G' }, toD = { O: '0', Q: '0', D: '0', I: '1', L: '1', S: '5', B: '8', Z: '2', G: '6' };
  const cands = new Set(text.match(/[A-Z0-9]{10}/g) || []);
  text.split(/\r?\n/).forEach(l => { const t = l.replace(/[^A-Z0-9]/g, ''); if (t.length === 10) cands.add(t); });      // "ABCDE 1234 F"
  let best = '', bestScore = 0;
  for (const c of cands) {
    let p = '', fixes = 0;
    for (let i = 0; i < 10; i++) {
      const ch = c[i], wantDigit = i >= 5 && i <= 8;
      const fixed = wantDigit ? (/\d/.test(ch) ? ch : toD[ch]) : (/[A-Z]/.test(ch) ? ch : toL[ch]);
      if (!fixed) { p = ''; break; }
      if (fixed !== ch) fixes++;
      p += fixed;
    }
    if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(p) || !'PCHFATBLJG'.includes(p[3]) || fixes > 3) continue;
    const score = (isPanCard ? 4 : 0) + (p[3] === 'P' ? 2 : 0) + (3 - fixes);
    if (score > bestScore) { best = p; bestScore = score; }
  }
  // away from a PAN card, only an exact, person-type PAN is trusted
  return best && (isPanCard || bestScore >= 5) ? { pan: best, isPanCard } : null;
}
/* QR data is exact, so it wins; the printed text fills whatever the QR does not carry (the full number). */
function merge(qr, txt) {
  if (!qr) return txt;
  if (!txt) return qr;
  const m = { ...qr };
  for (const k of ['name', 'dob', 'yob', 'gender', 'careOf', 'address']) if (!m[k] && txt[k]) m[k] = txt[k];
  if (!m.aadhaar && txt.aadhaar && (!m.last4 || txt.aadhaar.endsWith(m.last4))) m.aadhaar = txt.aadhaar;
  m.source = 'qr+text';
  return m;
}

/* ───────────── reading an image ───────────── */
function toCanvas(src, maxSide) {
  const w0 = src.videoWidth || src.naturalWidth || src.width, h0 = src.videoHeight || src.naturalHeight || src.height;
  const k = Math.min(1, maxSide / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0, c.width, c.height);
  return c;
}
let detector = null, detectorTried = false;
async function readQr(src) {
  if (!detectorTried) {
    detectorTried = true;
    try { if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) detector = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { detector = null; }
  }
  if (detector) {
    try { const found = await detector.detect(src); if (found.length) return found.map(f => f.rawValue).sort((a, b) => b.length - a.length)[0]; } catch (e) { /* use the fallback */ }
  }
  if (typeof jsQR === 'undefined') await loadLib(LIB.jsqr);
  for (const side of [1800, 1100, 2600]) {
    const c = toCanvas(src, side), d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const hit = jsQR(d.data, d.width, d.height, { inversionAttempts: 'attemptBoth' });
    if (hit && hit.data) return hit.data;
  }
  return '';
}
/* The text reader does best on a large, high-contrast, grey picture: small photos are enlarged, and the
   darkest/lightest parts are stretched to black/white so faint print on a shiny card stands out. */
function prepForText(src) {
  const w0 = src.videoWidth || src.naturalWidth || src.width, h0 = src.videoHeight || src.naturalHeight || src.height;
  const k = Math.min(3, Math.max(1700, Math.min(2400, Math.max(w0, h0))) / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
  const im = g.getImageData(0, 0, c.width, c.height), d = im.data, hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; d[i] = y; hist[y]++; }
  const total = d.length / 4; let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.02) { lo = v; break; } }
  acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.05) { hi = v; break; } }
  const span = Math.max(40, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const y = Math.max(0, Math.min(255, Math.round((d[i] - lo) * 255 / span))); d[i] = d[i + 1] = d[i + 2] = y; }
  g.putImageData(im, 0, 0);
  return c;
}
async function readText(src, onProgress) {
  if (typeof Tesseract === 'undefined') await loadLib(LIB.ocr);
  const res = await Tesseract.recognize(prepForText(src), 'eng', { logger: m => { if (m.status === 'recognizing text' && onProgress) onProgress(m.progress); } });
  return res.data.text || '';
}
async function readCard(src, say) {
  say('Looking for the QR code…');
  let qr = null;
  try { const t = await readQr(src); if (t) qr = await parseAadhaarQr(t); } catch (e) { /* carry on with the printed text */ }
  if (qr && qr.aadhaar && qr.address) return qr;                     // an older QR already has everything
  say(qr ? 'QR code read. Reading the Aadhaar number…' : 'Reading the card… this can take a few seconds');
  let txt = null, pan = null;
  try {
    const raw = await readText(src, p => say(`Reading the card… ${Math.round(p * 100)}%`));
    pan = qr ? null : parsePan(raw);
    // a PAN card also shows a name and a date of birth, but only its PAN is taken: the form asks for the name as on Aadhaar
    if (!(pan && pan.isPanCard)) {
      txt = parseAadhaarText(raw);
      // a driving licence is laid out differently (labelled fields); an Aadhaar number in the text settles it the other way
      if (!qr && !(txt && txt.aadhaar) && isLicence(raw)) txt = parseLicenceText(raw);
    }
  } catch (e) { if (!qr) throw e; }
  const d = merge(qr, txt);
  if (pan && !(d && d.aadhaar)) return { ...(d || {}), source: d ? 'both' : 'pan', pan: pan.pan };
  return d;
}

/* ───────────── typing it into the form ───────────── */
const $ = id => document.getElementById(id);
function setField(id, value) {
  const el = $(id); if (!el || !value) return false;
  if (el.value.trim() && el.dataset.aadhaarFilled !== '1') return false;       // never overwrite what the visitor typed
  el.value = value; el.dataset.aadhaarFilled = '1';
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.classList.add('af-done'); el.addEventListener('input', e => { if (e.isTrusted) { el.dataset.aadhaarFilled = ''; el.classList.remove('af-done'); } }, { once: false });
  return true;
}
function fillForm(d) {
  const done = [];
  if (setField('fullName', tidy(d.name).toUpperCase())) done.push('name');
  if (setField('relation', relationFrom(d.careOf))) done.push('S/o, W/o, D/o');
  const age = ageFrom(d.dob, d.yob); if (age && setField('age', String(age))) done.push('age');
  if (d.aadhaar && setField('aadhaar', d.aadhaar)) done.push('Aadhaar number');
  if (setField('address', d.address)) done.push('address');
  if (d.pan && setField('pan', d.pan)) done.push('PAN');
  return done;
}

/* ───────────── the panel, the camera and the photo picker ───────────── */
function start() {
  const panel = $('aadhaarFill'); if (!panel) return;
  const status = $('afStatus'), result = $('afResult'), cam = $('afCam'), video = $('afVideo'), file = $('afFile');
  let stream = null, scanning = false, busy = false;
  const say = (msg, kind) => { status.textContent = msg || ''; status.className = 'af-status' + (kind ? ' ' + kind : ''); };
  const setBusy = b => { busy = b; panel.classList.toggle('busy', b); $('afScan').disabled = b; $('afUpload').disabled = b; };

  function show(d) {
    const done = d ? fillForm(d) : [];
    if (!done.length) {
      result.className = 'af-result warn'; result.hidden = false;
      result.textContent = d ? 'The card was read, but those boxes are already filled in. Clear a box if you want it replaced.'
        : 'We could not read the card clearly. Hold it flat in good light, fill the frame with the card, avoid glare, and try again. Or type your details below.';
      return;
    }
    const need = [], panOnly = d.source === 'pan';
    if (panOnly) {
      result.className = 'af-result ok'; result.hidden = false; result.innerHTML = '';
      const b0 = document.createElement('b'); b0.textContent = 'Filled in from your PAN card: PAN ' + d.pan + '.'; result.appendChild(b0);
      result.appendChild(document.createTextNode(' Please check it against your card.' + ($('aadhaar').value.trim() ? '' : ' Now scan or upload your Aadhaar card for the other details.')));
      $('pan').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const lic = d.source === 'licence';
    if (lic && !$('aadhaar').value.trim()) need.push('your Aadhaar number (it is not on a driving licence)');
    else if (!$('aadhaar').value.trim()) need.push(d.last4 ? `your Aadhaar number (the QR code only holds the last four digits, ${d.last4})` : 'your Aadhaar number');
    if (!$('address').value.trim()) need.push('your address (it is on the back of the card: scan or upload the back as well, or type it)');
    if (!$('relation').value.trim()) need.push('S/o, W/o or D/o');
    if (!$('pan').value.trim()) need.push('your PAN (it is not on the Aadhaar card: scan or upload your PAN card next)');
    result.className = 'af-result ok'; result.hidden = false;
    result.innerHTML = '';
    const b = document.createElement('b'); b.textContent = 'Filled in from your card: ' + done.join(', ') + '.'; result.appendChild(b);
    const licNote = lic ? ' This was read from a driving licence: make sure the name matches your Aadhaar card' + (/^S\/D\/W of /.test($('relation').value) ? ', and change "S/D/W of" to S/o, W/o or D/o.' : '.') : '';
    result.appendChild(document.createTextNode(' Please check every detail before you submit.' + licNote + (need.length ? ' Still needed: ' + need.join('; ') + '.' : '')));
    (document.getElementById('fullName') || panel).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function handle(src) {
    if (busy) return;
    setBusy(true); result.hidden = true;
    try { const d = await readCard(src, say); say(''); show(d); }
    catch (e) { say(''); result.className = 'af-result warn'; result.hidden = false; result.textContent = (e && e.message) || 'We could not read the card. Please type your details below.'; }
    finally { setBusy(false); }
  }

  /* photo from the gallery (on a phone the chooser also offers the camera) */
  $('afUpload').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type)) { result.className = 'af-result warn'; result.hidden = false; result.textContent = 'Please choose a photo of the card (JPG or PNG).'; return; }
    try { const bmp = await createImageBitmap(f); await handle(bmp); if (bmp.close) bmp.close(); }
    catch (e) { result.className = 'af-result warn'; result.hidden = false; result.textContent = 'That photo could not be opened. Please try another one.'; }
  });

  /* live camera: a QR code is picked up by itself; "Capture" reads the printed text */
  function stopCam() {
    scanning = false;
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    video.srcObject = null; cam.hidden = true; document.body.style.overflow = '';
  }
  async function scanLoop() {
    while (scanning) {
      await new Promise(r => setTimeout(r, 450));
      if (!scanning || busy || video.readyState < 2) continue;
      try {
        const t = await readQr(video); const d = t ? await parseAadhaarQr(t) : null;
        if (d && scanning) {
          const frame = toCanvas(video, 2000); stopCam();
          setBusy(true); result.hidden = true;
          try {
            let txt = null;
            if (!d.aadhaar) { say('QR code read. Reading the Aadhaar number…'); try { txt = parseAadhaarText(await readText(frame)); } catch (e) { /* the QR data is enough */ } }
            say(''); show(merge(d, txt));
          } finally { setBusy(false); }
          return;
        }
      } catch (e) { /* keep looking */ }
    }
  }
  $('afScan').addEventListener('click', async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say('This browser cannot open the camera. Use "Upload photo" instead.', 'warn'); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    } catch (e) { say('The camera could not be opened. Allow camera access for this site, or use "Upload photo".', 'warn'); return; }
    say(''); result.hidden = true;
    video.srcObject = stream; cam.hidden = false; document.body.style.overflow = 'hidden';
    try { await video.play(); } catch (e) { /* autoplay rules: the picture still shows */ }
    scanning = true; scanLoop();
  });
  /* only the part of the picture inside the on-screen frame is read, so the card fills the image */
  function frameCrop() {
    const view = video.getBoundingClientRect(), box = $('afFrame').getBoundingClientRect();
    const iw = video.videoWidth, ih = video.videoHeight, sc = Math.max(view.width / iw, view.height / ih);
    const ox = (view.width - iw * sc) / 2, oy = (view.height - ih * sc) / 2, m = box.width * 0.05;
    let x = (box.left - view.left - m - ox) / sc, y = (box.top - view.top - m - oy) / sc, w = (box.width + 2 * m) / sc, h = (box.height + 2 * m) / sc;
    x = Math.max(0, x); y = Math.max(0, y); w = Math.min(iw - x, w); h = Math.min(ih - y, h);
    if (!(w > 50 && h > 50)) return toCanvas(video, 2400);
    const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
    c.getContext('2d', { willReadFrequently: true }).drawImage(video, x, y, w, h, 0, 0, c.width, c.height);
    return c;
  }
  $('afCapture').addEventListener('click', async () => {
    if (video.readyState < 2) return;
    const frame = frameCrop(); stopCam(); await handle(frame);
  });
  $('afCancel').addEventListener('click', stopCam);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !cam.hidden) stopCam(); });
}
if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start(); }

/* for the automated checks only */
if (typeof globalThis !== 'undefined' && globalThis.__AADHAAR_TEST__) globalThis.__AADHAAR_TEST__ = { parseLicenceText, isLicence, parsePan, validAadhaar, ageFrom, relationFrom, parseXmlQr, parseSecureFields, parseAadhaarQr, parseAadhaarText, merge, bigNumberToBytes };
})();
