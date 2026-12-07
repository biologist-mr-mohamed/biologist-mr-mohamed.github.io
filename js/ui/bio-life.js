/* js/ui/bio-life.js | الحياة الحيوية: كائنات شاشة التحميل وخلفية المنصة | الإصدار 5.0.0 */

// ==== 1. الثوابت ====
const SPRITE_URL = '/assets/icons/bio-sprite.svg';
const SVG_NS = 'http://www.w3.org/2000/svg';
const PRELOADER_ID = 'app-preloader';
const PROGRESS_BAR_ID = 'preloader-progress';

const FPS_FULL = 30;
const FPS_BACKGROUND = 18;
const FPS_LOW = 15;
const COLOR_REFRESH_MS = 1500;
const RESIZE_DEBOUNCE_MS = 250;
const ENTER_STAGGER_S = 0.11;

// ==== 2. توزيع الكائنات ====
const LAYOUT = Object.freeze({
  preloader: {
    wide: [
      { kind: 'helix', x: 10, y: 50, h: 64, r: 2.6, tilt: -9, depth: 'near' },
      { kind: 'bacteria', x: 79, y: 25, s: 17, rot: 16, depth: 'near', tint: 'a' },
      { kind: 'cell', x: 87, y: 68, s: 14, rot: 0, depth: 'mid', tint: 'a' },
      { kind: 'molecule', x: 27, y: 20, s: 9.5, rot: 8, depth: 'mid', tint: 'b', spin: 90 },
      { kind: 'bacteria', x: 21, y: 80, s: 9, rot: -38, depth: 'far', tint: 'b', low: true },
      { kind: 'cell', x: 66, y: 85, s: 7, rot: 0, depth: 'far', tint: 'b', low: true },
      { kind: 'molecule', x: 70, y: 13, s: 6, rot: -20, depth: 'far', tint: 'a', spin: 70, low: true }
    ],
    tall: [
      { kind: 'helix', x: 10, y: 50, h: 42, r: 3.4, tilt: -4, depth: 'near' },
      { kind: 'bacteria', x: 76, y: 15, s: 26, rot: 18, depth: 'near', tint: 'a' },
      { kind: 'molecule', x: 24, y: 12, s: 16, rot: 8, depth: 'mid', tint: 'b', spin: 90 },
      { kind: 'cell', x: 80, y: 85, s: 24, rot: 0, depth: 'mid', tint: 'a' },
      { kind: 'bacteria', x: 26, y: 88, s: 14, rot: -38, depth: 'far', tint: 'b', low: true }
    ],
    motes: 14
  },
  background: {
    wide: [
      { kind: 'bacteria', x: 18, y: 76, s: 11, rot: 14, depth: 'mid', tint: 'a', pass: { dist: 46, dur: 95, delay: -30 } },
      { kind: 'bacteria', x: 84, y: 38, s: 8, rot: 150, depth: 'far', tint: 'b', pass: { dist: 40, dur: 120, delay: -70 }, low: true },
      { kind: 'bacteria', x: 38, y: 8, s: 22, rot: 28, depth: 'near', tint: 'a', pass: { dist: 52, dur: 150, delay: -90 }, low: true },
      { kind: 'cell', x: 91, y: 80, s: 16, rot: 0, depth: 'mid', tint: 'a' },
      { kind: 'cell', x: 14, y: 20, s: 9, rot: 0, depth: 'far', tint: 'b', low: true },
      { kind: 'molecule', x: 74, y: 91, s: 9, rot: 10, depth: 'mid', tint: 'b', spin: 100 },
      { kind: 'molecule', x: 47, y: 5, s: 7, rot: -15, depth: 'far', tint: 'a', spin: 80, low: true }
    ],
    tall: [
      { kind: 'bacteria', x: 22, y: 78, s: 17, rot: 14, depth: 'mid', tint: 'a', pass: { dist: 60, dur: 100, delay: -30 } },
      { kind: 'cell', x: 88, y: 84, s: 22, rot: 0, depth: 'mid', tint: 'a' },
      { kind: 'molecule', x: 80, y: 10, s: 14, rot: 10, depth: 'far', tint: 'b', spin: 100, low: true },
      { kind: 'bacteria', x: 70, y: 40, s: 12, rot: 150, depth: 'far', tint: 'b', pass: { dist: 50, dur: 130, delay: -60 }, low: true }
    ]
  }
});

