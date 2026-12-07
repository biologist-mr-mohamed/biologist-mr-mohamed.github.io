/* js/core/theme.js | إدارة الثيم الليلي والملوّن ومزامنته | الإصدار 5.0.0 */

// ==== 1. الاستيراد ====
import { EventBus } from './event-bus.js';
import { getCurrentUser, updateSessionUser } from './session.js';

// ==== 2. الثوابت العامة ====
export const THEME_CONSTANTS = Object.freeze({
  LIGHT: 'light',
  DARK: 'dark',
  SYSTEM: 'system',
  STORAGE_KEY: 'biologist_theme',
  COLOR_STORAGE_KEY: 'biologist_color_theme',
  PREFERS_DARK_MEDIA: '(prefers-color-scheme: dark)',
  AVAILABLE_COLORS: Object.freeze(['blue', 'pink', 'green', 'purple', 'orange']),
  DEFAULT_COLOR: 'blue',
  TRANSITION_DURATION: 300,
  SYNC_DELAY: 600,
  COLOR_LOAD_TIMEOUT: 3000
});

// ==== 3. حالة النظام ====
let $themeState = {
  current: 'light',
  currentColor: 'blue',
  lastAppliedColor: null,
  isInitialized: false,
  isSystem: false,
  isReducedMotion: false,
  listeners: [],
  colorListeners: [],
  transitionTimeout: null,
  systemMedia: null,
  systemListener: null,
  pendingTheme: null,
  pendingColor: null,
  syncTimer: null,
  syncListenerAttached: false,
  userStateHandler: null,
  transitionOverlay: null,
  motionMedia: null,
  uiObserver: null,
  uiRaf: 0,
  storageHandler: null,
  visibilityHandler: null,
  guestThemeChosen: false,
  guestColorChosen: false
};

// ==== 4. تخزين آمن ====
function storageGet(key) {
  try { return localStorage.getItem(key); } catch (_e) { return null; }
}

function storageSet(key, value) {
  try { localStorage.setItem(key, value); return true; } catch (_e) { return false; }
}

// ==== 4.1 تطبيق مبكر عند تحميل الملف: يقرأ آخر اختيار محفوظ ويطبّقه فورًا قبل التهيئة الكاملة ====
// ==== الهدف: ألا يبدأ النظام بقيم افتراضية (فاتح/أزرق) ثم يقفز إلى المحفوظ ====
function applySavedThemeEarly() {
  try {
    const saved = storageGet(THEME_CONSTANTS.STORAGE_KEY);
    const savedColor = storageGet(THEME_CONSTANTS.COLOR_STORAGE_KEY);

    let theme = THEME_CONSTANTS.LIGHT;
    if (saved === THEME_CONSTANTS.DARK || saved === THEME_CONSTANTS.LIGHT) {
      theme = saved;
    } else if (window.matchMedia?.(THEME_CONSTANTS.PREFERS_DARK_MEDIA).matches) {
      theme = THEME_CONSTANTS.DARK;
    }
    const color = THEME_CONSTANTS.AVAILABLE_COLORS.includes(savedColor) ? savedColor : THEME_CONSTANTS.DEFAULT_COLOR;

    $themeState.current = theme;
    $themeState.currentColor = color;

    document.documentElement.setAttribute('data-theme', theme);
    if (document.body) {
      document.body.setAttribute('data-theme', theme);
      applyColorThemeToDOM();
    }
  } catch (_e) { }
}

// ==== 5. دوال النظام الأساسية ====

