/* views/auth/whatsapp-verify.js | التحقق من رقم الهاتف عبر رسالة واتساب يرسلها المستخدم | الإصدار 1.0.0 */

// ==== 1. الإعدادات ====

const OTP_CONFIG = Object.freeze({
  WORKER_URL: 'https://biologist-otp.biologist-mr-mohamed.workers.dev',
  POLL_MS: 4000,
  SUCCESS_DELAY_MS: 900
});

// ==== 2. أدوات DOM ====

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'className') el.className = value;
    else if (key === 'text') el.textContent = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  children.flat().forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  });
  return el;
}

function icon(classes) {
  return h('i', { className: classes, 'aria-hidden': 'true' });
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ==== 3. الاتصال بالـ Worker ====

async function callWorker(path, payload) {
  let response;
  try {
    response = await fetch(`${OTP_CONFIG.WORKER_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch {
    throw new Error('تعذر الاتصال بالخدمة، تحقق من الإنترنت وحاول مجددًا');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) {
    throw new Error(data.message || 'حدث خطأ، حاول مرة أخرى');
  }
  return data;
}

// ==== 4. النافذة ====

function openOverlay() {
  const closeListeners = new Set();
  let closed = false;

  const body = h('div', { className: 'wv-body' });
  const closeBtn = h('button', { className: 'wv-close', type: 'button', 'aria-label': 'إغلاق' }, icon('fas fa-times'));
  const card = h('div', { className: 'wv-card' }, closeBtn, body);
  const backdrop = h('div', { className: 'wv-backdrop', role: 'dialog', 'aria-modal': 'true' }, card);

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    closeListeners.forEach((fn) => fn());
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') close();
  }

  closeBtn.addEventListener('click', close);
  document.addEventListener('keydown', onKeyDown);
  document.body.append(backdrop);

  return {
    close,
    render: (...nodes) => body.replaceChildren(...nodes),
    onClose: (fn) => closeListeners.add(fn),
    isClosed: () => closed
  };
}

function titleBlock(iconClass, title, text) {
  return [
    h('div', { className: 'wv-icon' }, icon(iconClass)),
    h('h3', { className: 'wv-title', text: title }),
    text ? h('p', { className: 'wv-text', text }) : null
  ];
}

// ==== 5. خطوة التحقق عبر واتساب ====

function verifyInOverlay(ui, phone, purpose) {
  return new Promise((resolve) => {
    let session = null;
    let timer = null;
    let startedAt = 0;
    let checking = false;
    let finished = false;

    function finish(value) {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      resolve(value);
    }

    function onVisible() {
      if (document.visibilityState === 'visible') poll();
    }

    function renderLoading(message) {
      ui.render(
        ...titleBlock('fab fa-whatsapp', 'تأكيد رقم الهاتف'),
        h('div', { className: 'wv-status' }, h('span', { className: 'wv-spinner', 'aria-hidden': 'true' }), message)
      );
    }

    function renderError(message) {
      ui.render(
        ...titleBlock('fas fa-exclamation-circle', 'تعذر المتابعة', message),
        h('button', { className: 'wv-btn wv-btn--primary', type: 'button', text: 'حاول مرة أخرى', onclick: begin })
      );
    }

    function renderExpired() {
      ui.render(
        ...titleBlock('fas fa-clock', 'انتهت صلاحية الكود', 'لم نستقبل رسالتك في الوقت المحدد.'),
        h('button', { className: 'wv-btn wv-btn--primary', type: 'button', text: 'طلب كود جديد', onclick: begin })
      );
    }

    function renderWaiting() {
      const link = `https://wa.me/${session.waNumber}?text=${encodeURIComponent(session.text)}`;
      const localNumber = `0${session.waNumber.slice(2)}`;

      ui.render(
        ...titleBlock('fab fa-whatsapp', 'تأكيد رقم الهاتف', `أرسل الكود التالي على واتساب من الرقم ${phone} لتأكيد أنك صاحبه:`),
        h('div', { className: 'wv-code', dir: 'ltr', text: session.code }),
        h('a', { className: 'wv-btn wv-btn--whatsapp', href: link, target: '_blank', rel: 'noopener noreferrer' },
          icon('fab fa-whatsapp'), ' افتح واتساب وأرسل الرسالة'),
        h('p', { className: 'wv-hint' },
          'لو الزر لم يعمل، أرسل الكود يدويًا إلى الرقم ',
          h('strong', { dir: 'ltr', text: localNumber }),
          '. لازم الرسالة تتبعت من نفس رقمك المسجّل.'),
        h('div', { className: 'wv-status', role: 'status' },
          h('span', { className: 'wv-spinner', 'aria-hidden': 'true' }), 'في انتظار رسالتك...')
      );
    }

    async function poll() {
      if (finished || checking || !session) return;

      if (Date.now() - startedAt > session.expiresIn * 1000) {
        clearInterval(timer);
        renderExpired();
        return;
      }

      checking = true;
      try {
        const result = await callWorker('/check', { sid: session.sid });
        if (result.status === 'verified') {
          finish(result.token);
        } else if (result.status === 'expired') {
          clearInterval(timer);
          renderExpired();
        }
      } catch {
        // نكمل المحاولة في الدورة التالية
      } finally {
        checking = false;
      }
    }

    async function begin() {
      clearInterval(timer);
      renderLoading('جاري تجهيز كود التحقق...');
      try {
        session = await callWorker('/start', { phone, purpose });
      } catch (error) {
        renderError(error.message);
        return;
      }
      startedAt = Date.now();
      renderWaiting();
      timer = setInterval(poll, OTP_CONFIG.POLL_MS);
    }

    ui.onClose(() => finish(null));
    document.addEventListener('visibilitychange', onVisible);
    begin();
  });
}

