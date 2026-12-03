/**
 * Логика корзины и формирования заявки для отправки администратору в WhatsApp.
 * Поддерживает весовые позиции (#97 Камчатский краб), варианты размера (#101–#106)
 * и правило минимального заказа от 2 шт. для гребешков и устриц.
 */
import { MENU_BY_ID } from './data.js';
import { RESTAURANT_CONFIG } from './config.js';
import {
  buildWhatsAppOrderUrl,
  formatRub,
  safeReadStorage,
  safeWriteStorage,
} from './security.js';

const STORAGE_KEY = 'chef_zhang_cart_v1';

/**
 * Формирует уникальный ключ позиции в корзине (dishId + variantId).
 */
export function makeCartKey(dishId, variantId = null) {
  return variantId ? `${dishId}:${variantId}` : `${dishId}`;
}

/**
 * Возвращает шаг изменения количества и минимальное количество для блюда.
 */
export function getQtyRules(dish) {
  if (dish.isWeighted) {
    return { min: 1, step: 0.5, max: 20 };
  }
  const min = dish.minQty || 1;
  return { min, step: 1, max: 99 };
}

/**
 * Валидирует сырой массив из localStorage по белому списку MENU_BY_ID.
 */
function sanitizeStoredCart(raw) {
  if (!Array.isArray(raw)) return [];
  const clean = [];
  for (const entry of raw.slice(0, 60)) {
    if (!entry || typeof entry !== 'object') continue;
    const dishId = Number(entry.dishId);
    const dish = MENU_BY_ID.get(dishId);
    if (!dish) continue;

    let variantId = null;
    if (Array.isArray(dish.variants) && dish.variants.length > 0) {
      const matched = dish.variants.find((v) => v.id === entry.variantId);
      variantId = matched ? matched.id : dish.variants[0].id;
    }

    const rules = getQtyRules(dish);
    const qtyNum = Number(entry.qty);
    if (!Number.isFinite(qtyNum) || qtyNum < rules.min || qtyNum > rules.max) continue;
    const normalizedQty = dish.isWeighted
      ? Math.round(qtyNum * 2) / 2
      : Math.round(qtyNum);

    clean.push({
      key: makeCartKey(dishId, variantId),
      dishId,
      variantId,
      qty: normalizedQty,
    });
  }
  return clean;
}

export class CartStore {
  constructor() {
    this.items = safeReadStorage(STORAGE_KEY, [], sanitizeStoredCart);
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    safeWriteStorage(STORAGE_KEY, this.items);
    const snapshot = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snapshot);
    }
  }

  /**
   * Добавляет блюдо в корзину с учётом минимального порога и варианта.
   */
  addItem(dishId, qty = null, variantId = null) {
    const dish = MENU_BY_ID.get(Number(dishId));
    if (!dish) return null;

    let resolvedVariantId = null;
    if (Array.isArray(dish.variants) && dish.variants.length > 0) {
      const found = dish.variants.find((v) => v.id === variantId);
      resolvedVariantId = found ? found.id : dish.variants[0].id;
    }

    const rules = getQtyRules(dish);
    const requested = qty === null ? rules.min : Number(qty);
    const addAmount = Number.isFinite(requested)
      ? Math.max(rules.min, Math.min(rules.max, requested))
      : rules.min;

    const key = makeCartKey(dish.id, resolvedVariantId);
    const existing = this.items.find((it) => it.key === key);
    if (existing) {
      const nextQty = dish.isWeighted
        ? Math.round((existing.qty + addAmount) * 2) / 2
        : existing.qty + addAmount;
      existing.qty = Math.min(rules.max, nextQty);
    } else {
      this.items.push({
        key,
        dishId: dish.id,
        variantId: resolvedVariantId,
        qty: dish.isWeighted ? Math.round(addAmount * 2) / 2 : Math.round(addAmount),
      });
    }
    this.notify();
    return key;
  }

  /**
   * Изменяет количество позиции. Если при уменьшении количество падает ниже минимума
   * (например, ниже 2 шт. для устриц/гребешков), позиция удаляется из корзины.
   */
  stepItem(key, direction) {
    const idx = this.items.findIndex((it) => it.key === key);
    if (idx === -1) return;
    const entry = this.items[idx];
    const dish = MENU_BY_ID.get(entry.dishId);
    if (!dish) {
      this.items.splice(idx, 1);
      this.notify();
      return;
    }

    const rules = getQtyRules(dish);
    const delta = direction >= 0 ? rules.step : -rules.step;
    const rawNext = entry.qty + delta;
    const nextQty = dish.isWeighted
      ? Math.round(rawNext * 2) / 2
      : Math.round(rawNext);

    if (nextQty < rules.min) {
      this.items.splice(idx, 1);
    } else {
      entry.qty = Math.min(rules.max, nextQty);
    }
    this.notify();
  }

  removeItem(key) {
    const next = this.items.filter((it) => it.key !== key);
    if (next.length !== this.items.length) {
      this.items = next;
      this.notify();
    }
  }

  clear() {
    this.items = [];
    this.notify();
  }

  getSnapshot() {
    let totalCount = 0;
    let totalPrice = 0;
    let hasWeighted = false;

    const detailed = this.items
      .map((entry) => {
        const dish = MENU_BY_ID.get(entry.dishId);
        if (!dish) return null;

        let unitPrice = dish.price;
        let variantLabel = '';
        if (Array.isArray(dish.variants) && dish.variants.length > 0) {
          const v = dish.variants.find((x) => x.id === entry.variantId) || dish.variants[0];
          unitPrice = v.price;
          variantLabel = v.label;
        }

        const lineTotal = Math.round(unitPrice * entry.qty);
        totalPrice += lineTotal;
        totalCount += dish.isWeighted ? 1 : entry.qty;
        if (dish.isWeighted) hasWeighted = true;

        return {
          key: entry.key,
          dish,
          variantId: entry.variantId,
          variantLabel,
          qty: entry.qty,
          unitPrice,
          lineTotal,
        };
      })
      .filter(Boolean);

    return {
      items: detailed,
      positionsCount: detailed.length,
      totalCount,
      totalPrice,
      hasWeighted,
    };
  }
}

