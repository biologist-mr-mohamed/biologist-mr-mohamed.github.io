/* js/ui/directing.js | الشخصية التوجيهية الذكية | الإصدار 5.0.0 */

// ==== 1. الاستيراد ====
import { getCurrentUser } from '../core/session.js';
import { EventBus } from '../core/event-bus.js';

// ==== 2. التكوين والثوابت ====
const CONFIG = Object.freeze({
  CONTAINER_ID: 'directing-character',
  DEFAULT_DURATION: 5000,
  AUTO_HIDE: true,
  MEMORY_STORAGE_KEY: 'biologist_directing_memory',
  PREFS_STORAGE_KEY: 'biologist_directing_prefs',
  QUEUE_MAX: 5,
  MESSAGE_TTL_MS: 20_000,
  EVENT_DEDUPE_MS: 1500,
  WELCOME_WAIT_MS: 6000,
  LOGIN_DEDUPE_MS: 5000,
  BLOCK_RETRY_MS: 1000,
  HIDE_ANIM_MS: 300,
  ANIMATION_RESET_MS: 600,
  TIP_COOLDOWN_MS: 86_400_000,
  TIPS_MAX: 10,
  PRELOADER_ID: 'app-preloader',
  BLOCKING_BODY_CLASSES: ['ann-open', 'modals-body-locked'],
  HOME_PATHS: ['/', '/home', '/index.html'],
  SPRITE: {
    URL: '/assets/avatars/directing/avatars_directing.png',
    WIDTH: 1642,
    HEIGHT: 656,
    COLS: 5,
    ROWS: 2
  }
});

const EXPRESSIONS = Object.freeze({
  MALE: ['smile', 'think', 'surprised', 'thumbs_up', 'explain'],
  FEMALE: ['smile', 'explain', 'confused', 'celebrate', 'point']
});

const COOLDOWNS = Object.freeze({
  welcome: 30 * 60_000,
  welcome_back: 30 * 60_000,
  lesson_start: 45 * 60_000,
  encouragement: 10 * 60_000,
  study_tip: 30 * 60_000,
  success: 5000,
  error: 5000
});

const ANIMATION_CLASSES = Object.freeze(['bounce', 'pop', 'jump', 'gentle', 'idle', 'celebrate', 'point', 'tilt']);

// ==== 3. محرك المشاعر ====
const EMOTION_STATES = Object.freeze({
  HAPPY: 'happy',
  SAD: 'sad',
  PROUD: 'proud',
  THINKING: 'thinking',
  SURPRISED: 'surprised',
  ENCOURAGING: 'encouraging',
  CELEBRATING: 'celebrating',
  CONFUSED: 'confused',
  NEUTRAL: 'neutral'
});

const EMOTION_CONFIG = Object.freeze({
  [EMOTION_STATES.HAPPY]: { expression: 'smile', animation: 'bounce' },
  [EMOTION_STATES.SAD]: { expression: 'confused', animation: 'gentle' },
  [EMOTION_STATES.PROUD]: { expression: 'thumbs_up', animation: 'celebrate' },
  [EMOTION_STATES.THINKING]: { expression: 'think', animation: 'idle' },
  [EMOTION_STATES.SURPRISED]: { expression: 'surprised', animation: 'pop' },
  [EMOTION_STATES.ENCOURAGING]: { expression: 'explain', animation: 'point' },
  [EMOTION_STATES.CELEBRATING]: { expression: 'celebrate', animation: 'jump' },
  [EMOTION_STATES.CONFUSED]: { expression: 'confused', animation: 'tilt' },
  [EMOTION_STATES.NEUTRAL]: { expression: 'smile', animation: 'idle' }
});

function detectEmotion(messageKey, context) {
  const { score, passed, attempts, streak, levelUp, medal } = context;

  if (medal) return EMOTION_STATES.CELEBRATING;
  if (levelUp) return EMOTION_STATES.PROUD;

  switch (messageKey) {
    case 'exam_success':
      if (score >= 90) return EMOTION_STATES.CELEBRATING;
      return EMOTION_STATES.HAPPY;
    case 'exam_fail':
      if (score < 50 && attempts > 1) return EMOTION_STATES.SAD;
      if (score >= 50) return EMOTION_STATES.ENCOURAGING;
      return passed ? EMOTION_STATES.HAPPY : EMOTION_STATES.THINKING;
    case 'exam_start':
      return EMOTION_STATES.THINKING;
    case 'lesson_complete':
    case 'success':
      return EMOTION_STATES.HAPPY;
    case 'medal_earned':
      return EMOTION_STATES.CELEBRATING;
    case 'level_up':
      return EMOTION_STATES.PROUD;
    case 'encouragement':
      return streak >= 5 ? EMOTION_STATES.PROUD : EMOTION_STATES.ENCOURAGING;
    case 'welcome_back':
      return streak > 0 ? EMOTION_STATES.HAPPY : EMOTION_STATES.NEUTRAL;
    case 'error':
      return EMOTION_STATES.SURPRISED;
    default:
      return EMOTION_STATES.NEUTRAL;
  }
}

