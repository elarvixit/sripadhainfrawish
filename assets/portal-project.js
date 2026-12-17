/* Investor portal: the project window, notifications, latest updates, payment statement and investor support.
   Loaded by portal.html, which calls SIWProject.use(tools) and SIWProject.start() once the investor's details have arrived.
   Everything shown is what the office filled in; where nothing is filled in, it says so. */
(() => {
const $ = id => document.getElementById(id);
const PHONE = '+919964466613', PHONE_T = '+91 99644 66613', WA = '919964466613';
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = { update: svg('<path d="M4 10v4h3l6 4V6L7 10z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>'), milestone: svg('<path d="M5 13l4.500 4.500L19 7"/>'), delay: svg('<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>'),
  document: svg('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>'), payment: svg('<path d="M8 6h8M8 10h8M9 6c5 0 5 8 0 8H8l6 5"/>'), news: svg('<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2M7.500 9h6M7.500 12.500h6M7.500 16h4"/>'), query: svg('<path d="M4 5h16v11H9l-5 4z"/>') };
const KINDS = { update: 'Progress update', milestone: 'Milestone completed', delay: 'Delay' };
const STAGE = { done: 'Completed', current: 'In progress', pending: 'Not started' };
const STATUS = { upcoming: 'Upcoming', ongoing: 'Ongoing', completed: 'Completed' };
const TK = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved' };
let T = {}, me = null, room = null, tab = 'progress';
const esc = s => T.esc(s), dt = v => v ? T.fmtDate(String(v).length === 10 ? v + 'T00:00:00' : v) : '';
const sum = (list, key) => list.reduce((a, p) => a + (p[key] || 0), 0);
const latest = list => list.filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
const at = v => v ? `<span class="at">Last updated ${esc(dt(v))}</span>` : '';

/* ---------- figures of one project ---------- */
function money(p){
  const pays = (me.payments || []).filter(x => x.projectId === p.id), of = k => pays.filter(x => T.kindOf(x) === k), gst = of('gst');
  const paid = sum(of('advance'), 'amount') + sum(of('cheque'), 'amount');                       // GST is never part of it
  return { pays, gst, paid, total: p.investment, pending: p.investment ? Math.max(0, p.investment - paid) : null, stamp: sum(gst, 'stampDuty'), invoice: sum(gst, 'invoiceAmount'), at: latest(pays.map(x => x.createdAt)) };
}
function stages(p){
  const list = p.progress?.stages || [], done = list.filter(s => s.status === 'done').length;
  return { list, done, pct: list.length ? Math.round(done / list.length * 100) : 0, now: list.filter(s => s.status === 'current'), next: list.find(s => s.status === 'pending') };
}
const nowText = s => s.now.length ? s.now.map(x => x.name).join(', ') : s.list.length && s.done === s.list.length ? 'All stages completed' : s.next ? 'Next: ' + s.next.name : '';

/* the small progress block on each project card */
function card(p){
  const s = stages(p), own = landShort(p); if (!s.list.length) return own;
  const g = p.progress;
  return `<div class="pg"><div class="pg-t"><b>${s.done} of ${s.list.length} stages completed</b><span>${s.pct}%</span></div><div class="pg-bar"><i style="width:${s.pct}%"></i></div>
    <div class="pg-l"><span>Current stage: <b>${esc(nowText(s))}</b></span>${g.nextTitle ? `<span>Next milestone: <b>${esc(g.nextTitle)}</b>${g.nextDate ? ' · ' + esc(dt(g.nextDate)) : ''}</span>` : ''}${g.completion ? `<span>Expected completion: <b>${esc(dt(g.completion))}</b></span>` : ''}</div></div>` + own;
}
const whose = l => [l.owner, l.survey && 'Sy. ' + l.survey].filter(Boolean).join(' · ');     // shown only where there is more than one
const landShort = p => (p.land || []).map(l => `<div class="pg lds">${whose(l) ? `<b>${esc(whose(l))}</b>` : ''}${[['Flat number', l.flat], ['Land registration', l.regDate ? dt(l.regDate) : ''], ['JDA', l.jda === 'yes' ? 'Yes, ' + dt(l.jdaDate) : l.jda === 'no' ? 'No' : ''], ['Sharing agreement', l.sharing === 'yes' ? 'Yes, ' + dt(l.sharingDate) : l.sharing === 'no' ? 'No' : '']].filter(x => x[1]).map(([k, v]) => `<span>${k}: <b>${esc(v)}</b></span>`).join('')}</div>`).join('');

/* land registration date, JDA and sharing agreement of this investor in this project */
function land(p){
  const list = p.land || []; if (!list.length) return '';
  const yn = (l, k) => l[k] === 'yes' ? 'Yes' + (l[k + 'Date'] ? `<i>Date: ${esc(dt(l[k + 'Date']))}</i>` : '') : l[k] === 'no' ? 'No' : 'To be updated';
  return '<div class="rm-h"><h3>Land registration and agreements</h3></div>' + list.map(l => `${whose(l) ? `<p class="ld-o">${esc(whose(l))}</p>` : ''}<div class="kf ld">${l.flat ? `<div><small>Flat number</small><b>${esc(l.flat)}</b></div>` : ''}<div><small>Land registration date</small><b>${l.regDate ? esc(dt(l.regDate)) : 'To be updated'}</b></div><div><small>JDA (joint development agreement)</small><b>${yn(l, 'jda')}</b></div><div><small>Sharing agreement</small><b>${yn(l, 'sharing')}</b></div></div>`).join('');
}

/* ---------- the project window ---------- */
const TABS = [['progress', 'Status & timeline'], ['updates', 'Updates'], ['payments', 'Payments'], ['documents', 'Documents'], ['info', 'Project information'], ['contact', 'Contact']];
function open(id, t = 'progress', push = true){
  const p = me.projects.find(x => x.id === id); if (!p) return;
  room = p; tab = TABS.some(x => x[0] === t) ? t : 'progress';
  $('rmName').textContent = p.name; $('rmLoc').textContent = p.location || '';
  $('rmSt').className = 'rm-st ' + p.status; $('rmSt').textContent = STATUS[p.status] || p.status;
  if (push) history.pushState({ room: id }, '', '#project=' + id);
  $('room').hidden = false; document.body.style.overflow = 'hidden'; draw(); $('rmBack').focus({ preventScroll: true });
}
function hide(){ if ($('room').hidden) return; $('room').hidden = true; document.body.style.overflow = ''; room = null; }
function close(){ if (history.state?.room) history.back(); else { hide(); history.replaceState(null, '', location.pathname + location.search); } }
function draw(){
  const p = room; if (!p) return;
  const n = { updates: p.updates.length, documents: docsOf(p).length };
  $('rmTabs').innerHTML = TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}">${l}${n[k] ? ` (${n[k]})` : ''}</button>`).join('');
  $('rmBody').innerHTML = '<div class="wrap">' + VIEW[tab](p) + '</div>'; $('rmBody').scrollTop = 0;
  $('rmTabs').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
const docsOf = p => me.documents.filter(d => d.projectId === p.id);
const none = t => `<div class="empty">${t}</div>`;
const VIEW = {
  progress(p){
    const s = stages(p), g = p.progress || {}, late = s.list.filter(x => x.delay);
    if (!s.list.length) return `<div class="rm-h"><h3>Project status</h3>${at(p.progressUpdatedAt)}</div>` + none('Our team is preparing the stages and timeline of this project. They will appear here.') + land(p) + askBtn(p);
    const left = s.list.length - s.done;
    return `<div class="kf"><div class="ring" style="--p:${s.pct}"><span>${s.pct}%</span><div><small>Completed</small><b>${s.done} of ${s.list.length} stages</b><i>${left} pending</i></div></div>
        <div><small>Current stage</small><b>${esc(nowText(s))}</b>${s.now[0]?.end ? `<i>Tentative finish ${esc(dt(s.now[0].end))}</i>` : ''}</div>
        <div><small>Next milestone</small><b>${esc(g.nextTitle || s.next?.name || (left ? 'To be updated' : 'None'))}</b>${g.nextDate ? `<i>Expected ${esc(dt(g.nextDate))}</i>` : ''}</div>
        <div><small>Expected project completion</small><b>${g.completion ? esc(dt(g.completion)) : 'To be updated'}</b>${late.length ? `<i>${late.length} stage${late.length === 1 ? ' has a delay' : 's have delays'}</i>` : ''}</div></div>
      ${land(p)}
      <div class="rm-h"><h3>Timeline, start to finish</h3>${at(p.progressUpdatedAt)}</div>
      <ol class="tl">${s.list.map((x, i) => {
        const when = x.status === 'done' ? (x.doneOn ? 'Completed on ' + dt(x.doneOn) : '') : x.start && x.end ? `Tentative: ${dt(x.start)} to ${dt(x.end)}` : x.end ? 'Tentative finish: ' + dt(x.end) : x.start ? 'Tentative start: ' + dt(x.start) : 'Dates to be updated';
        const list = (a, t, c) => a?.length ? `<div class="${c}"><small>${t}</small><ul>${a.map(v => `<li>${esc(v)}</li>`).join('')}</ul></div>` : '';
        const acv = list(x.done, 'Completed activities', 'ok') + list(x.pending, 'Pending activities', '');
        return `<li class="${esc(x.status)}"><span class="dot">${x.status === 'done' ? IC.milestone : i + 1}</span><div class="bx"><div class="tp"><div><h4>${esc(x.name)}</h4>${when ? `<p class="when">${esc(when)}</p>` : ''}</div><span class="sg-p ${esc(x.status)}">${STAGE[x.status] || ''}</span></div>${acv ? `<div class="acv">${acv}</div>` : ''}${x.delay ? `<div class="late"><b>Reason for delay:</b> ${esc(x.delay)}</div>` : ''}</div></li>`; }).join('')}</ol>${askBtn(p)}`;
  },
  updates(p){
    return `<div class="rm-h"><h3>Project updates</h3>${at(latest(p.updates.map(u => u.createdAt)))}</div>` + (p.updates.length ? `<div class="ups">${p.updates.map(u => `<article class="up ${esc(u.kind)}"><small>${KINDS[u.kind] || 'Update'} · ${esc(dt(u.date))}</small><h4>${esc(u.title)}</h4>${u.body ? `<p>${esc(u.body)}</p>` : ''}
      ${u.photos.length ? `<div class="up-ph">${u.photos.map((x, i) => `<button type="button" data-big="${esc(u.id)}" data-i="${i}" aria-label="Open site photo ${i + 1}"><img src="${esc(x)}" alt="Site photo ${i + 1}: ${esc(u.title)}" loading="lazy"></button>`).join('')}</div>` : ''}${video(u.video)}</article>`).join('')}</div>` : none('No updates yet. News from the site, with photos and videos, will appear here.'));
  },
  payments(p){
    const m = money(p), rs = v => esc(T.money(v) || '₹0'), bills = docsOf(p).filter(d => ['Payment Receipt', 'GST Invoice'].includes(T.typeOf(d)));
    return `<div class="rm-h"><h3>Investment summary</h3>${at(m.at)}</div>
      <div class="mn"><div class="m-tot"><small>Total investment</small>${m.total ? `<b>${rs(m.total)}</b>` : '<b class="nil">Our team will update this</b>'}</div>
        <div class="m-paid"><small>Amount paid</small><b>${rs(m.paid)}</b><i>Advance + DD / Cheque</i></div>
        <div class="m-pend"><small>Pending amount</small>${m.pending == null ? '<b class="nil">Not available yet</b>' : m.pending ? `<b>${rs(m.pending)}</b>` : '<b class="nil">Nothing pending</b>'}</div>
        ${m.total ? `<div class="paid-bar" role="img" aria-label="${Math.min(100, Math.round(m.paid / m.total * 100))}% paid"><i style="width:${Math.min(100, m.paid / m.total * 100)}%"></i></div>` : ''}
        <div class="m-gst"><div><small>Stamp duty share</small><b>${rs(m.stamp)}</b></div><div><small>GST invoice amount</small><b>${rs(m.invoice)}</b></div><i>GST details are shown separately and are not added to the amount paid.</i></div></div>
      <div class="rm-h"><h3>Payment statement</h3>${m.pays.length ? `<button type="button" class="btn btn-solid btn-sm" data-stmt="${esc(p.id)}">Download statement (PDF)</button>` : ''}</div>
      ${m.pays.length ? table(m.pays) : none('No payments are recorded for this project yet.')}
      <div class="rm-h"><h3>Receipts and invoices</h3></div>${bills.length ? `<div class="docs">${bills.map(T.docRow).join('')}</div>` : none('No receipts or invoices have been uploaded for this project yet.')}`;
  },
  documents(p){
    const list = docsOf(p), types = T.docTypes.filter(t => list.some(d => T.typeOf(d) === t)).concat([...new Set(list.map(T.typeOf))].filter(t => !T.docTypes.includes(t)));
    return `<div class="rm-h"><h3>Project documents</h3>${at(latest(list.map(d => d.uploadedAt)))}</div>` + (list.length ? `<div class="docs">${types.map(t => { const g = list.filter(d => T.typeOf(d) === t); return `<div class="doc-g"><span>${esc(t === 'Other' ? 'Other documents' : t)}</span><span>${g.length}</span></div>` + g.map(T.docRow).join(''); }).join('')}</div>` : none('No documents have been shared for this project yet.'));
  },
  info(p){
    const i = p.info || {}, rows = [['Land extent', i.landExtent], ['Survey numbers', i.surveyNumbers], ['Acquisition status', i.acquisition], ['Approvals', i.approvals], ['Legal documentation', i.legal], ['Expected future activities', i.future]].filter(r => r[1]);
    const marks = [p.geoAreas?.length || p.areas?.length ? 'project boundary' : '', p.plots?.length ? 'your survey number' : '', p.entrances?.length ? 'site entrance' : '', p.roads?.length ? 'approach road' : ''].filter(Boolean);
    return `<div class="rm-h"><h3>Project information</h3>${at(p.infoUpdatedAt)}</div>${p.description ? `<div class="card-w" style="margin-bottom:14px;line-height:1.65;white-space:pre-line">${esc(p.description)}</div>` : ''}
      ${rows.length ? `<div class="inf">${rows.map(([k, v]) => `<div><small>${k}</small><p>${esc(v)}</p></div>`).join('')}</div>` : none('Our team is preparing the details of this project: land extent, survey numbers, approvals and documents.')}
      <div class="rm-h"><h3>Project map</h3></div>${p.mapUrl ? `<div class="card-w"><p style="margin-bottom:14px">${marks.length ? 'Marked on the map: ' + esc(marks.join(', ')) + '.' : 'The map of this project.'}</p><button type="button" class="btn btn-solid btn-sm" data-rmap="${esc(p.id)}">Open project map</button><div class="gm-row">${T.gmLinks(p, 'view on')}</div></div>` : none('The verified map of this project will be added here.')}`;
  },
  contact(p){
    const c = p.info?.coordinator || {}, own = !!(c.name && (c.phone || c.email)), tel = own ? c.phone : PHONE_T, dial = String(tel || '').replace(/[^\d+]/g, '');
    let wa = dial.replace(/\D/g, ''); if (wa.length === 10) wa = '91' + wa;
    return `<div class="rm-h"><h3>Project contact</h3></div><div class="cord"><i>${esc((own ? c.name : 'S').trim()[0].toUpperCase())}</i><div><b>${esc(own ? c.name : 'Sripadha Infrawish team')}</b><span>${esc([own ? c.role || 'Project coordinator' : 'Investor support', tel, own ? c.email : ''].filter(Boolean).join(' · '))}</span></div>
      <div class="acts">${dial ? `<a class="btn btn-solid btn-sm" href="tel:${esc(dial)}">Call</a><a class="btn btn-line btn-sm" target="_blank" rel="noopener" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent('Hello, I have a question about ' + p.name + '.')}">WhatsApp</a>` : ''}${own && c.email ? `<a class="btn btn-line btn-sm" href="mailto:${esc(c.email)}">Email</a>` : ''}</div></div>${askBtn(p)}`;
  }
};
const askBtn = p => me.tickets ? `<div class="rm-h"><div><h3>Have a question?</h3><p class="at">Ask here and follow the answer in your portal.</p></div><button type="button" class="btn btn-line btn-sm" data-askproj="${esc(p.id)}">Raise a query</button></div>` : '';
function video(u){
  if (!/^https:\/\//i.test(u || '')) return '';
  const id = (u.match(/(?:youtu\.be\/|[?&]v=|youtube\.com\/(?:shorts|embed|live)\/)([\w-]{11})/) || [])[1];
  return `<a class="up-v" href="${esc(u)}" target="_blank" rel="noopener"><span${id ? ` style="background-image:url(https://i.ytimg.com/vi/${id}/mqdefault.jpg)"` : ''}></span>Watch the site video</a>`;
}
const payNote = p => [p.owner, 'Survey no. ' + p.surveyNumber, p.mode ? p.mode + (p.reference ? ' no. ' + p.reference : '') : '', p.invoiceNumber ? 'GST invoice no. ' + p.invoiceNumber : '', p.remarks].filter(Boolean).join(' · ');
function table(pays){
  const rows = [...pays].sort((a, b) => String(a.paidOn).localeCompare(String(b.paidOn))), rs = v => v == null ? '' : esc(T.money(v)), k = p => T.kindOf(p);
  const main = rows.filter(p => k(p) !== 'gst'), gst = rows.filter(p => k(p) === 'gst'), no = v => v == null ? ' no' : '';
  return `<div class="st-wrap"><table class="st-t"><thead><tr><th>Date</th><th>Type</th><th>Details</th><th class="r">Amount paid</th><th class="r">Stamp duty share</th><th class="r">GST invoice</th></tr></thead><tbody>${rows.map(p => { const g = k(p) === 'gst', a = g ? null : p.amount, s = g ? p.stampDuty : null, v = g ? p.invoiceAmount : null;
    return `<tr><td data-l="Date">${esc(dt(p.paidOn))}</td><td data-l="Type"><span class="pk-tag k-${k(p)}" style="margin:0">${T.KIND[k(p)]}</span></td><td data-l="Details">${esc(payNote(p))}</td><td class="r${no(a)}" data-l="Amount paid">${rs(a)}</td><td class="r${no(s)}" data-l="Stamp duty share">${rs(s)}</td><td class="r${no(v)}" data-l="GST invoice">${rs(v)}</td></tr>`; }).join('')}</tbody>
    <tfoot><tr><td colspan="3" data-l="Total">${T.plural(rows.length, 'payment')}</td><td class="r" data-l="Amount paid">${rs(sum(main, 'amount'))}</td><td class="r" data-l="Stamp duty share">${rs(sum(gst, 'stampDuty'))}</td><td class="r" data-l="GST invoice">${rs(sum(gst, 'invoiceAmount'))}</td></tr></tfoot></table></div>`;
}

/* ---------- payment statement as a PDF, for one project or for everything ---------- */
async function statement(projectId, btn){
  const p = me.projects.find(x => x.id === projectId) || null, label = btn.innerHTML;
  btn.disabled = true; btn.textContent = 'Preparing…';
  try {
    const { PDFDocument, StandardFonts, rgb } = await T.loadPdfLib();
    const pays = [...(me.payments || [])].filter(x => !p || x.projectId === p.id).sort((a, b) => String(a.paidOn).localeCompare(String(b.paidOn)));
    const pdf = await PDFDocument.create(), reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const ok = (f, t) => [...String(t ?? '').replace(/₹/g, 'Rs. ').replace(/[–—]/g, '-').replace(/[’‘]/g, "'")].map(ch => { try { f.encodeText(ch); return ch; } catch { return ''; } }).join('');
    const ink = rgb(.11, .09, .07), soft = rgb(.38, .34, .28), gold = rgb(.49, .35, .19), pale = rgb(.965, .925, .865), W = 595, H = 842, L = 40, R = W - 40;
    let page, y;
    const put = (t, x, yy, size = 9, f = reg, color = ink) => page.drawText(ok(f, t), { x, y: yy, size, font: f, color });
    const right = (t, x, yy, size = 9, f = reg, color = ink) => { const s = ok(f, t); page.drawText(s, { x: x - f.widthOfTextAtSize(s, size), y: yy, size, font: f, color }); };
    const wrap = (t, w, size, f = reg) => { const out = []; let line = ''; ok(f, t).split(/\s+/).forEach(word => { while (f.widthOfTextAtSize(word, size) > w) { let n = word.length; while (n > 1 && f.widthOfTextAtSize(word.slice(0, n), size) > w) n--; if (line) { out.push(line); line = ''; } out.push(word.slice(0, n)); word = word.slice(n); } const next = line ? line + ' ' + word : word; if (f.widthOfTextAtSize(next, size) > w) { out.push(line); line = word; } else line = next; }); if (line) out.push(line); return out; };
    const amt = v => v == null ? '' : 'Rs. ' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    const COL = { date: L + 6, type: L + 72, det: L + 138, amt: R - 154, st: R - 78, inv: R - 6 };
    const head = () => { page.drawRectangle({ x: L, y: y - 6, width: R - L, height: 20, color: pale }); put('Date', COL.date, y, 8.5, bold, gold); put('Type', COL.type, y, 8.5, bold, gold); put('Details', COL.det, y, 8.5, bold, gold); right('Amount paid', COL.amt, y, 8.5, bold, gold); right('Stamp duty', COL.st, y, 8.5, bold, gold); right('GST invoice', COL.inv, y, 8.5, bold, gold); y -= 24; };
    const add = () => { page = pdf.addPage([W, H]); y = H - 50; };
    add();
    page.drawRectangle({ x: 0, y: H - 92, width: W, height: 92, color: rgb(.12, .1, .08) });
    put('Sripadha Infrawish', L, H - 46, 20, bold, rgb(.96, .94, .89)); put('Payment statement', L, H - 68, 12, reg, rgb(.82, .68, .45)); right('Date: ' + T.fmtDate(new Date().toISOString()), R, H - 46, 10, reg, rgb(.96, .94, .89));
    y = H - 122;
    const line = (k, v) => { if (!v) return; put(k, L, y, 9.5, reg, soft); wrap(v, R - L - 120, 10.5, bold).forEach(t => { put(t, L + 120, y, 10.5, bold); y -= 15; }); y -= 2; };
    const names = [...new Set(pays.map(x => x.owner).filter(Boolean))];
    line('Investor', names.length ? names.join(', ') : me.name); line('Project', p ? p.name + (p.location ? ', ' + p.location : '') : 'All projects'); line('Survey number(s)', [...new Set(pays.map(x => x.surveyNumber))].join('; '));
    const main = pays.filter(x => T.kindOf(x) !== 'gst'), gst = pays.filter(x => T.kindOf(x) === 'gst'), paid = sum(main, 'amount'), total = p && p.investment;
    y -= 6;
    const box = [...(total ? [['Total investment', amt(total)]] : []), ['Amount paid', amt(paid)], ...(total ? [['Pending amount', amt(Math.max(0, total - paid))]] : [])], bw = (R - L - 10 * (box.length - 1)) / box.length;
    box.forEach(([k, v], i) => { const x = L + i * (bw + 10); page.drawRectangle({ x, y: y - 34, width: bw, height: 44, color: pale }); put(k, x + 10, y - 6, 9, reg, soft); put(v, x + 10, y - 24, 13, bold); });
    y -= 60; head();
    pays.forEach(x => {
      const g = T.kindOf(x) === 'gst', det = wrap([p ? '' : x.project, payNote(x)].filter(Boolean).join(' · ').replace(/·/g, '-'), COL.amt - 74 - COL.det, 8.5);
      const h = Math.max(1, det.length) * 11 + 8;
      if (y - h < 70) { add(); head(); }
      put(dt(x.paidOn), COL.date, y, 8.5); put(T.KIND[T.kindOf(x)], COL.type, y, 8.5); det.forEach((t, i) => put(t, COL.det, y - i * 11, 8.5));
      if (g) { right(amt(x.stampDuty), COL.st, y, 8.5); right(amt(x.invoiceAmount), COL.inv, y, 8.5); } else right(amt(x.amount), COL.amt, y, 8.5);
      y -= h; page.drawLine({ start: { x: L, y: y + 8 }, end: { x: R, y: y + 8 }, thickness: .5, color: rgb(.88, .84, .76) }); y -= 4;
    });
    if (y < 120) add();
    page.drawRectangle({ x: L, y: y - 8, width: R - L, height: 22, color: pale }); put('Total', COL.date, y, 9, bold); right(amt(paid), COL.amt, y, 9, bold); right(amt(sum(gst, 'stampDuty')), COL.st, y, 9, bold); right(amt(sum(gst, 'invoiceAmount')), COL.inv, y, 9, bold);
    y -= 32; ['Amount paid is Advance + DD / Cheque. Stamp duty share and GST invoice amounts are shown separately and are not added to it.', 'As recorded by our office. If something is missing or not right, please call ' + PHONE_T + '.'].forEach(t => { put(t, L, y, 8.5, reg, soft); y -= 13; });
    const all = pdf.getPages(); all.forEach((pg, i) => { page = pg; right(`Page ${i + 1} of ${all.length}`, R, 28, 8, reg, soft); });
    T.save(new Blob([await pdf.save()], { type: 'application/pdf' }), `Sripadha Infrawish - Payment statement${p ? ' - ' + p.name.replace(/[\\/:*?"<>|]+/g, ' ') : ''}.pdf`);
  } catch (e) { alert(e.message || 'Could not prepare the statement. Please try again.'); }
  finally { btn.disabled = false; btn.innerHTML = label; }
}

/* ---------- latest updates on the main page ---------- */
function latestUpdates(){
  const list = me.projects.flatMap(p => p.updates.map(u => ({ ...u, p }))).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3);
  $('luSec').hidden = !list.length;
  $('lu').innerHTML = list.map(u => `<button type="button" class="lu-c ${esc(u.kind)}" data-room="${esc(u.p.id)}" data-t="updates">${u.photos[0] ? `<img src="${esc(u.photos[0])}" alt="" loading="lazy">` : ''}<span><small>${KINDS[u.kind] || 'Update'} · ${esc(dt(u.date))}</small><b>${esc(u.title)}</b><small>${esc(u.p.name)}</small>${!u.photos[0] && u.body ? `<span class="lu-b">${esc(u.body)}</span>` : ''}</span></button>`).join('');
}

/* ---------- general news: cards, and one item opened in full ---------- */
let allNews = false;
const siteOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const webLink = n => /^https?:\/\//i.test(n.link);
function newsCards(){
  const list = me.news || []; $('newsSec').hidden = $('qNews').hidden = false; $('newsN').hidden = !list.length;
  if (!list.length) { $('nwsMore').hidden = true; $('nws').innerHTML = '<div class="empty">No news yet. News from our team will show here.</div>'; return; }
  $('newsN').textContent = list.length + (list.length === 1 ? ' item' : ' items');
  $('nws').innerHTML = (allNews ? list : list.slice(0, 3)).map(n => `<article class="nwc${n.photos[0] ? '' : ' txt'}">${n.photos[0] ? `<button type="button" class="nwc-p" data-nbig="${esc(n.id)}" data-i="0" aria-label="See the picture large: ${esc(n.title)}"><img src="${esc(n.photos[0])}" alt="" loading="lazy"></button>` : ''}<div class="nwc-in">${newsTags(n)}<b>${esc(n.title)}</b>${n.body ? `<span class="nwc-b">${esc(n.body)}</span>` : ''}<small>${esc([dt(n.date), n.source || siteOf(n.link)].filter(Boolean).join(' · '))}</small>${n.body || webLink(n) ? `<div class="nwc-a">${webLink(n) ? `<a class="btn btn-solid" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">Open ${esc(siteOf(n.link))}</a>` : ''}${n.body ? `<button type="button" class="btn btn-line" data-news="${esc(n.id)}">Read more</button>` : ''}</div>` : ''}</div></article>`).join('');
  $('nwsMore').hidden = list.length <= 3; $('nwsMore').textContent = allNews ? 'Show less' : `Show all ${list.length} news items`;
}
const newsTags = n => `<span class="nwc-ts"><span class="nwc-t">${esc(n.topic)}</span>${n.to ? `<span class="nwc-t to">${esc(n.to)}</span>` : ''}</span>`;
let nvFrom = null;
function openNews(id){
  const n = (me.news || []).find(x => x.id === id); if (!n) return;
  nvFrom = document.activeElement;
  const link = webLink(n) ? `<a class="btn btn-solid btn-sm" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">Read on ${esc(siteOf(n.link))}</a>` : '';
  $('nvBody').innerHTML = `${n.photos[0] ? `<button type="button" class="nv-main" data-nbig="${esc(n.id)}" data-i="0" aria-label="Open the picture"><img src="${esc(n.photos[0])}" alt="${esc(n.title)}"></button><p class="nv-z">Click the picture to see it larger.</p>` : ''}<div class="nv-in">${newsTags(n)}<h2 id="nvT">${esc(n.title)}</h2><p class="nv-d">${esc([dt(n.date), n.source ? 'Source: ' + n.source : ''].filter(Boolean).join(' · '))}</p>
    ${n.body ? `<p class="nv-b">${esc(n.body)}</p>` : ''}${n.photos.length > 1 ? `<div class="up-ph">${n.photos.slice(1).map((x, i) => `<button type="button" data-nbig="${esc(n.id)}" data-i="${i + 1}" aria-label="Open picture ${i + 2}"><img src="${esc(x)}" alt="Picture ${i + 2}: ${esc(n.title)}" loading="lazy"></button>`).join('')}</div>` : ''}
    ${link ? `<div class="nv-go">${link}</div>` : ''}<p class="nv-n">${!n.to ? 'General news for your information, not about a Sripadha Infrawish project.' : n.to === 'For you' ? 'Our team shared this with you.' : 'Shared with the investors of ' + esc(n.to) + '.'}</p></div>`;
  $('nv').hidden = false; $('nv').scrollTop = 0; document.body.style.overflow = 'hidden'; $('nvClose').focus({ preventScroll: true });
}
function closeNews(){ $('nv').hidden = true; document.body.style.overflow = room ? 'hidden' : ''; nvFrom?.focus?.({ preventScroll: true }); }

/* ---------- notifications ---------- */
const isNew = n => Date.parse(n.at) > (me.noticesSeenAt ? Date.parse(me.noticesSeenAt) : Date.now() - 30 * 864e5);
function bell(){
  const n = (me.notices || []).filter(isNew).length;
  $('bell').hidden = !me.notices; $('bellN').hidden = !n; $('bellN').textContent = n > 9 ? '9+' : n;
  $('bell').setAttribute('aria-label', n ? `Notifications, ${n} new` : 'Notifications');
}
function notices(){
  const list = me.notices || [];
  $('ntList').innerHTML = list.length ? list.map((n, i) => `<button type="button" data-n="${i}" class="${isNew(n) ? 'new' : ''}"><span class="nt-ic ${esc(n.type)}">${IC[n.type] || IC.update}</span><span><b>${esc(n.title)}</b><small>${esc(n.text || '')}</small><small>${esc(dt(n.at))}</small></span></button>`).join('') : '<p class="nt-none">No notifications yet. Project updates, new documents and payments will show here.</p>';
}
async function toggleBell(){
  const panel = $('ntPanel'); if (!panel.hidden) { panel.hidden = true; return; }
  notices(); panel.hidden = false;
  if (!(me.notices || []).some(isNew)) return;
  const r = await T.api('/api/user/support', { seen: true });
  me.noticesSeenAt = r.ok ? r.data.seenAt : new Date().toISOString(); bell();                         // the list keeps its "New" marks until it is opened again
}
function goNotice(n){
  $('ntPanel').hidden = true;
  if (n.newsId) return openNews(n.newsId);
  if (n.type === 'query') { hide(); const el = document.querySelector(`[data-ticket="${n.ticketId}"]`); if (el) el.open = true; return (el || $('supSec')).scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  if (n.documentId) { const d = me.documents.find(x => x.id === n.documentId); if (d?.projectId && me.projects.some(p => p.id === d.projectId)) return open(d.projectId, 'documents'); return $('docsTop').scrollIntoView({ behavior: 'smooth' }); }
  if (n.projectId) return open(n.projectId, n.type === 'payment' ? 'payments' : 'updates');
  $('paySec').scrollIntoView({ behavior: 'smooth' });
}

/* ---------- investor support ---------- */
function support(openId){
  $('supSec').hidden = !me.tickets; if (!me.tickets) return;
  const list = me.tickets, pj = id => me.projects.find(p => p.id === id)?.name;
  $('supN').hidden = !list.length; $('supN').textContent = list.filter(t => t.status !== 'resolved').length + ' open';
  $('tks').innerHTML = list.length ? list.map(t => `<details class="tkt" data-ticket="${esc(t.id)}"${t.id === openId ? ' open' : ''}><summary><div><b>${esc(t.subject)}</b><small>${esc([t.topic, pj(t.projectId), 'last updated ' + dt(t.updatedAt)].filter(Boolean).join(' · '))}</small></div><span class="tk-s ${esc(t.status)}">${TK[t.status] || ''}</span></summary>
    <div class="tk-b">${t.messages.map(m => `<div class="m ${m.by === 'team' ? 'team' : ''}"><small>${m.by === 'team' ? 'Our team' : 'You'} · ${esc(dt(m.at))}</small><p>${esc(m.text)}</p></div>`).join('')}
    <textarea maxlength="2000" rows="2" placeholder="${t.status === 'resolved' ? 'Write here to open this query again' : 'Write a reply'}" aria-label="Write in this query"></textarea><span class="err" role="alert"></span><button type="button" class="btn btn-line btn-sm" data-reply="${esc(t.id)}">Send</button></div></details>`).join('')
    : '<div class="empty">You have not raised any query yet. When you do, its status and our reply show here.</div>';
}
async function raise(e){
  e.preventDefault();
  const f = $('supForm'), body = { topic: $('su-topic').value, projectId: $('su-proj').value || null, subject: $('su-sub').value.trim(), message: $('su-msg').value.trim() }, err = t => { $('supErr').textContent = t; };
  err('');
  const bad = SIWCheck.words(body.subject, 'subject') || SIWCheck.words(body.message, 'message'); if (bad) return err(bad);
  const b = f.querySelector('[type=submit]'); b.disabled = true; b.textContent = 'Sending…';
  const r = await T.api('/api/user/support', body);
  b.disabled = false; b.textContent = 'Send query';
  if (r.status === 401) return location.replace('/login');
  if (!r.ok) return err(r.data.error || 'Could not send your query. Please try again.');
  me.tickets.unshift(r.data.item); f.reset(); support(r.data.item.id);
  $('supOk').textContent = 'Your query has been sent to our team. You can follow it here.'; $('supOk').hidden = false; setTimeout(() => { $('supOk').hidden = true; }, 6000);
}
async function reply(b){
  const box = b.closest('.tk-b'), ta = box.querySelector('textarea'), text = ta.value.trim(), err = box.querySelector('.err');
  err.textContent = SIWCheck.words(text, 'message'); if (err.textContent) return;
  b.disabled = true;
  const r = await T.api('/api/user/support', { id: b.dataset.reply, message: text });
  b.disabled = false;
  if (r.status === 401) return location.replace('/login');
  if (!r.ok) { err.textContent = r.data.error || 'Could not send. Please try again.'; return; }
  me.tickets = [r.data.item, ...me.tickets.filter(t => t.id !== r.data.item.id)]; support(r.data.item.id);
}

/* ---------- site photos, large ---------- */
let big = { list: [], i: 0 };
function showBig(i){ $('big').classList.remove('zoom'); big.i = (i + big.list.length) % big.list.length; $('bigImg').src = big.list[big.i]; $('bigPrev').hidden = $('bigNext').hidden = big.list.length < 2; $('big').hidden = false; }

/* The page is often left open: coming back to it brings in what the office posted meanwhile, without reloading.
   Only what really changed is drawn again (the photo links are new each time, so they are not compared). */
let lastLook = Date.now(), looking = false;
const sameNews = list => JSON.stringify((list || []).map(({ photos, ...x }) => [x, (photos || []).length]));
async function lookAgain(){
  if (document.hidden || looking || Date.now() - lastLook < 20000) return;
  looking = true;
  try {
    const r = await T.api('/api/user/me'); if (!r.ok || !r.data.projects) return;
    const d = r.data; lastLook = Date.now();
    if (sameNews(d.news) !== sameNews(me.news)) { me.news = d.news; newsCards(); }
    if (JSON.stringify(d.notices) !== JSON.stringify(me.notices)) { me.notices = d.notices; bell(); if (!$('ntPanel').hidden) notices(); }
  } catch { /* no internet just now: next time */ } finally { looking = false; }
}
function use(tools){ T = tools; me = tools.me; me.projects.forEach(p => { p.updates ||= []; }); }   // first, before the page draws the project cards
function start(){
  latestUpdates(); newsCards(); bell(); support();
  document.addEventListener('visibilitychange', lookAgain); window.addEventListener('focus', lookAgain); setInterval(lookAgain, 120000);
  $('nwsMore').onclick = () => { allNews = !allNews; newsCards(); if (!allNews) $('newsSec').scrollIntoView(); };
  $('nvClose').onclick = closeNews; $('nv').onclick = e => { if (e.target === $('nv')) closeNews(); };
  $('su-proj').innerHTML = '<option value="">General</option>' + me.projects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  $('bell').onclick = toggleBell; $('ntClose').onclick = () => { $('ntPanel').hidden = true; };
  $('ntList').onclick = e => { const b = e.target.closest('[data-n]'); if (b) goNotice(me.notices[+b.dataset.n]); };
  $('rmBack').onclick = close; $('supForm').onsubmit = raise;
  $('rmTabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; draw(); } };
  $('bigClose').onclick = () => { $('big').hidden = true; }; $('bigPrev').onclick = () => showBig(big.i - 1); $('bigNext').onclick = () => showBig(big.i + 1);
  $('bigImg').onclick = e => {                       // zoom in where it was clicked, or back to the whole picture
    const b = $('big'), r = $('bigImg').getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (b.classList.toggle('zoom')) b.scrollTo({ left: x * b.scrollWidth - b.clientWidth / 2, top: y * b.scrollHeight - b.clientHeight / 2, behavior: 'instant' });
  };
  $('big').onclick = e => { if (e.target === $('big')) $('big').hidden = true; };
  document.addEventListener('click', e => {
    const at = s => e.target.closest(s); let b;
    if ((b = at('[data-room]'))) return open(b.dataset.room, b.dataset.t);
    if ((b = at('[data-news]'))) return openNews(b.dataset.news);
    if ((b = at('[data-nbig]'))) { big.list = me.news.find(n => n.id === b.dataset.nbig).photos; return showBig(+b.dataset.i); }
    if ((b = at('[data-stmt]'))) return statement(b.dataset.stmt, b);
    if ((b = at('[data-rmap]'))) return T.openMap(b.dataset.rmap);
    if ((b = at('[data-reply]'))) return reply(b);
    if ((b = at('[data-big]'))) { big.list = room.updates.find(u => u.id === b.dataset.big).photos; return showBig(+b.dataset.i); }
    if ((b = at('[data-askproj]'))) { const id = b.dataset.askproj; close(); setTimeout(() => { $('su-proj').value = id; $('supSec').scrollIntoView({ behavior: 'smooth' }); $('su-sub').focus({ preventScroll: true }); }, 120); return; }
    if (!$('ntPanel').hidden && !at('#ntPanel') && !at('#bell')) $('ntPanel').hidden = true;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft' && !$('big').hidden) showBig(big.i - 1);
    if (e.key === 'ArrowRight' && !$('big').hidden) showBig(big.i + 1);
    if (e.key !== 'Escape') return;
    if (!$('big').hidden) $('big').hidden = true;
    else if (!$('nv').hidden) closeNews();
    else if (!$('ntPanel').hidden) $('ntPanel').hidden = true;
    else if (!$('room').hidden && $('viewer').hidden && $('mapViewer').hidden) close();
  }, true);   // before the document and map windows close themselves, so one Esc closes one window
  window.addEventListener('popstate', e => { if (e.state?.room) open(e.state.room, tab, false); else hide(); });
  const want = (location.hash.match(/^#project=([\w-]+)/) || [])[1];
  if (want) { history.replaceState(null, '', location.pathname); open(want); }
}
window.SIWProject = { use, start, card, open, redraw: () => { if (room) { const y = $('rmBody').scrollTop; draw(); $('rmBody').scrollTop = y; } }, isOpen: () => !$('room').hidden };
})();
