/* Mobile app shell for the investor login and portal pages.
   Does nothing in a normal browser. Inside the Android app (its browser name carries "SripadhaApp"),
   or after the /app page was opened in this tab, it adds the app's bottom bar, hides the
   "Back to site" links and the footer, and sends the home links to /app. */
(() => {
  let inApp = /SripadhaApp/i.test(navigator.userAgent);
  try { inApp = inApp || sessionStorage.getItem('sripadhaApp') === '1'; } catch {}
  if (!inApp) return;

  const css = document.createElement('style');
  css.textContent = `
    html.in-app body{padding-bottom:calc(62px + env(safe-area-inset-bottom,0px))}
    html.in-app .back-link,html.in-app .back-btn,html.in-app footer.p-footer,html.in-app .side .foot{display:none!important}
    .app-tabbar{position:fixed;left:0;right:0;bottom:0;z-index:30;height:calc(62px + env(safe-area-inset-bottom,0px));padding-bottom:env(safe-area-inset-bottom,0px);
      background:rgba(249,246,238,.97);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-top:1px solid rgba(27,23,18,.12);display:grid;grid-template-columns:repeat(4,1fr);font-family:Jost,'Segoe UI',Helvetica,Arial,sans-serif}
    .app-tabbar a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:11px;letter-spacing:.04em;color:#6e6555;text-decoration:none;text-transform:none}
    .app-tabbar svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
    .app-tabbar a.on{color:#8a6a3f;font-weight:500}`;
  document.head.appendChild(css);
  document.documentElement.classList.add('in-app');

  const start = () => {
    document.querySelectorAll('a[href="/"]').forEach(a => { a.href = '/app'; });
    document.querySelectorAll('a[href="/#invest"]').forEach(a => { a.href = '/app#enquiry'; });
    const nav = document.createElement('nav');
    nav.className = 'app-tabbar'; nav.setAttribute('aria-label', 'App sections');
    nav.innerHTML =
      '<a href="/app#home"><svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/></svg>Home</a>' +
      '<a href="/app#projects"><svg viewBox="0 0 24 24"><path d="M3 21h18"/><path d="M5 21V8l7-4 7 4v13"/><path d="M9 21v-5h6v5"/></svg>Projects</a>' +
      '<a href="/app#enquiry"><svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>Enquiry</a>' +
      '<a class="on" href="/portal"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>My account</a>';
    document.body.appendChild(nav);
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