export function initializeTheme() {
  if ($themeState.isInitialized) {
    return { theme: $themeState.current, colorTheme: $themeState.currentColor };
  }

  console.log('🎨 تهيئة نظام الثيم المركزي...');

  try {
    if (!$themeState.motionMedia) {
      const motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
      $themeState.isReducedMotion = motionMedia.matches;
      motionMedia.addEventListener('change', handleMotionPreferenceChange);
      $themeState.motionMedia = motionMedia;
    }

    const savedTheme = storageGet(THEME_CONSTANTS.STORAGE_KEY);
    if (savedTheme === THEME_CONSTANTS.DARK || savedTheme === THEME_CONSTANTS.LIGHT) {
      setTheme(savedTheme, false);
    } else {
      // ==== الافتراضي (ولـ 'system' المحفوظ): تتبّع الجهاز بدون اعتباره اختيارًا من الزائر ====
      enableSystemTheme(false);
    }

    const savedColor = storageGet(THEME_CONSTANTS.COLOR_STORAGE_KEY);
    if (savedColor && THEME_CONSTANTS.AVAILABLE_COLORS.includes(savedColor)) {
      setColorTheme(savedColor, false);
    } else {
      setColorTheme(THEME_CONSTANTS.DEFAULT_COLOR, false);
    }

    applyThemeToDOM();
    applyColorThemeToDOM();

    $themeState.isInitialized = true;

    if (window.$appState) {
      window.$appState.theme = $themeState.current;
      window.$appState.colorTheme = $themeState.currentColor;
    }

    exposeGlobalFunctions();
    attachSyncListener();
    attachStorageListener();
    attachUiObserver();

    document.dispatchEvent(new CustomEvent('themeSystemInitialized', {
      detail: { theme: $themeState.current, colorTheme: $themeState.currentColor, isSystem: $themeState.isSystem }
    }));

    console.log(`✅ نظام الثيم جاهز: ${$themeState.current} / ${$themeState.currentColor}`);
    return { theme: $themeState.current, colorTheme: $themeState.currentColor };

  } catch (error) {
    console.error('❌ فشل تهيئة نظام الثيم:', error);
    $themeState.current = THEME_CONSTANTS.LIGHT;
    $themeState.currentColor = THEME_CONSTANTS.DEFAULT_COLOR;
    try { applyThemeToDOM(); applyColorThemeToDOM(); } catch (_e) { }
    $themeState.isInitialized = true;
    exposeGlobalFunctions();
    attachSyncListener();
    return { theme: THEME_CONSTANTS.LIGHT, colorTheme: THEME_CONSTANTS.DEFAULT_COLOR };
  }
}

// ==== 6. ربط المستمعات (تسجيل الدخول / التبويبات / الرؤية) ====
function attachSyncListener() {
  if ($themeState.syncListenerAttached) return;
  $themeState.syncListenerAttached = true;

  $themeState.userStateHandler = async (detail) => {
    if (detail?.action === 'login' && detail.user) {
      await flushPendingSync();
    }
  };
  EventBus.on('userStateChanged', $themeState.userStateHandler);
}

function attachStorageListener() {
  if ($themeState.storageHandler) return;

  // ==== مزامنة بين تبويبات المتصفح ====
  $themeState.storageHandler = (e) => {
    if (e.storageArea !== localStorage || e.newValue === null) return;

    if (e.key === THEME_CONSTANTS.STORAGE_KEY) {
      if (e.newValue === THEME_CONSTANTS.SYSTEM) {
        enableSystemTheme(false);
      } else if (e.newValue === THEME_CONSTANTS.LIGHT || e.newValue === THEME_CONSTANTS.DARK) {
        disableSystemTheme();
        setTheme(e.newValue, false);
      }
    } else if (e.key === THEME_CONSTANTS.COLOR_STORAGE_KEY) {
      if (THEME_CONSTANTS.AVAILABLE_COLORS.includes(e.newValue)) setColorTheme(e.newValue, false);
    }
  };
  window.addEventListener('storage', $themeState.storageHandler);

  // ==== إرسال أي مزامنة معلقة عند إخفاء الصفحة ====
  $themeState.visibilityHandler = () => {
    if (document.visibilityState === 'hidden') flushPendingSync().catch(() => {});
  };
  document.addEventListener('visibilitychange', $themeState.visibilityHandler);
}