// ==== 3. حالة الوحدة ====
const state = {
  started: false,
  symbols: null,
  quality: 'full',
  reduced: false,
  systemReduced: false,
  tall: false,
  live: false,
  progress: 0,
  plScene: null,
  bgLayer: null,
  helices: new Set(),
  observers: [],
  resizeTimer: null,
  loading: null
};

// ==== 4. أدوات مساعدة ====
function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function makeEl(tag, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  return el;
}

function setVars(el, vars) {
  Object.entries(vars).forEach(([key, value]) => el.style.setProperty(key, value));
}

const FX_STORAGE_KEY = 'biologist_fx_mode';

function readFxMode() {
  try {
    const value = localStorage.getItem(FX_STORAGE_KEY);
    return value === 'light' || value === 'off' ? value : 'auto';
  } catch (_e) {
    return 'auto';
  }
}

function applyFxMode(mode) {
  const root = document.documentElement;
  const fx = mode === 'light' || mode === 'off' ? mode : 'auto';
  state.quality = fx === 'light' ? 'low' : detectQuality();
  state.reduced = fx === 'off' || state.systemReduced;
  root.dataset.blFx = fx;
  root.dataset.blQuality = state.quality;
  root.dataset.blMotion = state.reduced ? 'reduced' : 'full';
  if (state.reduced || document.hidden) Ticker.stop();
  else Ticker.start();
}

function detectQuality() {
  const nav = navigator;
  const lowMemory = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2;
  const lowCores = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2;
  const saveData = Boolean(nav.connection && nav.connection.saveData);
  return lowMemory || lowCores || saveData ? 'low' : 'full';
}

function isTallViewport() {
  return window.innerWidth / Math.max(1, window.innerHeight) < 0.85 && window.innerWidth < 900;
}

function vminPx() {
  return Math.min(window.innerWidth, window.innerHeight) / 100;
}

// ==== 5. تحميل السبرايت ====
async function loadSymbols() {
  if (state.symbols) return state.symbols;
  if (state.loading) return state.loading;

  state.loading = (async () => {
    try {
      const res = await fetch(SPRITE_URL, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const doc = new DOMParser().parseFromString(await res.text(), 'image/svg+xml');
      if (doc.querySelector('parsererror')) throw new Error('SVG parse error');
      doc.querySelectorAll('script, foreignObject').forEach((n) => n.remove());

      const map = new Map();
      doc.querySelectorAll('symbol').forEach((sym) => map.set(sym.id, sym));
      state.symbols = map;
      return map;
    } catch (err) {
      console.warn('[BioLife] تعذر تحميل سبرايت الكائنات:', err.message);
      state.symbols = new Map();
      return state.symbols;
    }
  })();

  return state.loading;
}

// ==== 6. بناء الكائنات ====
function mark(el, className) {
  if (el) el.classList.add(className);
}

const PART_TAGGERS = {
  bacteria(art) {
    const k = [...art.children];
    mark(k[0], 'bl-tail');
    mark(k[1], 'bl-pili');
    mark(k[2], 'bl-shell');
    mark(k[3], 'bl-core');
    mark(k[4], 'bl-dots');
    mark(k[5], 'bl-nucleoid');
  },
  cell(art) {
    const k = [...art.children];
    mark(k[0], 'bl-membrane');
    mark(k[1], 'bl-membrane');
    mark(k[4], 'bl-vesicles');
    mark(k[5], 'bl-er');
    mark(k[6], 'bl-nucleus');
  },
  molecule(art) {
    const k = [...art.children];
    mark(k[0], 'bl-dashes');
    let n = 0;
    [k[2], k[3], k[4]].forEach((group) => {
      if (!group) return;
      group.querySelectorAll('circle').forEach((c) => {
        c.classList.add('bl-node');
        c.style.setProperty('--n', String(n++));
      });
    });
  }
};

function buildSvg(kind, symbol) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', symbol.getAttribute('viewBox') || '0 0 512 512');
  svg.setAttribute('class', 'bl-svg');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('aria-hidden', 'true');

  const art = document.createElementNS(SVG_NS, 'g');
  art.setAttribute('class', 'bl-art');
  [...symbol.children].forEach((node) => art.appendChild(document.importNode(node, true)));
  svg.appendChild(art);

  PART_TAGGERS[kind]?.(art);
  return svg;
}

