/* views/notifications/notifications.js | نظام الإشعارات المتكامل (المخزن المركزي + اللوحة السريعة + صفحة الإشعارات) | الإصدار 5.0.0 */

// ==== 1. الاستيراد ====
import { getCurrentUser } from '/js/core/session.js';
import { EventBus }        from '/js/core/event-bus.js';
import * as Api            from '/js/core/api.js';
import { createAvatarElement } from '/js/utils/avatar.js';

// ==== 2. الثوابت والتكوين ====
const LIMITS = Api.NOTIFICATION_LIMITS || Object.freeze({ PAGE: 50, MAX_PAGE: 500, RETENTION_MS: 7_776_000_000 });

const CONFIG = Object.freeze({
  PANEL_ID:          'notifications-panel',
  TRIGGER_BTN_ID:    'notification-btn',
  CONTENT_ID:        'notifications-content',
  COUNT_CHIP_ID:     'notifications-count',
  MARK_ALL_READ_ID:  'notifications-mark-all-read',
  CLOSE_BTN_ID:      'notifications-close-btn',
  PREVIEW_COUNT:     8,
  FETCH_PAGE:        LIMITS.PAGE,
  FETCH_MAX:         LIMITS.MAX_PAGE,
  RETENTION_MS:      LIMITS.RETENTION_MS,
  SWIPE_THRESHOLD:   80,
  SHORTCUT_CODE:     'KeyN',
  PREFS_KEY:         'biologist_notif_prefs',
  LEGACY_SOUND_KEY:  'notif_sound_enabled',
  FALLBACK_POLL_MS:  60_000,
  RECONNECT_BASE_MS: 5_000,
  RECONNECT_MAX_MS:  120_000,
  TIME_REFRESH_MS:   30_000,
  WRITE_TIMEOUT_MS:  6_000,
  MIN_VALID_CLOCK_MS: 1_767_225_600_000,
  DESKTOP_QUERY:     '(min-width: 992px) and (hover: hover) and (pointer: fine)',
  LOCALE:            'ar-EG-u-nu-latn',
});

// ==== 3. أنواع الإشعارات (الأيقونة هنا واللون في CSS عبر data-type) ====
const NOTIF_ICONS = Object.freeze({
  success:   'fa-check-circle',
  info:      'fa-info-circle',
  warning:   'fa-exclamation-triangle',
  alert:     'fa-exclamation-circle',
  exam:      'fa-graduation-cap',
  lesson:    'fa-book-open',
  comment:   'fa-comment',
  like:      'fa-heart',
  complaint: 'fa-flag',
  system:    'fa-cog',
  default:   'fa-bell',
});

// ==== 4. تعريف التبويبات ====
const ALL_ROLES = ['student', 'teacher', 'moderator'];
const TABS_CONFIG = Object.freeze({
  all:         { label: 'الكل',     roles: ALL_ROLES, filter: ()  => true },
  general:     { label: 'عامة',     roles: ALL_ROLES, filter: (n) => !n.sender || n.sender === 'system' || n.sender === 'student' },
  supervisors: { label: 'المشرفين', roles: ALL_ROLES, filter: (n) => n.sender === 'moderator' },
  teachers:    { label: 'المعلمين', roles: ALL_ROLES, filter: (n) => n.sender === 'teacher' },
  complaints:  { label: 'الشكاوى',  roles: ALL_ROLES, filter: (n) => n.type === 'complaint' },
});

// ==== 5. الحالة المركزية (مصدر الحقيقة الوحيد للبيانات) ====
const state = {
  initialized:  false,
  notifications: [],
  userRole:     null,
  userId:       null,
  hasLoaded:    false,
  loadError:    null,
  fetchLimit:   CONFIG.FETCH_PAGE,
  truncated:    false,
  loadingMore:  false,
  unreadTotal:  null,
  latestMs:     0,
  purged:       false,
};

// ==== 6. مراجع عناصر لوحة الإشعارات ====
const elems = {
  panel: null, trigger: null, content: null, countChip: null,
  markAllRead: null, closeBtn: null, live: null,
};

// ==== 7. إدارة المستمعين والاشتراكات ====
let _staticAbort = null;
let _panelAbort  = null;
const _eventUnsubs = [];
const _listeners   = new Set();
let _flushScheduled = false;
let _lastCount      = null;

let _dataUnsub    = null;
let _pollTimer    = null;
let _retryTimer   = null;
let _retryAttempt = 0;
let _connectedFor = null;
let _connectToken = 0;
let _totalBusy    = false;
let _totalDirty   = false;

// ==== 8. التفضيلات ====
function readPrefs() {
  const base = { enabled: true, sound: false, mutedTypes: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG.PREFS_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        enabled:    raw.enabled !== false,
        sound:      raw.sound === true,
        mutedTypes: Array.isArray(raw.mutedTypes) ? raw.mutedTypes.filter(t => NOTIF_ICONS[t]) : [],
      };
    }
    if (localStorage.getItem(CONFIG.LEGACY_SOUND_KEY) === 'true') base.sound = true;
  } catch (_e) { }
  return base;
}

let _prefs = readPrefs();

function getPreferences() {
  return { ..._prefs, mutedTypes: [..._prefs.mutedTypes] };
}

function setPreferences(patch = {}) {
  _prefs = {
    enabled:    patch.enabled    !== undefined ? patch.enabled !== false : _prefs.enabled,
    sound:      patch.sound      !== undefined ? patch.sound === true    : _prefs.sound,
    mutedTypes: Array.isArray(patch.mutedTypes)
      ? patch.mutedTypes.filter(t => NOTIF_ICONS[t])
      : _prefs.mutedTypes,
  };
  try { localStorage.setItem(CONFIG.PREFS_KEY, JSON.stringify(_prefs)); } catch (_e) { }
  EventBus.emit('notifications:preferencesChanged', getPreferences());
  return getPreferences();
}

function shouldAlert(notif) {
  return _prefs.enabled && !_prefs.mutedTypes.includes(notif.type);
}

// ==== 9. دوال مساعدة ====

function toMs(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate   === 'function') return ts.toDate().getTime();
  if (ts.seconds) return ts.seconds * 1000;
  const n = new Date(ts).getTime();
  return Number.isNaN(n) ? 0 : n;
}

function createFormatters() {
  try {
    return {
      relative: new Intl.RelativeTimeFormat(CONFIG.LOCALE, { numeric: 'auto', style: 'short' }),
      date:     new Intl.DateTimeFormat(CONFIG.LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }),
      full:     new Intl.DateTimeFormat(CONFIG.LOCALE, { dateStyle: 'medium', timeStyle: 'short' }),
    };
  } catch (_e) {
    return {
      relative: new Intl.RelativeTimeFormat('ar', { numeric: 'auto', style: 'short' }),
      date:     new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'short', year: 'numeric' }),
      full:     new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' }),
    };
  }
}

const FORMATTERS = createFormatters();

function formatTime(ts) {
  const ms = toMs(ts);
  if (!ms) return 'الآن';
  const diff  = Math.max(0, Date.now() - ms);
  const mins  = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days  = Math.floor(diff / 86_400_000);

  if (mins  <  1) return 'الآن';
  if (mins  < 60) return FORMATTERS.relative.format(-mins, 'minute');
  if (hours < 24) return FORMATTERS.relative.format(-hours, 'hour');
  if (days  <  7) return FORMATTERS.relative.format(-days, 'day');
  return FORMATTERS.date.format(new Date(ms));
}

function normalizeRole(type) {
  return type === 'teacher' || type === 'moderator' ? type : 'student';
}

function clockTrusted() {
  return Date.now() >= CONFIG.MIN_VALID_CLOCK_MS;
}

function filterOldNotifications(list) {
  if (!clockTrusted()) return list;
  const cutoff = Date.now() - CONFIG.RETENTION_MS;
  return list.filter(n => { const ms = toMs(n.created_at); return ms === 0 || ms >= cutoff; });
}

function normalizeArabic(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim();
}