// ==== 4. نظام الذاكرة ====
function getDefaultMemory() {
  return {
    lastScore: null,
    lastExamPassed: null,
    weakTopics: [],
    strongTopics: [],
    streak: 0,
    totalExams: 0,
    totalLessons: 0,
    lastLogin: null,
    lastWelcomeAt: 0,
    consecutiveFails: 0,
    lastEmotion: null,
    tipsGiven: {}
  };
}

function normalizeTips(raw) {
  if (Array.isArray(raw)) {
    return raw.reduce((acc, id) => ({ ...acc, [id]: 0 }), {});
  }
  return raw && typeof raw === 'object' ? raw : {};
}

class DirectingMemory {
  constructor(userId) {
    this.userId = userId;
    this.data = this.load();
  }

  storageKey() {
    return `${CONFIG.MEMORY_STORAGE_KEY}_${this.userId}`;
  }

  load() {
    try {
      const stored = localStorage.getItem(this.storageKey());
      const parsed = stored ? JSON.parse(stored) : null;
      const merged = { ...getDefaultMemory(), ...(parsed && typeof parsed === 'object' ? parsed : {}) };
      merged.tipsGiven = normalizeTips(merged.tipsGiven);
      return merged;
    } catch {
      return getDefaultMemory();
    }
  }

  save() {
    try {
      localStorage.setItem(this.storageKey(), JSON.stringify(this.data));
    } catch (error) {
      console.warn('[Directing] فشل حفظ الذاكرة:', error);
    }
  }

  update(updates) {
    this.data = { ...this.data, ...updates };
    this.save();
  }

  recordExam(score, passed, topic = null) {
    this.data.totalExams += 1;
    this.data.lastScore = score;
    this.data.lastExamPassed = passed;

    if (passed) {
      this.data.consecutiveFails = 0;
      if (topic) this.data.strongTopics.push(topic);
    } else {
      this.data.consecutiveFails += 1;
      if (topic) this.data.weakTopics.push(topic);
    }

    this.data.weakTopics = [...new Set(this.data.weakTopics)].slice(-5);
    this.data.strongTopics = [...new Set(this.data.strongTopics)].slice(-5);
    this.save();
  }

  recordLesson(topic = null) {
    this.data.totalLessons += 1;
    if (topic) this.data.strongTopics.push(topic);
    this.data.strongTopics = [...new Set(this.data.strongTopics)].slice(-5);
    this.save();
  }

  updateStreak(streak) {
    const value = Number.isFinite(streak) ? streak : 0;
    if (this.data.streak === value) return;
    this.data.streak = value;
    this.save();
  }

  canGiveTip(tipId) {
    const last = this.data.tipsGiven[tipId];
    return last === undefined || Date.now() - last >= CONFIG.TIP_COOLDOWN_MS;
  }

  markTipGiven(tipId) {
    this.data.tipsGiven[tipId] = Date.now();
    const entries = Object.entries(this.data.tipsGiven).sort((a, b) => b[1] - a[1]).slice(0, CONFIG.TIPS_MAX);
    this.data.tipsGiven = Object.fromEntries(entries);
    this.save();
  }
}