function buildCreature(spec, index, symbols) {
  const symbol = symbols.get(spec.kind);
  if (!symbol) return null;

  const rot = spec.rot || 0;
  const el = makeEl('div', `bl-c bl-c--${spec.kind}`);
  el.dataset.depth = spec.depth || 'mid';
  if (spec.tint) el.dataset.tint = spec.tint;

  const vars = {
    '--x': `${spec.x}%`,
    '--y': `${spec.y}%`,
    '--s': `${spec.s}vmin`,
    '--rot': `${rot}deg`,
    '--en': `${(index * ENTER_STAGGER_S).toFixed(2)}s`,
    '--dly': `${(-(index * 2.3)).toFixed(1)}s`
  };

  if (spec.spin) vars['--spin'] = `${spec.spin}s`;

  const drift = makeEl('div', 'bl-drift');
  const sway = makeEl('div', 'bl-sway');

  if (spec.pass) {
    const heading = ((spec.kind === 'bacteria' ? -45 : 0) + rot) * (Math.PI / 180);
    vars['--tx'] = `${(Math.cos(heading) * spec.pass.dist).toFixed(2)}vmin`;
    vars['--ty'] = `${(Math.sin(heading) * spec.pass.dist).toFixed(2)}vmin`;
    vars['--pass-dur'] = `${spec.pass.dur}s`;
    vars['--dly'] = `${spec.pass.delay}s`;
    el.classList.add('bl-c--pass');
  }

  setVars(el, vars);
  sway.appendChild(buildSvg(spec.kind, symbol));
  drift.appendChild(sway);
  el.appendChild(drift);
  return el;
}