function pluralForm(count, forms) {
  if (count === 1) return forms.one;
  if (count === 2) return forms.two;
  if (count >= 3 && count <= 10) return `${count} ${forms.few}`;
  return `${count} ${forms.many}`;
}

const GROUP_FORMS = Object.freeze({
  like:    { one: 'إعجاب جديد', two: 'إعجابان جديدان', few: 'إعجابات جديدة', many: 'إعجابًا جديدًا' },
  comment: { one: 'رد جديد',    two: 'ردّان جديدان',   few: 'ردود جديدة',    many: 'ردًا جديدًا' },
});

function decorateNotification(n) {
  const actorsCount = Array.isArray(n.actors) ? n.actors.length : 0;
  if (n.group_key && actorsCount > 1) {
    return { ...n, _docIds: [n.docId], _groupCount: actorsCount };
  }
  return { ...n, _docIds: [n.docId] };
}

function groupSimilarNotifications(list) {
  const groups = new Map();
  const out    = [];

  for (const n of list) {
    const groupable = !n.group_key && (n.type === 'like' || n.type === 'comment') && n.related_lesson;
    if (!groupable) { out.push(decorateNotification(n)); continue; }

    const key = `${n.type}_${n.related_lesson}`;
    const g   = groups.get(key);
    if (!g) {
      const item = { ...n, _docIds: [n.docId], _groupCount: 1, _allRead: n.read === true, _legacyGroup: true };
      groups.set(key, item);
      out.push(item);
    } else {
      g._docIds.push(n.docId);
      g._groupCount++;
      g._allRead = g._allRead && n.read === true;
      if (toMs(n.created_at) > toMs(g.created_at)) g.created_at = n.created_at;
    }
  }

  out.forEach(item => { if (item._groupCount > 1 && item._legacyGroup) item.read = item._allRead; });
  return out;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function iconEl(iconClass) {
  const i = document.createElement('i');
  i.className = `fas ${iconClass}`;
  i.setAttribute('aria-hidden', 'true');
  return i;
}

let _audioCtx = null;
function playNotificationSound() {
  try {
    if (!_prefs.sound) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!_audioCtx) _audioCtx = new Ctx();
    if (_audioCtx.state === 'suspended') _audioCtx.resume().catch(() => {});

    const osc  = _audioCtx.createOscillator();
    const gain = _audioCtx.createGain();
    osc.connect(gain);
    gain.connect(_audioCtx.destination);
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, _audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, _audioCtx.currentTime + 0.4);
    osc.start();
    osc.stop(_audioCtx.currentTime + 0.4);
  } catch (_e) { }
}

function announce(message) {
  if (!elems.live) return;
  elems.live.textContent = '';
  requestAnimationFrame(() => { if (elems.live) elems.live.textContent = message; });
}

function showToast(msg, type = 'info') {
  if (window.modals?.toast) window.modals.toast(msg, type);
}

function confirmDialog(msg, { danger = false, confirmText = 'تأكيد', title = 'تأكيد' } = {}) {
  if (window.modals?.confirm) {
    return window.modals.confirm({
      title,
      message: msg,
      confirmText,
      type: danger ? 'danger' : 'default',
    });
  }
  return Promise.resolve(window.confirm(msg));
}

function reportResult(result, successMessage) {
  if (result?.queued) {
    showToast('سيتم الحفظ تلقائيًا عند عودة الاتصال', 'info');
    return;
  }
  if (successMessage) showToast(successMessage, 'success');
}

function localUnread() {
  return groupSimilarNotifications(state.notifications).filter(n => !n.read).length;
}

function unreadCount() {
  return state.unreadTotal ?? localUnread();
}

function canLoadRemote() {
  return state.truncated && state.fetchLimit < CONFIG.FETCH_MAX;
}

function describeError(err) {
  switch (err?.code) {
    case 'permission-denied':   return 'لا تملك صلاحية عرض الإشعارات';
    case 'failed-precondition': return 'الخدمة غير جاهزة حاليًا، حاول لاحقًا';
    case 'unavailable':         return 'لا يوجد اتصال بالخادم حاليًا';
    default:                    return 'تعذّر تحميل الإشعارات';
  }
}

function isFatalError(err) {
  return err?.code === 'permission-denied' || err?.code === 'failed-precondition';
}

// ==== 10. المخزن: القراءة والاشتراك ====

function getState() {
  return {
    userId:       state.userId,
    role:         state.userRole,
    notifications: state.notifications,
    hasLoaded:    state.hasLoaded,
    loadError:    state.loadError ? describeError(state.loadError) : null,
    loadingMore:  state.loadingMore,
    canLoadMore:  canLoadRemote(),
    unreadCount:  unreadCount(),
  };
}

function emitCount(force = false) {
  const count = unreadCount();
  if (!force && count === _lastCount) return;
  _lastCount = count;
  EventBus.emit('notifications:countChanged', { count });
}

function emitChange() {
  if (_flushScheduled) return;
  _flushScheduled = true;
  queueMicrotask(() => {
    _flushScheduled = false;
    const snapshot = getState();
    _listeners.forEach(fn => {
      try { fn(snapshot); } catch (err) { console.error('[Notifications] خطأ في مشترك:', err); }
    });
    emitCount();
  });
}

function subscribe(fn, { immediate = true } = {}) {
  if (typeof fn !== 'function') return () => {};
  _listeners.add(fn);
  if (immediate) { try { fn(getState()); } catch (err) { console.error(err); } }
  return () => _listeners.delete(fn);
}

