/* js/core/router.js | نظام التوجيه وإدارة صفحات SPA (انتقالات انسيابية: تحضير مسبق + تبديل ذري) | الإصدار 5.0.0 */

// ==== 1. استيراد الأنظمة المركزية ====
import { getCurrentUser, isTeacher, isModerator } from './session.js';
import { EventBus } from './event-bus.js';

// ==== 2. تكوين المسارات ====
export const ROUTES_CONFIG = {
  home: {
    path: '/',
    file: '/views/home/home.html',
    script: '/views/home/home.js',
    css: '/views/home/home.css',
    requiresAuth: false,
    redirectIfLoggedIn: false,
    title: 'الرئيسية',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'home',
    swipeEnabled: true,
    exact: true,
    prefetch: true
  },
  login: {
    path: '/login',
    file: '/views/auth/login.html',
    script: '/views/auth/auth.js',
    css: '/views/auth/auth.css',
    requiresAuth: false,
    redirectIfLoggedIn: true,
    title: 'تسجيل الدخول',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'auth',
    swipeEnabled: false,
    exact: true,
    prefetch: false
  },
  register: {
    path: '/register',
    file: '/views/auth/register.html',
    script: '/views/auth/auth.js',
    css: '/views/auth/auth.css',
    requiresAuth: false,
    redirectIfLoggedIn: true,
    title: 'إنشاء حساب',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'auth',
    swipeEnabled: false,
    exact: true,
    prefetch: false
  },
  'not-found': {
    path: '/404',
    file: '/views/error/404.html',
    script: '/views/error/404.js',
    css: '/views/error/404.css',
    requiresAuth: false,
    redirectIfLoggedIn: false,
    title: 'الصفحة غير موجودة',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'not-found',
    swipeEnabled: false,
    exact: true,
    prefetch: false
  },
  profile: {
    path: '/profile',
    file: '/views/profile/profile.html',
    script: '/views/profile/profile.js',
    css: '/views/profile/profile.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'الملف الشخصي',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'profile',
    swipeEnabled: true,
    exact: true,
    prefetch: true
  },
  settings: {
    path: '/settings',
    file: '/views/settings/settings.html',
    script: '/views/settings/settings.js',
    css: '/views/settings/settings.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'الإعدادات',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'settings',
    swipeEnabled: false,
    exact: true,
    prefetch: false
  },
  lessons: {
    path: '/lessons',
    file: '/views/lessons/lessons.html',
    script: '/views/lessons/lessons.js',
    css: '/views/lessons/lessons.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'الدروس',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'lessons',
    swipeEnabled: true,
    exact: true,
    prefetch: true
  },
  'lesson-view': {
    path: '/lesson/:id',
    file: '/views/lessons/lesson-view.html',
    script: '/views/lessons/lessons.js',
    css: '/views/lessons/lessons.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'عرض الدرس',
    initFunction: 'initLessonViewPage',
    cleanupFunction: 'cleanupLessonViewPage',
    pageType: 'lessons',
    swipeEnabled: false,
    exact: false,
    prefetch: true
  },
  exams: {
    path: '/exams',
    file: '/views/exams/exams.html',
    script: '/views/exams/exams.js',
    css: '/views/exams/exams.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'الامتحانات',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'exams',
    swipeEnabled: true,
    exact: true,
    prefetch: true
  },
  'exam-view': {
    path: '/exam/:id',
    file: '/views/exams/exam-view.html',
    script: '/views/exams/exams.js',
    css: '/views/exams/exams.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'أداء الامتحان',
    initFunction: 'initExamViewPage',
    cleanupFunction: 'cleanupExamViewPage',
    pageType: 'exams',
    swipeEnabled: false,
    exact: false,
    prefetch: true
  },
  dashboard: {
    path: '/dashboard',
    file: '/views/dashboard/dashboard.html',
    script: '/views/dashboard/dashboard.js',
    css: '/views/dashboard/dashboard.css',
    requiresAuth: true,
    requiresAdmin: true,
    restrictToModerator: true,
    redirectIfLoggedIn: false,
    title: 'لوحة التحكم',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'dashboard',
    swipeEnabled: false,
    exact: true,
    prefetch: true
  },
  modDashboard: {
  path: '/mod-dashboard',
  file: '/views/dashboard/dashboard.html',
  script: '/views/dashboard/dashboard.js',
  css: '/views/dashboard/dashboard.css',
  requiresAuth: true,
  requiresAdmin: true,
  title: 'لوحة المشرف',
  initFunction: 'initializePage',
  cleanupFunction: 'cleanupPage',
  pageType: 'dashboard',
  exact: true,
  prefetch: true
},
  groups: {
    path: '/groups',
    file: '/views/groups/groups.html',
    script: '/views/groups/groups.js',
    css: '/views/groups/groups.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'المجموعات',
    initFunction: 'initGroupsPage',
    cleanupFunction: 'cleanupGroupsPage',
    pageType: 'groups',
    swipeEnabled: true,
    exact: true,
    prefetch: true
  },
  'group-view': {
    path: '/group/:id',
    file: '/views/groups/group-view.html',
    script: '/views/groups/groups.js',
    css: '/views/groups/groups.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'عرض المجموعة',
    initFunction: 'initGroupViewPage',
    cleanupFunction: 'cleanupGroupViewPage',
    pageType: 'groups',
    swipeEnabled: false,
    exact: false,
    prefetch: true
  },
  favorites: {
    path: '/favorites',
    file: '/views/saved/saved.html',
    script: '/views/saved/saved.js',
    css: '/views/saved/saved.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'الدروس المحفوظة',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'lessons',
    swipeEnabled: false,
    exact: true,
    prefetch: true
  },
  notifications: {
    path: '/notifications',
    file: '/views/notifications/notifications.html',
    script: '/views/notifications/notifications.js',
    css: '/views/notifications/notifications.css',
    requiresAuth: true,
    redirectIfLoggedIn: false,
    title: 'الإشعارات',
    initFunction: 'initializePage',
    cleanupFunction: 'cleanupPage',
    pageType: 'notifications',
    swipeEnabled: false,
    exact: true,
    prefetch: true
  }
};