// ==== 5. مولد الرسائل ====
const MESSAGE_TEMPLATES = Object.freeze({
  welcome: {
    default: '🌟 أهلاً بك في بيولوجست!',
    variants: [
      { condition: (ctx) => ctx.streak >= 5, text: '🔥 ماشاء الله! بقالك {streak} أيام متواصلة!', emotion: EMOTION_STATES.PROUD },
      { condition: (ctx) => ctx.timeOfDay === 'night', text: '🌙 مساء الخير! ليلة هادية ومذاكرة مفيدة', emotion: EMOTION_STATES.NEUTRAL },
      { condition: () => true, text: '🎓 أهلاً يا بطل! جهز نفسك نبدأ رحلة النهاردة!' }
    ]
  },
  welcome_back: {
    default: '👋 نورتنا تاني!',
    variants: [
      { condition: (ctx) => ctx.streak > 0, text: '👋 رجعت يا وحش! مستمر {streak} أيام ورا بعض!', emotion: EMOTION_STATES.HAPPY },
      { condition: (ctx) => ctx.memory?.consecutiveFails > 1, text: '💪 رجوعك النهاردة قوة! نعوض اللي فات سوا', emotion: EMOTION_STATES.ENCOURAGING },
      { condition: () => true, text: '👋 أهلاً بعودتك! جاهز تكمل من حيث وقفت؟' }
    ]
  },
  exam_start: {
    default: '📝 بالتوفيق في الامتحان!',
    variants: [
      { condition: (ctx) => ctx.memory?.consecutiveFails > 0, text: '🎯 ركّز كويس المرة دي، أنت قدها!', emotion: EMOTION_STATES.ENCOURAGING },
      { condition: (ctx) => ctx.attempts > 1, text: '📚 حاول تاني، كل مرة بتتعلّم حاجة جديدة', emotion: EMOTION_STATES.THINKING },
      { condition: () => true, text: '📝 جهز نفسك! اقرا كل سؤال كويس قبل ما تختار' }
    ]
  },
  exam_success: {
    default: '🎉 مبروك النجاح!',
    variants: [
      { condition: (ctx) => Boolean(ctx.medal), text: '🥇 ميدالية {medal}! إنت من المتفوقين', emotion: EMOTION_STATES.CELEBRATING },
      { condition: (ctx) => ctx.levelUp, text: '⬆️ وLevel Up كمان! إنت بتطير النهاردة', emotion: EMOTION_STATES.PROUD },
      { condition: (ctx) => ctx.score >= 95, text: '🏆 ياااه! درجة خرافية! إنت بطل بجد', emotion: EMOTION_STATES.CELEBRATING },
      { condition: (ctx) => ctx.score >= 80, text: '🎯 أداء ممتاز! شغل عالي أوي', emotion: EMOTION_STATES.PROUD },
      { condition: () => true, text: '🎉 مبروك! نجحت في الامتحان وكملت خطوة جديدة', emotion: EMOTION_STATES.HAPPY }
    ]
  },
  exam_fail: {
    default: '💪 متزعلش، حاول تاني!',
    variants: [
      { condition: (ctx) => ctx.score >= 60, text: '😅 قربت أوي! راجع الدرس وهتعدي بسهولة', emotion: EMOTION_STATES.ENCOURAGING },
      { condition: (ctx) => ctx.attempts >= 2, text: '📖 عارف إنها صعبة شوية، بس إنت قربت تفهمها. نراجع سوا؟', emotion: EMOTION_STATES.THINKING },
      { condition: (ctx) => ctx.memory?.weakTopics?.length > 0, text: '💡 نركز على "{topic}" المرّة الجاية، هتفرق كتير', emotion: EMOTION_STATES.THINKING },
      { condition: () => true, text: '💪 متزعلش! المذاكرة هي المفتاح، أنت تقدر!', emotion: EMOTION_STATES.ENCOURAGING }
    ]
  },
  lesson_start: {
    default: '📚 يلا نبدأ الدرس!',
    variants: [
      { condition: (ctx) => ctx.timeOfDay === 'night', text: '🌙 درس هادي قبل النوم، ركّز معايا', emotion: EMOTION_STATES.NEUTRAL },
      { condition: () => true, text: '📚 يلا نبدأ الدرس! ركّز وهتفهم كل حاجة', emotion: EMOTION_STATES.THINKING }
    ]
  },
  lesson_complete: {
    default: '📖 أحسنت! خلصت الدرس',
    variants: [
      { condition: (ctx) => ctx.streak >= 3, text: '📚 درس جديد اتعلم! بقالك {streak} أيام متواصل، عاش!', emotion: EMOTION_STATES.HAPPY },
      { condition: () => true, text: '📖 أحسنت! خلصت الدرس. جاهز للامتحان بتاعه؟' }
    ]
  },
  medal_earned: {
    default: '🥇 ميدالية جديدة!',
    variants: [
      { condition: (ctx) => Boolean(ctx.medal), text: '🥇 ميدالية {medal} جديدة! إنت من المتفوقين', emotion: EMOTION_STATES.CELEBRATING },
      { condition: () => true, text: '🥇 ميدالية جديدة! تستاهل كل تعبك' }
    ]
  },
  level_up: {
    default: '⬆️ مستوى جديد!',
    variants: [
      { condition: () => true, text: '⬆️ مبروك! وصلت لمستوى جديد، كمل بنفس الحماس', emotion: EMOTION_STATES.PROUD }
    ]
  },
  encouragement: {
    default: '💪 أنت قدها!',
    variants: [
      { condition: (ctx) => ctx.streak >= 5, text: '🔥 إنت ماكنة! بقالك {streak} أيام متواصلة!', emotion: EMOTION_STATES.PROUD },
      { condition: () => true, text: '💪 أنت قدها! المثابرة بتوصلك للنجاح. كمل!' }
    ]
  },
  study_tip: {
    default: '💡 نصيحة: خد راحة 5 دقائق كل نص ساعة',
    variants: [
      { condition: (ctx) => ctx.timeOfDay === 'night', text: '🌙 متسهرش كتير، نام بدري عشان تركز الصبح', emotion: EMOTION_STATES.NEUTRAL },
      { condition: () => true, text: '💡 نصيحة: ذاكر في مكان هادي ومرتب عشان تركّز أكتر' }
    ]
  },
  error: {
    default: '⚠️ حصل خطأ',
    variants: [
      { condition: () => true, text: '⚠️ حصل خطأ بسيط، حاول تاني أو كلم الدعم لو تكرر' }
    ]
  },
  success: {
    default: '✅ تم بنجاح!',
    variants: [
      { condition: () => true, text: '🎉 يا سلام! عملية ناجحة. استمر في التألق' }
    ]
  }
});