// ==== 11. طبقة البيانات ====
const NotificationsData = (() => {

  function _fetchOptions() {
    return { limit: state.fetchLimit, since: Date.now() - CONFIG.RETENTION_MS };
  }

  function _applyData(rawList, { fromLive = false, truncated = false } = {}) {
    const list    = filterOldNotifications(rawList || []);
    const prevIds = new Set(state.notifications.map(n => n.docId));
    const newOnes = state.hasLoaded
      ? list.filter(n => !n.read && !prevIds.has(n.docId) && toMs(n.created_at) > state.latestMs)
      : [];

    state.latestMs      = list.reduce((max, n) => Math.max(max, toMs(n.created_at)), state.latestMs);
    state.notifications = list;
    state.hasLoaded     = true;
    state.loadError     = null;
    state.truncated     = truncated;
    state.loadingMore   = false;

    if (fromLive) {
      _retryAttempt = 0;
      _stopFallbackPolling();
    }

    if (truncated) _refreshTotal();
    else state.unreadTotal = null;

    emitChange();

    if (newOnes.length) {
      const count   = unreadCount();
      const audible = newOnes.filter(shouldAlert);
      if (audible.length) {
        playNotificationSound();
        announce(audible.length === 1
          ? `إشعار جديد: ${audible[0].title || ''}`
          : `${audible.length} إشعارات جديدة`);
      }
      newOnes.forEach(n => {
        EventBus.emit('newNotification', { ...n, count, _local: true });
        EventBus.emit('notifications:received', { notification: n, count });
      });
    }

    if (!state.purged) {
      state.purged = true;
      Promise.resolve()
        .then(() => Api.purgeExpiredNotifications?.(state.userId))
        .catch(() => {});
    }
  }

  async function _refreshTotal() {
    if (_totalBusy) { _totalDirty = true; return; }
    _totalBusy = true;
    const userId = state.userId;
    try {
      const total = await Api.getUnreadNotificationsCount(userId);
      if (userId !== state.userId) return;
      state.unreadTotal = state.truncated ? total : null;
      emitChange();
    } catch (err) {
      console.warn('[Notifications] تعذّر جلب العدد الكلي:', err?.message || err);
    } finally {
      _totalBusy = false;
      if (_totalDirty) { _totalDirty = false; _refreshTotal(); }
    }
  }

  function _adjustTotal(delta) {
    if (state.unreadTotal == null) return;
    state.unreadTotal = Math.max(0, state.unreadTotal + delta);
  }

  function _handleError(err) {
    console.error('[Notifications] خطأ في الجلب:', err?.code || '', err?.message || err);
    state.loadError   = err;
    state.loadingMore = false;
    if (_dataUnsub) { try { _dataUnsub(); } catch (_e) { } _dataUnsub = null; }
    emitChange();
    if (isFatalError(err)) return;
    _startFallbackPolling();
    _scheduleReconnect();
  }

  async function _fetchOnce() {
    if (!state.userId) return;
    try {
      const list = await Api.getUserNotifications(state.userId, _fetchOptions());
      _applyData(list, { truncated: list.length >= state.fetchLimit });
    } catch (err) {
      _handleError(err);
    }
  }

  function _pollTick() {
    if (!document.hidden) _fetchOnce();
  }

  function _startFallbackPolling() {
    if (_pollTimer) return;
    _pollTimer = setInterval(_pollTick, CONFIG.FALLBACK_POLL_MS);
    _fetchOnce();
  }

  function _stopFallbackPolling() {
    if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
  }

  function _scheduleReconnect() {
    if (_retryTimer || !state.userId) return;
    const delay = Math.min(CONFIG.RECONNECT_BASE_MS * 2 ** _retryAttempt, CONFIG.RECONNECT_MAX_MS);
    _retryAttempt++;
    _retryTimer = setTimeout(() => {
      _retryTimer = null;
      if (state.userId) connect(state.userId, { force: true });
    }, delay);
  }

  function connect(userId, { force = false } = {}) {
    if (!force && _connectedFor === userId && (_dataUnsub || _pollTimer)) return;
    disconnect();
    _connectedFor = userId;
    const token = ++_connectToken;

    try {
      if (typeof Api.subscribeToUserNotifications === 'function') {
        _dataUnsub = Api.subscribeToUserNotifications(
          userId,
          (list, meta) => {
            if (token === _connectToken) _applyData(list, { fromLive: true, truncated: meta?.truncated === true });
          },
          (err) => { if (token === _connectToken) _handleError(err); },
          _fetchOptions()
        );
      } else {
        _startFallbackPolling();
      }
    } catch (err) {
      _handleError(err);
    }
  }

  function disconnect() {
    _connectToken++;
    if (_dataUnsub) { try { _dataUnsub(); } catch (_e) { } _dataUnsub = null; }
    _stopFallbackPolling();
    clearTimeout(_retryTimer);
    _retryTimer   = null;
    _connectedFor = null;
  }

  function recover() {
    if (!state.userId) return;
    if (!_dataUnsub) connect(state.userId, { force: true });
  }

  function retry() {
    if (!state.userId) return;
    state.loadError = null;
    emitChange();
    connect(state.userId, { force: true });
  }

  function loadMore() {
    if (!state.userId || state.loadingMore || !canLoadRemote()) return;
    state.loadingMore = true;
    state.fetchLimit  = Math.min(state.fetchLimit + CONFIG.FETCH_PAGE, CONFIG.FETCH_MAX);
    emitChange();
    connect(state.userId, { force: true });
  }

  function onExternal() {
    if (!_dataUnsub && state.userId) _fetchOnce();
  }

  function _settle(promise) {
    let timedOut = false;
    const guarded = promise.catch(err => {
      if (!timedOut) throw err;
      console.warn('[Notifications] فشل حفظ متأخر، إعادة مزامنة:', err?.message || err);
      _fetchOnce();
      return null;
    });
    const timer = new Promise(resolve => setTimeout(() => { timedOut = true; resolve('queued'); }, CONFIG.WRITE_TIMEOUT_MS));
    return Promise.race([guarded, timer]);
  }

  async function _mutate(optimistic, request, rollback) {
    optimistic();
    emitChange();
    let outcome;
    try {
      outcome = await _settle(request());
    } catch (err) {
      rollback();
      emitChange();
      throw err;
    }
    if (state.truncated) _refreshTotal();
    return { queued: outcome === 'queued' };
  }

  function _restoreItems(items) {
    const have = new Set(state.notifications.map(n => n.docId));
    const back = items.filter(n => !have.has(n.docId));
    state.notifications = [...state.notifications, ...back]
      .sort((a, b) => toMs(b.created_at) - toMs(a.created_at));
  }

  async function markRead(docIds) {
    const ids = [...new Set(docIds)].filter(id => state.notifications.some(n => n.docId === id && !n.read));
    if (!ids.length) return { queued: false };
    const set = new Set(ids);

    return _mutate(
      () => {
        state.notifications.forEach(n => { if (set.has(n.docId)) n.read = true; });
        _adjustTotal(-ids.length);
      },
      () => (ids.length === 1 ? Api.markNotificationRead(ids[0]) : Api.markNotificationsRead(ids)),
      () => {
        state.notifications.forEach(n => { if (set.has(n.docId)) n.read = false; });
        _adjustTotal(ids.length);
      }
    );
  }

  async function markAllRead() {
    if (!unreadCount()) return { queued: false };
    const unreadIds  = new Set(state.notifications.filter(n => !n.read).map(n => n.docId));
    const prevTotal  = state.unreadTotal;

    return _mutate(
      () => {
        state.notifications.forEach(n => { n.read = true; });
        if (state.unreadTotal != null) state.unreadTotal = 0;
      },
      () => Api.markAllNotificationsRead(state.userId),
      () => {
        state.notifications.forEach(n => { if (unreadIds.has(n.docId)) n.read = false; });
        state.unreadTotal = prevTotal;
      }
    );
  }

  async function remove(docIds) {
    const ids = [...new Set(docIds)];
    if (!ids.length) return { queued: false };
    const gone    = new Set(ids);
    const removed = state.notifications.filter(n => gone.has(n.docId)).map(n => ({ ...n }));
    const unreadRemoved = removed.filter(n => !n.read).length;

    return _mutate(
      () => {
        state.notifications = state.notifications.filter(n => !gone.has(n.docId));
        _adjustTotal(-unreadRemoved);
      },
      () => (ids.length === 1 ? Api.deleteNotification(ids[0]) : Api.deleteNotifications(ids)),
      () => {
        _restoreItems(removed);
        _adjustTotal(unreadRemoved);
      }
    );
  }

  async function clearAll() {
    const removed   = state.notifications.map(n => ({ ...n }));
    const prevTotal = state.unreadTotal;

    return _mutate(
      () => {
        state.notifications = [];
        if (state.unreadTotal != null) state.unreadTotal = 0;
      },
      () => Api.clearAllUserNotifications(state.userId),
      () => {
        _restoreItems(removed);
        state.unreadTotal = prevTotal;
      }
    );
  }

  function reset() {
    state.notifications = [];
    state.hasLoaded     = false;
    state.loadError     = null;
    state.fetchLimit    = CONFIG.FETCH_PAGE;
    state.truncated     = false;
    state.loadingMore   = false;
    state.unreadTotal   = null;
    state.latestMs      = 0;
    state.purged        = false;
    _retryAttempt       = 0;
    emitChange();
  }

  return {
    connect, disconnect, recover, retry, loadMore, onExternal,
    refresh: _fetchOnce, markRead, markAllRead, remove, clearAll, reset,
  };
})();

// ==== 12. المحددات (تصفية وتجميع وترتيب) ====

function getTabsForRole(role) {
  return Object.entries(TABS_CONFIG)
    .filter(([, cfg]) => cfg.roles.includes(role))
    .map(([key, cfg]) => ({ key, label: cfg.label }));
}

function countUnreadInTab(list, tabKey) {
  const cfg = TABS_CONFIG[tabKey];
  if (!cfg) return 0;
  return groupSimilarNotifications(list.filter(cfg.filter)).filter(n => !n.read).length;
}