// ==== 3. الحالة الداخلية ====
const routerState = {
  initialized: false,
  currentRoute: null,
  currentParams: { path: {}, query: {} },
  currentIdx: 0,
  previousRoute: null,
  navigationHistory: [],
  lastError: null,
  scrollPositions: new Map(),
  hooks: { beforeNavigate: [], afterNavigate: [] },

  styleLinks: new Map(),
  currentStylePath: null,
  htmlCache: new Map(),
  htmlPending: new Map(),
  loadedModules: new Map(),
  modulePending: new Map(),
  warmedRoutes: new Set(),

  phase: 'idle',
  currentNavToken: 0,
  viewToken: 0,
  pending: null,
  queued: null,
  initPromise: null,

  currentCleanup: null,
  currentViewContainer: null,
  cleanupFns: [],

  progressEl: null,
  progressTimer: null,
  progressCleanTimer: null,
  idleWarmHandle: null,

  debugMode: (typeof window !== 'undefined' && window.location && window.location.hostname === 'localhost')
};

const INIT_SETTLE_TIMEOUT_MS = 1200;
const PROGRESS_DELAY_MS = 160;
const STYLE_TIMEOUT_MS = 5000;

function registerCleanup(fn) {
  if (typeof fn === 'function') {
    routerState.cleanupFns.push(fn);
  }
}

async function runCleanupFns() {
  const fns = routerState.cleanupFns;
  routerState.cleanupFns = [];
  for (const fn of fns) {
    try { await fn(); } catch (e) { console.warn('⚠️ فشل تنفيذ دالة تنظيف:', e); }
  }
}

// ==== 4. دوال مساعدة ====
function resolveUrl(path) {
  if (!path) return '';
  if (path.startsWith('http')) return path;
  const base = window.location.origin.replace(/\/$/, '');
  const cleanPath = path.startsWith('/') ? path : '/' + path;
  return base + cleanPath;
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function log(...args) {
  if (routerState.debugMode) {
    console.log(...args);
  }
}

function logGroup(label, fn) {
  if (routerState.debugMode) {
    console.group(label);
    fn();
    console.groupEnd();
  } else {
    fn();
  }
}

// ==== 5. مطابقة المسار ====
function extractParams(pattern, path) {
  const patternParts = pattern.split('/');
  const pathParts = path.split('/');
  if (patternParts.length !== pathParts.length) return null;
  const params = {};
  for (let i = 0; i < patternParts.length; i++) {
    const patternPart = patternParts[i];
    const pathPart = pathParts[i];
    if (patternPart.startsWith(':')) {
      params[patternPart.slice(1)] = decodeURIComponent(pathPart);
    } else if (patternPart !== pathPart) {
      return null;
    }
  }
  return params;
}

function matchRoute(path) {
  let cleanPath = path.split('?')[0].split('#')[0];
  if (cleanPath === '' || cleanPath === '/') {
    cleanPath = '/';
  }
  for (const [name, route] of Object.entries(ROUTES_CONFIG)) {
    if (route.exact && route.path === cleanPath) {
      return { route: { ...route, name }, params: {} };
    }
  }
  for (const [name, route] of Object.entries(ROUTES_CONFIG)) {
    if (!route.exact) {
      const params = extractParams(route.path, cleanPath);
      if (params !== null) {
        return { route: { ...route, name }, params };
      }
    }
  }
  return null;
}

// ==== 6. التحقق من الصلاحيات ====
function checkAccess(route, user) {
  if (user && (route.name === 'login' || route.name === 'register')) return false;
  if (route.requiresAuth && !user) return false;
  if (route.requiresAdmin && user) {
    if (!isTeacher(user) && !isModerator(user)) return false;
  }
  if (route.restrictToModerator && user && !isModerator(user)) return false;
  if (route.redirectIfLoggedIn && user) return false;
  return true;
}

// ==== 7. نظام CSS الذكي ====
function ensureStyle(cssPath, routeName, { silent = false } = {}) {
  if (!cssPath) return Promise.resolve(null);
  const resolvedPath = resolveUrl(cssPath);

  const existing = routerState.styleLinks.get(resolvedPath);
  if (existing) {
    if (existing.link.isConnected) return existing.ready;
    routerState.styleLinks.delete(resolvedPath);
  }

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = resolvedPath;
  link.media = 'not all';
  link.setAttribute('data-route-style', routeName);

  const ready = new Promise((resolve) => {
    let settled = false;
    let timeoutId = null;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve(value);
    };

    timeoutId = setTimeout(() => {
      console.warn(`⚠️ Router: انتهت مهلة تحميل CSS "${resolvedPath}"، متابعة بدون انتظاره`);
      if (!silent && window.modals?.toast) {
        window.modals.toast('⚠️ تأخر تحميل تنسيق الصفحة، سيتم العرض بشكل مبسط', 'warning', 4000);
      }
      finish(resolvedPath);
    }, STYLE_TIMEOUT_MS);

    link.onload = () => finish(resolvedPath);
    link.onerror = () => {
      console.warn(`⚠️ Router: فشل تحميل CSS "${resolvedPath}"`);
      link.remove();
      routerState.styleLinks.delete(resolvedPath);
      if (!silent && window.modals?.toast) {
        window.modals.toast('⚠️ فشل تحميل تنسيق الصفحة، قد تظهر بشكل غير مكتمل', 'error', 4000);
      }
      finish(null);
    };
  });

  routerState.styleLinks.set(resolvedPath, { link, ready });
  document.head.appendChild(link);
  return ready;
}

