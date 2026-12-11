/**
 * Модули пользовательского интерфейса: рендеринг карточек меню,
 * модальных окон блюд, юридических документов РФ (152-ФЗ / Оферта),
 * тактильной обратной связи и анимаций.
 * Весь DOM строится безопасно без innerHTML.
 */
import { RESTAURANT_CONFIG } from './config.js';
import { el, formatRub } from './security.js';
import { getQtyRules } from './cart.js';
import { createSvgIcon } from './icons.js';

/**
 * Тактильная микро-вибрация на поддерживаемых мобильных устройствах
 * и визуальный импульс на элементе.
 */
export function triggerTactile(targetEl, ms = 12) {
  const canVibrate =
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function' &&
    (!navigator.userActivation || navigator.userActivation.hasBeenActive);

  if (canVibrate) {
    try {
      navigator.vibrate(ms);
    } catch {
      // Игнорируем ограничения браузера
    }
  }
  if (targetEl && targetEl.classList) {
    targetEl.classList.remove('is-tactile-pop');
    void targetEl.offsetWidth;
    targetEl.classList.add('is-tactile-pop');
  }
}

/**
 * Анимация «полёта блюда» в плавающий виджет корзины.
 */
export function animateFlyToWidget(sourceEl, widgetEl) {
  if (!sourceEl || !widgetEl) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const srcRect = sourceEl.getBoundingClientRect();
  const dstRect = widgetEl.getBoundingClientRect();
  if (!srcRect.width || !dstRect.width) return;

  const orb = el(
    'div',
    { className: 'fly-orb', 'aria-hidden': 'true' },
    createSvgIcon('chopsticks', 'fly-orb__svg', 18)
  );
  const startX = srcRect.left + srcRect.width / 2;
  const startY = srcRect.top + srcRect.height / 2;
  const dx = dstRect.left + dstRect.width / 2 - startX;
  const dy = dstRect.top + dstRect.height / 2 - startY;

  orb.style.left = `${startX}px`;
  orb.style.top = `${startY}px`;
  document.body.appendChild(orb);

  requestAnimationFrame(() => {
    orb.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(0.35)`;
    orb.style.opacity = '0';
  });

  setTimeout(() => {
    orb.remove();
  }, 300);
}

/**
 * Создаёт азиатскую декоративную заглушку для фото блюда при замене/ошибке загрузки.
 */
export function createDishFallbackNode(dish) {
  const wrap = el('div', { className: 'dish-fallback' });
  wrap.appendChild(
    el('span', { className: 'dish-fallback__zh', text: dish.zh || '美食' })
  );
  wrap.appendChild(
    el('span', { className: 'dish-fallback__num', text: `№ ${dish.id}` })
  );
  return wrap;
}

/**
 * Безопасный элемент изображения с плавным появлением и откатом на заглушку.
 */
export function createDishImage(dish, className = 'dish-card__img', eager = false) {
  const frame = el('div', { className: `${className}-frame` });
  const img = el('img', {
    className,
    src: dish.image,
    alt: `${dish.name} (${dish.zh})`,
    loading: eager ? 'eager' : 'lazy',
    decoding: 'async',
  });

  img.addEventListener('load', () => {
    img.classList.add('is-loaded');
  });

  img.addEventListener('error', () => {
    img.remove();
    frame.appendChild(createDishFallbackNode(dish));
  });

  frame.appendChild(img);
  if (img.complete && img.naturalWidth > 0) {
    img.classList.add('is-loaded');
  }
  return frame;
}

/**
 * Рендерит векторный индикатор остроты блюда.
 */
export function createSpiceBadges(spicy) {
  if (!spicy) return null;
  const label = spicy === 1 ? 'Пикантно' : spicy === 2 ? 'Острое' : 'Огненное';
  const icons = [];
  for (let i = 0; i < spicy; i++) {
    icons.push(createSvgIcon('chili', 'badge-chili-svg', 12));
  }
  return el(
    'span',
    {
      className: `badge badge--spicy badge--spicy-${spicy}`,
      title: `Уровень остроты: ${label}`,
      'aria-label': label,
    },
    ...icons
  );
}

/**
 * Обновляет текст и состояние кнопки быстрого добавления без перерисовки карточки.
 */
export function updateDishCardButton(btn, dish, qtyInCart) {
  btn.classList.toggle('is-in-cart', qtyInCart > 0);
  btn.textContent =
    qtyInCart > 0
      ? `В корзине (${qtyInCart}${dish.isWeighted ? ' кг' : ''}) +`
      : dish.variants
      ? 'Выбрать'
      : '+ В корзину';
}

/**
 * Строит карточку блюда в сетке меню (адаптируется под 9:16 и десктоп).
 */
export function createDishCard(dish, qtyInCart, { onOpen, onQuickAdd }) {
  const priceLabel = dish.variants
    ? `от ${formatRub(dish.price)}`
    : formatRub(dish.price);

  const badges = el('div', { className: 'dish-card__badges' });
  badges.appendChild(el('span', { className: 'badge badge--num', text: `№${dish.id}` }));
  if (dish.isHit) {
    badges.appendChild(el('span', { className: 'badge badge--hit', text: 'Хит' }));
  }
  const spiceNode = createSpiceBadges(dish.spicy);
  if (spiceNode) badges.appendChild(spiceNode);
  if (dish.isVeg) {
    badges.appendChild(el('span', { className: 'badge badge--veg', text: 'Вег' }));
  }
  if (dish.minQty > 1) {
    badges.appendChild(
      el('span', { className: 'badge badge--rule', text: `от ${dish.minQty} шт.` })
    );
  }
  if (dish.isWeighted) {
    badges.appendChild(el('span', { className: 'badge badge--rule', text: 'на вес' }));
  }

  const quickBtn = el('button', {
    type: 'button',
    className: 'btn-quick-add',
    dataset: { quickDishId: String(dish.id) },
    'aria-label': `Добавить ${dish.name} в корзину`,
  });
  updateDishCardButton(quickBtn, dish, qtyInCart);

  quickBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    triggerTactile(quickBtn);
    if (dish.variants) {
      onOpen(dish);
    } else {
      onQuickAdd(dish, quickBtn);
    }
  });

  const mediaWrap = el('div', { className: 'dish-card__media' }, createDishImage(dish), badges);

  const body = el(
    'div',
    { className: 'dish-card__body' },
    el('div', { className: 'dish-card__zh', text: dish.zh }),
    el('h3', { className: 'dish-card__title', text: dish.name }),
    el('p', { className: 'dish-card__desc', text: dish.description }),
    el(
      'div',
      { className: 'dish-card__footer' },
      el(
        'div',
        { className: 'dish-card__price-wrap' },
        el('span', { className: 'dish-card__price', text: priceLabel }),
        el('span', { className: 'dish-card__weight', text: dish.weight })
      ),
      quickBtn
    )
  );

  const card = el(
    'article',
    {
      className: 'dish-card',
      tabindex: '0',
      role: 'button',
      'aria-label': `${dish.name}, ${priceLabel}. Нажмите, чтобы открыть описание`,
    },
    mediaWrap,
    body
  );

  card.addEventListener('click', () => {
    triggerTactile(card, 8);
    onOpen(dish);
  });

  card.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      onOpen(dish);
    }
  });

  return card;
}

/**
 * Рендерит содержимое модального окна / bottom-sheet с подробным описанием блюда.
 */
export function renderDishModalContent(container, dish, onAddToCart, onClose) {
  container.replaceChildren();
  const rules = getQtyRules(dish);
  let selectedVariant = dish.variants ? dish.variants[0] : null;
  let qty = rules.min;

  const sheetHandle = el('div', { className: 'sheet-handle', 'aria-hidden': 'true' });

  const closeBtn = el(
    'button',
    {
      type: 'button',
      className: 'modal-close',
      'aria-label': 'Закрыть окно блюда',
    },
    '✕'
  );
  closeBtn.addEventListener('click', onClose);

  const imgBox = el(
    'div',
    { className: 'dish-modal__media' },
    createDishImage(dish, 'dish-modal__img', true),
    el('span', { className: 'dish-modal__seal', text: `№ ${dish.id}` })
  );

  const metaTags = el('div', { className: 'dish-modal__tags' });
  metaTags.appendChild(el('span', { className: 'tag-pill', text: dish.weight }));
  if (dish.isHit) {
    metaTags.appendChild(el('span', { className: 'tag-pill tag-pill--gold', text: '★ Хит ресторана' }));
  }
  if (dish.spicy > 0) {
    const spicyMap = { 1: 'Пикантное', 2: 'Острое', 3: 'Огненно-острое' };
    metaTags.appendChild(
      el(
        'span',
        { className: 'tag-pill tag-pill--red' },
        createSvgIcon('chili', 'tag-chili-svg', 13),
        el('span', { text: spicyMap[dish.spicy] })
      )
    );
  }
  if (dish.isVeg) {
    metaTags.appendChild(el('span', { className: 'tag-pill tag-pill--jade', text: 'Без мяса' }));
  }

  const noticeNodes = [];
  if (dish.minQty > 1) {
    noticeNodes.push(
      el(
        'div',
        { className: 'dish-modal__notice' },
        `По меню ресторана морской гребешок и устрицы заказываются от ${dish.minQty} шт.`
      )
    );
  }
  if (dish.isWeighted) {
    noticeNodes.push(
      el(
        'div',
        { className: 'dish-modal__notice' },
        'Цена 2 500 ₽ указана за 1 кг живого веса. Точный вес краба и финальную сумму администратор согласует с вами в WhatsApp.'
      )
    );
  }

  const allergenBlock =
    dish.allergens && dish.allergens.length > 0
      ? el(
          'div',
          { className: 'dish-modal__allergens' },
          el('span', { className: 'muted-label', text: 'Возможные аллергены: ' }),
          el('span', { text: dish.allergens.join(', ') })
        )
      : null;

  let variantWrap = null;
  const qtyDisplay = el('span', { className: 'stepper__value', text: `${qty}` });
  const unitSpan = el('span', {
    className: 'stepper__unit',
    text: dish.isWeighted ? 'кг' : dish.unit === 'набор' ? 'наб.' : dish.unit === 'порция' ? 'порц.' : 'шт.',
  });
  const submitBtn = el('button', { type: 'button', className: 'btn-primary btn-primary--full' });

  const syncTotals = () => {
    const unitPrice = selectedVariant ? selectedVariant.price : dish.price;
    const total = Math.round(unitPrice * qty);
    qtyDisplay.textContent = String(qty);
    submitBtn.textContent = `Добавить в корзину · ${formatRub(total)}`;
  };

  if (dish.variants && dish.variants.length > 0) {
    variantWrap = el('div', { className: 'variant-picker' }, el('div', { className: 'variant-picker__label', text: 'Выберите размер порции:' }));
    const btnGroup = el('div', { className: 'variant-picker__grid' });
    const buttons = [];

    dish.variants.forEach((v, idx) => {
      const btn = el(
        'button',
        {
          type: 'button',
          className: idx === 0 ? 'variant-btn is-active' : 'variant-btn',
        },
        el('span', { className: 'variant-btn__name', text: v.label }),
        el('span', { className: 'variant-btn__price', text: `${formatRub(v.price)}/шт.` })
      );
      btn.addEventListener('click', () => {
        selectedVariant = v;
        buttons.forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        triggerTactile(btn);
        syncTotals();
      });
      buttons.push(btn);
      btnGroup.appendChild(btn);
    });
    variantWrap.appendChild(btnGroup);
  }

  const minusBtn = el('button', { type: 'button', className: 'stepper__btn', 'aria-label': 'Уменьшить' }, '−');
  const plusBtn = el('button', { type: 'button', className: 'stepper__btn', 'aria-label': 'Увеличить' }, '+');

  minusBtn.addEventListener('click', () => {
    const next = dish.isWeighted
      ? Math.round((qty - rules.step) * 2) / 2
      : qty - rules.step;
    if (next >= rules.min) {
      qty = next;
      triggerTactile(minusBtn);
      syncTotals();
    }
  });

  plusBtn.addEventListener('click', () => {
    const next = dish.isWeighted
      ? Math.round((qty + rules.step) * 2) / 2
      : qty + rules.step;
    if (next <= rules.max) {
      qty = next;
      triggerTactile(plusBtn);
      syncTotals();
    }
  });

  submitBtn.addEventListener('click', () => {
    triggerTactile(submitBtn, 16);
    onAddToCart(dish, qty, selectedVariant ? selectedVariant.id : null, submitBtn);
    onClose();
  });

  syncTotals();

  const infoCol = el(
    'div',
    { className: 'dish-modal__info' },
    el('div', { className: 'dish-modal__zh', text: dish.zh }),
    el('h2', { className: 'dish-modal__title', text: dish.name }),
    metaTags,
    el('p', { className: 'dish-modal__desc', text: dish.description }),
    ...noticeNodes,
    allergenBlock,
    variantWrap,
    el(
      'div',
      { className: 'dish-modal__actions' },
      el('div', { className: 'stepper' }, minusBtn, el('div', { className: 'stepper__readout' }, qtyDisplay, unitSpan), plusBtn),
      submitBtn
    )
  );

  container.appendChild(sheetHandle);
  container.appendChild(closeBtn);
  container.appendChild(el('div', { className: 'dish-modal__grid' }, imgBox, infoCol));
}

/**
 * Юридические документы в соответствии с законодательством РФ:
 * - 152-ФЗ «О персональных данных»
 * - Ст. 10 Закона РФ «О защите прав потребителей»
 * - Постановление Правительства РФ № 1515
 */
export function renderLegalDocument(container, docType, onClose) {
  container.replaceChildren();
  const { legal, address, postalAddress, email, phones } = RESTAURANT_CONFIG;

  const sheetHandle = el('div', { className: 'sheet-handle', 'aria-hidden': 'true' });

  const closeBtn = el(
    'button',
    { type: 'button', className: 'modal-close', 'aria-label': 'Закрыть документ' },
    '✕'
  );
  closeBtn.addEventListener('click', onClose);

  const body = el('div', { className: 'legal-doc' });

  if (docType === 'privacy') {
    body.appendChild(el('h2', { text: 'Политика в отношении обработки персональных данных' }));
    body.appendChild(el('p', { className: 'legal-doc__meta', text: `Редакция от ${legal.policyUpdated} • Федеральный закон № 152-ФЗ «О персональных данных»` }));
    body.appendChild(el('h3', { text: '1. Оператор персональных данных' }));
    body.appendChild(el('p', { text: `Оператором является ${legal.entityName} (ИНН ${legal.inn}, ОГРНИП ${legal.ogrnip}), осуществляющий деятельность ресторана «${RESTAURANT_CONFIG.brandName}» по адресу: ${postalAddress}. Контактный e-mail: ${legal.policyEmail}.` }));
    body.appendChild(el('h3', { text: '2. Состав и цели обработки данных' }));
    body.appendChild(el('p', { text: 'Мы обрабатываем только те сведения, которые пользователь добровольно указывает при оформлении заявки на доставку или самовывоз: имя, номер мобильного телефона, адрес доставки и текст комментария к заказу. Цель обработки — приём, подтверждение, приготовление и доставка заказа.' }));
    body.appendChild(el('h3', { text: '3. Локализация и технические средства' }));
    body.appendChild(el('p', { text: 'Сайт не использует зарубежные рекламные трекеры, счётчики аналитики и внешние шрифтовые CDN-сервисы. Локальное хранилище браузера (localStorage) применяется исключительно для сохранения выбранных пользователем блюд в корзине на его устройстве.' }));
    body.appendChild(el('h3', { text: '4. Передача данных при отправке заявки в WhatsApp' }));
    body.appendChild(el('p', { text: 'Нажимая кнопку «Заказать в WhatsApp», пользователь самостоятельно инициирует отправку сформированной заявки со своего устройства администратору ресторана по указанному контактному номеру службы доставки.' }));
    body.appendChild(el('h3', { text: '5. Права субъекта персональных данных' }));
    body.appendChild(el('p', { text: `Вы вправе запросить уточнение, блокирование или удаление ваших персональных данных, а также отозвать согласие, направив обращение на электронную почту ${legal.policyEmail} или по адресу: ${postalAddress}.` }));
  } else if (docType === 'consent') {
    body.appendChild(el('h2', { text: 'Согласие на обработку персональных данных' }));
    body.appendChild(el('p', { className: 'legal-doc__meta', text: 'В соответствии со ст. 9 Федерального закона от 27.07.2006 № 152-ФЗ' }));
    body.appendChild(el('p', { text: `Проставляя отметку в чекбоксе перед отправкой заказа на сайте ресторана «${RESTAURANT_CONFIG.brandName}», я свободно, своей волей и в своём интересе даю согласие ${legal.entityName} (ИНН ${legal.inn}, ОГРНИП ${legal.ogrnip}, адрес: ${postalAddress}) на обработку моих персональных данных: имя, номер мобильного телефона, адрес доставки, состав заказа.` }));
    body.appendChild(el('p', { text: 'Обработка включает сбор, систематизацию, передачу администратору и курьерской службе ресторана исключительно в целях исполнения моего заказа, обратной связи и доставки блюд. Срок действия согласия — до достижения цели обработки либо до момента отзыва по адресу электронной почты ' + legal.policyEmail + '.' }));
  } else if (docType === 'offer') {
    body.appendChild(el('h2', { text: 'Публичная оферта и условия доставки' }));
    body.appendChild(el('p', { className: 'legal-doc__meta', text: 'Согласно ГК РФ, Закону РФ «О защите прав потребителей» № 2300-1 и Постановлению Правительства РФ № 1515' }));
    body.appendChild(el('h3', { text: '1. Общие положения' }));
    body.appendChild(el('p', { text: `Исполнитель: ${legal.entityName} (ИНН ${legal.inn}, ОГРНИП ${legal.ogrnip}), ресторан «${RESTAURANT_CONFIG.brandName}», фактический адрес: ${address}.` }));
    body.appendChild(el('h3', { text: '2. Порядок оформления заказа' }));
    body.appendChild(el('p', { text: `Заявка формируется на сайте и направляется администратору в WhatsApp (${phones[0].display}). Договор считается заключённым с момента подтверждения заказа администратором и согласования времени и стоимости доставки.` }));
    body.appendChild(el('h3', { text: '3. Особые условия по отдельным позициям' }));
    body.appendChild(el('p', { text: '• Позиции №59 «Свинина по-харбински» и №64 «Куриные шашлычки с хрящиками» подаются порциями по 10 штук.\n• Все блюда реализуются порциями согласно меню; цена и вес указаны за порцию. Итоговая стоимость и время доставки подтверждаются администратором.' }));
    body.appendChild(el('h3', { text: '4. Оплата и качество продукции' }));
    body.appendChild(el('p', { text: `Оплата производится при получении заказа либо по согласованным с администратором реквизитам. По вопросам качества и возврата обращайтесь по телефону ${phones[0].display} или на ${email}.` }));
  } else {
    body.appendChild(el('h2', { text: 'Реквизиты и информация для потребителей' }));
    body.appendChild(el('p', { className: 'legal-doc__meta', text: 'Ст. 9–10 Закона РФ «О защите прав потребителей»' }));
    body.appendChild(el('ul', { className: 'legal-doc__list' },
      el('li', { text: `Наименование: ${legal.entityName}` }),
      el('li', { text: `ИНН: ${legal.inn}` }),
      el('li', { text: `ОГРНИП: ${legal.ogrnip}` }),
      el('li', { text: `Ресторан: «${RESTAURANT_CONFIG.brandName}»` }),
      el('li', { text: `Адрес оказания услуг: ${postalAddress}` }),
      el('li', { text: `Телефоны доставки: ${phones.map((p) => p.display).join(', ')}` }),
      el('li', { text: `Электронная почта: ${email}` }),
      el('li', { text: `Режим работы: Пн–Чт, Вс 11:00–24:00; Пт–Сб 11:00–01:00` }),
    ));
  }

  container.appendChild(sheetHandle);
  container.appendChild(closeBtn);
  container.appendChild(body);
}

/**
 * Определяет текущий статус работы ресторана по времени Владивостока (UTC+10).
 */
export function getVladivostokOpenStatus() {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Vladivostok',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const hour = Number(map.hour === '24' ? '0' : map.hour);
    const wd = map.weekday;
    const isFriSat = wd === 'Fri' || wd === 'Sat';
    const isLateSatSun = (wd === 'Sat' || wd === 'Sun') && hour < 1;

    if (hour >= 11 || isLateSatSun) {
      return {
        isOpen: true,
        label: isFriSat ? 'Открыто до 01:00' : 'Открыто до 24:00',
      };
    }
    return {
      isOpen: false,
      label: 'С 11:00 (ВЛД)',
    };
  } catch {
    return { isOpen: true, label: 'С 11:00' };
  }
}