function selectNotifications(list, { tab = 'all', term = '', unreadOnly = false } = {}) {
  const tabCfg = TABS_CONFIG[tab] || TABS_CONFIG.all;
  let out = list.filter(tabCfg.filter);

  if (unreadOnly) out = out.filter(n => !n.read);

  const needle = normalizeArabic(term);
  if (needle) {
    out = out.filter(n =>
      normalizeArabic(n.title).includes(needle) ||
      normalizeArabic(n.message).includes(needle) ||
      normalizeArabic(n.actor?.name).includes(needle)
    );
  }

  out = groupSimilarNotifications(out);
  out.sort((a, b) => toMs(b.created_at) - toMs(a.created_at));
  return out;
}

function dayBucket(ts) {
  const ms = toMs(ts);
  if (!ms) return 'اليوم';
  const startToday = new Date().setHours(0, 0, 0, 0);
  const startItem  = new Date(ms).setHours(0, 0, 0, 0);
  const days = Math.round((startToday - startItem) / 86_400_000);
  if (days <= 0) return 'اليوم';
  if (days === 1) return 'أمس';
  if (days < 7)  return 'هذا الأسبوع';
  return 'أقدم';
}

// ==== 13. مطابقة العناصر بالمفتاح (تحافظ على التركيز والتمرير) ====

function syncChildren(parent, entries) {
  const active   = document.activeElement;
  const focusKey = active && parent.contains(active)
    ? active.closest('[data-key]')?.dataset.key
    : null;

  const existing = new Map();
  Array.from(parent.children).forEach(node => {
    if (node.dataset.key) existing.set(node.dataset.key, node);
  });

  const used = new Set();
  let cursor = parent.firstElementChild;

  entries.forEach(entry => {
    let node = existing.get(entry.key);
    if (node && node.dataset.sig !== entry.sig) node = null;

    if (!node) {
      node = entry.build();
      node.dataset.key = entry.key;
      node.dataset.sig = entry.sig;
    } else if (entry.patch) {
      entry.patch(node);
    }

    used.add(node);
    if (node === cursor) cursor = cursor.nextElementSibling;
    else parent.insertBefore(node, cursor);
  });

  Array.from(parent.children).forEach(node => { if (!used.has(node)) node.remove(); });

  if (focusKey && !parent.contains(document.activeElement)) {
    const target = Array.from(parent.children).find(node => node.dataset.key === focusKey);
    target?.focus({ preventScroll: true });
  }
}

function itemSignature(notif, selectable) {
  return [
    notif.read ? 1 : 0,
    notif._groupCount || 1,
    notif.title || '',
    notif.message || '',
    toMs(notif.created_at),
    notif.actor?.id || '',
    notif.actor?.name || '',
    selectable ? 's' : 'p',
  ].join('|');
}

// ==== 14. بناة العناصر المشتركة (اللوحة والصفحة) ====

function groupedTitle(notif, count) {
  const forms = GROUP_FORMS[notif.type];
  if (!forms) return notif.title || 'إشعارات متعددة';
  const target = notif.group_key ? 'تعليقك' : 'درسك';
  return `${pluralForm(count, forms)} على ${target}`;
}

function bodyText(notif, count) {
  const name = notif.actor?.name;
  if (count > 1) {
    if (!name) return '';
    return notif.type === 'like' ? `آخر إعجاب من ${name}` : `آخر رد من ${name}`;
  }
  if (!notif.message) return '';
  if (name && (notif.type === 'like' || notif.type === 'comment')) return `${name}: ${notif.message}`;
  return notif.message;
}

function actionBtn(iconClass, label, extraClass) {
  const btn = el('button', `notif-action-btn ${extraClass}`);
  btn.type  = 'button';
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.appendChild(iconEl(iconClass));
  return btn;
}

function createLeading(notif, type) {
  const iconWrap = el('div', 'notification-icon');

  if (notif.actor?.id) {
    try {
      const avatar = createAvatarElement(notif.actor, 'sm', { showBadge: false, clickable: false });
      iconWrap.classList.add('notification-icon--avatar');
      iconWrap.appendChild(avatar);
      const badge = el('span', 'notification-type-badge');
      badge.appendChild(iconEl(NOTIF_ICONS[type]));
      iconWrap.appendChild(badge);
      return iconWrap;
    } catch (_e) {
      iconWrap.replaceChildren();
    }
  }

  iconWrap.appendChild(iconEl(NOTIF_ICONS[type]));
  return iconWrap;
}

function createNotificationElement(notif, { selectable = false, selected = false, isNew = false } = {}) {
  const type      = NOTIF_ICONS[notif.type] ? notif.type : 'default';
  const isRead    = notif.read === true;
  const count     = notif._groupCount || 1;
  const createdMs = toMs(notif.created_at);
  const titleText = count > 1 ? groupedTitle(notif, count) : (notif.title || 'إشعار');

  const article = el('article', 'notification-item'
    + (isRead ? ' read' : ' unread')
    + (selected ? ' selected' : '')
    + (isNew ? ' notification-item--enter' : ''));
  article.dataset.docId = notif.docId;
  article.dataset.type  = type;
  if (resolveTarget(notif)) article.dataset.link = '1';
  article.tabIndex = 0;
  article.setAttribute('aria-label', (isRead ? '' : 'غير مقروء: ') + titleText);

  if (selectable) {
    const chk = el('input', 'notif-select-chk');
    chk.type    = 'checkbox';
    chk.checked = selected;
    chk.setAttribute('aria-label', 'تحديد الإشعار');
    article.appendChild(chk);
  }

  article.appendChild(createLeading(notif, type));

  const body   = el('div', 'notification-content');
  const header = el('div', 'notification-header');
  header.appendChild(el('h3', 'notification-title', titleText));

  const timeEl = el('time', 'notification-time', formatTime(notif.created_at));
  if (createdMs) {
    timeEl.dateTime   = new Date(createdMs).toISOString();
    timeEl.dataset.ts = String(createdMs);
    timeEl.title      = FORMATTERS.full.format(new Date(createdMs));
  }
  header.appendChild(timeEl);
  body.appendChild(header);

  const text = bodyText(notif, count);
  if (text) body.appendChild(el('p', 'notification-message', text));
  article.appendChild(body);

  const actions = el('div', 'notification-actions');
  if (!isRead) actions.appendChild(actionBtn('fa-check', 'تعليم كمقروء', 'mark-read-btn'));
  actions.appendChild(actionBtn('fa-trash-alt', 'حذف', 'delete-btn'));
  article.appendChild(actions);

  return article;
}

function createEmptyState({ icon = 'fa-bell-slash', title = '', text = '' } = {}) {
  const wrap = el('div', 'notifications-empty');
  wrap.setAttribute('role', 'status');
  const iconWrap = el('div', 'empty-icon');
  iconWrap.appendChild(iconEl(icon));
  wrap.appendChild(iconWrap);
  wrap.appendChild(el('h3', null, title));
  if (text) wrap.appendChild(el('p', null, text));
  return wrap;
}

function createSkeleton(count = 5) {
  const wrap = el('div', 'notifications-skeleton');
  wrap.setAttribute('role', 'status');
  wrap.setAttribute('aria-busy', 'true');
  wrap.setAttribute('aria-label', 'جارٍ تحميل الإشعارات');
  for (let i = 0; i < count; i++) {
    const row = el('div', 'notification-skeleton-item');
    row.setAttribute('aria-hidden', 'true');
    const lines = el('div', 'sk-lines');
    lines.appendChild(el('div', 'sk-line'));
    lines.appendChild(el('div', 'sk-line sk-short'));
    row.appendChild(el('div', 'sk-avatar'));
    row.appendChild(lines);
    wrap.appendChild(row);
  }
  return wrap;
}

function createErrorState(message) {
  const wrap = el('div', 'notifications-error');
  wrap.setAttribute('role', 'alert');
  const iconWrap = el('div', 'error-icon');
  iconWrap.appendChild(iconEl('fa-exclamation-triangle'));
  wrap.appendChild(iconWrap);
  wrap.appendChild(el('p', null, message));
  const retry = el('button', 'retry-btn', 'إعادة المحاولة');
  retry.type = 'button';
  retry.dataset.notifRetry = '1';
  wrap.appendChild(retry);
  return wrap;
}