function activateStyle(resolvedPath) {
  routerState.styleLinks.forEach((entry, path) => {
    const media = path === resolvedPath ? 'all' : 'not all';
    if (entry.link.media !== media) entry.link.media = media;
  });
  routerState.currentStylePath = resolvedPath || null;
}

// ==== 8. تحميل HTML مع التخزين المؤقت ====
async function loadHTML(url) {
  const resolved = resolveUrl(url);
  if (routerState.htmlCache.has(resolved)) {
    return routerState.htmlCache.get(resolved);
  }
  if (routerState.htmlPending.has(resolved)) {
    return routerState.htmlPending.get(resolved);
  }

  const request = (async () => {
    const response = await fetch(resolved, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
    const html = await response.text();
    if (routerState.htmlCache.size > 30) {
      const firstKey = routerState.htmlCache.keys().next().value;
      routerState.htmlCache.delete(firstKey);
    }
    routerState.htmlCache.set(resolved, html);
    return html;
  })().finally(() => routerState.htmlPending.delete(resolved));

  routerState.htmlPending.set(resolved, request);
  return request;
}

// ==== 9. تحميل الوحدات ====
async function loadScript(url, retries = 3, delay = 500) {
  const resolved = resolveUrl(url);
  if (routerState.loadedModules.has(resolved)) {
    return routerState.loadedModules.get(resolved);
  }
  if (routerState.modulePending.has(resolved)) {
    return routerState.modulePending.get(resolved);
  }

  const request = (async () => {
    let lastError = null;
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        let fetchUrl = resolved;
        if (routerState.debugMode) {
          fetchUrl += (fetchUrl.includes('?') ? '&' : '?') + `t=${Date.now()}`;
        }
        const module = await import(fetchUrl);
        routerState.loadedModules.set(resolved, module);
        log(`📦 Router: تم تحميل "${url}" (محاولة ${attempt}/${retries})`);
        return module;
      } catch (err) {
        lastError = err;
        log(`⚠️ فشل تحميل "${url}" (${attempt}/${retries})`, err.message);
        if (attempt < retries) await new Promise(r => setTimeout(r, delay * attempt));
      }
    }
    throw new Error(`فشل تحميل "${url}" بعد ${retries} محاولات: ${lastError.message}`);
  })().finally(() => routerState.modulePending.delete(resolved));

  routerState.modulePending.set(resolved, request);
  return request;
}

// ==== 10. مؤشر التقدم وحالات الخطأ ====
function getProgressEl() {
  if (routerState.progressEl && routerState.progressEl.isConnected) return routerState.progressEl;
  const el = document.createElement('div');
  el.className = 'router-progress';
  el.setAttribute('aria-hidden', 'true');
  const bar = document.createElement('div');
  bar.className = 'router-progress__bar';
  el.appendChild(bar);
  document.body.appendChild(el);
  routerState.progressEl = el;
  return el;
}

function startProgress() {
  clearTimeout(routerState.progressTimer);
  clearTimeout(routerState.progressCleanTimer);
  routerState.progressTimer = setTimeout(() => {
    const el = getProgressEl();
    el.classList.remove('is-active', 'is-done');
    void el.offsetWidth;
    el.classList.add('is-active');
  }, PROGRESS_DELAY_MS);
}

function finishProgress() {
  clearTimeout(routerState.progressTimer);
  routerState.progressTimer = null;
  const el = routerState.progressEl;
  if (!el || !el.classList.contains('is-active')) return;
  el.classList.add('is-done');
  clearTimeout(routerState.progressCleanTimer);
  routerState.progressCleanTimer = setTimeout(() => {
    el.classList.remove('is-active', 'is-done');
  }, 450);
}

function showErrorState(container, error, routeName, params) {
  if (!container) return;
  const msg = error.message || 'حدث خطأ غير متوقع';
  const details = error.stack ? error.stack.split('\n')[0] : '';
  container.innerHTML = `
    <div class="router-error-page" role="alert">
      <div class="error-content">
        <i class="fas fa-exclamation-triangle error-icon"></i>
        <h2>عذراً، حدث خطأ في تحميل الصفحة</h2>
        <p class="error-message">${escapeHtml(msg)}</p>
        ${details ? `<p class="error-details"><small>${escapeHtml(details)}</small></p>` : ''}
        <div class="error-actions">
          <button class="btn btn-primary retry-btn"><i class="fas fa-redo"></i> إعادة المحاولة</button>
          <button class="btn btn-secondary home-btn"><i class="fas fa-home"></i> الرئيسية</button>
          <button class="btn btn-outline reload-btn"><i class="fas fa-sync-alt"></i> تحديث كامل</button>
        </div>
      </div>
    </div>
  `;
  container.querySelector('.retry-btn')?.addEventListener('click', () => {
    navigateTo(routeName, params, { replace: true, force: true });
  });
  container.querySelector('.home-btn')?.addEventListener('click', () => navigateTo('home', {}, { replace: true }));
  container.querySelector('.reload-btn')?.addEventListener('click', () => location.reload());
}

// ==== 11. نظام الانتقالات ====
function isDetailRoute(name) {
  return String(ROUTES_CONFIG[name]?.path || '').includes(':');
}

function getTransitionDirection(fromRoute, toRoute, options = {}) {
  if (options.direction) return options.direction;
  if (!fromRoute || fromRoute === toRoute) return 'none';
  const fromDetail = isDetailRoute(fromRoute);
  const toDetail = isDetailRoute(toRoute);
  if (fromDetail && !toDetail) return 'back';
  if (toDetail && !fromDetail) return 'forward';
  if (fromDetail && toDetail) return options.skipHistory ? 'back' : 'forward';
  return 'tab';
}