/**
 * Генерирует номер заявки и полный текст заказа для администратора в WhatsApp.
 */
export function createOrderPayload(snapshot, cleanCustomer) {
  if (!snapshot || !snapshot.items || snapshot.items.length === 0) {
    throw new Error('Корзина пуста');
  }

  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  const orderId = `CZ-${dd}${mm}-${rand}`;

  const timeStr = now.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const lines = [
    `🏮 *НОВЫЙ ЗАКАЗ — «${RESTAURANT_CONFIG.brandName}»*`,
    `Заявка №: ${orderId}`,
    `Время: ${timeStr}`,
    `Способ: ${cleanCustomer.mode === 'pickup' ? 'Самовывоз (Океанский пр-т, 20а)' : 'Доставка курьером'}`,
    '',
    '📋 *Состав заказа:*',
  ];

  snapshot.items.forEach((row, index) => {
    const variantPart = row.variantLabel ? ` [${row.variantLabel}]` : '';
    const qtyUnit = row.dish.isWeighted ? 'кг' : 'шт.';
    lines.push(
      `${index + 1}. №${row.dish.id} ${row.dish.name}${variantPart} — ${row.qty} ${qtyUnit} × ${formatRub(row.unitPrice)} = ${formatRub(row.lineTotal)}`
    );
  });

  lines.push('');
  lines.push(`💰 *Итого по меню:* ${formatRub(snapshot.totalPrice)}`);
  if (snapshot.hasWeighted) {
    lines.push('⚖️ _Примечание: в заказе есть весовой камчатский краб (2 500 ₽/кг) — точная сумма уточняется при взвешивании._');
  }

  lines.push('');
  lines.push('👤 *Данные гостя:*');
  lines.push(`Имя: ${cleanCustomer.name}`);
  lines.push(`Телефон: ${cleanCustomer.phone}`);
  if (cleanCustomer.mode === 'delivery') {
    lines.push(`Адрес доставки: ${cleanCustomer.address}`);
  }
  if (cleanCustomer.comment) {
    lines.push(`Комментарий: ${cleanCustomer.comment}`);
  }
  lines.push('');
  lines.push('✅ Согласие на обработку ПДн (152-ФЗ РФ) получено.');
  lines.push('ℹ️ Итоговая сумма и наличие позиций подтверждаются администратором по актуальному меню.');

  const text = lines.join('\n');
  const whatsappUrl = buildWhatsAppOrderUrl(RESTAURANT_CONFIG.whatsappPhone, text);

  return {
    orderId,
    timeStr,
    text,
    whatsappUrl,
  };
}
