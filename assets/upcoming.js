/* Upcoming projects added in the admin page. Used by the home page, the investor portal, /upcoming and the admin preview.
   SIWUp.ready → { items, hidden }; it never fails: without an answer the pages keep the projects that are designed into them. */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = () => fetch('/api/upcoming').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(d => ({ items: Array.isArray(d.items) ? d.items : [], hidden: Array.isArray(d.hidden) ? d.hidden : [] }));
  let wait = null;
  /* the picture is always shown whole, over a soft copy of itself, so nothing written on it is ever cut off */
  const pic = (p, lazy) => {
    const img = `src="${esc(p.photo)}" decoding="async"${lazy ? ' loading="lazy"' : ''}`;
    return `<img ${img} alt="" aria-hidden="true" class="up-blur"><img ${img} alt="${esc(p.name)}${p.impression ? '. Artistic impression.' : ''}" class="up-whole">`;
  };
  /* the card in the investor portal; the admin preview draws the same one */
  const card = (p, link) => `<article class="upc-card upc-new"><div class="upc-pic">${p.photo ? pic(p, !!link) : ''}</div>
    <div class="upc-in"><h3>${esc(p.name)}</h3><dl class="upc-facts"><div><dt>Project type</dt><dd>${esc(p.kind)}</dd></div><div><dt>Location</dt><dd>${esc(p.location)}</dd></div></dl>
    <div class="upc-ctas">${link ? `<a class="btn btn-solid btn-sm" href="${esc(link)}" target="_blank" rel="noopener">I'm interested</a>` : '<span class="btn btn-solid btn-sm">I\'m interested</span>'}</div></div></article>`;
  const css = document.createElement('style');
  css.textContent = 'img.up-whole{position:absolute!important;inset:0;width:100%;height:100%;object-fit:contain!important}img.up-blur{position:absolute!important;inset:0;width:100%;height:100%;object-fit:cover!important;filter:blur(22px) brightness(.94);transform:scale(1.12)}'
    + '.upc-card{background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden;display:flex;flex-direction:column}.upc-pic{position:relative;aspect-ratio:3/2;background:#efe6d4;overflow:hidden}.upc-pic img{width:100%;height:100%;object-fit:cover;object-position:50% 0;display:block}.upc-pic.ajna img{object-position:50% 80%}.upc-card.upc-new .upc-pic{aspect-ratio:5/4;height:auto}.upc-pic span{position:absolute;left:12px;top:12px;font-size:.7rem;letter-spacing:.22em;text-transform:uppercase;font-weight:600;color:#fff;background:rgba(27,23,18,.62);padding:6px 10px;border-radius:999px}.upc-in{padding:18px 20px 20px;display:flex;flex-direction:column;flex:1}.upc-in h3{font-size:1.3rem;line-height:1.2;margin-bottom:6px}.upc-loc{font-size:.7rem;letter-spacing:.14em;text-transform:uppercase;color:#8a5a2e;font-weight:600;margin-bottom:10px}.upc-in p{font-size:.86rem;color:var(--muted);line-height:1.6;margin-bottom:16px}.upc-facts{display:grid;gap:8px;margin:6px 0 18px}.upc-facts div{display:flex;gap:12px;font-size:.92rem;line-height:1.45}.upc-facts dt{flex:0 0 96px;color:var(--muted)}.upc-facts dd{margin:0;font-weight:500;color:var(--ink);overflow-wrap:anywhere}.upc-ctas{margin-top:auto;display:flex;gap:10px;flex-wrap:wrap}';
  document.head.append(css);
  window.SIWUp = { esc, pic, card, get ready() { return wait || (wait = load()); } };
})();
