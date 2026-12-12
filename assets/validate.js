/* One set of field rules for the whole site: the pages load this file, and the server functions import the same file,
   so a form and the server behind it can never disagree. No import/export here: it has to run in both places.
   Every rule takes the typed value and returns '' when it is fine, or the message to show under the field. */
(() => {
  const tidy = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const letters = v => (String(v).match(/[\p{L}\p{M}]/gu) || []).length;
  const digitsOf = v => String(v ?? '').replace(/\D/g, '');
  const same = v => /([\p{L}\p{N}])\1{4,}/iu.test(v);                     // "aaaaa", "77777" typed to fill a box

  /* a person's name: letters of any language, spaces, dots, hyphens and apostrophes */
  function name(v, label = 'name') {
    const t = tidy(v);
    if (!t) return `Enter the ${label}.`.replace('the your', 'your');
    if (/\p{N}/u.test(t)) return 'A name cannot contain numbers.';
    if (!/^[\p{L}\p{M} .,'’\-‌‍]+$/u.test(t)) return 'A name can have letters only, without symbols.';
    if (letters(t) < 2) return 'Enter the full name.';
    return same(t) || t.length > 100 ? 'Enter the correct name.' : '';
  }
  /* an investor's name typed by the office: firms and joint names are allowed too ("M/s ABC & Co. (HUF)") */
  function party(v) {
    const t = tidy(v);
    if (!t) return 'Enter the investor’s full name.';
    if (letters(t) < 2) return 'Enter the investor’s full name in letters.';
    if (!/^[\p{L}\p{M}\p{N} .,'’&()\/\-‌‍]+$/u.test(t)) return 'The name has a symbol that is not allowed.';
    return same(t) ? 'Enter the correct name.' : '';
  }
  /* 10-digit Indian mobile: starts with 6, 7, 8 or 9. +91 or 0 in front is dropped. */
  function indian(v) { let d = digitsOf(v); if (d.length === 12 && d.startsWith('91')) d = d.slice(2); else if (d.length === 11 && d.startsWith('0')) d = d.slice(1); return d; }
  function mobile(v) {
    if (!tidy(v)) return 'Enter the mobile number.';
    if (/[^\d\s()+\-.]/.test(String(v))) return 'Enter the mobile number in numbers only.';
    const d = indian(v);
    if (d.length !== 10) return 'Enter a 10-digit mobile number.';
    if (!/^[6-9]/.test(d)) return 'A mobile number starts with 6, 7, 8 or 9. Please check it.';
    return /^(\d)\1{9}$/.test(d) ? 'Enter your correct mobile number.' : '';
  }
  /* the office can also add an investor abroad: the number with its country code (+971 …) */
  function mobileAny(v) {
    const t = tidy(v), d = digitsOf(t).replace(/^00/, '');
    if (!t) return 'Enter the investor’s mobile number.';
    if (/[^\d\s()+\-.]/.test(t)) return 'Enter the mobile number in numbers only.';
    const abroad = /^(\+|00)/.test(t) ? !d.startsWith('91') : d.length > 10 && !/^(91\d{10}|0\d{10})$/.test(d);
    if (abroad) return d.length >= 8 && d.length <= 15 ? '' : 'Enter the full number with its country code.';
    return mobile(d).replace('your ', 'the ');
  }
  function email(v) {
    const t = tidy(v);
    if (!t) return 'Enter the email address.';
    if (!t.includes('@')) return 'An email address needs an @, for example name@gmail.com.';
    if (t.length > 200 || !/^[A-Z0-9](?:[A-Z0-9_+'\-]|\.(?=[^.@])){0,63}@(?:[A-Z0-9](?:[A-Z0-9\-]{0,61}[A-Z0-9])?\.)+[A-Z]{2,24}$/i.test(t)) return 'Enter a correct email address, for example name@gmail.com.';
    return /\.(con|cmo|comm|vom|xom|coom)$/i.test(t) ? 'Check the end of the email address. Did you mean .com?' : '';
  }
  /* a place: must be words; a city has no numbers, a land location may ("Sy. No. 45/2, Sarjapur") */
  function place(v, label = 'location', numbers = true) {
    const t = tidy(v);
    if (!t) return `Enter the ${label}.`;
    if (!numbers && /\p{N}/u.test(t)) return `The ${label} cannot contain numbers.`;
    if (!/^[\p{L}\p{M}\p{N} .,'’&()\/:#\-–‌‍]+$/u.test(t)) return `The ${label} has a symbol that is not allowed.`;
    return letters(t) < 2 || same(t) ? `Enter the correct ${label}.` : '';
  }
  /* free text: anything, as long as it is words */
  function words(v, label = 'details', least = 2) {
    const t = tidy(v);
    if (!t) return `Enter the ${label}.`;
    return letters(t) < least || /([^\s.\-_=*])\1{6,}/u.test(t) ? `Enter the ${label} in words.` : '';
  }
  function size(v) {
    const t = tidy(v);
    if (!t) return 'Enter the land size.';
    return !/^[\p{L}\p{M}\p{N} .,\/+()'"½¼¾&\-–]+$/u.test(t) || !/[\p{N}½¼¾]|one|two|three|four|five|six|seven|eight|nine|ten|half/iu.test(t) ? 'Enter the size, for example 2 acres or 40 guntas.' : '';
  }
  /* the last digit of an Aadhaar number is a check on the other eleven (Verhoeff), so one wrong digit is caught */
  const D = ['0123456789', '1234067895', '2340178956', '3401289567', '4012395678', '5987604321', '6598710432', '7659821043', '8765932104', '9876543210'];
  const P = ['0123456789', '1576283094', '5803796142', '8916043527', '9453126870', '4286573901', '2793806415', '7046913258'];
  function aadhaar(v) {
    const t = digitsOf(v);
    if (!t) return 'Enter the 12-digit Aadhaar number.';
    if (/[^\d\s\-]/.test(String(v)) || t.length !== 12) return 'An Aadhaar number has exactly 12 digits.';
    let c = 0;
    [...t].reverse().forEach((n, i) => { c = +D[c][+P[i % 8][+n]]; });
    return /^[01]/.test(t) || /^(\d)\1+$/.test(t) || c !== 0 ? 'This Aadhaar number is not correct. Please check each digit.' : '';
  }
  function pan(v) {
    const t = tidy(v).toUpperCase().replace(/\s/g, '');
    if (!t) return 'Enter the PAN.';
    return /^[A-Z]{3}[ABCFGHJLPT][A-Z][0-9]{4}[A-Z]$/.test(t) ? '' : 'Enter a correct PAN: 5 letters, 4 numbers, 1 letter (e.g. ABCPE1234F).';
  }
  function age(v) {
    const t = tidy(v);
    if (!/^\d{1,3}$/.test(t)) return 'Enter the age in numbers.';
    return +t < 18 ? 'The age must be 18 or above.' : +t > 110 ? 'Enter the correct age.' : '';
  }
  /* rupees: digits, with commas, "₹", "Rs." or "/-" allowed around them */
  const rupees = v => tidy(v).replace(/^(₹|rs\.?|inr)\s*/i, '').replace(/\s*\/-?$/, '').replace(/[,\s]/g, '');
  function amount(v) {
    if (!tidy(v)) return 'Enter the amount.';
    const t = rupees(v);
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(t)) return 'Enter the amount in numbers only, for example 500000.';
    return Number(t) < 1 ? 'The amount must be more than 0.' : '';
  }
  function reference(v) {
    const t = tidy(v);
    if (!t) return 'Enter the transaction reference number.';
    if (!/^[A-Z0-9 \/_.,:#()\-]+$/i.test(t)) return 'The reference number can have letters and numbers only.';
    return digitsOf(t).length < 4 || t.replace(/[^A-Z0-9]/gi, '').length < 6 || /^(\w)\1+$/.test(t) ? 'Enter the full reference number (UTR) from your bank.' : '';
  }
  /* "S/o Ramesh Kumar": the name is needed, not only S/o */
  function relation(v) {
    const t = tidy(v);
    if (!t) return 'Enter S/o, W/o or D/o with the name.';
    const who = t.replace(/^(s|w|d|c|h|f|m)\s*[\/.]?\s*o\b[\s.:,\-]*/i, '').replace(/^(son|wife|daughter|husband|care)\s+of\b\s*/i, '');
    return !who ? 'Enter the name also, for example S/o Ramesh Kumar.' : name(who);
  }
  function address(v) {
    const t = tidy(v);
    if (!t) return 'Enter the full address.';
    return letters(t) < 6 || t.length < 12 || /([^\s.\-_])\1{5,}/u.test(t) ? 'Enter the full address: house no., street, area, city and PIN code.' : '';
  }
  const day = v => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))) return null; const d = new Date(v + 'T00:00:00Z'); return isNaN(d) || d.toISOString().slice(0, 10) !== v ? null : d; };
  const TODAY = () => new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);          // the date in India
  function past(v, label = 'date', from = '1900-01-01') {
    if (!v) return `Enter the ${label}.`.replace('the your', 'your');
    if (!day(v) || v < from) return `Enter the correct ${label}.`.replace('the your', 'your');
    return v > TODAY() ? `The ${label} cannot be in the future.`.replace('The your', 'Your') : '';
  }
  const yearsOld = v => { const a = TODAY(); return +a.slice(0, 4) - +v.slice(0, 4) - (a.slice(5) < v.slice(5) ? 1 : 0); };
  /* family details: what is wrong, and in which box ('dob', 'sname', 'sdob', 'kname0', 'kdob0' …) */
  function family(f) {
    const out = (field, msg) => ({ field, msg });
    let m = past(f.dob, 'your date of birth'); if (m) return out('dob', m);
    if (f.married) {
      if (yearsOld(f.dob) < 18) return out('dob', 'Check your date of birth: the year does not look right.');
      m = name(f.spouse?.name, "spouse's name"); if (m) return out('sname', m);
      m = past(f.spouse?.dob, "spouse's date of birth"); if (m) return out('sdob', m);
      if (yearsOld(f.spouse.dob) < 18) return out('sdob', "Check your spouse's date of birth: the year does not look right.");
    }
    for (const [i, k] of (f.children || []).entries()) {
      m = name(k?.name, `name of child ${i + 1}`); if (m) return out('kname' + i, m);
      m = past(k?.dob, `date of birth of child ${i + 1}`); if (m) return out('kdob' + i, m);
      if (k.dob <= f.dob) return out('kdob' + i, `Check the date of birth of child ${i + 1}: it is before your own.`);
    }
    return null;
  }

  const optional = rule => v => tidy(v) ? rule(v) : '';

  /* ---------- on the page: shows each message under its own box ----------
     rules = { inputId: value => message }. Hidden boxes are skipped. check() marks every wrong box and returns the first. */
  function form(rules) {
    if (!document.getElementById('fv-css')) {
      const s = document.createElement('style'); s.id = 'fv-css';
      s.textContent = '.fv-msg{display:block;font-size:.82rem;line-height:1.4;font-weight:500;letter-spacing:0;text-transform:none;color:#a3281a}.fv-msg[hidden]{display:none!important}'
        + '.fv-bad input:not([type=checkbox]),.fv-bad select,.fv-bad textarea{border-color:#b3402a!important;background-color:#fff8f6!important}';
      document.head.appendChild(s);
    }
    const el = id => document.getElementById(id), wrap = i => i.closest('.field') || i.parentElement;
    function show(i, msg) {
      const w = wrap(i); let m = w.querySelector(':scope > .fv-msg');
      if (!m) { if (!msg) return; m = document.createElement('span'); m.className = 'fv-msg'; m.id = 'fv-' + i.id; m.setAttribute('role', 'alert'); w.appendChild(m); }
      m.textContent = msg; m.hidden = !msg; w.classList.toggle('fv-bad', !!msg);
      if (msg) { i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', m.id); } else { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); }
    }
    const test = id => { const i = el(id); return !i || i.disabled || i.closest('[hidden]') ? '' : rules[id](i.value, i); };
    Object.keys(rules).forEach(id => {
      const i = el(id); if (!i) return;
      i.addEventListener('blur', () => { if (tidy(i.value)) show(i, test(id)); });
      const again = () => { if (wrap(i).classList.contains('fv-bad')) show(i, test(id)); };
      i.addEventListener('input', again); i.addEventListener('change', again);
    });
    return {
      show: (id, msg) => { const i = el(id); if (!i) return; show(i, msg); if (msg) { i.focus({ preventScroll: true }); wrap(i).scrollIntoView({ behavior: 'smooth', block: 'center' }); } },
      clear: () => Object.keys(rules).forEach(id => el(id) && show(el(id), '')),
      check() {
        let first = null;
        Object.keys(rules).forEach(id => { const i = el(id); if (!i) return; const m = test(id); show(i, m); if (m && !first) first = i; });
        if (first) { first.focus({ preventScroll: true }); wrap(first).scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        return first;
      }
    };
  }

  globalThis.SIWCheck = { tidy, name, party, indian, mobile, mobileAny, email, place, words, size, aadhaar, pan, age, rupees, amount, reference, relation, address, past, family, optional, form };
})();