async function runExitTransition(container, pageType, direction) {
  const api = window.animations;
  EventBus.emit('pageTransitionStart', { pageType, direction: 'exit' });
  if (api && typeof api.exitPage === 'function') {
    try {
      await api.exitPage(pageType, container, direction);
    } catch (e) {
      log('⚠️ فشل حركة الخروج', e);
    }
  }
  EventBus.emit('pageTransitionEnd', { pageType, direction: 'exit' });
}

function startEnterTransition(container, pageType, direction) {
  const api = window.animations;
  EventBus.emit('pageTransitionStart', { pageType, direction: 'enter' });
  let done = Promise.resolve();
  if (api && typeof api.enterPage === 'function') {
    try {
      done = Promise.resolve(api.enterPage(pageType, container, direction)).catch((e) => {
        log('⚠️ فشل حركة الدخول', e);
      });
    } catch (e) {
      log('⚠️ فشل حركة الدخول', e);
    }
  }
  return done.then(() => {
    EventBus.emit('pageTransitionEnd', { pageType, direction: 'enter' });
  });
}

function resetPageTransition(container) {
  try { window.animations?.resetPage?.(container); } catch (_) { }
}

// ==== 12. تنظيف الصفحة الحالية ====
async function cleanupCurrentView() {
  await runCleanupFns();

  if (routerState.currentCleanup && typeof routerState.currentCleanup === 'function') {
    try { await routerState.currentCleanup(); } catch (err) { console.error('تنظيف فاشل:', err); }
    routerState.currentCleanup = null;
  }
}

// ==== 13. بناء المسار الكامل ====
function parseQueryString(search) {
  const query = {};
  new URLSearchParams(search || '').forEach((value, key) => { query[key] = value; });
  return query;
}

function paramsFromLocation(match) {
  return { path: match?.params || {}, query: parseQueryString(window.location.search) };
}

function buildPath(routeName, params) {
  const route = ROUTES_CONFIG[routeName];
  if (!route) return '/';
  let path = route.path;
  const pathParams = params.path || {};
  Object.entries(pathParams).forEach(([key, value]) => {
    if (path.includes(`:${key}`)) {
      path = path.replace(`:${key}`, encodeURIComponent(String(value)));
    }
  });
  const search = new URLSearchParams();
  Object.entries(params.query || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.append(key, value);
  });
  const queryString = search.toString();
  if (queryString) path += '?' + queryString;
  return path;
}

// ==== 14. تحميل الصفحة الأساسية ====

async function prepareView(route, routeName) {
  const [stylePath, html, module] = await Promise.all([
    ensureStyle(route.css, routeName),
    loadHTML(route.file),
    route.script ? loadScript(route.script) : Promise.resolve(null)
  ]);
  return { stylePath, html, module };
}

async function settleCurrentInit() {
  const pending = routerState.initPromise;
  if (!pending) return;
  await Promise.race([
    pending.catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, INIT_SETTLE_TIMEOUT_MS))
  ]);
  if (routerState.initPromise === pending) routerState.initPromise = null;
}

function restoreScrollPosition(key) {
  const target = routerState.scrollPositions.get(key) || 0;
  if (!target) return;
  let tries = 0;
  const attempt = () => {
    if (window.scrollY > 40) return;
    const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (maxY >= target - 2 || tries >= 30) {
      window.scrollTo({ top: Math.min(target, maxY), behavior: 'instant' });
      return;
    }
    tries += 1;
    requestAnimationFrame(attempt);
  };
  attempt();
}

function revertOptimisticNav() {
  if (routerState.currentRoute && window.navbar?.updateCurrentPage) {
    window.navbar.updateCurrentPage(routerState.currentRoute);
  }
}

function flushQueuedNavigation() {
  const queued = routerState.queued;
  if (!queued || routerState.phase === 'committing') return;
  routerState.queued = null;
  setTimeout(() => navigateTo(queued.routeName, queued.params, queued.options), 0);
}

function cancelPendingNavigation() {
  if (!routerState.pending) return;
  routerState.currentNavToken += 1;
  routerState.pending = null;
  if (routerState.phase === 'preparing') routerState.phase = 'idle';
  finishProgress();
  revertOptimisticNav();
}

function handlePrepareFailure(error, route, routeName, params, container, hadView) {
  console.error(`❌ فشل تحضير "${routeName}"`, error);
  if (route.file) routerState.htmlCache.delete(resolveUrl(route.file));
  routerState.lastError = { route: routeName, error: error.message, timestamp: Date.now() };
  routerState.pending = null;
  routerState.phase = 'idle';
  finishProgress();
  EventBus.emit('router:error', { route: routeName, error: error.message });

  if (hadView) {
    revertOptimisticNav();
    EventBus.emit('app:error', { message: `خطأ في تحميل الصفحة: ${error.message}`, silent: true, context: { route: routeName } });
    window.modals?.toast?.('تعذّر فتح الصفحة، تأكد من اتصالك وحاول مرة أخرى', 'error', 4000);
  } else {
    EventBus.emit('app:error', { message: `خطأ في تحميل الصفحة: ${error.message}`, silent: false, context: { route: routeName } });
    showErrorState(container, error, routeName, params);
  }
  flushQueuedNavigation();
}