// ==== 7. إبقاء أزرار الواجهة المنشأة لاحقًا متزامنة ====
function attachUiObserver() {
  if ($themeState.uiObserver || typeof MutationObserver === 'undefined' || !document.body) return;

  $themeState.uiObserver = new MutationObserver(() => {
    if ($themeState.uiRaf) return;
    $themeState.uiRaf = requestAnimationFrame(() => {
      $themeState.uiRaf = 0;
      updateThemeToggleButtons();
      updateThemeIcons();
    });
  });
  // ==== childList فقط: تعديل السمات لا يعيد تشغيل المراقب ====
  $themeState.uiObserver.observe(document.body, { childList: true, subtree: true });
}

// ==== 8. المزامنة مع الحساب ====
async function flushPendingSync() {
  clearTimeout($themeState.syncTimer);
  $themeState.syncTimer = null;

  const user = getCurrentUser();
  if (!user || !user.id) return;

  const themeToSync = $themeState.pendingTheme;
  const colorToSync = $themeState.pendingColor;
  if (themeToSync === null && colorToSync === null) return;

  $themeState.pendingTheme = null;
  $themeState.pendingColor = null;

  const preferences = {};
  if (themeToSync !== null) preferences.preferred_theme = themeToSync;
  if (colorToSync !== null) preferences.preferred_color_theme = colorToSync;

  try {
    const { updateUserPreferences } = await import('../core/api.js');
    await updateUserPreferences(user.id, preferences);

    // ==== تحديث الجلسة المحفوظة نفسها: getCurrentUser يعيد نسخة، فتعديلها لا يبقى ====
    // ==== وإلا بقيت القيم القديمة في الجلسة وأُعيد تطبيقها في الزيارة التالية ====
    try { await updateSessionUser(preferences); } catch (_e) { }
  } catch (error) {
    console.warn('⚠️ فشل مزامنة الثيم مع الحساب، ستُعاد المحاولة لاحقًا:', error);
    // ==== إعادة القيم المعلقة ما لم يُختر غيرها أثناء المحاولة ====
    if ($themeState.pendingTheme === null && themeToSync !== null) $themeState.pendingTheme = themeToSync;
    if ($themeState.pendingColor === null && colorToSync !== null) $themeState.pendingColor = colorToSync;
  }
}

function scheduleSyncWithUser(theme, color) {
  const loggedIn = Boolean(getCurrentUser()?.id);

  if (theme !== undefined && theme !== null) {
    $themeState.pendingTheme = theme;
    if (!loggedIn) $themeState.guestThemeChosen = true;
  }
  if (color !== undefined && color !== null) {
    $themeState.pendingColor = color;
    if (!loggedIn) $themeState.guestColorChosen = true;
  }

  if (!loggedIn) return;

  // ==== تأخير بسيط يجمع النقرات المتتابعة في طلب واحد ====
  clearTimeout($themeState.syncTimer);
  $themeState.syncTimer = setTimeout(() => {
    flushPendingSync().catch(err => console.warn('⚠️ فشل المزامنة:', err));
  }, THEME_CONSTANTS.SYNC_DELAY);
}

// ==== 9. تغيير الوضع والألوان ====
export function setTheme(theme, saveToStorage = true) {
  if (theme !== THEME_CONSTANTS.LIGHT && theme !== THEME_CONSTANTS.DARK) {
    console.warn(`⚠️ ثيم غير صالح: ${theme}, استخدام الوضع الافتراضي`);
    theme = THEME_CONSTANTS.LIGHT;
  }

  if ($themeState.isSystem && saveToStorage) {
    disableSystemTheme();
  }

  if (saveToStorage) {
    storageSet(THEME_CONSTANTS.STORAGE_KEY, theme);
    scheduleSyncWithUser(theme, undefined);
  }

  if (theme === $themeState.current) {
    if (saveToStorage) updateThemeToggleButtons();
    return theme;
  }

  const oldTheme = $themeState.current;
  $themeState.current = theme;

  applyThemeToDOM();
  notifyThemeChange(oldTheme, theme);

  if (window.$appState) window.$appState.theme = theme;

  console.log(`🎨 تغيير الثيم: ${oldTheme} → ${theme}`);
  return theme;
}

