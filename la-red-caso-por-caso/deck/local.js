/* ============================================================
   DataWing — the deck's own visuals (loaded after deck/deck.js). No dependencies; works from file://.
   Colors never live here: every shape carries a class and deck/local.css paints it with tokens.

   3D grid map (svg.dw-map[data-map=NAME], skeleton written by _src/mapa.py, geometry in media/red-data.js):
   - a perspective camera over the relief (km, z exaggerated); the regions lie on the floor, the 220/400 kV lines
     and the substations sit on the relief, the Canaries go flat in an inset.
   - when its slide turns on, the camera tilts from overhead to 3D; dragging orbits it. While it moves, the svg
     carries [data-settling] so the PDF and the QA capture it at rest (contract of the skill, 1.10).
   - the resting view is drawn at load, so the overview thumbnails, the PDF and reduced motion get the 3D picture.
   ============================================================ */
(() => {
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const coarse = matchMedia('(pointer: coarse)').matches; // touch screen: phone or tablet
  const lerp = (a, b, t) => a + (b - a) * t;
  // Captures (PDF, QA under automation) show every visual at rest, like the overview: nothing runs by itself there.
  const captured = navigator.webdriver === true;

  /* ---------- 3D grid map ---------- */
  const M = window.DW_MAP;
  // Camera per map: yaw (deg, around up), pitch (deg, 0 = overhead), dist (km), target (km), focal (px), relief exaggeration.
  const CAMS = {
    red: { yaw: -10, pitch: 54, dist: 1200, tx: 60, ty: -20, f: 1420, ex: 30, cx: 800, cy: 540, from: { yaw: 0, pitch: 0 } },
    cover: { yaw: -16, pitch: 60, dist: 1100, tx: 80, ty: 20, f: 1800, ex: 32, cx: 760, cy: 520, inset: false, from: { yaw: -4, pitch: 12 } },
  };
  const INSET = { x: 150, y: 110, s: 0.34 }; // the Canaries: screen origin (top-left, free sky) and px per km

  function mapView(svg) {
    const cam = { ...CAMS[svg.dataset.map] };
    const rest = { yaw: cam.yaw, pitch: cam.pitch };
    const parts = {
      regions: $$('.dw-map-r', svg),
      relief: svg.querySelector('.dw-map-relief'),
      k220: svg.querySelector('.dw-map-kv--220'),
      k400: svg.querySelector('.dw-map-kv--400'),
      glow: svg.querySelector('.dw-map-kv--glow'),
      pulse: svg.querySelector('.dw-map-kv--pulse'),
      subs: svg.querySelector('.dw-map-subs'),
      insetBox: svg.querySelector('.dw-map-inset-box'),
    };
    const byId = new Map(M.regions.map((r) => [r.id, r]));

    const draw = (yaw, pitch, lod) => {
      const ya = (yaw * Math.PI) / 180, pa = (pitch * Math.PI) / 180;
      const cy = Math.cos(ya), sy = Math.sin(ya), cp = Math.cos(pa), sp = Math.sin(pa);
      const { dist, f, ex, tx, ty, cx: ox, cy: oy } = cam;
      const P = (x, y, zm) => {
        x -= tx; y -= ty;
        const z = (zm / 1000) * ex;
        const u = x * cy - y * sy, w = x * sy + y * cy;
        const v = w * cp + z * sp, d = dist + w * sp - z * cp;
        const k = f / d;
        return `${(ox + u * k).toFixed(1)} ${(oy - v * k).toFixed(1)}`;
      };
      const I = (x, y) => `${(INSET.x + x * INSET.s).toFixed(1)} ${(INSET.y - y * INSET.s).toFixed(1)}`;
      const line2 = (flat, inset) => {
        let s = '';
        for (let i = 0; i < flat.length; i += 2) s += (i ? 'L' : 'M') + (inset ? I(flat[i], flat[i + 1]) : P(flat[i], flat[i + 1], 0));
        return s;
      };
      const line3 = (flat, step = 1) => {
        let s = '';
        const n = flat.length / 3;
        // Every step-th point while moving (lighter frames), and always the last one so the line keeps its ends.
        for (let j = 0; j < n; j = j === n - 1 ? n : Math.min(j + step, n - 1)) {
          const i = j * 3;
          s += (j ? 'L' : 'M') + P(flat[i], flat[i + 1], flat[i + 2]);
        }
        return s;
      };
      parts.regions.forEach((el) => {
        const r = byId.get(el.dataset.id);
        el.setAttribute('d', r && (cam.inset !== false || !r.inset) ? r.rings.map((ring) => line2(ring, r.inset) + 'Z').join('') : '');
      });
      parts.relief.setAttribute('d', M.relief.map((seg) => line3(seg, lod ? 3 : 1)).join(''));
      const kv = (key) => (M.lines[key] || []).map((l) => line3(l)).join('') + (cam.inset === false ? [] : M.lines[key + 'c'] || []).map((l) => {
        const flat = []; for (let i = 0; i < l.length; i += 3) flat.push(l[i], l[i + 1]); return line2(flat, true);
      }).join('');
      parts.k220.setAttribute('d', kv('220'));
      const d400 = kv('400');
      parts.k400.setAttribute('d', d400);
      parts.glow.setAttribute('d', d400);
      parts.pulse.setAttribute('d', d400);
      parts.subs.setAttribute('d', M.subs.filter((s) => cam.inset !== false || !s[3]).map((s) => 'M' + (s[3] ? I(s[0], s[1]) : P(s[0], s[1], s[2])) + 'h0').join(''));
      const [bx, by] = I(-260, 140).split(' ').map(Number), [bx2, by2] = I(230, -100).split(' ').map(Number);
      if (cam.inset === false) parts.insetBox.setAttribute('hidden', '');
      Object.entries({ x: bx, y: by, width: bx2 - bx, height: by2 - by, rx: 10 }).forEach(([k, v]) => parts.insetBox.setAttribute(k, v));
    };

    let raf = 0, now = { ...rest };
    const go = (to, ms, done) => {
      cancelAnimationFrame(raf);
      const from = { ...now }, t0 = performance.now();
      svg.setAttribute('data-settling', '');
      const tick = (t) => {
        const k = Math.min(1, (t - t0) / ms), e = ease(k);
        now = { yaw: lerp(from.yaw, to.yaw, e), pitch: lerp(from.pitch, to.pitch, e) };
        draw(now.yaw, now.pitch, k < 1);
        if (k < 1) raf = requestAnimationFrame(tick);
        else { svg.removeAttribute('data-settling'); if (done) done(); }
      };
      raf = requestAnimationFrame(tick);
    };
    // Once landed, the camera breathes: a slow swing around the resting yaw, so the relief reads as 3D on its own.
    let drift = 0;
    const breathe = () => {
      if (reduced || captured) return;
      const t0 = performance.now();
      let last = 0;
      const tick = (t) => {
        if (t - last > 40) { // ~25 fps is plenty for a 20 s swing, and keeps the frame light
          last = t;
          now = { yaw: rest.yaw + 9 * Math.sin(((t - t0) / 22000) * Math.PI * 2), pitch: rest.pitch + 3 * Math.sin(((t - t0) / 31000) * Math.PI * 2) };
          draw(now.yaw, now.pitch, coarse); // a phone draws the swing with the light relief
        }
        drift = requestAnimationFrame(tick);
      };
      drift = requestAnimationFrame(tick);
    };
    const still = () => { cancelAnimationFrame(drift); drift = 0; };
    const enter = () => {
      still();
      if (reduced) { now = { ...rest }; draw(rest.yaw, rest.pitch, false); return; }
      now = { ...cam.from };
      draw(now.yaw, now.pitch, true);
      go(rest, 2200, breathe);
    };

    // Orbit with a drag; a click on the map never advances the slide.
    let drag = null;
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      cancelAnimationFrame(raf); still();
      drag = { x: e.clientX, y: e.clientY, yaw: now.yaw, pitch: now.pitch, moved: false };
      svg.setPointerCapture(e.pointerId);
      svg.setAttribute('data-settling', '');
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      now = { yaw: drag.yaw - dx * 0.18, pitch: Math.max(0, Math.min(66, drag.pitch + dy * 0.15)) };
      draw(now.yaw, now.pitch, true);
    });
    const release = () => {
      if (!drag) return;
      drag = null;
      draw(now.yaw, now.pitch, false);
      svg.removeAttribute('data-settling');
    };
    svg.addEventListener('pointerup', release);
    svg.addEventListener('pointercancel', release);
    svg.addEventListener('click', (e) => e.stopPropagation());
    // Double click: back to the resting camera.
    svg.addEventListener('dblclick', () => { still(); go(rest, reduced ? 1 : 900, breathe); });

    draw(rest.yaw, rest.pitch, false);
    return { enter, reset: () => { still(); cancelAnimationFrame(raf); svg.removeAttribute('data-settling'); now = { ...rest }; draw(rest.yaw, rest.pitch, false); } };
  }

  /* ---------- Dividers: a span of a transmission line, one lattice tower per section, live up to this one ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  const tower = (x) => {
    const b = 318, t = 44;
    return `M${x - 42} ${b}L${x - 13} 118L${x} ${t}L${x + 13} 118L${x + 42} ${b}` + // legs and peak
      `M${x - 74} 118H${x + 74}M${x - 58} 166H${x + 58}` + // cross-arms
      `M${x - 74} 118V136M${x + 74} 118V136M${x - 58} 166V184M${x + 58} 166V184` + // insulator strings
      `M${x - 36} 300L${x + 31} 250L${x - 27} 206L${x + 21} 166L${x - 15} 132` + // lattice
      `M${x + 36} 300L${x - 31} 250L${x + 27} 206L${x - 21} 166L${x + 15} 132`;
  };
  const span = (x1, y1, x2, y2, sag) => `M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + sag * 2} ${x2} ${y2}`;
  const dividers = $$('#deck .divider');
  dividers.forEach((d, n) => {
    const xs = dividers.map((_, k) => 200 + k * 380);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'dw-span'); svg.setAttribute('viewBox', '0 0 1920 340'); svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    let html = '';
    const ends = [-200, ...xs, 2120];
    for (let k = 0; k < ends.length - 1; k++) {
      const a = ends[k], b = ends[k + 1], live = k <= n ? ' is-live' : '';
      const wires = span(a + 74, 136, b - 74, 136, 34) + span(a + 58, 184, b - 58, 184, 30);
      html += `<path class="dw-span-wire${live}" pathLength="1" style="--k:${k}" d="${wires}"/>`;
      if (live) html += `<path class="dw-span-flow" style="--k:${k}" d="${span(a + 74, 136, b - 74, 136, 34)}"/>`;
    }
    xs.forEach((x, k) => {
      const live = k <= n ? ' is-live' : '';
      html += `<path class="dw-span-tower${live}" style="--k:${k}" d="${tower(x)}"/>`;
      html += `<text class="dw-span-n${live}" style="--k:${k}" x="${x}" y="338" text-anchor="middle">${String(k + 1).padStart(2, '0')}</text>`;
    });
    svg.innerHTML = html;
    d.insertBefore(svg, d.querySelector('.big'));
  });

  /* ---------- Start each visual when its slide turns on (never inside the overview's clones) ---------- */
  const visuals = [];
  if (M) $$('#deck svg.dw-map').forEach((svg) => visuals.push({ slide: svg.closest('.slide'), ...mapView(svg) }));

  const TOUR_MS = 3800; // time each piece of an auto tour stays lit

  /* ---------- Agenda: one drone flies the line, span by span ----------
     When a span lights (by the auto tour or by the pointer), the drone hops over the tower to that span's start and
     then flies the span along its wire for the span's time; the next span picks it up where it is, so it never jumps.
     From the last span back to the first it returns over the line in one high arc. Same geometry as the svg (tpl-vanos). */
  const SPAN_X = [0, 336, 672, 1008, 1344, 1680], WIRE_Y = 80, SAG = 26, ABOVE = 24;
  const wire = (k, t) => { // point on span k's upper wire, drone flying ABOVE it
    const x0 = SPAN_X[k] + 31.5, x2 = SPAN_X[k + 1] - 31.5, x1 = (x0 + x2) / 2, y1 = WIRE_Y + SAG;
    const u = 1 - t;
    return [u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * WIRE_Y + 2 * u * t * y1 + t * t * WIRE_Y - ABOVE];
  };
  const smooth = (t) => t * t * (3 - 2 * t);
  $$('#deck .dw-vanos[data-explore]').forEach((box) => {
    const svg = box.querySelector('.dw-vanos-svg');
    if (!svg) return;
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'dw-van-pilot');
    g.innerHTML = '<use href="#i-dw-quad" class="dw-px" x="-22" y="-11" width="44" height="22"/>';
    svg.appendChild(g);
    let pos = [-60, 40], raf = 0, last = null;
    const put = (x, y, tilt) => { pos = [x, y]; g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${tilt.toFixed(1)})`); };
    const fly = (k) => {
      cancelAnimationFrame(raf);
      g.classList.add('is-flying');
      const start = wire(k, 0), from = [...pos];
      const wrap = last !== null && k < last;
      const hopMs = reduced ? 0 : wrap ? 1300 : last === null ? 900 : 650;
      const spanMs = reduced ? 0 : Math.max(1200, TOUR_MS - hopMs - 250);
      // The hop climbs over the tower (or over the whole line when it wraps) and lands on the span's start.
      const top = Math.min(from[1], start[1]) - (wrap ? 90 : 46);
      const cx = (from[0] + start[0]) / 2;
      const t0 = performance.now();
      last = k;
      const tick = (now) => {
        const e = now - t0;
        if (e < hopMs) {
          const t = smooth(e / hopMs), u = 1 - t;
          const x = u * u * from[0] + 2 * u * t * cx + t * t * start[0], y = u * u * from[1] + 2 * u * t * top + t * t * start[1];
          put(x, y, (start[0] - from[0] > 0 ? 1 : -1) * 10 * Math.sin(Math.PI * t));
        } else {
          const t = spanMs ? Math.min(1, (e - hopMs) / spanMs) : 0.5;
          const [x, y] = wire(k, t);
          put(x, y, 6 * Math.sin(Math.PI * Math.min(1, t * 1.2)));
          if (t >= 1 || !spanMs) return;
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const land = () => { cancelAnimationFrame(raf); g.classList.remove('is-flying'); last = null; put(-60, 40, 0); };
    put(-60, 40, 0);
    let on = '';
    new MutationObserver(() => {
      const key = box.dataset.on || '';
      if (key === on) return;
      on = key;
      const k = /^v(\d)$/.exec(key);
      if (k) fly(+k[1]); else land();
    }).observe(box, { attributes: true, attributeFilter: ['data-on'] });
  });

  /* ---------- Auto tour: an explorable visual walks its pieces by itself, in a loop, while its slide is on ----------
     The presenter does not have to hover: every piece lights in turn, with its panel. A real pointer inside the visual
     pauses the walk (the presenter is pointing at something); leaving it resumes. Opt in with data-tour-auto. */
  $$('#deck [data-explore][data-tour-auto]').forEach((box) => {
    const slide = box.closest('.slide');
    const pieces = $$('[data-pick]', box).filter((p, i, all) => all.findIndex((q) => q.dataset.pick === p.dataset.pick) === i);
    let timer = 0, i = 0, held = false;
    const light = (p) => p.dispatchEvent(new PointerEvent('pointerenter'));
    const step = () => {
      if (held) return;
      light(pieces[i % pieces.length]); i++;
      box.classList.remove('dw-timing'); void box.offsetWidth; box.classList.add('dw-timing');
      timer = setTimeout(step, TOUR_MS);
    };
    const start = (delay) => { clearTimeout(timer); timer = setTimeout(step, delay); box.classList.add('dw-touring'); };
    const stop = () => { clearTimeout(timer); box.classList.remove('dw-touring', 'dw-timing'); };
    if (reduced || captured) return;
    box.addEventListener('pointermove', (e) => { if (e.isTrusted && !held) { held = true; stop(); } });
    box.addEventListener('pointerleave', (e) => { if (e.isTrusted && held) { held = false; if (slide.classList.contains('is-on')) start(1800); } });
    const rest = box.dataset.on;
    let on = false;
    const watch = () => {
      const now = slide.classList.contains('is-on');
      if (now && !on) { i = Math.max(0, pieces.findIndex((p) => p.dataset.pick === rest)); held = false; start(rest ? 2600 : 1600); }
      if (!now && on) { stop(); box.dispatchEvent(new PointerEvent('pointerleave')); }
      on = now;
    };
    new MutationObserver(watch).observe(slide, { attributes: true, attributeFilter: ['class'] });
    watch();
  });

  visuals.forEach((v) => {
    let on = v.slide.classList.contains('is-on');
    if (on) v.enter();
    new MutationObserver(() => {
      const now = v.slide.classList.contains('is-on');
      if (now && !on) v.enter();
      if (!now && on) v.reset();
      on = now;
    }).observe(v.slide, { attributes: true, attributeFilter: ['class'] });
  });

  /* ---------- Phones and tablets: the deck stays a landscape canvas, done right ----------
     The engine scales the 1920×1080 canvas into the screen but leaves the footer and the progress bar on the screen's
     edge at desktop size; on a phone they break into columns. Here they ride the canvas, at its scale. Upright, the
     slide keeps its landscape frame (an invitation to turn the phone, the controls under it); a swipe changes slide
     (on the map the finger orbits it instead). */
  const root = document.documentElement.style;
  const turn = document.createElement('div');
  turn.id = 'dw-turn';
  turn.setAttribute('aria-hidden', 'true');
  turn.innerHTML = '<svg viewBox="0 0 24 24"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M3 12a9 9 0 0 1 3-6.7M6 2.5v3h-3"/></svg>Gira el teléfono para verla en grande';
  document.body.appendChild(turn);
  const frame = () => {
    const k = Math.min(innerWidth / 1920, innerHeight / 1080);
    root.setProperty('--dw-k', k);
    root.setProperty('--dw-fx', (innerWidth - 1920 * k) / 2 + 'px');
    root.setProperty('--dw-fy', (innerHeight - 1080 * k) / 2 + 'px');
    root.setProperty('--dw-bx', (1920 * k) / innerWidth);
    document.body.classList.toggle('dw-upright', innerHeight > innerWidth * 1.1);
  };
  addEventListener('resize', frame);
  frame();
  // The engine wakes its controls on mousemove; a finger wakes them too.
  addEventListener('touchstart', () => dispatchEvent(new MouseEvent('mousemove')), { passive: true });
  const deckEl = document.getElementById('deck');
  let sx = 0, sy = 0, st = 0, swipe = false;
  deckEl.addEventListener('touchstart', (e) => {
    swipe = e.touches.length === 1 && !e.target.closest('.dw-map');
    if (!swipe) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
  }, { passive: true });
  deckEl.addEventListener('touchend', (e) => {
    if (!swipe) return;
    swipe = false;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy) && Date.now() - st < 800) (dx < 0 ? window.__deck.next : window.__deck.prev)();
  }, { passive: true });
})();