function fillTemplate(text, context) {
  return text
    .replace(/\{streak\}/g, String(context.streak || 0))
    .replace(/\{score\}/g, String(context.score ?? 0))
    .replace(/\{medal\}/g, String(context.medal || ''))
    .replace(/\{topic\}/g, String(context.topic || context.memory?.weakTopics?.[0] || 'الدرس'));
}

function generateMessage(messageKey, context) {
  const group = MESSAGE_TEMPLATES[messageKey];
  if (!group) return { text: '✨ بيولوجست هنا لمساعدتك', emotion: null };

  const variant = group.variants.find((item) => item.condition(context));
  if (variant) return { text: fillTemplate(variant.text, context), emotion: variant.emotion || null };
  return { text: group.default, emotion: null };
}

// ==== 6. الحالة الداخلية ====
const state = {
  initialized: false,
  enabled: true,
  currentUser: null,
  memory: null,
  currentExpression: 'smile',
  currentGender: 'male',
  elements: { container: null, sprite: null, messageBox: null, messageText: null, closeBtn: null },
  queue: [],
  isShowing: false,
  hideTimeout: null,
  hideAnimTimeout: null,
  queueTimer: null,
  retryTimer: null,
  welcomeTimer: null,
  welcomeUnsub: null,
  animationTimer: null,
  loginUserId: null,
  loginAt: 0,
  lastShownAt: new Map(),
  lastEventAt: new Map(),
  eventUnsubscribers: [],
  abort: null
};

// ==== 7. التفضيلات ====
function readPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG.PREFS_STORAGE_KEY) || 'null');
    return { enabled: raw?.enabled !== false };
  } catch {
    return { enabled: true };
  }
}

function setEnabled(enabled) {
  state.enabled = enabled !== false;
  try {
    localStorage.setItem(CONFIG.PREFS_STORAGE_KEY, JSON.stringify({ enabled: state.enabled }));
  } catch { }

  if (!state.enabled) {
    clearQueue();
    hideCharacter();
  }
  EventBus.emit('directing:preferencesChanged', { enabled: state.enabled });
  return state.enabled;
}

// ==== 8. دوال Sprite ====
function getSpritePosition(gender, expression) {
  const list = gender === 'male' ? EXPRESSIONS.MALE : EXPRESSIONS.FEMALE;
  const colIndex = Math.max(0, list.indexOf(expression));
  const rowIndex = gender === 'male' ? 0 : 1;
  const step = 100 / (CONFIG.SPRITE.COLS - 1);
  return `${colIndex * step}% ${rowIndex * 100}%`;
}

function resolveExpression(gender, expression) {
  if (gender === 'female' && expression === 'thumbs_up') return 'celebrate';
  if (gender === 'male' && expression === 'celebrate') return 'thumbs_up';
  if (gender === 'male' && expression === 'confused') return 'think';
  if (gender === 'female' && (expression === 'think' || expression === 'surprised')) return 'confused';
  return expression;
}

function updateSprite(expression = state.currentExpression) {
  const sprite = state.elements.sprite;
  if (!sprite) return;

  const finalExpression = resolveExpression(state.currentGender, expression);
  state.currentExpression = finalExpression;
  sprite.style.backgroundPosition = getSpritePosition(state.currentGender, finalExpression);
}