function refreshRelativeTimes(root) {
  root?.querySelectorAll('time[data-ts]').forEach(t => {
    t.textContent = formatTime(Number(t.dataset.ts));
  });
}

function resolveTarget(notif) {
  if (notif.related_lesson) return { route: 'lesson-view', params: { path: { id: notif.related_lesson } } };
  if (notif.related_exam)   return { route: 'exam-view',   params: { path: { id: notif.related_exam } } };
  if (notif.type === 'complaint') {
    if (state.userRole === 'teacher')   return { route: 'modDashboard', params: {} };
    if (state.userRole === 'moderator') return { route: 'dashboard',    params: {} };
  }
  return null;
}

function openRelated(notif) {
  const target = resolveTarget(notif);
  if (!target || !window.router?.navigateTo) return false;
  window.router.navigateTo(target.route, target.params);
  return true;
}

function openFromUrl(rawUrl) {
  if (!window.router?.navigateTo) return;
  let path = '/';
  try { path = new URL(rawUrl, window.location.origin).pathname; } catch (_e) { }

  const lesson = path.match(/^\/lesson\/(\d+)/);
  const exam   = path.match(/^\/exam\/(\d+)/);
  if (lesson) window.router.navigateTo('lesson-view', { path: { id: lesson[1] } });
  else if (exam) window.router.navigateTo('exam-view', { path: { id: exam[1] } });
  else if (path.startsWith('/notifications')) window.router.navigateTo('notifications');
}

// ==== 15. اللوحة السريعة (آخر الإشعارات فقط) ====
const NotificationsPanel = (() => {

  let _scrollLocked = false;
  let _swipe        = { x: 0, y: 0, active: false };
  let _renderedIds  = null;
  let _snapshot     = null;

  function isOpen() {
    return elems.panel?.classList.contains('open') ?? false;
  }

  function _focusables() {
    return Array.from(elems.panel.querySelectorAll(
      'button:not([disabled]),input:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])'
    )).filter(node => node.offsetParent !== null);
  }

  function _renderHeader(snap) {
    const unread = snap.unreadCount;
    if (elems.countChip) {
      elems.countChip.hidden      = unread === 0 || !snap.userId;
      elems.countChip.textContent = `${unread > 99 ? '99+' : unread} جديد`;
    }
    if (elems.markAllRead) elems.markAllRead.disabled = unread === 0;
  }

  function _setContent(node) {
    elems.content.replaceChildren(node);
  }

  function _renderList(snap) {
    if (!elems.content) return;

    if (!snap.userId) {
      _renderedIds = null;
      _setContent(createEmptyState({ icon: 'fa-bell', title: 'سجّل الدخول لعرض إشعاراتك' }));
      return;
    }
    if (!snap.hasLoaded) {
      _renderedIds = null;
      _setContent(snap.loadError ? createErrorState(snap.loadError) : createSkeleton(4));
      return;
    }

    const list = selectNotifications(snap.notifications).slice(0, CONFIG.PREVIEW_COUNT);
    if (!list.length) {
      _renderedIds = null;
      _setContent(createEmptyState({ title: 'لا توجد إشعارات', text: 'ستظهر هنا فور وصولها' }));
      return;
    }

    const animate = _renderedIds !== null;
    const known   = _renderedIds;
    syncChildren(elems.content, list.map(n => ({
      key:   `n:${n.docId}`,
      sig:   itemSignature(n, false),
      build: () => createNotificationElement(n, { isNew: animate && !known.has(n.docId) }),
    })));
    _renderedIds = new Set(list.map(n => n.docId));
  }

  function onStoreChange(snap) {
    _snapshot = snap;
    _renderHeader(snap);
    if (isOpen()) _renderList(snap);
  }

  function open() {
    if (!elems.panel || isOpen()) return;

    elems.panel.classList.add('open');
    elems.panel.setAttribute('aria-hidden', 'false');
    elems.trigger?.setAttribute('aria-expanded', 'true');

    if (!window.matchMedia(CONFIG.DESKTOP_QUERY).matches) {
      document.body.style.overflow = 'hidden';
      _scrollLocked = true;
    }

    _renderedIds = null;
    _renderList(_snapshot || getState());

    _panelAbort = new AbortController();
    const { signal } = _panelAbort;

    setTimeout(() => {
      if (signal.aborted) return;
      document.addEventListener('click', e => {
        const path = e.composedPath();
        if (!path.includes(elems.panel) && !path.includes(elems.trigger)) close();
      }, { signal });
    }, 0);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); elems.trigger?.focus(); return; }
      if (e.key !== 'Tab') return;
      const f = _focusables();
      if (!f.length) { e.preventDefault(); return; }
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first)       { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last)  { e.preventDefault(); first.focus(); }
    }, { signal });

    elems.panel.addEventListener('touchstart', e => {
      const t = e.touches[0];
      _swipe = { x: t.clientX, y: t.clientY, active: !!e.target.closest('.notifications-header') };
    }, { passive: true, signal });
    elems.panel.addEventListener('touchend', e => {
      if (!_swipe.active) return;
      const t  = e.changedTouches[0];
      const dy = t.clientY - _swipe.y;
      const dx = t.clientX - _swipe.x;
      _swipe.active = false;
      if (Math.abs(dy) > CONFIG.SWIPE_THRESHOLD && Math.abs(dy) > Math.abs(dx)) close();
      else if (Math.abs(dx) > CONFIG.SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) close();
    }, { passive: true, signal });

    const timeTimer = setInterval(() => refreshRelativeTimes(elems.content), CONFIG.TIME_REFRESH_MS);
    signal.addEventListener('abort', () => clearInterval(timeTimer));

    requestAnimationFrame(() => { _focusables()[0]?.focus(); });
  }

  function close() {
    if (!elems.panel || !isOpen()) return;

    elems.panel.classList.remove('open');
    elems.panel.setAttribute('aria-hidden', 'true');
    elems.trigger?.setAttribute('aria-expanded', 'false');

    if (_scrollLocked) { document.body.style.overflow = ''; _scrollLocked = false; }

    _panelAbort?.abort();
    _panelAbort = null;
  }

  function toggle() { isOpen() ? close() : open(); }

  return { isOpen, open, close, toggle, onStoreChange };
})();

// ==== 16. ربط الأحداث ====

function _itemFromEvent(e) {
  const node = e.target.closest('.notification-item');
  if (!node) return null;
  const docId = node.dataset.docId;
  const list  = selectNotifications(state.notifications).slice(0, CONFIG.PREVIEW_COUNT);
  return list.find(n => n.docId === docId) || null;
}

function _isEditableTarget(target) {
  return !!target?.closest?.('input, textarea, select, [contenteditable="true"]');
}

function _onServiceWorkerMessage(e) {
  const data = e.data;
  if (!data || data.type !== 'NOTIFICATION_OPEN') return;
  if (data.docId) NotificationsData.markRead([String(data.docId)]).catch(() => {});
  if (data.url) openFromUrl(data.url);
}