export function setColorTheme(color, saveToStorage = true) {
  if (!THEME_CONSTANTS.AVAILABLE_COLORS.includes(color)) {
    console.warn(`⚠️ لون ثيم غير صالح: ${color}, استخدام الافتراضي`);
    color = THEME_CONSTANTS.DEFAULT_COLOR;
  }

  // ==== الحفظ قبل الخروج المبكر: اختيار اللون الحالي صراحةً يُحفظ أيضًا ====
  if (saveToStorage) {
    storageSet(THEME_CONSTANTS.COLOR_STORAGE_KEY, color);
    scheduleSyncWithUser(undefined, color);
  }

  if (color === $themeState.currentColor) return color;

  const oldColor = $themeState.currentColor;
  $themeState.currentColor = color;

  applyColorThemeWithTransition(oldColor, color);
  notifyColorThemeChange(oldColor, color);

  if (window.$appState) window.$appState.colorTheme = color;

  console.log(`🎨 تغيير الثيم الملون: ${oldColor} → ${color}`);
  return color;
}

function applyColorThemeWithTransition(oldColor, newColor) {
  if ($themeState.isReducedMotion || !$themeState.isInitialized) {
    applyColorThemeToDOM();
    return;
  }

  clearTimeout($themeState.transitionTimeout);
  if ($themeState.transitionOverlay) {
    $themeState.transitionOverlay.remove();
    $themeState.transitionOverlay = null;
  }

  const overlay = document.createElement('div');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.cssText =
    'position:fixed;inset:0;pointer-events:none;z-index:99999;opacity:0;' +
    `background-color:var(--primary);transition:opacity ${THEME_CONSTANTS.TRANSITION_DURATION}ms ease;`;
  document.body.appendChild(overlay);
  $themeState.transitionOverlay = overlay;

  applyColorThemeToDOM();

  requestAnimationFrame(() => {
    overlay.style.opacity = '0.15';
    $themeState.transitionTimeout = setTimeout(() => {
      overlay.style.opacity = '0';
      $themeState.transitionTimeout = setTimeout(() => {
        overlay.remove();
        if ($themeState.transitionOverlay === overlay) $themeState.transitionOverlay = null;
      }, THEME_CONSTANTS.TRANSITION_DURATION);
    }, THEME_CONSTANTS.TRANSITION_DURATION);
  });
}

// ==== 10. تطبيق تفضيلات الحساب ====
// ==== الاختيار المحفوظ على هذا الجهاز له الأولوية، وتفضيلات الحساب تُطبَّق فقط إن لم يوجد اختيار محلي ====
export function applyUserPreferences(user) {
  if (!user) return;

  const hasLocalColor = storageGet(THEME_CONSTANTS.COLOR_STORAGE_KEY) !== null;
  const hasLocalTheme = storageGet(THEME_CONSTANTS.STORAGE_KEY) !== null;

  const color = user.preferred_color_theme;
  if (color && !hasLocalColor && !$themeState.guestColorChosen && THEME_CONSTANTS.AVAILABLE_COLORS.includes(color)) {
    storageSet(THEME_CONSTANTS.COLOR_STORAGE_KEY, color);
    setColorTheme(color, false);
  }

  const theme = user.preferred_theme;
  if (!hasLocalTheme && !$themeState.guestThemeChosen) {
    if (theme === THEME_CONSTANTS.SYSTEM) {
      storageSet(THEME_CONSTANTS.STORAGE_KEY, THEME_CONSTANTS.SYSTEM);
      enableSystemTheme(false);
    } else if (theme === THEME_CONSTANTS.LIGHT || theme === THEME_CONSTANTS.DARK) {
      disableSystemTheme();
      storageSet(THEME_CONSTANTS.STORAGE_KEY, theme);
      setTheme(theme, false);
    }
  }

  $themeState.guestThemeChosen = false;
  $themeState.guestColorChosen = false;
}

export function toggleTheme() {
  const newTheme = $themeState.current === THEME_CONSTANTS.DARK
    ? THEME_CONSTANTS.LIGHT
    : THEME_CONSTANTS.DARK;
  return setTheme(newTheme);
}