async function loadView(routeName, params, options = {}) {
  const route = ROUTES_CONFIG[routeName];
  if (!route) return navigateTo('not-found', {}, { replace: true });

  const container = document.getElementById('app-router-view');
  if (!container) throw new Error('العنصر #app-router-view غير موجود');

  const navToken = ++routerState.currentNavToken;
  const hadView = Boolean(routerState.currentRoute);
  routerState.pending = { token: navToken, routeName, params };
  routerState.phase = 'preparing';
  routerState.currentViewContainer = container;

  for (const hook of routerState.hooks.beforeNavigate) {
    try { await hook({ route: routeName, params, options }); } catch (e) { console.log(e); }
  }

  EventBus.emit('navigationStart', { route: routeName, params, token: navToken });
  if (hadView && window.navbar?.updateCurrentPage) window.navbar.updateCurrentPage(routeName);
  startProgress();

  let prepared;
  try {
    prepared = await prepareView(route, routeName);
  } catch (error) {
    if (navToken !== routerState.currentNavToken) return;
    handlePrepareFailure(error, route, routeName, params, container, hadView);
    return;
  }
  if (navToken !== routerState.currentNavToken) {
    log(`🛑 Navigation superseded (token ${navToken})`);
    return;
  }

  routerState.phase = 'committing';
  routerState.pending = null;
  finishProgress();

  const fromRoute = routerState.currentRoute;
  const direction = getTransitionDirection(fromRoute, routeName, options);
  const fromPageType = fromRoute ? (ROUTES_CONFIG[fromRoute]?.pageType || 'default') : 'default';
  const viewToken = ++routerState.viewToken;
  let swapped = false;

  try {
    await settleCurrentInit();

    if (fromRoute) {
      const oldKey = `${fromRoute}_${JSON.stringify(routerState.currentParams)}`;
      routerState.scrollPositions.set(oldKey, window.scrollY);
      if (routerState.scrollPositions.size > 50) {
        routerState.scrollPositions.delete(routerState.scrollPositions.keys().next().value);
      }
    }

    if (hadView) await runExitTransition(container, fromPageType, direction);
    await cleanupCurrentView();

    activateStyle(prepared.stylePath);
    routerState.previousRoute = fromRoute;
    routerState.currentRoute = routeName;
    routerState.currentParams = params;
    container.setAttribute('data-route', routeName);
    container.innerHTML = prepared.html;

    let title = route.title;
    if (params.path?.id && (routeName === 'lesson-view' || routeName === 'exam-view' || routeName === 'group-view')) {
      title += ` - ${params.path.id}`;
    }
    document.title = `بيولوجست | ${title}`;

    window.scrollTo({ top: 0, behavior: 'instant' });
    commitHistory(routeName, params, options);
    routerState.currentIdx = readEntry()?.idx ?? 0;
    swapped = true;

    startEnterTransition(container, route.pageType, direction);

    const module = prepared.module;
    routerState.currentCleanup = module && module[route.cleanupFunction]
      ? () => module[route.cleanupFunction]()
      : null;
    const initFn = module ? module[route.initFunction] : null;

    routerState.phase = 'idle';
    flushQueuedNavigation();

    if (typeof initFn === 'function') {
      const initPromise = Promise.resolve().then(() => initFn(container, params));
      routerState.initPromise = initPromise;
      await initPromise;
      if (routerState.initPromise === initPromise) routerState.initPromise = null;
    }

    if (routerState.viewToken !== viewToken) return;

    if (options.skipHistory === true || direction === 'back') {
      restoreScrollPosition(`${routeName}_${JSON.stringify(params)}`);
    }

    EventBus.emit('pageChanged', { page: routeName, params, previous: fromRoute, pageType: route.pageType });

    for (const hook of routerState.hooks.afterNavigate) {
      try { await hook({ route: routeName, params, options }); } catch (e) { console.log(e); }
    }
    if (window.navbar?.updateCurrentPage) window.navbar.updateCurrentPage(routeName);
    if (window.drawer?.close) window.drawer.close(true);

    scheduleIdleWarm();

    log(`✅ Router: تم تحميل "${routeName}" بنجاح (token ${navToken})`);
  } catch (error) {
    console.error(`❌ فشل تحميل "${routeName}"`, error);
    if (route.file) routerState.htmlCache.delete(resolveUrl(route.file));
    routerState.lastError = { route: routeName, error: error.message, timestamp: Date.now() };
    EventBus.emit('router:error', { route: routeName, error: error.message });
    EventBus.emit('app:error', { message: `خطأ في تحميل الصفحة: ${error.message}`, silent: false, context: { route: routeName } });
    resetPageTransition(container);
    if (swapped) {
      if (routerState.viewToken === viewToken) showErrorState(container, error, routeName, params);
    } else {
      revertOptimisticNav();
      window.modals?.toast?.('تعذّر فتح الصفحة، حاول مرة أخرى', 'error', 4000);
    }
  } finally {
    if (routerState.phase === 'committing') routerState.phase = 'idle';
    flushQueuedNavigation();
  }
}

// ==== 15. التنقل الرئيسي ====
export async function navigateTo(routeName, params = {}, options = {}) {
  if (!ROUTES_CONFIG[routeName] && routeName !== 'not-found') {
    log(`⚠️ مسار غير معروف "${routeName}"، توجيه إلى 404`);
    return navigateTo('not-found', {}, { replace: true });
  }

  const route = { ...(ROUTES_CONFIG[routeName] || ROUTES_CONFIG['not-found']), name: routeName };
  const user = getCurrentUser();

  if (!checkAccess(route, user)) {
    if (route.requiresAuth && !user) {
      sessionStorage.setItem('biologist_intended_route', JSON.stringify({ name: routeName, params }));
      return navigateTo('login', {}, { replace: true });
    }
    if (route.redirectIfLoggedIn && user) return navigateTo('home', {}, { replace: true });
    if (route.requiresAdmin) return navigateTo('home', {}, { replace: true });
    return;
  }

  if (routerState.phase === 'committing') {
    routerState.queued = { routeName, params, options };
    return;
  }

  const newPath = buildPath(routeName, params);
  const currentPath = window.location.pathname + window.location.search;
  const isSameView = routerState.currentRoute === routeName
    && JSON.stringify(routerState.currentParams) === JSON.stringify(params);
  const isSamePage = options.skipHistory ? isSameView : currentPath === newPath;
  if (isSamePage && !options.force) {
    if (routerState.pending) cancelPendingNavigation();
    else log('ℹ️ نفس الصفحة، تجاهل التنقل');
    return;
  }

  const pending = routerState.pending;
  if (!options.force && pending && pending.routeName === routeName
      && JSON.stringify(pending.params) === JSON.stringify(params)) {
    return;
  }

  if (routeName === 'home' && !options.skipHistory && goHomeViaHistory()) return;

  routerState.navigationHistory.unshift({ route: routeName, params, timestamp: Date.now() });
  if (routerState.navigationHistory.length > 10) routerState.navigationHistory.pop();

  await loadView(routeName, params, options);
}