function _bindStaticEvents() {
  _staticAbort = new AbortController();
  const { signal } = _staticAbort;

  elems.trigger?.addEventListener('click', e => {
    e.stopPropagation();
    NotificationsPanel.toggle();
  }, { signal });

  elems.closeBtn?.addEventListener('click', () => {
    NotificationsPanel.close();
    elems.trigger?.focus();
  }, { signal });

  elems.markAllRead?.addEventListener('click', async () => {
    try {
      const result = await NotificationsData.markAllRead();
      reportResult(result, 'تم تعليم جميع الإشعارات كمقروءة');
    } catch (err) { console.error(err); showToast('فشل تعليم الإشعارات', 'error'); }
  }, { signal });

  elems.panel?.addEventListener('click', e => {
    if (e.target.closest('[data-nav-target]')) NotificationsPanel.close();
  }, { signal });

  elems.content?.addEventListener('click', async e => {
    if (e.target.closest('[data-notif-retry]')) { NotificationsData.retry(); return; }

    const item = _itemFromEvent(e);
    if (!item) return;

    if (e.target.closest('.mark-read-btn')) {
      e.stopPropagation();
      try { reportResult(await NotificationsData.markRead(item._docIds)); }
      catch (err) { console.error(err); showToast('فشل تعليم الإشعار', 'error'); }
      return;
    }
    if (e.target.closest('.delete-btn')) {
      e.stopPropagation();
      try { reportResult(await NotificationsData.remove(item._docIds)); }
      catch (err) { console.error(err); showToast('فشل حذف الإشعار', 'error'); }
      return;
    }

    NotificationsData.markRead(item._docIds).catch(() => {});
    openRelated(item);
  }, { signal });

  elems.content?.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('notification-item')) {
      e.preventDefault();
      e.target.click();
    }
  }, { signal });

  document.addEventListener('keydown', e => {
    if (e.code !== CONFIG.SHORTCUT_CODE) return;
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (_isEditableTarget(e.target)) return;
    e.preventDefault();
    NotificationsPanel.toggle();
  }, { signal });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (_pollTimer) NotificationsData.refresh();
    else NotificationsData.recover();
  }, { signal });

  window.addEventListener('online', () => NotificationsData.recover(), { signal });

  navigator.serviceWorker?.addEventListener('message', _onServiceWorkerMessage, { signal });
}

function _onLogin(user) {
  if (!user?.id) return;
  const sameUser = state.userId === user.id && _connectedFor === user.id;

  state.userId   = user.id;
  state.userRole = normalizeRole(user.user_type);

  if (sameUser) { emitChange(); return; }

  NotificationsData.reset();
  NotificationsData.connect(user.id);
}

function _onLogout() {
  NotificationsData.disconnect();
  state.userId   = null;
  state.userRole = null;
  _lastCount = null;
  NotificationsData.reset();
  if (NotificationsPanel.isOpen()) NotificationsPanel.close();
}

function _bindEventBus() {
  _eventUnsubs.push(EventBus.on('userStateChanged', detail => {
    if (detail?.action === 'login')       _onLogin(detail.user || getCurrentUser());
    else if (detail?.action === 'logout') _onLogout();
  }));

  _eventUnsubs.push(EventBus.on('newNotification', n => {
    if (!n || n._local || !state.userId) return;
    NotificationsData.onExternal();
  }));

  _eventUnsubs.push(EventBus.on('navbar:ready', () => emitCount(true), { once: true }));

  _eventUnsubs.push(EventBus.on('pageChanged', () => NotificationsPanel.close()));
  _eventUnsubs.push(EventBus.on('announcements:shown', () => NotificationsPanel.close()));
  _eventUnsubs.push(EventBus.on('modal:opened', () => NotificationsPanel.close()));
}

function _createLiveRegion() {
  const live = el('div', 'visually-hidden');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  document.body.appendChild(live);
  return live;
}

function _cacheElements() {
  elems.panel       = document.getElementById(CONFIG.PANEL_ID);
  elems.trigger     = document.getElementById(CONFIG.TRIGGER_BTN_ID);
  elems.content     = document.getElementById(CONFIG.CONTENT_ID);
  elems.countChip   = document.getElementById(CONFIG.COUNT_CHIP_ID);
  elems.markAllRead = document.getElementById(CONFIG.MARK_ALL_READ_ID);
  elems.closeBtn    = document.getElementById(CONFIG.CLOSE_BTN_ID);
}

// ==== 17. التهيئة والتدمير ====

export function initializeNotifications() {
  if (state.initialized) return true;

  _cacheElements();

  if (!elems.panel || !elems.content) {
    console.warn('[Notifications] العناصر الأساسية (panel/content) غير موجودة في DOM');
    return false;
  }

  elems.live = _createLiveRegion();

  _bindStaticEvents();
  _bindEventBus();
  _eventUnsubs.push(subscribe(NotificationsPanel.onStoreChange));

  const user = getCurrentUser();
  if (user?.id) _onLogin(user);

  state.initialized = true;
  emitCount(true);
  return true;
}

export function destroyNotifications() {
  NotificationsPanel.close();
  NotificationsData.disconnect();

  _eventUnsubs.forEach(fn => { if (typeof fn === 'function') fn(); });
  _eventUnsubs.length = 0;
  _listeners.clear();

  _staticAbort?.abort();  _staticAbort = null;
  _panelAbort?.abort();   _panelAbort  = null;

  if (_audioCtx) { _audioCtx.close().catch(() => {}); _audioCtx = null; }

  elems.live?.remove();
  Object.keys(elems).forEach(k => { elems[k] = null; });

  state.notifications = [];
  state.hasLoaded     = false;
  state.userId        = null;
  state.userRole      = null;
  state.initialized   = false;
  _lastCount          = null;
}

// ==== 18. الواجهة العامة ====

const notificationsStore = Object.freeze({
  getState,
  subscribe,
  markRead:    (docIds) => NotificationsData.markRead(docIds),
  markAllRead: () => NotificationsData.markAllRead(),
  remove:      (docIds) => NotificationsData.remove(docIds),
  clearAll:    () => NotificationsData.clearAll(),
  loadMore:    () => NotificationsData.loadMore(),
  refresh:     () => NotificationsData.refresh(),
  retry:       () => NotificationsData.retry(),
});

const notificationsUI = Object.freeze({
  getTabsForRole,
  countUnreadInTab,
  selectNotifications,
  dayBucket,
  syncChildren,
  itemSignature,
  createNotificationElement,
  createEmptyState,
  createSkeleton,
  createErrorState,
  refreshRelativeTimes,
  openRelated,
  confirm: confirmDialog,
  toast:   showToast,
  report:  reportResult,
});

const notificationsAPI = {
  open:           () => NotificationsPanel.open(),
  close:          () => NotificationsPanel.close(),
  toggle:         () => NotificationsPanel.toggle(),
  refresh:        () => NotificationsData.refresh(),
  getUnreadCount: () => unreadCount(),
  markAllRead:    () => NotificationsData.markAllRead(),
  getPreferences,
  setPreferences,
  ensureReady:    () => state.initialized || initializeNotifications(),
  clearAll: async () => {
    if (!state.userId || !state.notifications.length) return;
    if (!(await confirmDialog('حذف جميع الإشعارات؟', { danger: true, confirmText: 'حذف الكل' }))) return;
    try {
      reportResult(await NotificationsData.clearAll(), 'تم حذف جميع الإشعارات');
    } catch (err) { console.error(err); showToast('فشل الحذف', 'error'); }
  },
};

export { notificationsStore, notificationsUI, notificationsAPI };

const SHARED_KEY = '__biologistNotificationsCore';
const LOCAL_CORE = Object.freeze({
  store: notificationsStore,
  ui:    notificationsUI,
  api:   notificationsAPI,
});

if (!window[SHARED_KEY]) {
  window[SHARED_KEY]       = LOCAL_CORE;
  window.notificationsAPI  = notificationsAPI;
}

function resolveCore() {
  return window[SHARED_KEY] || LOCAL_CORE;
}

export default {
  initialize: initializeNotifications,
  destroy:    destroyNotifications,
  ...notificationsAPI,
};