export function toggleColorTheme() {
  const colors = THEME_CONSTANTS.AVAILABLE_COLORS;
  const nextIndex = (colors.indexOf($themeState.currentColor) + 1) % colors.length;
  return setColorTheme(colors[nextIndex]);
}

// ==== 11. الوضع التلقائي (يتبع الجهاز) ====
export function enableSystemTheme(saveToStorage = true) {
  if (saveToStorage) {
    storageSet(THEME_CONSTANTS.STORAGE_KEY, THEME_CONSTANTS.SYSTEM);
    scheduleSyncWithUser(THEME_CONSTANTS.SYSTEM, undefined);
  }

  if ($themeState.isSystem && $themeState.systemMedia) {
    // ==== مفعّل مسبقًا: نزامن القيمة فقط ====
    const media = $themeState.systemMedia;
    setTheme(media.matches ? THEME_CONSTANTS.DARK : THEME_CONSTANTS.LIGHT, false);
    return $themeState.current;
  }

  // ==== نحتفظ بنفس كائن MediaQueryList كي تنجح إزالة المستمع لاحقًا ====
  const darkModeMedia = window.matchMedia(THEME_CONSTANTS.PREFERS_DARK_MEDIA);
  const handleSystemChange = (e) => {
    setTheme(e.matches ? THEME_CONSTANTS.DARK : THEME_CONSTANTS.LIGHT, false);
  };

  darkModeMedia.addEventListener('change', handleSystemChange);
  $themeState.systemMedia = darkModeMedia;
  $themeState.systemListener = handleSystemChange;
  $themeState.isSystem = true;

  const systemTheme = darkModeMedia.matches ? THEME_CONSTANTS.DARK : THEME_CONSTANTS.LIGHT;
  setTheme(systemTheme, false);

  updateThemeToggleButtons();
  document.dispatchEvent(new CustomEvent('themeModeChanged', { detail: { isSystem: true } }));

  console.log(`🎨 تفعيل الثيم التلقائي: ${systemTheme}`);
  return systemTheme;
}

export function disableSystemTheme() {
  if (!$themeState.isSystem) return;

  if ($themeState.systemMedia && $themeState.systemListener) {
    $themeState.systemMedia.removeEventListener('change', $themeState.systemListener);
  }
  $themeState.systemMedia = null;
  $themeState.systemListener = null;
  $themeState.isSystem = false;

  document.dispatchEvent(new CustomEvent('themeModeChanged', { detail: { isSystem: false } }));
  console.log('🎨 تعطيل الثيم التلقائي');
}

// ==== 12. تطبيق الثيم على DOM ====

function applyThemeToDOM() {
  document.body.setAttribute('data-theme', $themeState.current);
  document.documentElement.setAttribute('data-theme', $themeState.current);

  updateMetaThemeColor();
  updateThemeToggleButtons();
  updateThemeIcons();
}

function updateMetaThemeColor() {
  const meta = document.getElementById('theme-color-meta');
  if (!meta) return;
  const isDark = $themeState.current === THEME_CONSTANTS.DARK;
  const styles = getComputedStyle(document.documentElement);
  const token = isDark ? '--background-light' : '--primary';
  const value = styles.getPropertyValue(token).trim();
  meta.content = value || (isDark ? '#121212' : '#2196f3');
}