// ==== 16. نظام الرجوع الذكي ====

const BACK_CONFIG = {
  scrollTopThreshold: 120,
  exitHintText: 'اضغط رجوع مرة أخرى للخروج من المنصة'
};

const BACK_PARENT_ROUTES = {
  'lesson-view': 'lessons',
  'exam-view': 'exams'
};

const backState = { handlers: [], goingHome: false, goingHomeTimer: null };

function readEntry() {
  const s = history.state;
  return s && s.bio ? s : null;
}

function makeEntry(kind, idx, route, params) {
  return { bio: 1, kind, idx, route, params, timestamp: Date.now() };
}

function pushGuard(idx, route, params) {
  history.pushState(makeEntry('guard', idx + 1, route, params), '', buildPath(route, params));
}

function bootstrapHistory(route, params, path) {
  if (route === 'home') {
    history.replaceState(makeEntry('base', 0, 'home', params), '', path);
    pushGuard(0, 'home', params);
    return;
  }
  history.replaceState(makeEntry('base', 0, 'home', { path: {}, query: {} }), '', '/');
  history.pushState(makeEntry('base', 1, route, params), '', path);
  pushGuard(1, route, params);
}

function commitHistory(routeName, params, options) {
  const path = buildPath(routeName, params);
  let cur = readEntry();

  if (!cur) {
    bootstrapHistory(routeName, params, path);
    return;
  }

  if (options.skipHistory) {
    if (cur.kind === 'base') pushGuard(cur.idx, routeName, params);
    return;
  }

  if (cur.kind === 'base') {
    pushGuard(cur.idx, cur.route, cur.params);
    cur = readEntry();
  }

  const sameView = cur.route === routeName && JSON.stringify(cur.params) === JSON.stringify(params);

  if (sameView || options.replace) {
    history.replaceState(makeEntry('guard', cur.idx, routeName, params), '', path);
    return;
  }

  history.replaceState(makeEntry('base', cur.idx, routeName, params), '', path);
  pushGuard(cur.idx, routeName, params);
}

function goHomeViaHistory() {
  const cur = readEntry();
  if (!cur || cur.idx <= 0) return false;
  backState.goingHome = true;
  clearTimeout(backState.goingHomeTimer);
  backState.goingHomeTimer = setTimeout(() => { backState.goingHome = false; }, 1500);
  history.go(-cur.idx);
  return true;
}

function registerBackHandler(fn) {
  if (typeof fn !== 'function') return () => {};
  backState.handlers.push(fn);
  return () => { backState.handlers = backState.handlers.filter(h => h !== fn); };
}

function closeTopOverlay() {
  if (document.querySelector('.modals-dialog:not(.modals-dialog--hiding), .modals-bottomsheet--visible, .modals-imgpreview--visible')
      && window.modals?.closeAll) {
    window.modals.closeAll();
    return true;
  }
  const zoom = document.querySelector('.image-zoom-overlay.open');
  if (zoom) { zoom.querySelector('.image-zoom-close')?.click(); return true; }

  const search = document.getElementById('search-panel');
  if (search && search.getAttribute('aria-hidden') === 'false') {
    document.getElementById('close-search')?.click();
    return true;
  }
  const notif = document.getElementById('notifications-panel');
  if (notif && notif.getAttribute('aria-hidden') === 'false') {
    document.getElementById('notification-btn')?.click();
    return true;
  }
  const sidebar = document.getElementById('sidebar');
  if (sidebar && sidebar.getAttribute('aria-hidden') === 'false' && window.drawer?.close) {
    window.drawer.close();
    return true;
  }
  return false;
}

function rearm(base) {
  const route = routerState.currentRoute || 'home';
  const params = routerState.currentParams || { path: {}, query: {} };
  history.replaceState(makeEntry('base', base.idx, route, params), '', buildPath(route, params));
  pushGuard(base.idx, route, params);
}

function exitPlatform() {
  history.back();
  setTimeout(() => {
    const cur = readEntry();
    if (cur && cur.kind === 'base' && document.visibilityState === 'visible') {
      window.modals?.toast?.(BACK_CONFIG.exitHintText, 'info', 2500);
    }
  }, 400);
}

function handleSmartBack(base) {
  if (closeTopOverlay()) return rearm(base);

  for (const handler of [...backState.handlers].reverse()) {
    let consumed = false;
    try { consumed = handler() === true; } catch (e) { console.warn('⚠️ معالج رجوع فاشل:', e); }
    if (consumed) return rearm(base);
  }

  if (window.scrollY > BACK_CONFIG.scrollTopThreshold) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return rearm(base);
  }

  const parentRoute = BACK_PARENT_ROUTES[routerState.currentRoute];
  if (parentRoute) {
    navigateTo(parentRoute, { path: {}, query: {} }, { replace: true, force: true });
    return;
  }

  if (routerState.currentRoute !== 'home') {
    if (!goHomeViaHistory()) navigateTo('home', { path: {}, query: {} }, { replace: true, force: true });
    return;
  }

  exitPlatform();
}

