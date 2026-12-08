/* ============================================================
   presentacion-leonstyle — presentation engine. No dependencies; works from file:// with a double click.
   Copied into every deck by scripts/scaffold.mjs: edit it in the skill (assets/engine/deck.js), never per deck.
   The <title> of index.html is the deck name: every slide shows "<data-title> · <deck name>".
   Counters format numbers with the page language (<html lang>).
   Keys: → / Space / PageDown = next · ← / PageUp = previous · Home / End ·
   G = overview · F = fullscreen · M = sound on/off · N = music on/off (decks with data-music) ·
   number + Enter = go to that slide.
   The current slide stays in the URL (#12) so a reload keeps your place.

   Pieces declared in the HTML:
   - .f              fragment: appears on the next key press. data-dim-prev dims the previous siblings.
   - [data-count]    number that counts up to its value when it appears.
   - [data-go=E1]    jumps to the slide whose data-stage (or data-key) contains that id.
   - h1, h2, .quote  split into words at start so they rise one by one when the slide enters.
   - [data-explore]  an explorable visual. Hovering, focusing or clicking one of its [data-pick=k] pieces sets
                     data-on=k on it, shows its [data-for~=k] panels and lights the [data-id] parts named in the
                     piece's data-lights (or k). Leaving it returns to the data-on written in the HTML, which is
                     also what the overview thumbnails and reduced motion show.
   - [data-toggle]   a card that marks and unmarks itself with a click (aria-pressed). Not stored.
   - [data-carry=k]  on a slide: moving between two slides that carry the same k keeps their shared visual in place.
                     No slide move, no replayed entrance: the new slide fades in over the old one, so only what
                     differs changes. The visual has to sit at the same spot on both slides.
   - [data-tour]     a guided walk over real screenshots (visuals.css · Tour). deck.js wraps each step's image in its
                     camera with the spotlight, the tap and the numbered pin, and heads its caption with "Paso n de N"
                     and the progress dots. Steps after the first are fragments. A tour pair (.tour--pair) puts two
                     screenshots in each step, panel and phone, with a bridge whose dot crosses (1.6).
   - [data-use=id]   takes a copy of <template id>; data-here marks a piece "you are here" (system map, 1.3).
   - [data-camera]   a big visual with a camera: the last shown [data-cam="x y zoom"] flies to it and lights its data-lit.
   - [data-sfx]      a piece of a deck's own visual (deck/local.css) that sounds when its animation starts:
                     data-sfx="cue" (any animation) or "cue@keyframes" (only that one). Cues: see sound below.
   - Autoplay        P (or a [data-play] button) plays the deck by itself: each fragment, then each slide, waits its
                     data-ms (fragment or slide) or the default, like a recorded demo. Any key, click or touch stops it.
   Transitions (#deck[data-tx]): two slides on the same background → the old one steps out and then the new one steps
   in, so they never cross-dissolve into a washed-out frame; a change of background (light ↔ blue) → the new slide
   wipes in over the old one, which recedes, led by a mint edge; a carried visual → its own hand-over.
   Dividers get, at start, the rail of every section (this one lit) and the titles of the slides they open.
   ============================================================ */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const deck = $('#deck');
  const slides = $$('.slide', deck);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const deckName = document.title.trim();
  const locale = document.documentElement.lang || 'es-MX';
  let cur = 0, typed = '';

  /* ---------- Canvas scale ---------- */
  const fit = () => {
    const k = Math.min(innerWidth / 1920, innerHeight / 1080);
    deck.style.transform = `translate(-50%,-50%) scale(${k})`;
    deck.style.left = '50%'; deck.style.top = '50%';
    deck.style.transformOrigin = 'center center';
  };
  addEventListener('resize', fit);

  /* ---------- Shared visuals: <div data-use="tpl-id"> takes a copy of <template id="tpl-id"> (one system map, many slides).
     data-here="id" marks that piece as "you are here" (with its pill; data-here-label changes the words) ---------- */
  $$('[data-use]', deck).forEach((box) => {
    const tpl = document.getElementById(box.dataset.use);
    if (!tpl) return;
    box.prepend(tpl.content.cloneNode(true));
    (box.dataset.here || '').split(' ').filter(Boolean).forEach((id) => {
      const el = $(`[data-id="${id}"]`, box);
      if (!el) return;
      el.classList.add('is-here');
      el.insertAdjacentHTML('beforeend', `<span class="sm-here">${box.dataset.hereLabel || 'Estás aquí'}</span>`);
    });
  });

  /* ---------- Terminal commands type exactly their own length (no hand-counted --c to drift) ---------- */
  $$('.term-type', deck).forEach((el) => el.style.setProperty('--c', [...el.textContent].length));

  /* ---------- Word reveal: wrap every word of the titles, keeping inline markup (<br>, .accent) ---------- */
  function splitWords(el) {
    let i = 0;
    const walk = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
            const w = document.createElement('span'); w.className = 'w';
            const inner = document.createElement('span'); inner.textContent = part;
            inner.style.setProperty('--i', i++);
            w.appendChild(inner); frag.appendChild(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
      });
    };
    walk(el);
    el.style.setProperty('--words', i);
  }
  $$('.slide h1, .slide h2, .slide .quote').forEach(splitWords);

  /* ---------- URL: the current slide lives in #n ----------
     Safari refuses more than 100 history.replaceState calls in 10 s and throws, which would break navigation when
     someone holds → down. The URL is written once the slide settles (trailing debounce), never per keystroke. */
  let urlTimer;
  function syncUrl(i) {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => { try { history.replaceState(null, '', '#' + (i + 1)); } catch (e) { /* the URL is a convenience */ } }, 250);
  }

  /* ---------- Counters ---------- */
  function count(el) {
    if (el._done) return; el._done = true;
    const to = +el.dataset.count;
    if (reduced) { el.textContent = to.toLocaleString(locale); return; }
    const t0 = performance.now(), dur = 1700;
    // expo-out: the number races, then settles digit by digit, like the rest of the motion (--e-out)
    const tick = (t) => { const k = Math.min(1, (t - t0) / dur), e = k === 1 ? 1 : 1 - Math.pow(2, -10 * k); el.textContent = Math.round(to * e).toLocaleString(locale); if (k < 1) requestAnimationFrame(tick); };
    el.textContent = '0';
    setTimeout(() => requestAnimationFrame(tick), 350);
  }

  /* ---------- Slide state from its fragments ---------- */
  const frags = (s) => $$('.f', s);
  const more = $('#chrome .more');
  function paint(s) {
    const fs = frags(s), shown = fs.filter((f) => f.classList.contains('is-in'));
    $$('[data-count]', s).forEach((el) => { const f = el.closest('.f'); if (!f || f.classList.contains('is-in')) count(el); });
    fs.forEach((f) => f.classList.remove('is-dim'));
    const lastF = shown[shown.length - 1];
    if (lastF && 'dimPrev' in lastF.dataset) shown.slice(0, -1).filter((f) => f.parentElement === lastF.parentElement).forEach((f) => f.classList.add('is-dim'));
    // Cameras: the last piece shown with data-cam="x y zoom" moves the camera of its [data-camera] box, and its
    // data-lit lights those [data-id] parts (the rest steps back). Nothing shown yet = the box's own data-camera.
    $$('[data-camera]', s).forEach((box) => {
      const on = $$('[data-cam]', box).filter((el) => !el.classList.contains('f') || el.classList.contains('is-in'));
      const last = on[on.length - 1];
      const [fx, fy, z] = ((last && last.dataset.cam) || box.dataset.camera || '').split(/\s+/).map(Number);
      if (z) { box.style.setProperty('--fx', fx); box.style.setProperty('--fy', fy); box.style.setProperty('--z', z); }
      else ['--fx', '--fy', '--z'].forEach((v) => box.style.removeProperty(v));
      const lit = ((last && last.dataset.lit) || '').split(' ').filter(Boolean);
      box.classList.toggle('has-lit', lit.length > 0);
      $$('[data-id]', box).forEach((el) => el.classList.toggle('is-lit', lit.includes(el.dataset.id)));
    });
    // A small brand dot next to the counter tells the presenter there is more on this slide.
    more.classList.toggle('on', shown.length < fs.length);
  }

  /* ---------- Section dividers: where we are, and what this section holds ---------- */
  const dividers = slides.filter((s) => s.classList.contains('divider'));
  dividers.forEach((d, n) => {
    const rail = document.createElement('ol'); rail.className = 'sec-rail'; rail.setAttribute('aria-hidden', 'true');
    rail.style.setProperty('--n', dividers.length);
    dividers.forEach((x, k) => {
      const li = document.createElement('li');
      li.className = k < n ? 'past' : k === n ? 'on' : '';
      li.style.setProperty('--k', k);
      li.innerHTML = `<b>${x.querySelector('.big').textContent}</b><span>${x.dataset.title}</span>`;
      rail.appendChild(li);
    });
    const titles = [];
    for (let i = slides.indexOf(d) + 1; i < slides.length && !slides[i].classList.contains('divider') && !slides[i].classList.contains('slide--closing'); i++) titles.push(slides[i].dataset.title);
    const list = document.createElement('ul'); list.className = 'sec-in'; list.setAttribute('aria-label', 'En esta sección');
    titles.forEach((t, k) => { const li = document.createElement('li'); li.textContent = t; li.style.setProperty('--k', k); list.appendChild(li); });
    d.prepend(rail);
    if (titles.length) d.appendChild(list);
  });

  /* ---------- Transitions ---------- */
  const edge = document.createElement('div'); edge.id = 'edge'; edge.setAttribute('aria-hidden', 'true'); deck.appendChild(edge);
  edge.addEventListener('animationend', () => { edge.className = ''; });
  // In the dark scheme (1.11) the cover sits on the stage black too, so it counts as a dark slide
  const darkCover = document.documentElement.dataset.scheme === 'dark';
  const tone = (s) => (s.classList.contains('slide--dark') || (darkCover && s.classList.contains('cover')) ? 'dark' : 'light');
  let outTimer;
  function transition(from, to, dir) {
    clearTimeout(outTimer);
    slides.forEach((s) => s.classList.remove('is-out'));
    deck.dataset.tone = tone(to); // the canvas behind takes the incoming tone: blue → blue never flashes grey
    if (!from || from === to) { deck.dataset.tx = 'none'; return; }
    deck.dataset.tx = to.classList.contains('carry-in') ? 'carry' : tone(from) !== tone(to) ? 'wipe' : 'fade';
    deck.dataset.dir = dir > 0 ? 'fwd' : 'back';
    from.classList.add('is-out');
    sound.slide(deck.dataset.tx, dir < 0);
    if (deck.dataset.tx === 'wipe' && !reduced) { edge.className = ''; void edge.offsetWidth; edge.className = `run ${deck.dataset.dir}`; }
    outTimer = setTimeout(() => from.classList.remove('is-out'), 950);
  }

  /* ---------- Navigation ---------- */
  const sec = $('#chrome .sec');
  // Two slides that carry the same visual hand it over instead of replaying it (see data-carry above).
  // The marks stay until the next move: dropping carry-in earlier would hand the entrance animations back to the
  // visual, and the browser would replay them on the spot.
  function carry(from, to) {
    slides.forEach((s) => s.classList.remove('carry-in', 'carry-out'));
    if (!from || from === to || !to.dataset.carry || from.dataset.carry !== to.dataset.carry) return;
    from.classList.add('carry-out'); to.classList.add('carry-in');
  }
  function show(i, { fromEnd = false } = {}) {
    i = Math.max(0, Math.min(slides.length - 1, i));
    carry(slides[cur], slides[i]);
    transition(slides[cur], slides[i], i - cur);
    slides.forEach((s, k) => { s.classList.toggle('is-on', k === i); s.classList.toggle('is-past', k < i); });
    const s = slides[i];
    // Replay entrance animations when coming back to a slide.
    if (i !== cur) { s.classList.remove('is-on'); void s.offsetWidth; s.classList.add('is-on'); }
    cur = i;
    sound.reset();
    resetExplorers();
    frags(s).forEach((f) => f.classList.toggle('is-in', fromEnd));
    $$('[data-count]', s).forEach((el) => { el._done = false; });
    paint(s);
    const chrome = $('#chrome');
    chrome.classList.toggle('on-dark', s.classList.contains('slide--dark') || s.classList.contains('cover'));
    chrome.classList.toggle('hide', s.classList.contains('cover'));
    const label = s.dataset.sec || '';
    if (sec.textContent !== label) {
      sec.textContent = label;
      if (!reduced) sec.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    $('#chrome .num').textContent = `${String(i + 1).padStart(2, '0')} / ${slides.length}`;
    $('#bar').style.width = ((i + 1) / slides.length * 100) + '%';
    syncUrl(i);
    document.title = s.dataset.title ? `${s.dataset.title.trim()} · ${deckName}` : deckName;
  }
  function next() {
    const s = slides[cur], hidden = frags(s).filter((f) => !f.classList.contains('is-in'));
    if (hidden.length) { hidden[0].classList.add('is-in'); paint(s); sound.frag(hidden[0]); return; }
    if (cur < slides.length - 1) show(cur + 1);
    else nudge();
  }
  function prev() {
    const s = slides[cur], shown = frags(s).filter((f) => f.classList.contains('is-in'));
    if (shown.length) { shown[shown.length - 1].classList.remove('is-in'); paint(s); return; }
    if (cur > 0) show(cur - 1, { fromEnd: true });
    else nudge();
  }
  // At either end, the slide answers with a tiny shake instead of doing nothing.
  function nudge() {
    if (reduced) return;
    slides[cur].animate([{ transform: 'none' }, { transform: 'translateX(-10px)' }, { transform: 'translateX(8px)' }, { transform: 'none' }], { duration: 380, easing: 'ease-out' });
  }

  /* ---------- Explorable visuals ---------- */
  const explorers = $$('[data-explore]', deck).map((box) => {
    const rest = box.dataset.on || '';
    const set = (k, piece) => {
      const key = k || rest;
      if (key) box.dataset.on = key; else delete box.dataset.on;
      box.classList.toggle('is-focus', !!k);
      $$('[data-for]', box).forEach((el) => el.classList.toggle('is-shown', el.dataset.for.split(' ').includes(key)));
      $$('[data-pick]', box).forEach((el) => el.classList.toggle('is-picked', el.dataset.pick === key));
      // data-rest-lights: what stays lit while nobody explores (opt-in, so older decks keep their resting picture)
      const hot = k ? (piece && piece.dataset.lights ? piece.dataset.lights : k).split(' ') : (box.dataset.restLights || '').split(' ').filter(Boolean);
      box.classList.toggle('has-hot', hot.length > 0);
      $$('[data-id]', box).forEach((el) => el.classList.toggle('is-hot', hot.includes(el.dataset.id)));
    };
    $$('[data-pick]', box).forEach((piece) => {
      const on = () => set(piece.dataset.pick, piece);
      piece.addEventListener('pointerenter', on);
      piece.addEventListener('focus', on);
      piece.addEventListener('click', on);
    });
    box.addEventListener('pointerleave', () => set(''));
    // Focus leaving is not the presenter leaving while the pointer is still inside: Safari never focuses a clicked
    // button, so a click on a jump inside a panel blurs the picked piece with no relatedTarget. Resetting then would
    // swap the panel under the pointer and the click would land on the slide (= next).
    box.addEventListener('focusout', (e) => { if (!box.contains(e.relatedTarget) && !box.matches(':hover')) set(''); });
    const reset = () => set('');
    reset();
    return reset;
  });
  const resetExplorers = () => explorers.forEach((reset) => reset());

  /* ---------- Cards that mark themselves (not stored: they live for one presentation) ---------- */
  $$('[data-toggle]', deck).forEach((b) => {
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')));
  });

  /* ---------- Jump to a stage (or a keyed slide) ---------- */
  const stageIndex = (id) => slides.findIndex((s) => `${s.dataset.stage || ''} ${s.dataset.key || ''}`.split(' ').includes(id));
  $$('[data-go]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const k = stageIndex(b.dataset.go);
    if (k >= 0) show(k);
  }));

  /* ---------- Overview ---------- */
  const grid = $('#grid');
  const thumbs = () => [...grid.children];
  function openGrid() {
    if (!grid.childElementCount) {
      resetExplorers(); // thumbnails show every visual in its resting state, never mid-hover
      slides.forEach((s, i) => {
        const b = document.createElement('button'); b.type = 'button';
        const th = document.createElement('div'); th.className = 'th';
        const holder = document.createElement('div');
        const clone = s.cloneNode(true); clone.classList.add('is-on');
        // Thumbnails are inert pictures: buttons inside them become plain boxes (no nested buttons).
        // They keep every attribute except the ones that make them controls: positions and sizes live in style="--x…".
        $$('button', clone).forEach((x) => {
          const d = document.createElement('div');
          [...x.attributes].filter((a) => !/^(type|aria-pressed|aria-label|data-go|data-pick|data-toggle)$/.test(a.name)).forEach((a) => d.setAttribute(a.name, a.value));
          d.innerHTML = x.innerHTML; x.replaceWith(d);
        });
        $$('[data-explore]', clone).forEach((x) => x.removeAttribute('data-explore'));
        clone.classList.remove('carry-in', 'carry-out', 'is-out');
        $$('[id]', clone).forEach((x) => x.removeAttribute('id'));
        clone.removeAttribute('data-stage'); clone.removeAttribute('data-key');
        holder.appendChild(clone); th.appendChild(holder);
        b.appendChild(th);
        b.insertAdjacentHTML('beforeend', `<div class="lb"><b>${String(i + 1).padStart(2, '0')}</b><span>${(s.dataset.title || '').trim().slice(0, 60)}</span></div>`);
        b.addEventListener('click', () => { closeGrid(); show(i); });
        grid.appendChild(b);
      });
    }
    grid.classList.add('on');
    thumbs().forEach((b, i) => { b.classList.toggle('cur', i === cur); const th = $('.th', b), k = th.clientWidth / 1920; $('.th>div', b).style.transform = `scale(${k})`; });
    thumbs()[cur].scrollIntoView({ block: 'center' });
    thumbs()[cur].focus({ preventScroll: true });
  }
  const closeGrid = () => grid.classList.remove('on');

  /* ---------- "Go to" pill while typing a slide number ---------- */
  const goto = $('#goto');
  const showGoto = () => { goto.querySelector('b').textContent = typed; goto.classList.toggle('on', !!typed); };

  /* ---------- Keyboard and click ---------- */
  addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input,textarea,select')) return;
    if (grid.classList.contains('on')) { if (e.key === 'Escape' || e.key === 'g' || e.key === 'G') closeGrid(); return; }
    const k = e.key;
    if (['ArrowRight', 'PageDown', ' ', 'ArrowDown'].includes(k)) { e.preventDefault(); next(); }
    else if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(k)) { e.preventDefault(); prev(); }
    else if (k === 'Home') show(0);
    else if (k === 'End') show(slides.length - 1);
    else if (k === 'g' || k === 'G') openGrid();
    else if (k === 'f' || k === 'F') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); }
    else if (/^[0-9]$/.test(k)) { typed = (typed + k).slice(-2); clearTimeout(window.__tt); window.__tt = setTimeout(() => { typed = ''; showGoto(); }, 1800); showGoto(); }
    else if (k === 'Enter' && typed) { show(+typed - 1); typed = ''; showGoto(); }
    else if (k === 'Escape' && typed) { typed = ''; showGoto(); }
  });
  // Click on the slide background = next (left 15% = previous). Buttons and links keep their own click.
  deck.addEventListener('click', (e) => {
    if (e.target.closest('button,a,input')) return;
    if (e.clientX < innerWidth * 0.15) prev(); else next();
  });
  $('#nav [data-nav="prev"]').addEventListener('click', prev);
  $('#nav [data-nav="next"]').addEventListener('click', next);
  $('#nav [data-nav="grid"]').addEventListener('click', openGrid);

  /* ---------- Idle: hide cursor and controls while presenting ---------- */
  let idle;
  const wake = () => {
    document.body.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => document.body.classList.add('idle'), 2200);
  };
  addEventListener('mousemove', wake);
  addEventListener('keydown', () => { clearTimeout(idle); document.body.classList.add('idle'); });

  /* ---------- Tours: camera, spotlight, tap and pin around each screenshot; step number and dots on the caption ---------- */
  $$('[data-tour]', deck).forEach((tour) => {
    const steps = $$('.tstep', tour);
    steps.forEach((st, n) => {
      // A step has one screenshot, or two in a tour pair (panel and phone): each gets its own camera.
      $$('.tshot', st).forEach((shot) => {
        const img = $('img', shot);
        if (!img || $('.tcam', shot)) return;
        const cam = document.createElement('div'); cam.className = 'tcam';
        cam.appendChild(img);
        cam.insertAdjacentHTML('beforeend', `<i class="tfocus" aria-hidden="true"></i><i class="ttap" aria-hidden="true"></i><b class="tpin" aria-hidden="true">${n + 1}</b>`);
        // A step's label (data-mark: «Nuevo», «Cambia»…) hangs on its spotlight, inside the camera so it zooms with it.
        if (st.dataset.mark) {
          const mark = document.createElement('b'); mark.className = 'tmark'; mark.setAttribute('aria-hidden', 'true');
          mark.textContent = st.dataset.mark; cam.appendChild(mark);
        }
        shot.appendChild(cam);
      });
      const cap = $('.tcap', st);
      if (cap && !$('.tnum', cap)) {
        const dots = steps.map((_, k) => `<i class="${k < n ? 'past' : k === n ? 'on' : ''}"></i>`).join('');
        cap.insertAdjacentHTML('afterbegin', `<div class="tnum"><span>Paso ${n + 1} de ${steps.length}</span><span class="tdots" aria-hidden="true">${dots}</span></div>`);
        if (st.dataset.mark) {
          const chip = document.createElement('span'); chip.className = 'tchip'; chip.textContent = st.dataset.mark;
          $('.tnum', cap).prepend(chip);
        }
        [...cap.children].forEach((c, k) => c.style.setProperty('--k', k));
      }
    });
  });

  /* ---------- Autoplay: the deck plays itself, like a recorded demo ---------- */
  const pill = document.createElement('div'); pill.id = 'playing'; pill.setAttribute('role', 'status'); pill.setAttribute('aria-live', 'polite');
  document.body.appendChild(pill);
  let playing = false, playTimer;
  const FRAG_MS = 4200, SLIDE_MS = 6000;
  function delay() {
    const s = slides[cur], hidden = frags(s).filter((f) => !f.classList.contains('is-in'));
    if (hidden.length) return +hidden[0].dataset.ms || FRAG_MS;
    return +s.dataset.ms || SLIDE_MS;
  }
  function tick() {
    clearTimeout(playTimer);
    if (!playing) return;
    playTimer = setTimeout(() => {
      const s = slides[cur], left = frags(s).some((f) => !f.classList.contains('is-in'));
      if (!left && cur >= slides.length - 1) { stopPlay(); return; }
      next(); tick();
    }, delay());
  }
  function paintPlay() {
    pill.innerHTML = playing ? '<i></i>Reproduciendo · <kbd>P</kbd> o cualquier tecla para detener' : '';
    pill.classList.toggle('on', playing);
    $$('[data-play]').forEach((b) => { b.setAttribute('aria-pressed', String(playing)); const l = $('span', b); if (l) l.textContent = playing ? 'Detener recorrido' : 'Reproducir recorrido'; });
  }
  function startPlay() { playing = true; paintPlay(); tick(); }
  function stopPlay() { if (!playing) return; playing = false; clearTimeout(playTimer); paintPlay(); }
  const togglePlay = () => (playing ? stopPlay() : startPlay());
  $$('[data-play]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); togglePlay(); }));
  addEventListener('keydown', (e) => { if (e.key === 'p' || e.key === 'P') { e.preventDefault(); e.stopImmediatePropagation(); togglePlay(); } else if (!/^[mMnN]$/.test(e.key)) stopPlay(); }, true);
  addEventListener('pointerdown', (e) => { if (!e.target.closest('[data-play],[data-nav="sound"],[data-nav="music"]')) stopPlay(); }, true);

  /* ---------- Sound: small cues synthesized on the fly (Web Audio, no files, works offline) ----------
     The sound follows what moves: it listens to the animations of the slide in view and gives each kind its cue —
     a whoosh when the slide changes (deeper on a change of background), a tick per fragment, a soft pop per piece of
     a map, a bell on a human gate, a blip when a packet leaves, a thud when something collides, a bonk when a contract
     rejects a packet, a stamp at each station of a belt, keys while a command types itself, a tock when a card or a
     commit lands, a chime when a regression fixes the rule, and in a tour a soft zoom and a tap on each step.
     A deck's own visual sounds through data-sfx="cue[@keyframes]" (cues: the keys of `cues` below).
     Loops sound twice per visit, then go quiet.
     M (or the speaker button) turns all sound on and off, and the choice is remembered on this computer.
     <body data-sound="off"> starts a deck muted. Browsers only allow sound after the first key or click.
     Music: <body data-music="calm"> adds a quiet ambient bed under the cues — a slow pad over four chords and a few
     loose bells in a soft room, generated on the fly (never the same twice, no file, no rights). N (or the note
     button) turns only the music on and off, also remembered. The music never plays while the sound is off. */
  const sound = (() => {
    const KEY = 'leonstyle-sound', MKEY = 'leonstyle-music';
    const hasMusic = !!document.body.dataset.music && document.body.dataset.music !== 'off';
    let on = document.body.dataset.sound !== 'off', musicOn = hasMusic;
    try {
      const v = localStorage.getItem(KEY); if (v) on = v === 'on';
      const m = localStorage.getItem(MKEY); if (m && hasMusic) musicOn = m === 'on';
    } catch (e) { /* storage blocked: session only */ }
    let ctx = null, out = null, noise = null, loops = new WeakMap();
    const last = {};
    function boot() {
      if (ctx || !on) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 4;
      out = ctx.createGain(); out.gain.value = 0.55;
      out.connect(comp); comp.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      music.boot(comp);
    }
    const live = () => on && ctx && ctx.state === 'running' && !document.hidden;
    function env(g, t, a, peak, dec) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
    }
    // A pitched voice: oscillator from f0 to f1, attack a, decay dec, optional lowpass.
    function tone(type, f0, f1, peak, dec, { at = 0, a = 0.005, lp } = {}) {
      const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + dec);
      env(g, t, a, peak, dec);
      let node = o;
      if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; o.connect(f); node = f; }
      node.connect(g); g.connect(out); o.start(t); o.stop(t + a + dec + 0.05);
    }
    // A breath of filtered noise: the filter sweeps from f0 to f1.
    function air(type, f0, f1, q, peak, a, dec, at = 0) {
      const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise; f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + a + dec);
      env(g, t, a, peak, dec);
      s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.4); s.stop(t + a + dec + 0.05);
    }
    const cues = {
      wipe: (back) => air('bandpass', back ? 2400 : 260, back ? 260 : 2400, 0.9, 0.32, 0.2, 0.45),
      fade: (back) => air('bandpass', back ? 1700 : 650, back ? 650 : 1700, 1.3, 0.14, 0.06, 0.26),
      carry: () => air('bandpass', 900, 1250, 2.2, 0.07, 0.05, 0.2),
      frag: () => { tone('sine', 1320, 990, 0.1, 0.09); tone('triangle', 2640, 2640, 0.02, 0.05); },
      pop: (f = 760) => tone('sine', f, f * 0.62, 0.13, 0.11),
      core: () => { tone('sine', 392, 300, 0.22, 0.34); tone('sine', 784, 620, 0.05, 0.24); },
      gate: () => { tone('triangle', 1046, 1046, 0.08, 0.5); tone('sine', 1568, 1568, 0.04, 0.38); },
      zip: () => air('bandpass', 500, 2200, 3, 0.04, 0.25, 0.35),
      blip: () => tone('sine', 1760, 1480, 0.035, 0.06),
      hit: () => {
        tone('sine', 150, 55, 0.5, 0.35); air('lowpass', 900, 200, 0.7, 0.28, 0.003, 0.18);
        tone('sawtooth', 110, 104, 0.06, 0.42, { lp: 700 }); tone('sawtooth', 117, 110, 0.06, 0.42, { lp: 700 });
      },
      reject: () => { tone('square', 240, 150, 0.05, 0.16, { lp: 1200 }); tone('sine', 180, 120, 0.16, 0.14); },
      stamp: () => { air('highpass', 3000, 3000, 0.7, 0.1, 0.002, 0.03); tone('sine', 520, 440, 0.14, 0.12, { at: 0.01 }); },
      keys: (n, step) => { for (let i = 0; i < n; i++) air('highpass', 2600 + Math.random() * 1600, 2400, 0.9, 0.03 + Math.random() * 0.025, 0.001, 0.025, i * step); },
      line: () => tone('sine', 2093, 2093, 0.025, 0.04),
      tree: () => tone('triangle', 880, 880, 0.045, 0.12),
      drop: () => { tone('sine', 330, 230, 0.18, 0.12); air('bandpass', 1800, 1200, 1.5, 0.04, 0.002, 0.04); },
      catch: () => { tone('sine', 1175, 1175, 0.06, 0.07); tone('sine', 880, 880, 0.06, 0.1, { at: 0.08 }); },
      swap: () => [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.08, 0.42, { at: i * 0.07 })),
      // Tour and deck-own visuals
      zoom: () => air('bandpass', 380, 1100, 1.4, 0.045, 0.35, 0.5),
      tap: () => { tone('sine', 1500, 1050, 0.09, 0.05); air('highpass', 4200, 4200, 0.8, 0.05, 0.001, 0.02); },
      sign: () => { for (let i = 0; i < 9; i++) air('bandpass', 2600 + Math.random() * 2200, 1800 + Math.random() * 900, 2.2, 0.03 + Math.random() * 0.025, 0.02, 0.07 + Math.random() * 0.05, i * 0.11); },
      chime: () => { tone('triangle', 1318.5, 1318.5, 0.07, 0.9); tone('sine', 1975.5, 1975.5, 0.04, 1.1, { at: 0.09 }); tone('sine', 659.3, 659.3, 0.05, 0.8); },
      ding: () => { tone('sine', 1174.7, 1174.7, 0.08, 0.35); tone('sine', 1568, 1568, 0.08, 0.6, { at: 0.12 }); },
      soft: () => tone('sine', 620, 560, 0.08, 0.16),
      rise: () => [440, 554.4, 659.3].forEach((f, i) => tone('sine', f, f, 0.06, 0.3, { at: i * 0.06 })),
      tock: () => { tone('sine', 900, 700, 0.1, 0.06); air('bandpass', 2400, 1600, 2, 0.03, 0.001, 0.03); },
      // Tour pair: something crosses from one door to the other (a glide that lands on a soft bell)
      cross: () => { air('bandpass', 420, 1500, 2.4, 0.05, 0.3, 0.55); tone('sine', 987.8, 987.8, 0.05, 0.4, { at: 0.95 }); },
    };
    // The same cue never piles up: within its gap (ms) a second one is dropped.
    const GAP = { pop: 55, core: 200, gate: 90, zip: 400, blip: 260, line: 90, tree: 70, drop: 60, stamp: 200, frag: 60, catch: 120, tap: 120, zoom: 300, sign: 900, chime: 250, ding: 250, soft: 70, rise: 200, tock: 60, cross: 400 };
    function play(name, ...args) {
      if (!live() || !cues[name]) return;
      const t = performance.now();
      if (t - (last[name] || 0) < (GAP[name] ?? 40)) return;
      last[name] = t;
      cues[name](...args);
    }

    /* Music: a pad that breathes through four chords, a few loose bells, all through a soft room (convolver) */
    const music = (() => {
      let bus = null, room = null, timer = null, nextAt = 0, chord = 0, bellAt = 0;
      const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
      // Dmaj9 → Bm9 → Gmaj9 → Asus2: wide voicings, no leading tones, nothing that asks to resolve.
      const CHORDS = [[38, 50, 54, 57, 61, 64], [35, 47, 50, 54, 57, 61], [31, 43, 47, 50, 54, 57], [33, 45, 50, 52, 57, 59]];
      const BELLS = [74, 76, 78, 81, 83, 86, 88]; // D major pentatonic, upper octave
      const BAR = 9.5, FADE = 3.5;
      function boot(dest) {
        if (!hasMusic || bus) return;
        bus = ctx.createGain(); bus.gain.value = 0.0001;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
        room = ctx.createConvolver();
        const len = ctx.sampleRate * 4.5, ir = ctx.createBuffer(2, len, ctx.sampleRate);
        for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
        room.buffer = ir;
        const wet = ctx.createGain(); wet.gain.value = 0.85;
        const dry = ctx.createGain(); dry.gain.value = 0.35;
        bus.connect(lp); lp.connect(dry); lp.connect(room); room.connect(wet);
        dry.connect(dest); wet.connect(dest);
        if (musicOn) start();
      }
      function pad(t, notes) {
        notes.forEach((m, i) => {
          [-4, 4].forEach((cents) => {
            const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
            o.type = i < 2 ? 'sine' : 'triangle'; o.frequency.value = hz(m); o.detune.value = cents;
            f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1100, t + BAR / 2); f.frequency.linearRampToValueAtTime(600, t + BAR + FADE);
            const peak = (i < 2 ? 0.05 : 0.026);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(peak, t + FADE);
            g.gain.setValueAtTime(peak, t + BAR - 0.2);
            g.gain.linearRampToValueAtTime(0.0001, t + BAR + FADE);
            o.connect(f); f.connect(g); g.connect(bus); o.start(t); o.stop(t + BAR + FADE + 0.1);
          });
        });
      }
      function bell(t, m) {
        const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = hz(m); o2.type = 'sine'; o2.frequency.value = hz(m) * 2.01;
        const g2 = ctx.createGain(); g2.gain.value = 0.18;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
        o.connect(g); o2.connect(g2); g2.connect(g); g.connect(bus);
        o.start(t); o2.start(t); o.stop(t + 3.3); o2.stop(t + 3.3);
      }
      // A lookahead scheduler: every second it lays down whatever falls in the next few seconds.
      function schedule() {
        if (!ctx || document.hidden) return;
        const now = ctx.currentTime;
        while (nextAt < now + 4) {
          pad(nextAt, CHORDS[chord % CHORDS.length]);
          chord++; nextAt += BAR;
        }
        while (bellAt < now + 4) {
          if (Math.random() < 0.7) bell(bellAt, BELLS[Math.floor(Math.random() * BELLS.length)]);
          bellAt += 2.4 + Math.random() * 3.6;
        }
      }
      function start() {
        if (!bus || timer) return;
        const now = ctx.currentTime;
        nextAt = Math.max(nextAt, now + 0.1); bellAt = Math.max(bellAt, now + 2.5);
        bus.gain.cancelScheduledValues(now); bus.gain.setValueAtTime(Math.max(bus.gain.value, 0.0001), now);
        bus.gain.linearRampToValueAtTime(1, now + 4);
        schedule(); timer = setInterval(schedule, 1000);
      }
      function stop() {
        if (!bus || !timer) return;
        clearInterval(timer); timer = null;
        const now = ctx.currentTime;
        bus.gain.cancelScheduledValues(now); bus.gain.setValueAtTime(bus.gain.value, now);
        bus.gain.linearRampToValueAtTime(0.0001, now + 1.6);
        nextAt = now + 1.6; bellAt = now + 1.6;
      }
      return { boot, start, stop, get ready() { return !!bus; } };
    })();

    const inView = (el) => { const s = el.closest && el.closest('.slide'); return !!s && s === slides[cur]; };
    function onAnim(e) {
      const el = e.target;
      if (!live() || !inView(el)) return;
      const n = e.animationName;
      if (e.type === 'animationiteration') {
        const c = (loops.get(el) || 0) + 1; loops.set(el, c);
        if (c > 1) return;
      }
      // A deck's own visual names its cue: data-sfx="cue" or "cue@keyframes"
      const sfx = el.dataset && el.dataset.sfx;
      if (sfx) {
        if (e.type === 'animationend') return;
        const [name, only] = sfx.split('@');
        if (!only || only === n) play(name);
        return;
      }
      if (e.type === 'animationend') { if (n === 'sort-drop' || n === 'gl-drop') play('drop'); return; }
      const map = el.closest('.sysmap');
      switch (n) {
        case 'pop-in': case 'sm-in':
          if (!map) return;
          if (el.classList.contains('sm-z--core')) play('core');
          else if (el.classList.contains('sm-gate')) play('gate');
          else play('pop', el.classList.contains('sm-chip') ? 1100 : 760);
          break;
        case 'draw-line': if (map && !el.classList.contains('sm-w--thin')) play('zip'); break;
        case 'sm-run': case 'sm-run-full': play('blip'); break;
        case 'sm-hit': play('hit'); break;
        case 'sm-bounce': {
          const ms = parseFloat(getComputedStyle(el).animationDuration) * 1000 * 0.55;
          setTimeout(() => inView(el) && play('reject'), ms);
          break;
        }
        case 'sm-stamp': play('stamp'); break;
        case 'term-type': {
          const c = Math.min(60, parseInt(getComputedStyle(el).getPropertyValue('--c'), 10) || 20);
          play('keys', c, 0.04);
          break;
        }
        case 'term-line': play('line'); break;
        case 'tree-in': play('tree'); break;
        case 'sieve-catch': play('catch'); break;
        case 'tour-cam': play('zoom'); break;
        case 'tour-cross-p2a': case 'tour-cross-a2p': play('cross'); break;
        case 'tour-cross-cut': play('reject'); break;
        case 'tour-tap': {
          // The ring lands at 30% of its run: that is the moment the finger touches.
          const ms = parseFloat(getComputedStyle(el).animationDuration) * 1000 * 0.3;
          if (getComputedStyle(el).getPropertyValue('--notap').trim() !== '1') setTimeout(() => inView(el) && play('tap'), ms);
          break;
        }
        default:
      }
    }
    ['animationstart', 'animationiteration', 'animationend'].forEach((t) => deck.addEventListener(t, onAnim));
    // The first key or click wakes the audio (browser rule); it runs before the deck moves, so that move already sounds.
    const wakeAudio = () => { boot(); if (ctx && on && ctx.state === 'suspended') ctx.resume(); };
    addEventListener('keydown', wakeAudio, true);
    addEventListener('pointerdown', wakeAudio, true);
    // Speaker button (all sound) and, in a deck with music, the note button; keys M and N.
    const nav = $('#nav');
    let btn = null, mbtn = null;
    if (nav) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.dataset.nav = 'sound';
      btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="w" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/><path class="x" d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
      nav.appendChild(btn);
      btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
      if (hasMusic) {
        mbtn = document.createElement('button');
        mbtn.type = 'button'; mbtn.dataset.nav = 'music';
        mbtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5V6l10-2v11.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/><path class="x" d="M4 4l16 16"/></svg>';
        nav.appendChild(mbtn);
        mbtn.addEventListener('click', (e) => { e.stopPropagation(); toggleMusic(); });
      }
    }
    const note = document.createElement('div'); note.id = 'soundnote'; note.setAttribute('role', 'status'); note.setAttribute('aria-live', 'polite');
    document.body.appendChild(note);
    let noteTimer;
    function say(html) { note.innerHTML = html; note.classList.add('on'); clearTimeout(noteTimer); noteTimer = setTimeout(() => note.classList.remove('on'), 1800); }
    function paint(speak) {
      if (btn) { btn.setAttribute('aria-pressed', String(on)); btn.setAttribute('aria-label', on ? 'Apagar el sonido' : 'Encender el sonido'); }
      if (mbtn) { const m = on && musicOn; mbtn.setAttribute('aria-pressed', String(m)); mbtn.setAttribute('aria-label', m ? 'Apagar la música' : 'Encender la música'); }
      if (speak === 'sound') say(on ? 'Sonido encendido · <kbd>M</kbd> para apagarlo' : 'Sonido apagado · <kbd>M</kbd> para encenderlo');
      if (speak === 'music') say(on && musicOn ? 'Música encendida · <kbd>N</kbd> para apagarla' : 'Música apagada · <kbd>N</kbd> para encenderla');
    }
    function toggle() {
      on = !on;
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* storage blocked */ }
      if (on) { boot(); if (ctx) ctx.resume(); if (musicOn) music.start(); } else if (ctx) { music.stop(); setTimeout(() => !on && ctx.suspend(), 1700); }
      paint('sound');
      if (on) setTimeout(() => play('frag'), 60);
    }
    function toggleMusic() {
      if (!hasMusic) return;
      // The note button also wakes a muted deck: asking for music is asking for sound.
      if (!on) { musicOn = true; try { localStorage.setItem(MKEY, 'on'); } catch (e) { /* storage blocked */ } toggle(); paint('music'); return; }
      musicOn = !musicOn;
      try { localStorage.setItem(MKEY, musicOn ? 'on' : 'off'); } catch (e) { /* storage blocked */ }
      boot();
      if (musicOn) music.start(); else music.stop();
      paint('music');
    }
    addEventListener('keydown', (e) => {
      if (e.target.closest && e.target.closest('input,textarea,select')) return;
      if (e.key === 'm' || e.key === 'M') toggle();
      else if (e.key === 'n' || e.key === 'N') toggleMusic();
    });
    // A hidden tab goes quiet: the music stops scheduling and the context sleeps until the tab comes back.
    document.addEventListener('visibilitychange', () => {
      if (!ctx || !on) return;
      if (document.hidden) ctx.suspend(); else ctx.resume();
    });
    const help = $('#help');
    if (help && !help.textContent.includes('sonido')) help.insertAdjacentHTML('beforeend', ' · <kbd>M</kbd> sonido');
    if (help && hasMusic && !help.textContent.includes('música')) help.insertAdjacentHTML('beforeend', ' · <kbd>N</kbd> música');
    paint();
    return {
      slide(tx, back) { if (tx === 'wipe') play('wipe', back); else if (tx === 'carry') play('carry'); else if (tx === 'fade') play('fade', back); },
      frag(f) {
        const own = f.dataset.sfxIn || (f.querySelector('[data-sfx-in]') || {}).dataset?.sfxIn;
        if (own) play(own);
        else if (f.matches('[data-swap]') || f.querySelector('[data-swap]')) play('swap');
        else if (!f.matches('.tstep')) play('frag');
      },
      reset() { loops = new WeakMap(); },
    };
  })();

  /* ---------- Start ---------- */
  fit();
  const start = Math.max(1, parseInt(location.hash.slice(1), 10) || 1) - 1;
  cur = -1;
  show(start);
  requestAnimationFrame(() => document.body.classList.add('ready'));
  const help = $('#help'); help.classList.add('on'); setTimeout(() => help.classList.remove('on'), 4500);
  wake();
  window.__deck = { show, next, prev, get cur() { return cur; }, slides, play: startPlay, stop: stopPlay };
})();