// ==== 19. صفحة الإشعارات الكاملة ====
const NotificationsPage = (() => {

  const PAGE_SIZE       = 20;
  const SEARCH_DELAY_MS = 200;

  const view = {
    tab:          'all',
    term:         '',
    unreadOnly:   false,
    selected:     new Set(),
    visibleCount: PAGE_SIZE,
    filtered:     [],
    shown:        [],
    renderedIds:  null,
  };

  let shared         = null;
  let els            = {};
  let snapshot       = null;
  let abortCtrl      = null;
  let unsubscribe    = null;
  let unregisterBack = null;
  let timeTimer      = null;
  let searchTimer    = null;

  function resetView() {
    view.tab          = 'all';
    view.term         = '';
    view.unreadOnly   = false;
    view.visibleCount = PAGE_SIZE;
    view.filtered     = [];
    view.shown        = [];
    view.renderedIds  = null;
    view.selected.clear();
  }

  function cacheElements(root) {
    els = {
      root,
      subtitle:    root.querySelector('#np-subtitle'),
      markAll:     root.querySelector('#np-mark-all'),
      clearAll:    root.querySelector('#np-clear-all'),
      tabs:        root.querySelector('#np-tabs'),
      search:      root.querySelector('#np-search'),
      clearSearch: root.querySelector('#np-clear-search'),
      unreadOnly:  root.querySelector('#np-unread-only'),
      bulkbar:     root.querySelector('#np-bulkbar'),
      selectAll:   root.querySelector('#np-select-all'),
      selectLabel: root.querySelector('#np-selected-label'),
      deleteSel:   root.querySelector('#np-delete-selected'),
      list:        root.querySelector('#np-list'),
      more:        root.querySelector('#np-more'),
      moreBtn:     root.querySelector('#np-more-btn'),
    };
  }

  function setBusy(btn, busy) {
    if (btn) btn.setAttribute('aria-busy', String(busy));
  }

  function renderHeader(snap) {
    const unread = snap.unreadCount;
    const total  = snap.notifications.length;

    let text = '';
    if (!snap.userId || !snap.hasLoaded) text = '';
    else if (total === 0)  text = 'لا توجد إشعارات حاليًا';
    else if (unread === 0) text = 'كل إشعاراتك مقروءة';
    else                   text = `لديك ${unread} إشعار غير مقروء`;
    els.subtitle.textContent = text;

    els.markAll.disabled  = unread === 0;
    els.clearAll.disabled = total === 0;
  }

  function renderTabs(snap) {
    const tabs = shared.ui.getTabsForRole(snap.role);
    if (!tabs.some(t => t.key === view.tab)) view.tab = 'all';

    const signature = tabs.map(t => t.key).join('|');
    if (els.tabs.dataset.signature !== signature) {
      const fragment = document.createDocumentFragment();
      tabs.forEach(({ key, label }) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'np-tab';
        btn.id = `np-tab-${key}`;
        btn.dataset.tab = key;
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-controls', 'np-list');
        const text = document.createElement('span');
        text.textContent = label;
        btn.appendChild(text);
        fragment.appendChild(btn);
      });
      els.tabs.replaceChildren(fragment);
      els.tabs.dataset.signature = signature;
    }

    els.tabs.querySelectorAll('.np-tab').forEach(btn => {
      const key    = btn.dataset.tab;
      const active = key === view.tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;

      const unread = shared.ui.countUnreadInTab(snap.notifications, key);
      let badge = btn.querySelector('.np-tab__badge');
      if (unread > 0) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'np-tab__badge';
          btn.appendChild(badge);
        }
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.setAttribute('aria-label', `${unread} غير مقروء`);
      } else if (badge) {
        badge.remove();
      }
    });

    els.list.setAttribute('aria-labelledby', `np-tab-${view.tab}`);
  }

  function renderBulkBar() {
    const shownIds = view.shown.map(n => n.docId);
    const count    = shownIds.filter(id => view.selected.has(id)).length;

    els.bulkbar.hidden        = view.shown.length === 0;
    els.deleteSel.disabled    = count === 0;
    els.selectAll.indeterminate = count > 0 && count < shownIds.length;
    els.selectAll.checked     = shownIds.length > 0 && count === shownIds.length;
    els.selectLabel.textContent = count > 0 ? `تم تحديد ${count}` : 'تحديد الكل';
  }

  function renderMore(hiddenCount, snap) {
    const canLoad = snap.canLoadMore;
    els.more.hidden = hiddenCount <= 0 && !canLoad;
    if (els.more.hidden) return;

    els.moreBtn.disabled = snap.loadingMore;
    els.moreBtn.textContent = hiddenCount > 0
      ? `عرض المزيد (${hiddenCount} متبقٍ)`
      : (snap.loadingMore ? 'جارٍ التحميل…' : 'تحميل إشعارات أقدم');
  }

  function showState(node) {
    view.filtered    = [];
    view.shown       = [];
    view.renderedIds = null;
    els.list.replaceChildren(node);
    els.bulkbar.hidden = true;
    els.more.hidden    = true;
  }

  function headingEl(bucket) {
    const heading = document.createElement('h2');
    heading.className   = 'np-group-title';
    heading.textContent = bucket;
    return heading;
  }

  function patchSelection(node, item) {
    const on  = view.selected.has(item.docId);
    const chk = node.querySelector('input.notif-select-chk');
    if (chk && chk.checked !== on) chk.checked = on;
    node.classList.toggle('selected', on);
  }

  function renderList(snap) {
    if (!snap.userId) {
      showState(shared.ui.createEmptyState({
        icon: 'fa-bell', title: 'سجّل الدخول لعرض إشعاراتك',
      }));
      return;
    }
    if (!snap.hasLoaded) {
      showState(snap.loadError
        ? shared.ui.createErrorState(snap.loadError)
        : shared.ui.createSkeleton(6));
      return;
    }

    view.filtered = shared.ui.selectNotifications(snap.notifications, {
      tab: view.tab, term: view.term, unreadOnly: view.unreadOnly,
    });

    const existing = new Set(view.filtered.map(n => n.docId));
    view.selected.forEach(id => { if (!existing.has(id)) view.selected.delete(id); });

    if (view.filtered.length === 0) {
      const searching = Boolean(view.term.trim());
      let title = 'لا توجد إشعارات';
      let text  = 'ستظهر هنا فور وصولها';
      if (searching)             { title = 'لا توجد نتائج مطابقة'; text = 'جرّب كلمات أخرى أو غيّر التصنيف'; }
      else if (view.unreadOnly)  { title = 'لا توجد إشعارات غير مقروءة'; text = 'أنت على اطلاع بكل جديد'; }
      else if (view.tab !== 'all') { title = 'لا توجد إشعارات في هذا التصنيف'; text = ''; }
      showState(shared.ui.createEmptyState({ title, text }));
      if (snap.canLoadMore) renderMore(0, snap);
      return;
    }

    view.shown = view.filtered.slice(0, view.visibleCount);
    const animate = view.renderedIds !== null;
    const known   = view.renderedIds;
    const entries = [];
    let lastBucket = null;

    view.shown.forEach(item => {
      const bucket = shared.ui.dayBucket(item.created_at);
      if (bucket !== lastBucket) {
        entries.push({ key: `h:${bucket}`, sig: bucket, build: () => headingEl(bucket) });
        lastBucket = bucket;
      }
      entries.push({
        key:   `n:${item.docId}`,
        sig:   shared.ui.itemSignature(item, true),
        build: () => shared.ui.createNotificationElement(item, {
          selectable: true,
          selected:   view.selected.has(item.docId),
          isNew:      animate && !known.has(item.docId),
        }),
        patch: node => patchSelection(node, item),
      });
    });

    shared.ui.syncChildren(els.list, entries);
    view.renderedIds = new Set(view.filtered.map(n => n.docId));

    renderBulkBar();
    renderMore(view.filtered.length - view.shown.length, snap);
  }

  function render() {
    if (!snapshot || !els.list) return;
    renderHeader(snapshot);
    renderTabs(snapshot);
    renderList(snapshot);
  }

  function onStoreChange(snap) {
    snapshot = snap;
    render();
  }

  function findItem(e) {
    const node = e.target.closest('.notification-item');
    if (!node) return null;
    return view.shown.find(n => n.docId === node.dataset.docId) || null;
  }

  async function handleListClick(e) {
    if (e.target.closest('[data-notif-retry]')) { shared.store.retry(); return; }

    const item = findItem(e);
    if (!item) return;

    if (e.target.closest('.mark-read-btn')) {
      e.stopPropagation();
      try { shared.ui.report(await shared.store.markRead(item._docIds)); }
      catch (err) { console.error(err); shared.ui.toast('فشل تعليم الإشعار', 'error'); }
      return;
    }
    if (e.target.closest('.delete-btn')) {
      e.stopPropagation();
      try { shared.ui.report(await shared.store.remove(item._docIds)); }
      catch (err) { console.error(err); shared.ui.toast('فشل حذف الإشعار', 'error'); }
      return;
    }
    if (e.target.closest('input.notif-select-chk')) return;

    shared.store.markRead(item._docIds).catch(() => {});
    shared.ui.openRelated(item);
  }

  function handleListChange(e) {
    if (!e.target.matches('input.notif-select-chk')) return;
    const item = findItem(e);
    if (!item) return;
    if (e.target.checked) view.selected.add(item.docId);
    else                  view.selected.delete(item.docId);
    e.target.closest('.notification-item')?.classList.toggle('selected', e.target.checked);
    renderBulkBar();
  }

  function handleListKeydown(e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('notification-item')) {
      e.preventDefault();
      e.target.click();
    }
  }

  function switchTab(key) {
    if (!key || key === view.tab) return;
    view.tab          = key;
    view.visibleCount = PAGE_SIZE;
    view.selected.clear();
    view.renderedIds  = null;
    render();
  }

  function handleTabsKeydown(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    const buttons = [...els.tabs.querySelectorAll('.np-tab')];
    const current = buttons.indexOf(document.activeElement);
    if (current === -1) return;
    e.preventDefault();

    let next = current;
    if (e.key === 'ArrowLeft')  next = (current + 1) % buttons.length;
    if (e.key === 'ArrowRight') next = (current - 1 + buttons.length) % buttons.length;
    if (e.key === 'Home')       next = 0;
    if (e.key === 'End')        next = buttons.length - 1;

    switchTab(buttons[next].dataset.tab);
    buttons[next].focus();
  }

  function handleSearchInput(e) {
    const value = e.target.value;
    els.clearSearch.hidden = value === '';
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      view.term         = value;
      view.visibleCount = PAGE_SIZE;
      view.renderedIds  = null;
      render();
    }, SEARCH_DELAY_MS);
  }

  function handleClearSearch() {
    clearTimeout(searchTimer);
    els.search.value       = '';
    els.clearSearch.hidden = true;
    view.term              = '';
    view.visibleCount      = PAGE_SIZE;
    view.renderedIds       = null;
    render();
    els.search.focus();
  }

  function handleSearchKeydown(e) {
    if (e.key === 'Escape' && els.search.value !== '') {
      e.preventDefault();
      handleClearSearch();
    }
  }

  function handleUnreadToggle() {
    view.unreadOnly = !view.unreadOnly;
    els.unreadOnly.setAttribute('aria-pressed', String(view.unreadOnly));
    els.unreadOnly.classList.toggle('active', view.unreadOnly);
    view.visibleCount = PAGE_SIZE;
    view.selected.clear();
    view.renderedIds  = null;
    render();
  }

  function handleSelectAll(e) {
    if (e.target.checked) view.shown.forEach(n => view.selected.add(n.docId));
    else                  view.selected.clear();
    els.list.querySelectorAll('.notification-item').forEach(node => {
      const chk = node.querySelector('input.notif-select-chk');
      const on  = view.selected.has(node.dataset.docId);
      if (chk) chk.checked = on;
      node.classList.toggle('selected', on);
    });
    renderBulkBar();
  }

  async function handleDeleteSelected() {
    const items = view.shown.filter(n => view.selected.has(n.docId));
    if (!items.length) return;
    if (!(await shared.ui.confirm(`حذف ${items.length} إشعار محدد؟`, { danger: true, confirmText: 'حذف' }))) return;

    setBusy(els.deleteSel, true);
    try {
      const result = await shared.store.remove(items.flatMap(n => n._docIds));
      view.selected.clear();
      shared.ui.report(result, 'تم حذف الإشعارات المحددة');
    } catch (err) {
      console.error(err);
      shared.ui.toast('فشل حذف الإشعارات', 'error');
    } finally {
      setBusy(els.deleteSel, false);
    }
  }

  async function handleMarkAll() {
    setBusy(els.markAll, true);
    try {
      shared.ui.report(await shared.store.markAllRead(), 'تم تعليم جميع الإشعارات كمقروءة');
    } catch (err) {
      console.error(err);
      shared.ui.toast('فشل تعليم الإشعارات', 'error');
    } finally {
      setBusy(els.markAll, false);
    }
  }

  async function handleClearAll() {
    if (!(await shared.ui.confirm('سيتم حذف جميع إشعاراتك نهائيًا. هل تريد المتابعة؟', { danger: true, confirmText: 'حذف الكل' }))) return;

    setBusy(els.clearAll, true);
    try {
      const result = await shared.store.clearAll();
      view.selected.clear();
      shared.ui.report(result, 'تم حذف جميع الإشعارات');
    } catch (err) {
      console.error(err);
      shared.ui.toast('فشل حذف الإشعارات', 'error');
    } finally {
      setBusy(els.clearAll, false);
    }
  }

  function handleMore() {
    const hidden = view.filtered.length - view.shown.length;
    if (hidden > 0) {
      view.visibleCount += PAGE_SIZE;
      render();
      return;
    }
    shared.store.loadMore();
  }

  function handleBack() {
    if (view.selected.size === 0) return false;
    view.selected.clear();
    render();
    return true;
  }

  function bindEvents(signal) {
    els.list.addEventListener('click',   handleListClick,   { signal });
    els.list.addEventListener('change',  handleListChange,  { signal });
    els.list.addEventListener('keydown', handleListKeydown, { signal });

    els.tabs.addEventListener('click', e => {
      const btn = e.target.closest('.np-tab');
      if (btn) switchTab(btn.dataset.tab);
    }, { signal });
    els.tabs.addEventListener('keydown', handleTabsKeydown, { signal });

    els.search.addEventListener('input', handleSearchInput, { signal });
    els.search.addEventListener('keydown', handleSearchKeydown, { signal });
    els.clearSearch.addEventListener('click', handleClearSearch, { signal });
    els.unreadOnly.addEventListener('click', handleUnreadToggle, { signal });
    els.selectAll.addEventListener('change', handleSelectAll, { signal });
    els.deleteSel.addEventListener('click', handleDeleteSelected, { signal });
    els.markAll.addEventListener('click', handleMarkAll, { signal });
    els.clearAll.addEventListener('click', handleClearAll, { signal });
    els.moreBtn.addEventListener('click', handleMore, { signal });
  }

  async function initializePage(container) {
    cleanupPage();
    shared = resolveCore();

    const root = container?.querySelector('#notifications-page');
    if (!root) throw new Error('عنصر صفحة الإشعارات #notifications-page غير موجود');

    cacheElements(root);
    resetView();

    if (!shared.api.ensureReady()) {
      showState(shared.ui.createErrorState('تعذّر تشغيل نظام الإشعارات، حدّث الصفحة وحاول مرة أخرى'));
      return;
    }

    abortCtrl = new AbortController();
    bindEvents(abortCtrl.signal);

    unsubscribe = shared.store.subscribe(onStoreChange);

    timeTimer = setInterval(() => shared.ui.refreshRelativeTimes(els.list), CONFIG.TIME_REFRESH_MS);

    if (typeof window.router?.registerBackHandler === 'function') {
      unregisterBack = window.router.registerBackHandler(handleBack);
    }
  }

  function cleanupPage() {
    abortCtrl?.abort();
    abortCtrl = null;

    if (typeof unsubscribe === 'function') unsubscribe();
    unsubscribe = null;

    if (typeof unregisterBack === 'function') unregisterBack();
    unregisterBack = null;

    clearInterval(timeTimer);
    clearTimeout(searchTimer);
    timeTimer   = null;
    searchTimer = null;

    snapshot = null;
    els      = {};
    resetView();
  }

  return { initializePage, cleanupPage };

})();

// ==== 20. نقطة الدخول للراوتر ====
export function initializePage(container) {
  return NotificationsPage.initializePage(container);
}

export function cleanupPage() {
  return NotificationsPage.cleanupPage();
}