// ==== 17. معالجة أحداث التنقل ====
function handlePopState(event) {
  const entry = event.state && event.state.bio ? event.state : null;
  log('↩️ popstate', entry);

  if (!entry) {
    const match = matchRoute(window.location.pathname);
    if (match) navigateTo(match.route.name, paramsFromLocation(match), { replace: true, skipHistory: true, force: true });
    else navigateTo('not-found', {}, { replace: true, force: true });
    return;
  }

  if (backState.goingHome) {
    backState.goingHome = false;
    navigateTo('home', { path: {}, query: {} }, { replace: true, skipHistory: true, force: true });
    return;
  }

  if (entry.kind === 'base') {
    handleSmartBack(entry);
    return;
  }

  const sameView = routerState.currentRoute === entry.route
    && JSON.stringify(routerState.currentParams) === JSON.stringify(entry.params);
  if (!sameView) navigateTo(entry.route, entry.params || {}, { replace: true, skipHistory: true, force: true });
}

function handleUserStateChange(detail) {
  const { action } = detail || {};
  log(`👤 تغير حالة المستخدم: ${action}`);
  if (action === 'logout') {
    const current = routerState.currentRoute;
    if (ROUTES_CONFIG[current]?.requiresAuth) navigateTo('login', {}, { replace: true });
  }
  if (action === 'login') {
    const currentRouteName = routerState.currentRoute;
    const currentRoute = ROUTES_CONFIG[currentRouteName];
    if (currentRoute && currentRoute.requiresAuth && !currentRoute.redirectIfLoggedIn) {
      log(`ℹ️ المستخدم مسجل بالفعل ونحن في صفحة محمية (${currentRouteName})، لن نعيد التوجيه`);
      return;
    }
    redirectAfterLogin();
  }
}

function isModifiedClick(e) {
  return e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}

function handleDocumentClick(e) {
  let target = e.target.closest('[data-nav-target]');
  if (target && !target.hasAttribute('disabled')) {
    if (target.tagName === 'A' && target.getAttribute('href') && isModifiedClick(e)) return;
    e.preventDefault();
    const routeName = target.getAttribute('data-nav-target');
    const params = { path: {}, query: {} };
    const idAttr = target.getAttribute('data-id');
    if (idAttr) {
      const takesPathId = String(ROUTES_CONFIG[routeName]?.path || '').includes(':id');
      if (takesPathId) params.path.id = idAttr;
      else params.query.id = idAttr;
    }
    navigateTo(routeName, params);
    return;
  }
  let anchor = e.target.closest('a');
  if (anchor && anchor.getAttribute('href')) {
    const href = anchor.getAttribute('href');
    if (anchor.target === '_blank' || isModifiedClick(e)) return;
    if (href.startsWith('http') && !href.startsWith(window.location.origin)) return;
    if (href === '#' || href.startsWith('javascript:')) return;
    if (/^(mailto|tel|sms|whatsapp):/i.test(href)) return;
    if (/\.[a-zA-Z0-9]+$/.test(href) && !href.includes('?')) return;
    e.preventDefault();
    let path = href;
    if (href.startsWith(window.location.origin)) path = href.slice(window.location.origin.length);
    const match = matchRoute(path);
    if (match) {
      const query = parseQueryString(new URL(path, window.location.origin).search);
      navigateTo(match.route.name, { path: match.params, query });
    } else navigateTo('not-found');
  }
}

// ==== 17. التحميل المسبق الذكي ====
function canWarmRoutes() {
  const conn = navigator.connection;
  if (!conn) return true;
  if (conn.saveData) return false;
  return !/(^|-)2g$/.test(conn.effectiveType || '');
}

async function warmRoute(routeName, { force = false } = {}) {
  const route = ROUTES_CONFIG[routeName];
  if (!route) return;
  if (!force && routerState.warmedRoutes.has(routeName)) return;
  if (!force && !checkAccess({ ...route, name: routeName }, getCurrentUser())) return;

  routerState.warmedRoutes.add(routeName);
  try {
    await Promise.all([
      ensureStyle(route.css, routeName, { silent: true }),
      loadHTML(route.file),
      route.script ? loadScript(route.script, 1) : Promise.resolve(null)
    ]);
  } catch (e) {
    log(`⚠️ تعذّر التحضير المسبق لـ "${routeName}"`, e);
  }
}

function handleNavIntent(e) {
  if (!canWarmRoutes()) return;
  const target = e.target && e.target.closest ? e.target.closest('[data-nav-target]') : null;
  if (!target || target.hasAttribute('disabled')) return;
  warmRoute(target.getAttribute('data-nav-target'));
}

function onIdle(fn) {
  if (typeof requestIdleCallback === 'function') return requestIdleCallback(fn, { timeout: 3000 });
  return setTimeout(fn, 1500);
}

function cancelIdle(handle) {
  if (handle === null || handle === undefined) return;
  if (typeof cancelIdleCallback === 'function') cancelIdleCallback(handle);
  clearTimeout(handle);
}

function scheduleIdleWarm() {
  if (!canWarmRoutes()) return;
  cancelIdle(routerState.idleWarmHandle);

  const step = () => {
    routerState.idleWarmHandle = null;
    if (routerState.phase !== 'idle') {
      routerState.idleWarmHandle = onIdle(step);
      return;
    }
    const candidates = new Set();
    document.querySelectorAll('[data-nav-target]').forEach((el) => {
      const name = el.getAttribute('data-nav-target');
      if (ROUTES_CONFIG[name]?.prefetch) candidates.add(name);
    });
    const next = [...candidates].find((name) => !routerState.warmedRoutes.has(name)
      && checkAccess({ ...ROUTES_CONFIG[name], name }, getCurrentUser()));
    if (!next) return;
    warmRoute(next).finally(() => {
      routerState.idleWarmHandle = onIdle(step);
    });
  };

  routerState.idleWarmHandle = onIdle(step);
}

// ==== 18. دوال مساعدة خارجية ====
export function openProfile(userId) {
  const id = userId === undefined || userId === null ? '' : String(userId).trim();
  const viewer = getCurrentUser();
  const query = id && (!viewer || String(viewer.id) !== id) ? { id } : {};
  return navigateTo('profile', { path: {}, query });
}