function applyColorThemeToDOM() {
  const color = $themeState.currentColor;
  const links = THEME_CONSTANTS.AVAILABLE_COLORS.map(c => ({
    color: c,
    link: document.querySelector(`link[href*="theme-${c}.css"]`)
  }));
  const active = links.find(item => item.color === color)?.link;

  THEME_CONSTANTS.AVAILABLE_COLORS.forEach(c => document.body.classList.remove(`theme-${c}`));
  document.body.classList.add(`theme-${color}`);

  if (!active) {
    console.warn(`⚠️ لم يتم العثور على رابط الثيم الملون: theme-${color}.css`);
    return;
  }

  const previous = $themeState.lastAppliedColor;

  const finish = (loaded) => {
    if ($themeState.currentColor !== color) return;

    if (!loaded) {
      // ==== فشل التحميل: نُبقي الثيم السابق فعّالًا ونعيد الحالة إليه ====
      console.warn(`⚠️ تعذّر تحميل theme-${color}.css، الرجوع إلى ${previous || 'الافتراضي'}`);
      active.disabled = true;
      const fallback = previous && previous !== color ? previous : THEME_CONSTANTS.DEFAULT_COLOR;
      if (fallback !== color) {
        $themeState.currentColor = fallback;
        THEME_CONSTANTS.AVAILABLE_COLORS.forEach(c => document.body.classList.remove(`theme-${c}`));
        document.body.classList.add(`theme-${fallback}`);
        const fb = links.find(item => item.color === fallback)?.link;
        if (fb) fb.disabled = false;
        if (window.$appState) window.$appState.colorTheme = fallback;
      }
      updateMetaThemeColor();
      return;
    }

    links.forEach(item => {
      if (item.link && item.link !== active) item.link.disabled = true;
    });
    $themeState.lastAppliedColor = color;
    updateMetaThemeColor();
    console.log(`🎨 تم تفعيل الثيم الملون: ${color}`);
  };

  const wasDisabled = active.disabled;
  active.disabled = false;

  if (!wasDisabled || active.sheet) {
    finish(true);
    return;
  }

  let done = false;
  const once = (loaded) => { if (done) return; done = true; finish(loaded); };
  active.addEventListener('load', () => once(true), { once: true });
  active.addEventListener('error', () => once(false), { once: true });
  setTimeout(() => once(Boolean(active.sheet)), THEME_CONSTANTS.COLOR_LOAD_TIMEOUT);
}

function updateThemeToggleButtons() {
  const isDark = $themeState.current === THEME_CONSTANTS.DARK;

  document.querySelectorAll('.theme-toggle').forEach(button => {
    button.setAttribute('aria-pressed', String(isDark));
  });

  document.querySelectorAll('.theme-toggle-sidebar').forEach(button => {
    button.setAttribute('aria-checked', String(isDark));
  });
}

function updateThemeIcons() {
  const isDark = $themeState.current === THEME_CONSTANTS.DARK;
  document.querySelectorAll('.theme-toggle .light-icon').forEach(icon => {
    icon.style.display = isDark ? 'none' : 'inline-block';
  });
  document.querySelectorAll('.theme-toggle .dark-icon').forEach(icon => {
    icon.style.display = isDark ? 'inline-block' : 'none';
  });
}

// ==== 13. إدارة الأحداث ====

function handleMotionPreferenceChange(e) {
  $themeState.isReducedMotion = e.matches;
}

function notifyThemeChange(oldTheme, newTheme) {
  if (typeof EventBus !== 'undefined' && EventBus.emit) {
    EventBus.emit('theme:toggled', { theme: newTheme, oldTheme });
  }

  [...$themeState.listeners].forEach(listener => {
    try { listener(oldTheme, newTheme); } catch (e) { console.error(e); }
  });

  document.dispatchEvent(new CustomEvent('themeChanged', {
    detail: { oldTheme, newTheme, isSystem: $themeState.isSystem, timestamp: Date.now() }
  }));
}

function notifyColorThemeChange(oldColor, newColor) {
  EventBus.emit('theme:colorChanged', { color: newColor, oldColor });

  [...$themeState.colorListeners].forEach(listener => {
    try { listener(oldColor, newColor); } catch (e) { console.error(e); }
  });

  document.dispatchEvent(new CustomEvent('colorThemeChanged', {
    detail: { oldColor, newColor, timestamp: Date.now() }
  }));
}

// ==== 14. تعريض الدوال عالميًا ====
function exposeGlobalFunctions() {
  window.toggleTheme = toggleTheme;
  window.getCurrentTheme = getCurrentTheme;
  window.getCurrentColorTheme = getCurrentColorTheme;
  window.setTheme = setTheme;
  window.setColorTheme = setColorTheme;

  window.$themeManager = {
    initialize: initializeTheme,
    setTheme,
    setColorTheme,
    applyUserPreferences,
    toggleTheme,
    toggleColorTheme,
    enableSystemTheme,
    disableSystemTheme,
    getCurrentTheme,
    getCurrentColorTheme,
    isDarkMode,
    isSystemTheme,
    addListener: addThemeListener,
    removeListener: removeThemeListener,
    addColorListener: addColorThemeListener,
    removeColorListener: removeColorThemeListener,
    getState: getThemeState,
    constants: THEME_CONSTANTS
  };
}