async function showSuccess(ui, text) {
  ui.render(...titleBlock('fas fa-check-circle', 'تم التأكيد', text));
  await wait(OTP_CONFIG.SUCCESS_DELAY_MS);
}

// ==== 6. التحقق عند إنشاء الحساب ====

export async function verifyPhoneViaWhatsApp({ phone, purpose = 'register' }) {
  const ui = openOverlay();
  const token = await verifyInOverlay(ui, phone, purpose);

  if (token && !ui.isClosed()) {
    await showSuccess(ui, 'تم تأكيد رقم هاتفك بنجاح');
  }
  ui.close();
  return token;
}

// ==== 7. نسيت كلمة المرور ====

function askPhone(ui, options) {
  return new Promise((resolve) => {
    ui.onClose(() => resolve(null));

    const input = h('input', {
      type: 'tel',
      className: 'wv-input',
      inputmode: 'numeric',
      maxlength: '11',
      placeholder: '01xxxxxxxxx',
      autocomplete: 'tel',
      dir: 'ltr',
      'aria-label': 'رقم الهاتف'
    });
    input.value = options.initialPhone || '';

    const error = h('div', { className: 'wv-error', role: 'alert' });
    const button = h('button', { className: 'wv-btn wv-btn--primary', type: 'button', text: 'متابعة' });
    let busy = false;

    async function submit() {
      if (busy) return;
      const phone = input.value.trim();
      error.textContent = '';

      if (!options.phonePattern.test(phone)) {
        error.textContent = 'رقم الهاتف يجب أن يكون 11 رقمًا ويبدأ بـ 01';
        return;
      }

      busy = true;
      button.disabled = true;
      try {
        const exists = await options.checkPhoneExists(phone);
        if (!exists) {
          error.textContent = 'رقم الهاتف غير مسجل';
          return;
        }
        resolve(phone);
      } catch {
        error.textContent = 'تعذر فحص الرقم، تحقق من الإنترنت وحاول مجددًا';
      } finally {
        busy = false;
        button.disabled = false;
      }
    }

    button.addEventListener('click', submit);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submit();
      }
    });

    ui.render(
      ...titleBlock('fas fa-lock', 'نسيت كلمة المرور؟', 'اكتب رقم هاتفك المسجّل وسنؤكد ملكيتك له عبر واتساب.'),
      input,
      error,
      button,
      h('p', { className: 'wv-hint' }, 'مشكلة في الرقم؟ تواصل مع الدعم: ',
        h('a', { href: `tel:+2${options.supportPhone}`, dir: 'ltr', text: options.supportPhone }))
    );
    input.focus();
  });
}

function askNewPassword(ui, options) {
  return new Promise((resolve) => {
    ui.onClose(() => resolve(false));

    const makeInput = (label) => h('input', {
      type: 'password',
      className: 'wv-input',
      inputmode: 'numeric',
      maxlength: '10',
      autocomplete: 'new-password',
      dir: 'ltr',
      placeholder: label,
      'aria-label': label
    });

    const password = makeInput('كلمة المرور الجديدة');
    const confirm = makeInput('تأكيد كلمة المرور');
    const error = h('div', { className: 'wv-error', role: 'alert' });
    const button = h('button', { className: 'wv-btn wv-btn--primary', type: 'button', text: 'حفظ كلمة المرور' });
    let busy = false;

    async function submit() {
      if (busy) return;
      error.textContent = '';

      if (!options.passwordPattern.test(password.value)) {
        error.textContent = options.passwordFormatMessage;
        return;
      }
      if (password.value !== confirm.value) {
        error.textContent = 'كلمة المرور غير متطابقة';
        return;
      }

      busy = true;
      button.disabled = true;
      try {
        await options.resetPassword(options.phone, password.value);
        resolve(true);
      } catch (err) {
        error.textContent = err?.message || 'تعذر حفظ كلمة المرور، حاول مرة أخرى';
      } finally {
        busy = false;
        button.disabled = false;
      }
    }

    button.addEventListener('click', submit);
    confirm.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submit();
      }
    });

    ui.render(
      ...titleBlock('fas fa-key', 'كلمة مرور جديدة', 'اختر كلمة مرور من 6 إلى 10 أرقام.'),
      password,
      confirm,
      error,
      button
    );
    password.focus();
  });
}

export async function runForgotPasswordFlow(options) {
  const ui = openOverlay();

  try {
    const phone = await askPhone(ui, options);
    if (!phone || ui.isClosed()) return null;

    const token = await verifyInOverlay(ui, phone, 'reset');
    if (!token || ui.isClosed()) return null;

    const saved = await askNewPassword(ui, { ...options, phone });
    if (!saved || ui.isClosed()) return null;

    await showSuccess(ui, 'تم تغيير كلمة المرور، سجّل الدخول بها الآن');
    return { phone };
  } finally {
    ui.close();
  }
}