// ==== 7. حلزون DNA (Canvas) ====
const Ticker = (() => {
  let raf = 0;

  function loop(ts) {
    raf = requestAnimationFrame(loop);
    state.helices.forEach((helix) => {
      const fps = state.quality === 'low' ? FPS_LOW : helix.fps;
      if (ts - helix.lastDraw < 1000 / fps - 2) return;
      helix.lastDraw = ts;
      helix.tick(ts);
    });
  }

  function start() {
    if (raf || state.reduced || document.hidden || !state.helices.size) return;
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  return { start, stop };
})();

class Helix {
  constructor(canvas, spec, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.spec = spec;
    this.followProgress = Boolean(options.followProgress);
    this.speed = spec.speed ?? 0.9;
    this.fps = options.followProgress ? FPS_FULL : FPS_BACKGROUND;
    this.lastDraw = 0;
    this.active = false;
    this.colors = { a: '#1976d2', b: '#00bcd4', alpha: 1 };
    this.colorsAt = 0;
    this.t0 = performance.now();
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.radius = 0;
    this.pitch = 0;
  }

  layout() {
    const R = Math.max(10, this.spec.r * vminPx());
    const bead = Math.max(2.6, R * 0.2);
    const w = Math.ceil(R * 2 + bead * 5);
    const h = Math.round((this.spec.h / 100) * window.innerHeight);

    this.radius = R;
    this.bead = bead;
    this.pitch = R * 7.4;
    this.w = w;
    this.h = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    const c = this.canvas;
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    c.width = Math.round(w * this.dpr);
    c.height = Math.round(h * this.dpr);
    this.draw(performance.now());
  }

  readColors() {
    const style = getComputedStyle(this.canvas);
    const a = style.getPropertyValue('--bl-a').trim();
    const b = style.getPropertyValue('--bl-b').trim();
    const alpha = parseFloat(style.getPropertyValue('--bl-helix-alpha'));
    if (a) this.colors.a = a;
    if (b) this.colors.b = b;
    this.colors.alpha = Number.isFinite(alpha) ? alpha : 1;
  }

  start() {
    this.active = true;
    state.helices.add(this);
    Ticker.start();
  }

  stop() {
    this.active = false;
    state.helices.delete(this);
    if (!state.helices.size) Ticker.stop();
  }

  tick(ts) {
    if (!this.canvas.isConnected) {
      this.stop();
      return;
    }
    this.draw(ts);
  }

  litAt(y) {
    if (!this.followProgress) return 1;
    const fromBottom = (1 - y / this.h) * 100;
    const k = Math.min(1, Math.max(0, (state.progress - fromBottom) / 9));
    return 0.16 + 0.84 * k;
  }

  draw(ts) {
    const { ctx, w, h, radius: R, pitch, bead, dpr } = this;
    if (!ctx || !w || !h) return;
    if (!this.colorsAt || ts - this.colorsAt > COLOR_REFRESH_MS) {
      this.readColors();
      this.colorsAt = ts;
    }

    const phase = state.reduced ? 0.6 : ((ts - this.t0) / 1000) * this.speed;
    const cx = w / 2;
    const step = state.quality === 'low' || !this.followProgress ? 8 : 5;
    const TAU = Math.PI * 2;
    const { a: colA, b: colB, alpha } = this.colors;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';

    const pts = [];
    for (let y = 0; y <= h; y += step) {
      const theta = (y / pitch) * TAU + phase;
      pts.push({ y, c: Math.cos(theta), s: Math.sin(theta), lit: this.litAt(y) });
    }

    const strands = [
      { sign: 1, col: colA },
      { sign: -1, col: colB }
    ];

    const drawBackbone = (front) => {
      strands.forEach(({ sign, col }) => {
        ctx.strokeStyle = col;
        for (let i = 1; i < pts.length; i++) {
          const p0 = pts[i - 1];
          const p1 = pts[i];
          const z = sign * ((p0.s + p1.s) / 2);
          if ((z >= 0) !== front) continue;
          const depth = (z + 1) / 2;
          ctx.globalAlpha = alpha * p1.lit * (0.26 + 0.64 * depth);
          ctx.lineWidth = bead * (0.5 + 0.55 * depth);
          ctx.beginPath();
          ctx.moveTo(cx + sign * R * p0.c, p0.y);
          ctx.lineTo(cx + sign * R * p1.c, p1.y);
          ctx.stroke();
        }
      });
    };

    const rungGap = pitch / 9;
    const rungs = [];
    for (let y = rungGap / 2; y < h; y += rungGap) {
      const theta = (y / pitch) * TAU + phase;
      rungs.push({ y, c: Math.cos(theta), s: Math.sin(theta), lit: this.litAt(y) });
    }

    const drawBeads = (front) => {
      rungs.forEach((r) => {
        strands.forEach(({ sign, col }) => {
          const z = sign * r.s;
          if ((z >= 0) !== front) return;
          const depth = (z + 1) / 2;
          ctx.globalAlpha = alpha * r.lit * (0.35 + 0.65 * depth);
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(cx + sign * R * r.c, r.y, bead * (0.62 + 0.62 * depth), 0, TAU);
          ctx.fill();
        });
      });
    };

    drawBackbone(false);
    drawBeads(false);

    ctx.lineWidth = Math.max(1, bead * 0.38);
    rungs.forEach((r) => {
      const len = Math.abs(r.c);
      if (len < 0.06) return;
      const x1 = cx + R * r.c;
      const x2 = cx - R * r.c;
      const g = ctx.createLinearGradient(x1, r.y, x2, r.y);
      g.addColorStop(0, colA);
      g.addColorStop(1, colB);
      ctx.strokeStyle = g;
      ctx.globalAlpha = alpha * r.lit * (0.22 + 0.4 * len);
      ctx.beginPath();
      ctx.moveTo(x1, r.y);
      ctx.lineTo(x2, r.y);
      ctx.stroke();
    });

    drawBackbone(true);
    drawBeads(true);
    ctx.globalAlpha = 1;
  }
}

function buildHelix(spec, index, options) {
  const canvas = makeEl('canvas', 'bl-helix');
  canvas.dataset.depth = spec.depth || 'mid';
  canvas.setAttribute('aria-hidden', 'true');
  setVars(canvas, {
    '--x': `${spec.x}%`,
    '--y': `${spec.y}%`,
    '--tilt': `${spec.tilt || 0}deg`,
    '--en': `${(index * ENTER_STAGGER_S).toFixed(2)}s`
  });
  const helix = new Helix(canvas, spec, options);
  return { canvas, helix };
}

// ==== 8. بناء المشاهد ====
function pickLayout(scene) {
  const set = LAYOUT[scene][state.tall ? 'tall' : 'wide'];
  return state.quality === 'low' ? set.filter((spec) => !spec.low) : set;
}

function buildMotes(count) {
  const rand = mulberry32(20261205);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const m = makeEl('i', 'bl-mote');
    setVars(m, {
      '--x': `${(rand() * 100).toFixed(1)}%`,
      '--y': `${(10 + rand() * 85).toFixed(1)}%`,
      '--m': `${(2 + rand() * 4.5).toFixed(1)}px`,
      '--t': `${(7 + rand() * 8).toFixed(1)}s`,
      '--dl': `${(-rand() * 12).toFixed(1)}s`
    });
    if (rand() > 0.55) m.dataset.tint = 'b';
    frag.appendChild(m);
  }
  return frag;
}

