/* ============================================================
   Inmobia — the deck's own behavior (loaded after deck/deck.js). No dependencies; works from file://.
   Colors never live here: every shape carries a class and deck/local.css paints it with tokens.
   - The street of the dividers: a copy of <template id="tpl-calle"> in each divider, its houses lit up to the
     section (done before it, lit on it), with the number under each house.
   - Auto tour: an explorable visual with data-tour-auto walks its pieces by itself while its slide is on (the agenda:
     house by house). A real pointer inside pauses it; leaving resumes. Captures and reduced motion stay at rest.
   ============================================================ */
(() => {
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const captured = navigator.webdriver === true; // the PDF and the QA capture everything at rest
  const TOUR_MS = 3600;

  /* ---------- The street in each divider ---------- */
  const tpl = document.getElementById('tpl-calle');
  $$('#deck .divider').forEach((d, n) => {
    const wrap = document.createElement('div');
    wrap.className = 'inm-calle-wrap';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.appendChild(tpl.content.cloneNode(true));
    $$('.inm-casa', wrap).forEach((h, k) => {
      h.style.setProperty('--k', k);
      if (k < n) h.classList.add('is-done');
      if (k === n) h.classList.add('is-lit');
      const x = 168 + 336 * k;
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('class', 'inm-casa-n');
      t.setAttribute('x', x); t.setAttribute('y', 40);
      t.textContent = String(k + 1).padStart(2, '0');
      h.appendChild(t);
    });
    d.insertBefore(wrap, d.firstChild);
  });

  /* ---------- Auto tour ---------- */
  $$('#deck [data-explore][data-tour-auto]').forEach((box) => {
    const slide = box.closest('.slide');
    const pieces = $$('[data-pick]', box);
    let timer = 0, i = 0, held = false, on = false;
    if (reduced || captured) return;
    const step = () => {
      if (held) return;
      pieces[i % pieces.length].dispatchEvent(new PointerEvent('pointerenter'));
      i++;
      timer = setTimeout(step, TOUR_MS);
    };
    const start = (delay) => { clearTimeout(timer); timer = setTimeout(step, delay); };
    const stop = () => clearTimeout(timer);
    box.addEventListener('pointermove', (e) => { if (e.isTrusted && !held) { held = true; stop(); } });
    box.addEventListener('pointerleave', (e) => { if (e.isTrusted && held) { held = false; if (on) start(1500); } });
    const watch = () => {
      const now = slide.classList.contains('is-on');
      if (now && !on) { i = 0; held = false; start(1800); }
      if (!now && on) { stop(); box.dispatchEvent(new PointerEvent('pointerleave')); }
      on = now;
    };
    new MutationObserver(watch).observe(slide, { attributes: true, attributeFilter: ['class'] });
    watch();
  });
})();
