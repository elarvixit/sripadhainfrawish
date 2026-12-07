/* Mobile app shell, loaded by every page of the site.
   Does nothing in a normal browser. Inside the Android app (its browser name carries "SripadhaApp"),
   or after /app was opened in this tab, it adds the app's bottom bar so the whole website
   (home, projects, enquiry forms, investor portal and admin) works as one app. */
(() => {
  let inApp = /SripadhaApp/i.test(navigator.userAgent);
  try { inApp = inApp || sessionStorage.getItem('sripadhaApp') === '1'; } catch {}
  if (!inApp) return;

  const css = document.createElement('style');
  css.textContent = `
    html.in-app{--app-bar:calc(62px + env(safe-area-inset-bottom,0px))}
    html.in-app body{padding-bottom:var(--app-bar)!important}
    /* the site's own bottom button, "Back to site" links and page footers make way for the bar */
    html.in-app .sticky-cta,html.in-app .back-link,html.in-app .back-btn,html.in-app .al-back,html.in-app footer.p-footer,html.in-app .side .foot{display:none!important}
    html.in-app .float-contact{bottom:calc(var(--app-bar) + 14px)!important}
    html.in-app .footer-bottom{padding-bottom:24px!important}
    html.in-app #bar.bar{bottom:var(--app-bar)!important}
    html.in-app body:has(#bar.bar){padding-bottom:calc(var(--app-bar) + 76px)!important}
    html.in-app nav.app-tabbar{position:fixed!important;left:0!important;right:0!important;top:auto!important;bottom:0!important;z-index:35!important;margin:0!important;transform:none!important;opacity:1!important;height:var(--app-bar);padding-bottom:env(safe-area-inset-bottom,0px);
      background:rgba(249,246,238,.97);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-top:1px solid rgba(27,23,18,.12);
      display:grid!important;grid-template-columns:repeat(5,1fr);font-family:Jost,'Segoe UI',Helvetica,Arial,sans-serif}
    html.in-app nav.app-tabbar a{padding:0;margin:0;border:0;background:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:10.5px;letter-spacing:.03em;line-height:1;color:#6e6555;text-decoration:none;text-transform:none;font-weight:400}
    html.in-app nav.app-tabbar svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
    html.in-app nav.app-tabbar a.on{color:#8a6a3f;font-weight:500}
    @media print{html.in-app nav.app-tabbar{display:none!important}}`;
  document.head.appendChild(css);
  document.documentElement.classList.add('in-app');

  const TABS = [
    ['home', '/', 'Home', '<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>'],
    ['projects', '/#opportunities', 'Projects', '<path d="M3 21h18"/><path d="M5 21V8l7-4 7 4v13"/><path d="M9 21v-5h6v5"/>'],
    ['enquiry', '/#invest', 'Enquiry', '<path d="M4 5h16v11H9l-5 4z"/>'],
    ['investor', '/portal', 'Investor', '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'],
    ['admin', '/admin', 'Admin', '<path d="M12 3l7.500 3v5.500c0 4.600-3.200 8.300-7.500 9.500-4.300-1.200-7.500-4.900-7.500-9.500V6z"/><path d="M9 12l2 2 4-4"/>'],
  ];
  const current = () => {
    const p = location.pathname.replace(/\.html$/, '').replace(/\/+$/, '') || '/';
    if (p === '/admin') return 'admin';
    if (p === '/portal' || p === '/login') return 'investor';
    if (p === '/' || p === '/index') return location.hash === '#opportunities' ? 'projects' : /^#(invest|landowners)$/.test(location.hash) ? 'enquiry' : 'home';
    return '';
  };

  const start = () => {
    const nav = document.createElement('nav');
    nav.className = 'app-tabbar'; nav.setAttribute('aria-label', 'App sections');
    nav.innerHTML = TABS.map(([id, href, label, icon]) => `<a href="${href}" data-app-tab="${id}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${label}</a>`).join('');
    document.body.appendChild(nav);
    const mark = id => nav.querySelectorAll('a').forEach(a => a.classList.toggle('on', a.dataset.appTab === id));
    mark(current());
    window.addEventListener('hashchange', () => mark(current()));
    nav.addEventListener('click', e => {
      const a = e.target.closest('a'); if (!a) return;
      mark(a.dataset.appTab);
      // on the home page the tabs jump straight to their section (the page's slow smooth scroll is for reading, not for tabs)
      if (!['/', '/index', '/index.html'].includes(location.pathname)) return;
      const hash = a.getAttribute('href').slice(1);
      if (hash && hash[0] !== '#') return;                 // Investor and Admin are their own pages
      const el = hash && document.querySelector(hash);
      if (hash && !el) return;
      e.preventDefault();
      history.replaceState(null, '', hash || '/');
      const head = document.querySelector('header');
      const top = el ? el.getBoundingClientRect().top + window.scrollY - (head ? head.offsetHeight : 0) + 1 : 0;
      window.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