// ==== 9. التحكم بالشخصية والحركات ====
function prefersReducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function playAnimation(animationName) {
  const container = state.elements.container;
  if (!container || prefersReducedMotion()) return;

  clearTimeout(state.animationTimer);
  ANIMATION_CLASSES.forEach((name) => container.classList.remove(`anim-${name}`));

  const animClass = `anim-${animationName}`;
  container.classList.add(animClass);
  state.animationTimer = setTimeout(() => container.classList.remove(animClass), CONFIG.ANIMATION_RESET_MS);
}

function showCharacter() {
  const container = state.elements.container;
  if (!container) return;

  clearTimeout(state.hideTimeout);
  clearTimeout(state.hideAnimTimeout);
  state.hideTimeout = null;
  state.hideAnimTimeout = null;

  container.classList.remove('fade-out');
  container.style.display = 'flex';

  if (!prefersReducedMotion()) {
    container.classList.add('anim-enter');
    setTimeout(() => container.classList.remove('anim-enter'), CONFIG.HIDE_ANIM_MS);
  }
}

function hideCharacter() {
  const container = state.elements.container;
  if (!container) return;

  clearTimeout(state.hideTimeout);
  state.hideTimeout = null;

  if (container.style.display === 'none') return;

  container.classList.add('fade-out');
  clearTimeout(state.hideAnimTimeout);
  state.hideAnimTimeout = setTimeout(() => {
    container.style.display = 'none';
    container.classList.remove('fade-out');
    state.hideAnimTimeout = null;
  }, prefersReducedMotion() ? 0 : CONFIG.HIDE_ANIM_MS);
}

// ==== 10. حجب العرض ====
function isPreloaderVisible() {
  const preloader = document.getElementById(CONFIG.PRELOADER_ID);
  return Boolean(preloader) && preloader.getAttribute('data-preloader-state') !== 'hidden';
}

function isBlocked() {
  if (document.hidden || isPreloaderVisible()) return true;
  return CONFIG.BLOCKING_BODY_CLASSES.some((name) => document.body.classList.contains(name));
}

function isHomePath() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  return CONFIG.HOME_PATHS.includes(path);
}

// ==== 11. طابور الرسائل ====
function resolvePriority(messageKey, options) {
  if (messageKey === 'error') return 5;
  if (messageKey === 'exam_success' || messageKey === 'exam_fail') {
    return options.medal || options.levelUp ? 6 : 4;
  }
  if (messageKey === 'medal_earned' || messageKey === 'level_up') return 5;
  if (messageKey === 'exam_start' || messageKey === 'lesson_complete') return 3;
  if (messageKey === 'study_tip' || messageKey === 'lesson_start') return 1;
  return 2;
}

function inCooldown(messageKey) {
  const window_ms = COOLDOWNS[messageKey];
  if (!window_ms) return false;
  const last = state.lastShownAt.get(messageKey);
  return last !== undefined && Date.now() - last < window_ms;
}

function clearQueue() {
  state.queue = [];
  state.isShowing = false;
  clearTimeout(state.queueTimer);
  clearTimeout(state.retryTimer);
  state.queueTimer = null;
  state.retryTimer = null;
}

function dropExpired() {
  const now = Date.now();
  state.queue = state.queue.filter((item) => now - item.at < CONFIG.MESSAGE_TTL_MS);
}

function enqueueMessage(messageKey, options) {
  state.queue.push({ key: messageKey, options, priority: resolvePriority(messageKey, options), at: Date.now() });
  state.queue.sort((a, b) => b.priority - a.priority || a.at - b.at);
  if (state.queue.length > CONFIG.QUEUE_MAX) state.queue.length = CONFIG.QUEUE_MAX;
  processQueue();
}

function scheduleProcess(delay) {
  clearTimeout(state.retryTimer);
  state.retryTimer = setTimeout(processQueue, delay);
}

function processQueue() {
  clearTimeout(state.retryTimer);
  state.retryTimer = null;

  if (state.isShowing || !state.enabled) return;
  dropExpired();
  if (!state.queue.length) return;

  if (isBlocked()) {
    scheduleProcess(CONFIG.BLOCK_RETRY_MS);
    return;
  }

  const { key, options } = state.queue.shift();
  state.isShowing = true;
  displayMessage(key, options);

  const duration = options.duration || CONFIG.DEFAULT_DURATION;
  state.queueTimer = setTimeout(() => {
    state.isShowing = false;
    state.queueTimer = null;
    processQueue();
  }, duration + CONFIG.HIDE_ANIM_MS);
}

function interruptCurrent() {
  if (!state.isShowing) return;
  clearTimeout(state.queueTimer);
  state.queueTimer = null;
  state.isShowing = false;
  hideCharacter();
}