async function renderScene(container, sceneKey, options = {}) {
  const symbols = await loadSymbols();
  if (!container.isConnected) return;

  [...state.helices].forEach((h) => {
    if (container.contains(h.canvas)) h.stop();
  });
  container.textContent = '';

  const specs = pickLayout(sceneKey);
  const frag = document.createDocumentFragment();
  const newHelices = [];

  if (options.lens) {
    ['bl-lens bl-lens--ring', 'bl-lens bl-lens--dash', 'bl-lens bl-lens--ticks'].forEach((cls) => {
      frag.appendChild(makeEl('span', cls));
    });
    const motes = LAYOUT.preloader.motes;
    if (motes && state.quality === 'full') frag.appendChild(buildMotes(motes));
  }

  specs.forEach((spec, index) => {
    if (spec.kind === 'helix') {
      const { canvas, helix } = buildHelix(spec, index, { followProgress: Boolean(options.followProgress) });
      frag.appendChild(canvas);
      newHelices.push(helix);
      return;
    }
    const el = buildCreature(spec, index, symbols);
    if (el) frag.appendChild(el);
  });

  container.appendChild(frag);
  newHelices.forEach((helix) => {
    helix.layout();
    if (options.autoStart) helix.start();
  });
  container._helices = newHelices;
}

function ensureBackgroundLayer() {
  if (state.bgLayer && state.bgLayer.isConnected) return state.bgLayer;
  const layer = makeEl('div', 'bio-life');
  layer.id = 'bio-life';
  layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<div class="bl-scene bl-scene--bg"></div>';

  const anchor = document.querySelector('.animated-background');
  if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(layer, anchor.nextSibling);
  else document.body.prepend(layer);

  state.bgLayer = layer;
  return layer;
}

async function buildBackground() {
  const layer = ensureBackgroundLayer();
  const scene = layer.querySelector('.bl-scene--bg');
  await renderScene(scene, 'background', { autoStart: false });
  if (state.live) startBackground();
}

function startBackground() {
  const layer = state.bgLayer;
  if (!layer) return;
  const scene = layer.querySelector('.bl-scene--bg');
  (scene?._helices || []).forEach((helix) => helix.start());
  requestAnimationFrame(() => layer.classList.add('is-live'));
}

