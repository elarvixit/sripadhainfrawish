/* Mobile app shell, loaded by every page of the site.
   Does nothing in a normal browser. Inside the Android app (its browser name carries "SripadhaApp"),
   or after /app was opened in this tab, it adds the app's bottom bar:
     - visitors:          Home, Projects, Enquiry, Investor, Admin
     - signed-in admin:   Dashboard, Enquiries, Projects, Investors, More   (replaces the three-line menu)
     - signed-in investor: Portfolio, Projects, Documents, Account
   The admin and investor tabs press the page's own menu buttons, so they always do what the website does. */
(() => {
  let inApp = /SripadhaApp/i.test(navigator.userAgent);
  try { inApp = inApp || sessionStorage.getItem('sripadhaApp') === '1'; } catch {}
  if (!inApp) return;

  const css = document.createElement('style');
  css.textContent = `
    html.in-app{--app-bar:calc(84px + env(safe-area-inset-bottom,0px))}
    html.in-app body{padding-bottom:var(--app-bar)!important}
    /* the site's own bottom button, menus, "Back to site" links and page footers make way for the bar */
    html.in-app .sticky-cta,html.in-app .back-link,html.in-app .back-btn,html.in-app .al-back,html.in-app footer.p-footer,html.in-app .side .foot,
    html.in-app .menu-btn,html.in-app .p-header #pwBtn,html.in-app .p-header #signout{display:none!important}
    html.in-app .float-contact{bottom:calc(var(--app-bar) + 8px)!important}
    html.in-app .footer-bottom{padding-bottom:24px!important}
    html.in-app #bar.bar{bottom:var(--app-bar)!important}
    html.in-app body:has(#bar.bar){padding-bottom:calc(var(--app-bar) + 76px)!important}

    html.in-app nav.app-tabbar{position:fixed!important;left:10px!important;right:10px!important;top:auto!important;bottom:calc(10px + env(safe-area-inset-bottom,0px))!important;z-index:35!important;
      margin:0!important;opacity:1!important;height:64px;padding:6px;box-sizing:border-box;display:grid!important;grid-auto-flow:column;grid-auto-columns:1fr;gap:2px;
      background:#16130e;border:1px solid rgba(239,233,219,.1);border-radius:22px;box-shadow:0 14px 34px -8px rgba(22,19,14,.55),0 2px 8px rgba(22,19,14,.25);
      font-family:Jost,'Segoe UI',Helvetica,Arial,sans-serif;animation:app-bar-in .45s cubic-bezier(.2,.8,.2,1) both}
    @keyframes app-bar-in{from{transform:translateY(120%)}to{transform:none}}
    html.in-app nav.app-tabbar .app-tab{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-width:0;padding:0;margin:0;border:0;border-radius:16px;
      background:transparent;color:#a2977f;font:inherit;font-size:10.5px;font-weight:400;letter-spacing:.03em;line-height:1;text-decoration:none;text-transform:none;cursor:pointer;
      -webkit-tap-highlight-color:transparent;transition:background .28s ease,color .28s ease,transform .15s ease}
    html.in-app nav.app-tabbar .app-tab:active{transform:scale(.93)}
    html.in-app nav.app-tabbar .app-tab svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;transition:transform .28s ease}
    html.in-app nav.app-tabbar .app-tab span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
    html.in-app nav.app-tabbar .app-tab.on{background:#8a6a3f;color:#fff;font-weight:500}
    html.in-app nav.app-tabbar .app-tab.on svg{transform:translateY(-1px)}
    html.in-app nav.app-tabbar .app-n{position:absolute;top:5px;left:calc(50% + 6px);min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:8px;background:#c9a56a;color:#16130e;
      font-size:10px;font-weight:600;line-height:16px;text-align:center}
    html.in-app nav.app-tabbar .app-tab.on .app-n{background:#fff}

    .app-sheet-bg{position:fixed;inset:0;z-index:36;background:rgba(22,19,14,.5);opacity:0;transition:opacity .25s ease}
    .app-sheet-bg.show{opacity:1}
    .app-sheet{position:fixed;left:0;right:0;bottom:0;z-index:37;background:#16130e;color:#efe9db;border-radius:24px 24px 0 0;padding:10px 14px calc(18px + env(safe-area-inset-bottom,0px));
      font-family:Jost,'Segoe UI',Helvetica,Arial,sans-serif;transform:translateY(100%);transition:transform .32s cubic-bezier(.2,.8,.2,1);max-height:82vh;overflow:auto}
    .app-sheet.show{transform:none}
    .app-sheet .grip{width:40px;height:4px;border-radius:2px;background:rgba(239,233,219,.25);margin:0 auto 12px}
    .app-sheet .k{font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:#a9885b;padding:8px 10px 6px}
    .app-sheet .who{font-size:13px;color:#a2977f;padding:0 10px 8px;word-break:break-all}
    .app-sheet .row{display:flex;align-items:center;gap:14px;width:100%;min-height:52px;padding:0 12px;margin:0;border:0;border-radius:14px;background:transparent;color:#efe9db;
      font:inherit;font-size:16px;text-align:left;text-decoration:none;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background .2s}
    .app-sheet .row:active{background:rgba(239,233,219,.08)}
    .app-sheet .row.on{background:#8a6a3f;color:#fff}
    .app-sheet .row svg{width:21px;height:21px;flex:none;stroke:currentColor;fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
    .app-sheet .row .app-n{margin-left:auto;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:rgba(239,233,219,.14);font-size:12px;line-height:22px;text-align:center}
    .app-sheet hr{border:0;border-top:1px solid rgba(239,233,219,.12);margin:8px 10px}
    @media(prefers-reduced-motion:reduce){html.in-app nav.app-tabbar,.app-sheet,.app-sheet-bg,html.in-app nav.app-tabbar .app-tab{animation:none;transition:none}}
    @media print{html.in-app nav.app-tabbar,.app-sheet,.app-sheet-bg{display:none!important}}`;
  document.head.appendChild(css);
  document.documentElement.classList.add('in-app');

  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const IC = {
    home: svg('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>'),
    projects: svg('<path d="M3 21h18"/><path d="M5 21V8l7-4 7 4v13"/><path d="M9 21v-5h6v5"/>'),
    enquiry: svg('<path d="M4 5h16v11H9l-5 4z"/>'),
    person: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
    shield: svg('<path d="M12 3l7.500 3v5.500c0 4.600-3.200 8.300-7.500 9.500-4.300-1.200-7.500-4.900-7.500-9.500V6z"/><path d="M9 12l2 2 4-4"/>'),
    more: svg('<circle cx="5" cy="12" r="1.400"/><circle cx="12" cy="12" r="1.400"/><circle cx="19" cy="12" r="1.400"/>'),
    doc: svg('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M10 12h5M10 16h5"/>'),
    grid: svg('<rect x="3.500" y="3.500" width="7" height="8" rx="1.500"/><rect x="13.500" y="3.500" width="7" height="5" rx="1.500"/><rect x="13.500" y="12.500" width="7" height="8" rx="1.500"/><rect x="3.500" y="15.500" width="7" height="5" rx="1.500"/>'),
    lock: svg('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
    out: svg('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>'),
    globe: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.500 3 2.500 15 0 18M12 3c-2.500 3-2.500 15 0 18"/>'),
    phone: svg('<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/>'),
    chat: svg('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>'),
    card: svg('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>'),
    people: svg('<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.800-3.600 3.400-5.500 6.500-5.500s5.700 1.900 6.500 5.500"/><circle cx="17.500" cy="9" r="2.500"/><path d="M16.500 14.600c2.600.200 4.400 1.900 5 5.400"/>'),
    share: svg('<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M12 17v-6M9.500 13.500 12 11l2.500 2.500"/>'),
  };
  const $ = s => document.querySelector(s);
  const path = () => location.pathname.replace(/\.html$/, '').replace(/\/+$/, '') || '/';
  const isHome = () => ['/', '/index'].includes(path());
  const headH = sel => { const h = $(sel); return h ? h.offsetHeight : 0; };
  const jump = (el, head) => window.scrollTo({ top: el ? Math.max(0, el.getBoundingClientRect().top + window.scrollY - head + 1) : 0, behavior: 'instant' });

  let nav, sheet, sheetBg, mode = '';

  /* ---------- bottom sheet ("More" / "Account") ---------- */
  function closeSheet(){
    if (!sheet) return;
    const s = sheet, b = sheetBg; sheet = sheetBg = null;
    s.classList.remove('show'); b.classList.remove('show');
    setTimeout(() => { s.remove(); b.remove(); }, 340);
  }
  function openSheet(title, who, rows){
    closeSheet();
    sheetBg = document.createElement('div'); sheetBg.className = 'app-sheet-bg';
    sheet = document.createElement('div'); sheet.className = 'app-sheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', title);
    sheet.innerHTML = '<div class="grip"></div><div class="k"></div>' + (who ? '<div class="who"></div>' : '');
    sheet.querySelector('.k').textContent = title;
    if (who) sheet.querySelector('.who').textContent = who;
    rows.forEach(r => {
      if (r === '-') return sheet.appendChild(document.createElement('hr'));
      const el = document.createElement(r.href ? 'a' : 'button');
      if (r.href) { el.href = r.href; if (/^https?:/.test(r.href)) { el.target = '_blank'; el.rel = 'noopener'; } } else el.type = 'button';
      el.className = 'row' + (r.on ? ' on' : '');
      el.innerHTML = r.icon + '<span></span>' + (r.n ? '<i class="app-n"></i>' : '');
      el.querySelector('span').textContent = r.label;
      if (r.n) { el.querySelector('.app-n').textContent = r.n; el.querySelector('.app-n').style.fontStyle = 'normal'; }
      el.addEventListener('click', () => { closeSheet(); if (r.act) r.act(); });
      sheet.appendChild(el);
    });
    sheetBg.addEventListener('click', closeSheet);
    document.body.append(sheetBg, sheet);
    sheet.getBoundingClientRect();   // lets the slide-up start from below
    setTimeout(() => { if (sheet) { sheet.classList.add('show'); sheetBg.classList.add('show'); } }, 20);
  }

  /* ---------- the three sets of tabs ---------- */
  const press = sel => () => { const b = $(sel); if (b) b.click(); window.scrollTo({ top: 0, behavior: 'instant' }); };
  const secBtn = name => $('.side-nav button[data-sec="' + name + '"]');
  const count = id => { const t = ($('#' + id)?.textContent || '').trim(); return /^[0-9]+$/.test(t) && t !== '0' ? t : ''; };
  const adminSec = () => $('.side-nav button[data-sec].on')?.dataset.sec || '';

  /* Phone notifications (Android app 1.2 and later). The phone gets an address from Google's notification
     service; after the admin signs in, the app hands it to the site, and Sign out takes it back.
     Older versions of the app have no pushToken(), so all of this stays off there. */
  const droid = () => { const b = window.SripadhaAndroid; return b && typeof b.pushToken === 'function' ? b : null; };
  const pushToken = () => { try { return String(droid()?.pushToken() || ''); } catch { return ''; } };
  const pushCall = (method, body) => fetch('/api/admin/push', { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(r => r.json().catch(() => ({})).then(d => Object.assign({ status: r.status }, d)));
  let pushSent = '', pushTries = 0, pushTimer = 0;
  function pushRegister(){
    const b = droid();
    if (!b || mode !== 'admin') return;
    const token = pushToken();
    if (!token) {                      // the phone is still getting its address: look again shortly
      if (!pushTimer && pushTries++ < 8) pushTimer = setTimeout(() => { pushTimer = 0; pushRegister(); }, 4000);
      return;
    }
    if (token === pushSent) return;
    pushSent = token;
    pushCall('POST', { token }).then(d => { if (!d.ok) pushSent = ''; }).catch(() => { pushSent = ''; });
  }
  function pushForget(){
    const token = pushToken();
    pushSent = '';
    if (!token) return Promise.resolve();
    return Promise.race([pushCall('DELETE', { token }).catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
  }
  function pushTest(){
    const token = pushToken();
    if (!token) return alert('This phone has no notification address yet. Check that notifications are allowed for the app, wait a minute and try again.');
    pushCall('POST', { token, test: true }).then(d => {
      if (!d.ok) alert(d.error || 'Could not send the test notification.');
      else if (!d.configured) alert('Notifications are not set up on the website yet (the Firebase key is missing in Vercel).');
      else if (!d.sent) alert('The test notification could not be sent. Please try again in a minute.');
      else { pushSent = token; alert('Test notification sent. It should appear on this phone in a few seconds.'); }
    }).catch(() => alert('Could not reach the website. Check the internet connection.'));
  }
  /* A tapped notification opens /admin#enquiries or /admin#advance: go to that page once signed in. */
  function openHash(){
    const sec = location.hash.slice(1);
    if (!/^(enquiries|advance|projects|investors|share|support|updates|news)$/.test(sec)) return;
    history.replaceState(null, '', location.pathname);
    setTimeout(press('.side-nav button[data-sec="' + sec + '"]'), 0);
  }

  const SETS = {
    visitor: () => [
      { id: 'home', label: 'Home', icon: IC.home, href: '/' },
      { id: 'projects', label: 'Projects', icon: IC.projects, href: '/#opportunities' },
      { id: 'enquiry', label: 'Enquiry', icon: IC.enquiry, href: '/#invest' },
      { id: 'investor', label: 'Investor', icon: IC.person, href: '/portal' },
      { id: 'admin', label: 'Admin', icon: IC.shield, href: '/admin' },
    ],
    admin: () => [
      { id: 'dashboard', label: 'Dashboard', icon: IC.grid, act: press('.side-nav button[data-sec="dashboard"]') },
      { id: 'enquiries', label: 'Enquiries', icon: IC.chat, act: press('.side-nav button[data-sec="enquiries"]'), n: count('cntEnq') },
      { id: 'projects', label: 'Projects', icon: IC.projects, act: press('.side-nav button[data-sec="projects"]') },
      { id: 'investors', label: 'Investors', icon: IC.people, act: press('.side-nav button[data-sec="investors"]') },
      { id: 'more', label: 'More', icon: IC.more, n: count('cntAdv'), act: () => openSheet('More', ($('#sideWho')?.textContent || '').trim(), [
          { label: 'Advance payments', icon: IC.card, n: count('cntAdv'), on: adminSec() === 'advance', act: press('.side-nav button[data-sec="advance"]') },
          { label: 'Investor queries', icon: IC.enquiry, n: count('cntTk'), on: adminSec() === 'support', act: press('.side-nav button[data-sec="support"]') },
          { label: 'Project updates', icon: IC.globe, on: adminSec() === 'updates', act: press('.side-nav button[data-sec="updates"]') },
          { label: 'News', icon: IC.doc, on: adminSec() === 'news', act: press('.side-nav button[data-sec="news"]') },
          { label: 'Share documents', icon: IC.share, on: adminSec() === 'share', act: press('.side-nav button[data-sec="share"]') },
          '-',
          ...(droid() ? [{ label: 'Test notification', icon: IC.chat, act: pushTest }] : []),
          { label: 'Change password', icon: IC.lock, act: () => $('#sideChangePw')?.click() },
          { label: 'View website', icon: IC.globe, href: '/' },
          { label: 'Sign out', icon: IC.out, act: () => pushForget().then(() => $('#sideLogout')?.click()) },
        ]) },
    ],
    investor: () => [
      { id: 'portfolio', label: 'Portfolio', icon: IC.grid, act: () => jump(null, 0) },
      { id: 'projects', label: 'Projects', icon: IC.projects, act: () => jump($('#projects')?.previousElementSibling || $('#projects'), headH('.p-header') + 8) },
      { id: 'documents', label: 'Documents', icon: IC.doc, act: () => jump($('#docsTop'), headH('.p-header') + 8) },
      { id: 'account', label: 'Account', icon: IC.person, act: () => openSheet('Account', ($('#who')?.textContent || '').trim(), [
          { label: 'Change password', icon: IC.lock, act: () => $('#pwBtn')?.click() },
          { label: 'Call our team', icon: IC.phone, href: 'tel:+919964466613' },
          { label: 'WhatsApp', icon: IC.chat, href: 'https://wa.me/919964466613?text=Hello%20Sripadha%20Infrawish' },
          '-',
          { label: 'View website', icon: IC.globe, href: '/' },
          { label: 'Sign out', icon: IC.out, act: () => $('#signout')?.click() },
        ]) },
    ],
  };

  const pickMode = () => {
    if (path() === '/admin' && $('#viewDash') && !$('#viewDash').hidden) return 'admin';
    if (path() === '/portal' && $('#app') && !$('#app').hidden) return 'investor';
    return 'visitor';
  };
  const below = (el, line) => !!el && el.getBoundingClientRect().top <= line;
  function current(){
    if (mode === 'admin') { const s = adminSec(); return ['advance', 'share', 'support', 'updates', 'news', 'payments', 'requests'].includes(s) ? 'more' : s; }
    if (mode === 'investor') { const line = headH('.p-header') + 60; return below($('#docsTop'), line) ? 'documents' : below($('#projects')?.previousElementSibling, line) ? 'projects' : 'portfolio'; }
    const p = path();
    if (p === '/admin') return 'admin';
    if (p === '/portal' || p === '/login') return 'investor';
    if (!isHome()) return '';
    const line = headH('header') + 80, inside = el => !!el && el.getBoundingClientRect().top <= line && el.getBoundingClientRect().bottom > line;
    return inside($('#invest')) ? 'enquiry' : inside($('#opportunities')) ? 'projects' : 'home';
  }
  const mark = () => { const id = current(); nav.querySelectorAll('.app-tab').forEach(t => t.classList.toggle('on', t.dataset.appTab === id)); };

  function render(){
    const next = pickMode(), changed = next !== mode;
    if (changed) closeSheet();
    mode = next;
    if (mode === 'admin') {
      if (changed) { pushTries = 0; try { droid()?.askNotifications(); } catch {} openHash(); }
      pushRegister();
    }
    nav.dataset.mode = mode;
    nav.textContent = '';
    SETS[mode]().forEach(t => {
      const el = document.createElement(t.href ? 'a' : 'button');
      if (t.href) el.href = t.href; else el.type = 'button';
      el.className = 'app-tab'; el.dataset.appTab = t.id;
      el.innerHTML = t.icon + '<span></span>' + (t.n ? '<i class="app-n"></i>' : '');
      el.querySelector('span').textContent = t.label;
      if (t.n) { el.querySelector('.app-n').textContent = t.n; el.querySelector('.app-n').style.fontStyle = 'normal'; }
      el.addEventListener('click', e => {
        if (t.act) { t.act(); return setTimeout(mark, 0); }
        // on the home page the tabs jump straight to their section (the page's slow smooth scroll is for reading, not for tabs)
        const hash = t.href.slice(1);
        if (!isHome() || (hash && hash[0] !== '#')) return;
        const target = hash && $(hash);
        if (hash && !target) return;
        e.preventDefault();
        history.replaceState(null, '', hash || '/');
        jump(target || null, headH('header'));
        mark();
      });
      nav.appendChild(el);
    });
    mark();
  }

  function start(){
    nav = document.createElement('nav');
    nav.className = 'app-tabbar'; nav.setAttribute('aria-label', 'App sections');
    document.body.appendChild(nav);
    render();

    let ticking = false;
    window.addEventListener('scroll', () => { if (ticking) return; ticking = true; requestAnimationFrame(() => { ticking = false; mark(); }); }, { passive: true });
    window.addEventListener('hashchange', mark);

    // sign-in and sign-out switch the set of tabs; the admin's own menu tells us which page is open and the counts
    const watch = (sel, opts, fn) => { const el = $(sel); if (el) new MutationObserver(fn).observe(el, opts); };
    const refresh = () => { if (pickMode() !== mode) render(); };
    watch('#viewDash', { attributes: true, attributeFilter: ['hidden'] }, refresh);
    watch('#app', { attributes: true, attributeFilter: ['hidden'] }, refresh);
    let queued = false;
    watch('.side-nav', { attributes: true, attributeFilter: ['class'], subtree: true, childList: true, characterData: true }, () => {
      if (queued || mode !== 'admin') return; queued = true;
      setTimeout(() => { queued = false; if (mode === 'admin') render(); }, 0);
    });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