// ==== 12. عرض الرسالة ====
function getTimeOfDay() {
  const hour = new Date().getHours();
  if (hour >= 22 || hour < 5) return 'night';
  if (hour >= 18) return 'evening';
  if (hour >= 12) return 'afternoon';
  return 'morning';
}

function ensureMemory(user) {
  if (!user?.id) return;
  if (!state.memory || state.memory.userId !== user.id) state.memory = new DirectingMemory(user.id);
}

const TONE_BY_KEY = Object.freeze({
  exam_success: 'success',
  lesson_complete: 'success',
  success: 'success',
  level_up: 'success',
  medal_earned: 'success',
  exam_fail: 'encourage',
  encouragement: 'encourage',
  error: 'error',
  study_tip: 'tip'
});

function applyTone(messageKey, duration) {
  const container = state.elements.container;
  if (!container) return;

  const tone = TONE_BY_KEY[messageKey];
  if (tone) container.setAttribute('data-tone', tone);
  else container.removeAttribute('data-tone');

  container.style.setProperty('--dir-duration', `${duration}ms`);
  container.classList.remove('dir-run');
  void container.offsetWidth;
  container.classList.add('dir-run');
}

function displayMessage(messageKey, options = {}) {
  const user = getCurrentUser();
  state.currentUser = user;
  state.currentGender = user?.gender === 'female' ? 'female' : 'male';
  ensureMemory(user);

  const context = {
    event: messageKey,
    score: options.score,
    passed: options.passed,
    attempts: options.attempts || 1,
    streak: user?.streak || state.memory?.data?.streak || 0,
    levelUp: options.levelUp || false,
    medal: options.medal || null,
    topic: options.topic || null,
    timeOfDay: getTimeOfDay(),
    memory: state.memory?.data || null,
    ...options.context
  };

  const generated = options.customMessage
    ? { text: String(options.customMessage), emotion: null }
    : generateMessage(messageKey, context);

  const emotionState = generated.emotion || detectEmotion(messageKey, context);
  const emotionConfig = EMOTION_CONFIG[emotionState] || EMOTION_CONFIG[EMOTION_STATES.NEUTRAL];

  updateSprite(options.expression || emotionConfig.expression);

  if (state.elements.messageText) state.elements.messageText.textContent = generated.text;

  showCharacter();
  applyTone(messageKey, options.duration || CONFIG.DEFAULT_DURATION);
  playAnimation(emotionConfig.animation);

  state.lastShownAt.set(messageKey, Date.now());
  if (state.memory) state.memory.update({ lastEmotion: emotionState });

  const autoHide = options.autoHide !== undefined ? options.autoHide : CONFIG.AUTO_HIDE;
  const duration = options.duration || CONFIG.DEFAULT_DURATION;
  if (autoHide) state.hideTimeout = setTimeout(hideCharacter, duration);
}

export function showDirectingMessage(messageKey, options = {}) {
  if (!state.initialized || !state.enabled) return false;
  if (!MESSAGE_TEMPLATES[messageKey] && !options.customMessage) {
    console.warn(`[Directing] مفتاح رسالة غير معروف: ${messageKey}`);
    return false;
  }
  if (!options.force && inCooldown(messageKey)) return false;

  enqueueMessage(messageKey, options);
  return true;
}

// ==== 13. معالجات الأحداث ====
function sanitizeScore(value) {
  const score = Number(value);
  return Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : undefined;
}

function isDuplicateEvent(eventType) {
  const now = Date.now();
  const last = state.lastEventAt.get(eventType) || 0;
  if (now - last < CONFIG.EVENT_DEDUPE_MS) return true;
  state.lastEventAt.set(eventType, now);
  return false;
}

function isCurrentUserEvent(detail) {
  const user = getCurrentUser();
  if (!user) return false;
  return detail?.userId === undefined || detail.userId === user.id;
}

function handleExamComplete(detail) {
  const user = getCurrentUser();
  ensureMemory(user);

  const score = sanitizeScore(detail.score);
  const passed = Boolean(detail.passed);
  state.memory?.recordExam(score ?? null, passed, detail.topic || null);

  showDirectingMessage(passed ? 'exam_success' : 'exam_fail', {
    score,
    passed,
    attempts: detail.attempts,
    medal: detail.medal,
    levelUp: detail.levelUp,
    topic: detail.topic
  });

  if (!passed && state.memory?.data.consecutiveFails >= 3 && state.memory.canGiveTip('fail_3_times')) {
    state.memory.markTipGiven('fail_3_times');
    showDirectingMessage('study_tip', {
      force: true,
      customMessage: 'واضح إنك محتاج تغير طريقة المذاكرة شوية 👀. جرب تراجع الدرس الأول بأول أو تشوف فيديو تاني!'
    });
  }
}

