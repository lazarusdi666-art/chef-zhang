/**
 * Модуль безопасности, санитизации, валидации и защищённого DOM-рендеринга.
 * Предотвращает DOM-XSS, инъекции управляющих символов, prototype pollution
 * и подмену получателя WhatsApp-заявки.
 */

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F-\u009F]/g;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Безопасная очистка пользовательской строки (удаляет управляющие символы,
 * нормализует пробелы и ограничивает длину).
 */
export function sanitizeText(value, maxLength = 200) {
  if (typeof value !== 'string') return '';
  return value
    .replace(CONTROL_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Извлекает только цифры номера телефона.
 */
export function extractDigits(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\D/g, '');
}

/**
 * Приводит российский мобильный номер к нормализованному виду 79XXXXXXXXX
 * и форматирует маску +7 (9XX) XXX-XX-XX для удобного ввода.
 */
export function formatRuPhoneMask(rawValue) {
  let digits = extractDigits(rawValue);
  if (!digits) return '';
  if (digits[0] === '8') {
    digits = '7' + digits.slice(1);
  } else if (digits[0] === '9') {
    digits = '7' + digits;
  } else if (digits[0] !== '7') {
    digits = '7' + digits;
  }
  digits = digits.slice(0, 11);

  let out = '+7';
  if (digits.length > 1) out += ` (${digits.slice(1, 4)}`;
  if (digits.length >= 4) out += ')';
  if (digits.length > 4) out += ` ${digits.slice(4, 7)}`;
  if (digits.length > 7) out += `-${digits.slice(7, 9)}`;
  if (digits.length > 9) out += `-${digits.slice(9, 11)}`;
  return out;
}

/**
 * Валидация российского номера телефона (11 цифр, начинается с 79 для мобильного
 * или 7 + 10 цифр для городского/мобильного по РФ).
 */
export function validateRuPhone(rawValue) {
  let digits = extractDigits(rawValue);
  if (digits.length === 11 && digits[0] === '8') {
    digits = '7' + digits.slice(1);
  }
  const validMobile = /^79\d{9}$/.test(digits);
  const validRu = /^7\d{10}$/.test(digits);
  return {
    valid: validMobile,
    validAnyRu: validRu,
    normalized: validRu ? digits : '',
    formatted: validRu ? formatRuPhoneMask(digits) : '',
  };
}

/**
 * Безопасная валидация формы заказа с учётом требований 152-ФЗ РФ.
 */
export function validateOrderForm(form) {
  const errors = {};
  const mode = form.mode === 'pickup' ? 'pickup' : 'delivery';
  const name = sanitizeText(form.name, 80);
  const phoneInfo = validateRuPhone(form.phone);
  const address = mode === 'pickup' ? '' : sanitizeText(form.address, 220);
  const comment = sanitizeText(form.comment || '', 300);
  const pdConsent = form.pdConsent === true;

  if (name.length < 2) {
    errors.name = 'Укажите ваше имя (минимум 2 символа)';
  }
  if (!phoneInfo.valid) {
    errors.phone = 'Введите корректный мобильный номер РФ: +7 (9XX) XXX-XX-XX';
  }
  if (mode === 'delivery' && address.length < 5) {
    errors.address = 'Укажите улицу, дом и квартиру/офис для доставки';
  }
  if (!pdConsent) {
    errors.pdConsent = 'По закону 152-ФЗ РФ необходимо ваше согласие на обработку персональных данных';
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    clean: {
      mode,
      name,
      phone: phoneInfo.formatted || sanitizeText(form.phone, 24),
      phoneDigits: phoneInfo.normalized,
      address,
      comment,
      pdConsent,
    },
  };
}

/**
 * Безопасная сборка URL для отправки заявки администратору в WhatsApp.
 * Проверяет номер получателя и экранирует текст через encodeURIComponent.
 */
export function buildWhatsAppOrderUrl(targetPhone, orderMessage) {
  const cleanPhone = extractDigits(String(targetPhone || ''));
  if (!/^7\d{10}$/.test(cleanPhone)) {
    throw new Error('Некорректный номер WhatsApp администратора');
  }
  const safeText = typeof orderMessage === 'string'
    ? orderMessage.replace(/\u0000/g, '').slice(0, 3800)
    : '';
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(safeText)}`;
}

/**
 * Безопасное чтение JSON из localStorage с защитой от prototype pollution
 * и фильтрацией через whitelist-валидатор.
 */
export function safeReadStorage(key, fallback, validator) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw || raw.length > 32768) return fallback;
    const parsed = JSON.parse(raw, (k, v) => (DANGEROUS_KEYS.has(k) ? undefined : v));
    return typeof validator === 'function' ? validator(parsed) : parsed;
  } catch {
    return fallback;
  }
}

export function safeWriteStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Вспомогательный конструктор DOM-элементов без innerHTML (защита от XSS).
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') {
      node.className = String(v);
    } else if (k === 'text') {
      node.textContent = String(v);
    } else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'disabled' || k === 'checked' || k === 'required') {
      node[k] = Boolean(v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(
      child instanceof Node ? child : document.createTextNode(String(child))
    );
  }
  return node;
}

/**
 * Форматирование суммы в рублях по российскому стандарту.
 */
export function formatRub(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '0 ₽';
  return `${Math.round(num).toLocaleString('ru-RU')} ₽`;
}