// ==== 15. التنظيف ====
export function destroyTheme() {
  disableSystemTheme();

  clearTimeout($themeState.transitionTimeout);
  clearTimeout($themeState.syncTimer);
  if ($themeState.uiRaf) cancelAnimationFrame($themeState.uiRaf);
  $themeState.transitionOverlay?.remove();
  $themeState.uiObserver?.disconnect();
  $themeState.motionMedia?.removeEventListener('change', handleMotionPreferenceChange);

  if ($themeState.storageHandler) window.removeEventListener('storage', $themeState.storageHandler);
  if ($themeState.visibilityHandler) document.removeEventListener('visibilitychange', $themeState.visibilityHandler);

  if ($themeState.userStateHandler) {
    try {
      const off = EventBus.off || EventBus.removeListener;
      if (typeof off === 'function') off.call(EventBus, 'userStateChanged', $themeState.userStateHandler);
    } catch (_e) { }
  }

  THEME_CONSTANTS.AVAILABLE_COLORS.forEach(c => document.body?.classList.remove(`theme-${c}`));

  ['toggleTheme', 'getCurrentTheme', 'getCurrentColorTheme', 'setTheme', 'setColorTheme', '$themeManager']
    .forEach(name => { try { delete window[name]; } catch (_e) { window[name] = undefined; } });

  $themeState = {
    ...$themeState,
    listeners: [],
    colorListeners: [],
    transitionTimeout: null,
    transitionOverlay: null,
    systemMedia: null,
    systemListener: null,
    syncTimer: null,
    syncListenerAttached: false,
    userStateHandler: null,
    motionMedia: null,
    uiObserver: null,
    uiRaf: 0,
    storageHandler: null,
    visibilityHandler: null,
    lastAppliedColor: null,
    isInitialized: false
  };
}

// ==== 16. الواجهة العامة ====

export function getCurrentTheme() {
  return $themeState.current;
}

export function getCurrentColorTheme() {
  return $themeState.currentColor;
}

export function isDarkMode() {
  return $themeState.current === THEME_CONSTANTS.DARK;
}

export function isSystemTheme() {
  return $themeState.isSystem;
}

export function addThemeListener(callback) {
  if (typeof callback === 'function') $themeState.listeners.push(callback);
}

export function removeThemeListener(callback) {
  const index = $themeState.listeners.indexOf(callback);
  if (index !== -1) $themeState.listeners.splice(index, 1);
}

export function addColorThemeListener(callback) {
  if (typeof callback === 'function') $themeState.colorListeners.push(callback);
}

export function removeColorThemeListener(callback) {
  const index = $themeState.colorListeners.indexOf(callback);
  if (index !== -1) $themeState.colorListeners.splice(index, 1);
}

export function getThemeState() {
  return {
    theme: $themeState.current,
    colorTheme: $themeState.currentColor,
    isSystem: $themeState.isSystem,
    isReducedMotion: $themeState.isReducedMotion,
    initialized: $themeState.isInitialized
  };
}

export default {
  initialize: initializeTheme,
  setTheme,
  setColorTheme,
  applyUserPreferences,
  toggleTheme,
  toggleColorTheme,
  enableSystemTheme,
  disableSystemTheme,
  getCurrentTheme,
  getCurrentColorTheme,
  isDarkMode,
  isSystemTheme,
  addListener: addThemeListener,
  removeListener: removeThemeListener,
  addColorListener: addColorThemeListener,
  removeColorListener: removeColorThemeListener,
  constants: THEME_CONSTANTS
};

// ==== تنفيذ التطبيق المبكر عند تقييم الوحدة ====
applySavedThemeEarly();