function handleStreakUpdated(detail) {
  if (!isCurrentUserEvent(detail)) return;
  const streak = Number(detail.streak) || 0;
  ensureMemory(getCurrentUser());
  state.memory?.updateStreak(streak);

  const recentWelcome = ['welcome', 'welcome_back']
    .some((key) => Date.now() - (state.lastShownAt.get(key) || 0) < 60_000);
  if (detail.updated && streak >= 5 && !recentWelcome) {
    showDirectingMessage('encouragement', { context: { streak } });
  }
}

function handleSystemEvent(eventType, detail = {}) {
  if (!state.initialized || isDuplicateEvent(eventType)) return;

  switch (eventType) {
    case 'exam:start':
      showDirectingMessage('exam_start', { attempts: detail.attempts });
      break;
    case 'exam:complete':
      handleExamComplete(detail);
      break;
    case 'lesson:completed':
      ensureMemory(getCurrentUser());
      state.memory?.recordLesson(detail.topic || null);
      showDirectingMessage('lesson_complete', { topic: detail.topic });
      break;
    case 'lesson:loaded':
      showDirectingMessage('lesson_start');
      break;
    case 'streak:updated':
      handleStreakUpdated(detail);
      break;
    case 'level:up':
      showDirectingMessage('level_up', { levelUp: true });
      break;
    case 'medal:earned':
      showDirectingMessage('medal_earned', { medal: detail.medal });
      break;
    case 'study_tip:show':
      showDirectingMessage('study_tip');
      break;
    case 'directing:show':
      if (detail.key) showDirectingMessage(detail.key, detail.options || {});
      break;
    default:
      break;
  }
}

// ==== 14. الدخول والخروج ====
function clearWelcomeWait() {
  clearTimeout(state.welcomeTimer);
  state.welcomeTimer = null;
  if (typeof state.welcomeUnsub === 'function') state.welcomeUnsub();
  state.welcomeUnsub = null;
}

function scheduleWelcome(messageKey) {
  clearWelcomeWait();
  const fire = () => {
    clearWelcomeWait();
    showDirectingMessage(messageKey);
  };

  if (!isHomePath()) {
    fire();
    return;
  }
  state.welcomeUnsub = EventBus.on('announcements:idle', fire, { once: true });
  state.welcomeTimer = setTimeout(fire, CONFIG.WELCOME_WAIT_MS);
}

function todayKey() {
  return new Date().toLocaleDateString('en-CA');
}

function onLogin(user) {
  if (!user?.id || !state.initialized) return;
  const now = Date.now();
  if (state.loginUserId === user.id && now - state.loginAt < CONFIG.LOGIN_DEDUPE_MS) return;
  state.loginUserId = user.id;
  state.loginAt = now;

  state.currentGender = user.gender === 'female' ? 'female' : 'male';
  state.memory = new DirectingMemory(user.id);
  updateSprite('smile');

  const memory = state.memory.data;
  if (now - (memory.lastWelcomeAt || 0) < COOLDOWNS.welcome) return;

  const isReturning = Boolean(memory.lastLogin) && memory.lastLogin !== todayKey();
  state.memory.update({ lastLogin: todayKey(), lastWelcomeAt: now });
  scheduleWelcome(isReturning ? 'welcome_back' : 'welcome');
}

function onLogout() {
  clearWelcomeWait();
  clearQueue();
  hideCharacter();
  state.memory = null;
  state.currentUser = null;
  state.loginUserId = null;
  state.loginAt = 0;
  state.lastShownAt.clear();
}

