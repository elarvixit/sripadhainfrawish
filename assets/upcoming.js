/* Upcoming projects added in the admin page. Used by the home page, the investor portal, /upcoming and the admin preview.
   SIWUp.ready → { items, hidden }; it never fails: without an answer the pages keep the projects that are designed into them. */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = () => fetch('/api/upcoming').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(d => ({ items: Array.isArray(d.items) ? d.items : [], hidden: Array.isArray(d.hidden) ? d.hidden : [] }));
  let wait = null;
  /* a picture that already has its writing on it is shown whole, over a soft copy of itself; a photo fills the space */
  const pic = (p, lazy) => {
    const img = `src="${esc(p.photo)}" decoding="async"${lazy ? ' loading="lazy"' : ''}`;
    return (p.poster ? `<img ${img} alt="" aria-hidden="true" class="up-blur">` : '') + `<img ${img} alt="${esc(p.name)}${p.impression ? '. Artistic impression.' : ''}" class="${p.poster ? 'up-whole' : 'up-fill'}">`;
  };
  const css = document.createElement('style');
  css.textContent = 'img.up-fill{object-fit:cover!important;object-position:50% 50%!important}img.up-whole{position:absolute!important;inset:0;width:100%;height:100%;object-fit:contain!important}img.up-blur{position:absolute!important;inset:0;width:100%;height:100%;object-fit:cover!important;filter:blur(22px) brightness(.94);transform:scale(1.12)}';
  document.head.append(css);
  window.SIWUp = { esc, pic, get ready() { return wait || (wait = load()); } };
})();