async function buildPreloaderScene(preloader) {
  const host = preloader.querySelector('.pl-ambient');
  if (!host) return;

  const scene = makeEl('div', 'bl-scene bl-scene--pl');
  scene.setAttribute('aria-hidden', 'true');
  host.appendChild(scene);
  state.plScene = scene;

  await renderScene(scene, 'preloader', { lens: true, followProgress: true, autoStart: true });
}

// ==== 9. المراقبون والدورة ====
function observePreloader(preloader) {
  const goLive = () => {
    if (state.live) return;
    state.live = true;
    startBackground();
    window.setTimeout(disposePreloaderScene, 1200);
  };

  const check = () => {
    const cls = preloader.classList;
    if (cls.contains('preloader-fade-out') || cls.contains('preloader-hidden')) goLive();
    if (preloader.dataset.preloaderState === 'error') disposePreloaderScene();
  };

  const mo = new MutationObserver(check);
  mo.observe(preloader, { attributes: true, attributeFilter: ['class', 'data-preloader-state'] });
  state.observers.push(mo);
  check();

  const bar = document.getElementById(PROGRESS_BAR_ID);
  if (bar) {
    const sync = () => {
      const value = parseFloat(bar.style.getPropertyValue('--pl-progress'));
      if (!Number.isFinite(value)) return;
      state.progress = value;
      if (state.reduced) state.plScene?._helices?.forEach((h) => h.draw(performance.now()));
    };
    const progressObserver = new MutationObserver(sync);
    progressObserver.observe(bar, { attributes: true, attributeFilter: ['style'] });
    state.observers.push(progressObserver);
    sync();
  }
}

function disposePreloaderScene() {
  const scene = state.plScene;
  if (!scene) return;
  (scene._helices || []).forEach((h) => h.stop());
  scene.remove();
  state.plScene = null;
}

function handleVisibility() {
  document.documentElement.classList.toggle('bl-paused', document.hidden);
  if (document.hidden) Ticker.stop();
  else Ticker.start();
}

function handleResize() {
  clearTimeout(state.resizeTimer);
  state.resizeTimer = setTimeout(() => {
    const tall = isTallViewport();
    if (tall !== state.tall) {
      state.tall = tall;
      if (state.plScene) renderScene(state.plScene, 'preloader', { lens: true, followProgress: true, autoStart: true });
      if (state.bgLayer) buildBackground();
      return;
    }
    state.helices.forEach((h) => h.layout());
    if (state.reduced) state.helices.forEach((h) => h.draw(performance.now()));
  }, RESIZE_DEBOUNCE_MS);
}

// ==== 10. الواجهة العامة ====
export function initBioLife() {
  if (state.started) return;
  state.started = true;

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  state.systemReduced = motionQuery.matches;
  state.tall = isTallViewport();
  applyFxMode(readFxMode());

  motionQuery.addEventListener('change', (e) => {
    state.systemReduced = e.matches;
    applyFxMode(readFxMode());
  });

  if (window.EventBus && typeof window.EventBus.on === 'function') {
    window.EventBus.on('settings:fx-changed', (detail) => applyFxMode(detail && detail.mode));
  }

  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('resize', handleResize, { passive: true });

  const preloader = document.getElementById(PRELOADER_ID);
  buildBackground();

  if (preloader && !preloader.classList.contains('preloader-hidden')) {
    buildPreloaderScene(preloader);
    observePreloader(preloader);
  } else {
    state.live = true;
  }
}

export function destroyBioLife() {
  Ticker.stop();
  state.helices.clear();
  state.observers.forEach((o) => o.disconnect());
  state.observers = [];
  document.removeEventListener('visibilitychange', handleVisibility);
  window.removeEventListener('resize', handleResize);
  disposePreloaderScene();
  state.bgLayer?.remove();
  state.bgLayer = null;
  state.started = false;
  state.live = false;
}

// ==== 11. البدء التلقائي ====
function autoStart() {
  try {
    initBioLife();
  } catch (err) {
    console.warn('[BioLife] تعذر التشغيل:', err);
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoStart, { once: true });
  } else {
    autoStart();
  }
}

export default { initBioLife, destroyBioLife };