// ==== 15. بناء الواجهة ====
function createElements() {
  let container = document.getElementById(CONFIG.CONTAINER_ID);
  if (!container) {
    container = document.createElement('div');
    container.id = CONFIG.CONTAINER_ID;
    container.className = 'directing-character';
    container.style.display = 'none';
    document.body.appendChild(container);
  }

  let sprite = container.querySelector('.character-sprite');
  if (!sprite) {
    sprite = document.createElement('div');
    sprite.className = 'character-sprite';
    container.appendChild(sprite);
  }
  sprite.style.backgroundImage = `url('${CONFIG.SPRITE.URL}')`;
  sprite.style.backgroundSize = `${CONFIG.SPRITE.COLS * 100}% ${CONFIG.SPRITE.ROWS * 100}%`;
  sprite.style.backgroundRepeat = 'no-repeat';
  sprite.setAttribute('aria-hidden', 'true');

  let messageBox = container.querySelector('.character-message');
  if (!messageBox) {
    messageBox = document.createElement('div');
    messageBox.className = 'character-message';
    container.appendChild(messageBox);
  }

  if (!messageBox.querySelector('.message-arrow')) {
    const arrow = document.createElement('div');
    arrow.className = 'message-arrow';
    messageBox.prepend(arrow);
  }

  let messageText = messageBox.querySelector('.message-text');
  if (!messageText) {
    messageText = document.createElement('span');
    messageText.className = 'message-text';
    messageBox.appendChild(messageText);
  }

  let closeBtn = messageBox.querySelector('.close-message');
  if (!closeBtn) {
    closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'close-message';
    closeBtn.setAttribute('aria-label', 'إغلاق الرسالة');
    const icon = document.createElement('i');
    icon.className = 'fas fa-times';
    icon.setAttribute('aria-hidden', 'true');
    closeBtn.appendChild(icon);
    messageBox.appendChild(closeBtn);
  }

  messageBox.setAttribute('role', 'status');
  messageBox.setAttribute('aria-live', 'polite');
  messageBox.setAttribute('aria-atomic', 'true');

  state.elements = { container, sprite, messageBox, messageText, closeBtn };

  state.abort = new AbortController();
  closeBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    hideCharacter();
    clearTimeout(state.queueTimer);
    state.queueTimer = null;
    state.isShowing = false;
    scheduleProcess(CONFIG.HIDE_ANIM_MS);
  }, { signal: state.abort.signal });
}

function subscribeToEvents() {
  const events = [
    'exam:start', 'exam:complete', 'lesson:completed', 'lesson:loaded',
    'streak:updated', 'level:up', 'medal:earned', 'study_tip:show', 'directing:show'
  ];
  events.forEach((eventName) => {
    state.eventUnsubscribers.push(EventBus.on(eventName, (detail) => handleSystemEvent(eventName, detail)));
  });

  state.eventUnsubscribers.push(EventBus.on('userStateChanged', (detail) => {
    if (detail?.action === 'login') onLogin(detail.user || getCurrentUser());
    else if (detail?.action === 'logout') onLogout();
  }));
  state.eventUnsubscribers.push(EventBus.on('user:logout', onLogout));

  state.eventUnsubscribers.push(EventBus.on('announcements:shown', interruptCurrent));
  state.eventUnsubscribers.push(EventBus.on('modal:opened', interruptCurrent));
  state.eventUnsubscribers.push(EventBus.on('announcements:closed', () => scheduleProcess(600)));
  state.eventUnsubscribers.push(EventBus.on('modal:closed', () => scheduleProcess(400)));
}

// ==== 16. التهيئة والتدمير ====
export function initializeDirecting() {
  if (state.initialized) return true;

  try {
    state.enabled = readPrefs().enabled;
    createElements();
    state.initialized = true;
    subscribeToEvents();

    window.directingAPI = {
      show: showDirectingMessage,
      hide: hideCharacter,
      setEnabled,
      isEnabled: () => state.enabled,
      setExpression: (expression) => updateSprite(expression),
      playAnimation,
      getMemory: () => state.memory?.data
    };

    const user = getCurrentUser();
    if (user?.id) {
      state.currentGender = user.gender === 'female' ? 'female' : 'male';
      updateSprite('smile');
      setTimeout(() => onLogin(getCurrentUser()), 500);
    }
    return true;
  } catch (error) {
    state.initialized = false;
    console.error('[Directing] فشل التهيئة:', error);
    return false;
  }
}

export function destroyDirecting() {
  state.eventUnsubscribers.forEach((unsub) => { if (typeof unsub === 'function') unsub(); });
  state.eventUnsubscribers = [];

  clearWelcomeWait();
  clearQueue();
  clearTimeout(state.hideTimeout);
  clearTimeout(state.hideAnimTimeout);
  clearTimeout(state.animationTimer);
  state.abort?.abort();
  state.abort = null;

  document.getElementById(CONFIG.CONTAINER_ID)?.remove();

  state.elements = { container: null, sprite: null, messageBox: null, messageText: null, closeBtn: null };
  state.memory = null;
  state.currentUser = null;
  state.loginUserId = null;
  state.loginAt = 0;
  state.lastShownAt.clear();
  state.lastEventAt.clear();
  state.initialized = false;
  delete window.directingAPI;
}

export default {
  initialize: initializeDirecting,
  destroy: destroyDirecting,
  show: showDirectingMessage,
  hide: hideCharacter,
  setEnabled
};