export function getCurrentRoute() {
  const name = routerState.currentRoute || 'home';
  const params = routerState.currentParams || { path: {}, query: {} };
  return {
    name,
    params: { ...params }
  };
}

export function getCurrentPage() {
  return routerState.currentRoute;
}

export function redirectAfterLogin() {
  const intended = sessionStorage.getItem('biologist_intended_route');
  if (intended) {
    try {
      const { name, params } = JSON.parse(intended);
      sessionStorage.removeItem('biologist_intended_route');
      navigateTo(name, params, { replace: true });
      return;
    } catch (e) {}
  }
  const user = getCurrentUser();
  if (user && isTeacher(user)) navigateTo('modDashboard', {}, { replace: true });
  else if (user && isModerator(user)) navigateTo('dashboard', {}, { replace: true });
  else navigateTo('home', {}, { replace: true });
}

export function destroyRouter() {
  window.removeEventListener('popstate', handlePopState);
  EventBus.off('userStateChanged', handleUserStateChange);
  document.removeEventListener('click', handleDocumentClick);
  document.removeEventListener('pointerover', handleNavIntent);
  document.removeEventListener('touchstart', handleNavIntent);
  document.removeEventListener('pointerdown', handleNavIntent);
  cancelIdle(routerState.idleWarmHandle);
  routerState.idleWarmHandle = null;
  clearTimeout(routerState.progressTimer);
  clearTimeout(routerState.progressCleanTimer);
  routerState.progressEl?.remove();
  routerState.progressEl = null;
  routerState.styleLinks.forEach((entry) => entry.link.remove());
  routerState.styleLinks.clear();
  routerState.initialized = false;
  routerState.phase = 'idle';
  routerState.pending = null;
  routerState.queued = null;
  routerState.initPromise = null;
  routerState.htmlCache.clear();
  routerState.htmlPending.clear();
  routerState.loadedModules.clear();
  routerState.modulePending.clear();
  routerState.warmedRoutes.clear();
  routerState.currentStylePath = null;
  routerState.currentRoute = null;
  routerState.currentParams = { path: {}, query: {} };
  routerState.currentCleanup = null;
  log('🧹 Router: تم التنظيف الكامل');
}

// ==== 19. التهيئة الرئيسية ====
export async function initializeRouter() {
  if (routerState.initialized) {
    log('⚠️ Router سبق تهيئته');
    return true;
  }

  logGroup('🚀 Router v5.0.0: بدء التهيئة...', () => {
    log('بيئة التطوير:', routerState.debugMode ? 'نشطة' : 'غير نشطة');
  });

  try {
    window.addEventListener('popstate', handlePopState);
    EventBus.on('userStateChanged', handleUserStateChange);
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('pointerover', handleNavIntent, { passive: true });
    document.addEventListener('touchstart', handleNavIntent, { passive: true });
    document.addEventListener('pointerdown', handleNavIntent, { passive: true });

window.router = {
      navigateTo,
      getCurrentRoute,
      getCurrentPage,
      redirectAfterLogin,
      openProfile,
      goBack: () => history.back(),
      goForward: () => history.forward(),
      refresh: () => {
        if (routerState.currentRoute) {
          return navigateTo(routerState.currentRoute, routerState.currentParams, { replace: true, force: true });
        }
      },
      getHistory: () => [...routerState.navigationHistory],
      clearCache: () => {
        routerState.htmlCache.clear();
        routerState.warmedRoutes.clear();
        log('🧹 Cache cleared');
      },
      destroy: destroyRouter,
      preloadRoute: (routeName) => warmRoute(routeName, { force: true }),
      registerCleanup: registerCleanup,
      registerBackHandler
    };

    const user = getCurrentUser();
    const intended = sessionStorage.getItem('biologist_intended_route');
    let currentMatch = matchRoute(window.location.pathname);
    if (!currentMatch) {
  log('⚠️ لم يتم التعرف على المسار الحالي، التوجيه إلى home');
  currentMatch = matchRoute('/');
  if (!currentMatch) {
    await loadView('not-found', {}, { replace: true });
    return;
  }
}
    let intendedRoute = null;
    if (intended) {
      try {
        intendedRoute = JSON.parse(intended);
      } catch (_) {
        sessionStorage.removeItem('biologist_intended_route');
      }
    }
    if (intendedRoute && !user && ROUTES_CONFIG[intendedRoute.name] && !ROUTES_CONFIG[intendedRoute.name].requiresAuth) {
      await loadView(intendedRoute.name, intendedRoute.params || {}, { replace: true });
    }
    else if (currentMatch && checkAccess(currentMatch.route, user)) {
      await loadView(currentMatch.route.name, paramsFromLocation(currentMatch), { replace: true });
    }
    else {
      if (currentMatch?.route.requiresAuth && !user) {
        sessionStorage.setItem('biologist_intended_route', JSON.stringify({
          name: currentMatch.route.name,
          params: paramsFromLocation(currentMatch)
        }));
        await loadView('login', {}, { replace: true });
      }
      else if (currentMatch?.route.redirectIfLoggedIn && user) {
        await loadView('home', {}, { replace: true });
      }
      else {
        await loadView('not-found', {}, { replace: true });
      }
    }

    routerState.initialized = true;
    EventBus.emit('routerInitialized', { timestamp: Date.now() });
    log('✅ Router v5.0.0 جاهز (Smart Merge)');
    return true;
  } catch (error) {
    console.error('❌ فشل تهيئة Router', error);
    return false;
  }
}

// ==== 20. تصدير الواجهة العامة ====
export default {
  initialize: initializeRouter,
  navigateTo,
  getCurrentRoute,
  getCurrentPage,
  redirectAfterLogin,
  openProfile,
  destroy: destroyRouter
};
