/**
 * Главный контроллер приложения ресторана «Шеф Чжан».
 * Связывает каталог (125 блюд), фильтры, тактильный плавающий виджет,
 * корзину, модальные окна и отправку заявки в WhatsApp.
 */
import { CATEGORIES, MENU_ITEMS, MENU_BY_ID, MENU_SECTIONS } from './data.js';
import { RESTAURANT_CONFIG } from './config.js';
import {
  el,
  formatRub,
  formatRuPhoneMask,
  safeReadStorage,
  safeWriteStorage,
  validateOrderForm,
} from './security.js';
import { CartStore, createOrderPayload } from './cart.js';
import {
  animateFlyToWidget,
  createDishCard,
  createDishFallbackNode,
  getVladivostokOpenStatus,
  renderDishModalContent,
  renderLegalDocument,
  triggerTactile,
  updateDishCardButton,
} from './ui.js';
import { createSvgIcon } from './icons.js';

const NOTICE_KEY = 'chef_zhang_notice_ack_v1';

class ChefZhangApp {
  constructor() {
    this.cart = new CartStore();
    this.state = {
      category: 'all',
      filterTag: null, // 'hit' | 'spicy' | 'veg' | null
      search: '',
      mode: 'delivery', // 'delivery' | 'pickup'
      lastOrder: null,
      conciergeOpen: false,
    };

    this.refs = {};
  }

  init() {
    this.cacheRefs();
    this.hydrateRestaurantMeta();
    this.renderCategories();
    this.renderMenu();
    this.bindEvents();
    this.cart.subscribe(() => this.onCartChanged());
    this.onCartChanged();
    this.initDragonAuraCanvas();
    this.initStorageNotice();
  }

  cacheRefs() {
    const q = (id) => document.getElementById(id);
    this.refs = {
      statusBadge: q('restaurant-status'),
      categoryTabs: q('category-tabs'),
      searchInput: q('menu-search'),
      searchClear: q('search-clear'),
      filterChips: Array.from(document.querySelectorAll('[data-filter-chip]')),
      menuGrid: q('menu-grid'),
      menuCounter: q('menu-counter'),
      emptyState: q('menu-empty'),
      resetFiltersBtn: q('reset-filters-btn'),

      // Модальные окна
      modalBackdrop: q('modal-backdrop'),
      dishModal: q('dish-modal'),
      legalModal: q('legal-modal'),

      // Корзина
      cartBackdrop: q('cart-backdrop'),
      cartDrawer: q('cart-drawer'),
      cartCloseBtn: q('cart-close-btn'),
      cartItemsBox: q('cart-items'),
      cartEmptyBox: q('cart-empty'),
      cartCheckoutWrap: q('cart-checkout-wrap'),
      cartTotalPrice: q('cart-total-price'),
      cartWeightedNote: q('cart-weighted-note'),
      cartForm: q('order-form'),
      modeButtons: Array.from(document.querySelectorAll('[data-order-mode]')),
      addressGroup: q('address-field-group'),
      pickupInfo: q('pickup-info-box'),
      inputName: q('field-name'),
      inputPhone: q('field-phone'),
      inputAddress: q('field-address'),
      inputComment: q('field-comment'),
      inputConsent: q('field-consent'),
      orderErrorBox: q('order-errors'),
      orderSubmitBtn: q('order-submit-btn'),

      // Подтверждение заказа
      orderSuccessBox: q('order-success-box'),
      orderSuccessId: q('order-success-id'),
      orderSuccessText: q('order-success-text'),
      orderReopenWa: q('order-reopen-wa'),
      orderCopyBtn: q('order-copy-btn'),
      orderNewBtn: q('order-new-btn'),

      // Плавающий виджет
      floatingWidget: q('floating-widget'),
      widgetCartBtn: q('widget-cart-btn'),
      widgetCount: q('widget-count'),
      widgetTotal: q('widget-total'),
      conciergeBtn: q('concierge-toggle-btn'),
      conciergeMenu: q('concierge-menu'),
      toast: q('toast-banner'),

      // Локальное хранилище уведомление
      storageNotice: q('storage-notice'),
      storageNoticeClose: q('storage-notice-close'),

      // Контакты и ссылки
      waDirectLinks: Array.from(document.querySelectorAll('[data-wa-direct]')),
      gisLinks: Array.from(document.querySelectorAll('[data-2gis-link]')),
      legalTriggers: Array.from(document.querySelectorAll('[data-legal-doc]')),
      heroHits: Array.from(document.querySelectorAll('[data-open-dish]')),
    };
  }

  hydrateRestaurantMeta() {
    const status = getVladivostokOpenStatus();
    if (this.refs.statusBadge) {
      this.refs.statusBadge.textContent = status.label;
      this.refs.statusBadge.classList.toggle('is-open', status.isOpen);
    }

    const cleanWaUrl = `https://wa.me/${RESTAURANT_CONFIG.whatsappPhone}`;
    this.refs.waDirectLinks.forEach((link) => {
      link.setAttribute('href', cleanWaUrl);
    });
    this.refs.gisLinks.forEach((link) => {
      link.setAttribute('href', RESTAURANT_CONFIG.twoGisUrl);
    });
  }

  renderCategories() {
    const container = this.refs.categoryTabs;
    if (!container) return;
    container.replaceChildren();

    CATEGORIES.forEach((cat) => {
      const count =
        cat.id === 'all'
          ? MENU_ITEMS.length
          : MENU_ITEMS.filter((item) => item.category === cat.id).length;

      const btn = el(
        'button',
        {
          type: 'button',
          className:
            this.state.category === cat.id ? 'cat-tab is-active' : 'cat-tab',
          dataset: { category: cat.id },
        },
        el('span', { className: 'cat-tab__icon', 'aria-hidden': 'true' }, createSvgIcon(cat.icon, 'cat-tab__svg', 15)),
        el('span', { className: 'cat-tab__name', text: cat.name }),
        el('span', { className: 'cat-tab__count', text: String(count) })
      );

      btn.addEventListener('click', () => {
        triggerTactile(btn, 10);
        this.state.category = cat.id;
        this.renderCategories();
        this.renderMenu();
      });

      container.appendChild(btn);
    });
  }

  getFilteredItems() {
    const query = this.state.search.trim().toLowerCase();
    return MENU_ITEMS.filter((dish) => {
      if (this.state.category !== 'all' && dish.category !== this.state.category) {
        return false;
      }
      if (this.state.filterTag === 'hit' && !dish.isHit) return false;
      if (this.state.filterTag === 'spicy' && dish.spicy < 1) return false;
      if (this.state.filterTag === 'veg' && !dish.isVeg) return false;

      if (query) {
        const hay = `${dish.id} ${dish.name} ${dish.zh} ${dish.description}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }

  renderMenu() {
    const grid = this.refs.menuGrid;
    if (!grid) return;

    const list = this.getFilteredItems();
    const snapshot = this.cart.getSnapshot();
    const qtyByDish = new Map();
    snapshot.items.forEach((row) => {
      qtyByDish.set(row.dish.id, (qtyByDish.get(row.dish.id) || 0) + row.qty);
    });

    if (this.refs.menuCounter) {
      this.refs.menuCounter.textContent = `Показано блюд: ${list.length} из ${MENU_ITEMS.length}`;
    }

    grid.replaceChildren();
    if (list.length === 0) {
      grid.classList.remove('is-grouped');
      this.refs.emptyState?.classList.remove('is-hidden');
      return;
    }
    this.refs.emptyState?.classList.add('is-hidden');

    const isGrouped =
      this.state.category === 'all' &&
      !this.state.filterTag &&
      this.state.search.trim().length === 0;

    grid.classList.toggle('is-grouped', isGrouped);
    const frag = document.createDocumentFragment();

    if (isGrouped) {
      MENU_SECTIONS.forEach((sec) => {
        const sectionItems = sec.ids
          .map((id) => MENU_BY_ID.get(id))
          .filter(Boolean);
        if (sectionItems.length === 0) return;

        const subGrid = el('div', { className: 'menu-group__grid menu-grid' });
        sectionItems.forEach((dish) => {
          subGrid.appendChild(importCard(dish, qtyByDish.get(dish.id) || 0, this));
        });

        const groupNode = el(
          'section',
          { className: 'menu-group', dataset: { sectionId: sec.id } },
          el(
            'header',
            { className: 'menu-group__head' },
            el(
              'div',
              { className: 'menu-group__title-row' },
              el('span', { className: 'menu-group__stamp', text: sec.zh }),
              el('h2', { className: 'menu-group__title', text: sec.title }),
              el('span', { className: 'menu-group__count', text: `${sectionItems.length}` })
            ),
            el('p', { className: 'menu-group__sub', text: sec.subtitle })
          ),
          subGrid
        );

        frag.appendChild(groupNode);
      });
    } else {
      list.forEach((dish) => {
        frag.appendChild(importCard(dish, qtyByDish.get(dish.id) || 0, this));
      });
    }

    grid.appendChild(frag);
  }

  bindEvents() {
    // Поиск по меню
    if (this.refs.searchInput) {
      this.refs.searchInput.addEventListener('input', (ev) => {
        this.state.search = ev.target.value;
        this.refs.searchClear?.classList.toggle('is-visible', this.state.search.length > 0);
        this.renderMenu();
      });
    }

    this.refs.searchClear?.addEventListener('click', () => {
      this.state.search = '';
      if (this.refs.searchInput) this.refs.searchInput.value = '';
      this.refs.searchClear.classList.remove('is-visible');
      this.renderMenu();
    });

    // Фильтр-чипсы (Хиты, Острое, Вег)
    this.refs.filterChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        triggerTactile(chip);
        const tag = chip.dataset.filterChip;
        this.state.filterTag = this.state.filterTag === tag ? null : tag;
        this.refs.filterChips.forEach((c) => {
          c.classList.toggle('is-active', c.dataset.filterChip === this.state.filterTag);
        });
        this.renderMenu();
      });
    });

    this.refs.resetFiltersBtn?.addEventListener('click', () => {
      this.state.category = 'all';
      this.state.filterTag = null;
      this.state.search = '';
      if (this.refs.searchInput) this.refs.searchInput.value = '';
      this.refs.searchClear?.classList.remove('is-visible');
      this.refs.filterChips.forEach((c) => c.classList.remove('is-active'));
      this.renderCategories();
      this.renderMenu();
    });

    // Кликабельные промо-блюда в Hero + фоллбэк изображений
    this.refs.heroHits.forEach((btn) => {
      const id = Number(btn.dataset.openDish);
      const dish = MENU_BY_ID.get(id);
      const img = btn.querySelector('img');
      if (img && dish) {
        img.addEventListener('error', () => {
          const fallback = createDishFallbackNode(dish);
          fallback.classList.add('hero-hit-card__img');
          img.replaceWith(fallback);
        });
      }
      btn.addEventListener('click', () => {
        if (dish) this.openDishModal(dish);
      });
    });

    // Закрытие модалок по клику на фон
    this.refs.modalBackdrop?.addEventListener('click', () => this.closeModals());

    // Открытие и закрытие корзины
    this.refs.widgetCartBtn?.addEventListener('click', () => {
      triggerTactile(this.refs.widgetCartBtn);
      this.openCartDrawer();
    });
    document.getElementById('header-cart-btn')?.addEventListener('click', () => {
      this.openCartDrawer();
    });
    this.refs.cartCloseBtn?.addEventListener('click', () => this.closeCartDrawer());
    this.refs.cartBackdrop?.addEventListener('click', () => this.closeCartDrawer());

    // Консьерж-меню плавающего виджета
    this.refs.conciergeBtn?.addEventListener('click', () => {
      triggerTactile(this.refs.conciergeBtn);
      this.state.conciergeOpen = !this.state.conciergeOpen;
      this.refs.conciergeMenu?.classList.toggle('is-open', this.state.conciergeOpen);
      this.refs.conciergeBtn?.setAttribute('aria-expanded', String(this.state.conciergeOpen));
    });

    // Переключение Доставка / Самовывоз
    this.refs.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        triggerTactile(btn);
        const mode = btn.dataset.orderMode;
        this.state.mode = mode === 'pickup' ? 'pickup' : 'delivery';
        this.refs.modeButtons.forEach((b) =>
          b.classList.toggle('is-active', b.dataset.orderMode === this.state.mode)
        );
        this.refs.addressGroup?.classList.toggle('is-hidden', this.state.mode === 'pickup');
        this.refs.pickupInfo?.classList.toggle('is-hidden', this.state.mode !== 'pickup');
      });
    });

    // Маска телефона РФ
    this.refs.inputPhone?.addEventListener('input', (ev) => {
      const pos = ev.target.value;
      ev.target.value = formatRuPhoneMask(pos);
    });

    // Сабмит формы заказа -> WhatsApp
    this.refs.cartForm?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      this.handleOrderSubmit();
    });

    // Кнопки после создания заявки
    this.refs.orderCopyBtn?.addEventListener('click', async () => {
      if (!this.state.lastOrder) return;
      try {
        await navigator.clipboard.writeText(this.state.lastOrder.text);
        this.showToast('Текст заявки скопирован в буфер обмена');
      } catch {
        this.showToast('Выделите и скопируйте текст заявки вручную');
      }
    });

    this.refs.orderNewBtn?.addEventListener('click', () => {
      this.cart.clear();
      this.state.lastOrder = null;
      this.refs.orderSuccessBox?.classList.add('is-hidden');
      this.onCartChanged();
    });

    // Юридические документы
    this.refs.legalTriggers.forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        this.openLegalModal(btn.dataset.legalDoc);
      });
    });

    // Глобальный Escape
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        this.closeModals();
        this.closeCartDrawer();
        if (this.state.conciergeOpen) {
          this.state.conciergeOpen = false;
          this.refs.conciergeMenu?.classList.remove('is-open');
        }
      }
    });
  }

  openDishModal(dish) {
    this.closeCartDrawer();
    this.refs.legalModal?.classList.add('is-hidden');
    renderDishModalContent(
      this.refs.dishModal,
      dish,
      (targetDish, qty, variantId, btnNode) => {
        this.cart.addItem(targetDish.id, qty, variantId);
        animateFlyToWidget(btnNode, this.refs.widgetCartBtn);
        this.showToast(`Добавлено: ${targetDish.name}`);
      },
      () => this.closeModals()
    );
    this.refs.dishModal?.classList.remove('is-hidden');
    this.refs.modalBackdrop?.classList.remove('is-hidden');
    document.body.classList.add('is-modal-open');
  }

  openLegalModal(docType) {
    this.closeCartDrawer();
    this.refs.dishModal?.classList.add('is-hidden');
    renderLegalDocument(this.refs.legalModal, docType, () => this.closeModals());
    this.refs.legalModal?.classList.remove('is-hidden');
    this.refs.modalBackdrop?.classList.remove('is-hidden');
    document.body.classList.add('is-modal-open');
  }

  closeModals() {
    this.refs.modalBackdrop?.classList.add('is-hidden');
    this.refs.dishModal?.classList.add('is-hidden');
    this.refs.legalModal?.classList.add('is-hidden');
    document.body.classList.remove('is-modal-open');
  }

  openCartDrawer() {
    this.closeModals();
    this.refs.cartBackdrop?.classList.remove('is-hidden');
    this.refs.cartDrawer?.classList.add('is-open');
    document.body.classList.add('is-modal-open');
  }

  closeCartDrawer() {
    this.refs.cartBackdrop?.classList.add('is-hidden');
    this.refs.cartDrawer?.classList.remove('is-open');
    document.body.classList.remove('is-modal-open');
  }

  onCartChanged() {
    const snapshot = this.cart.getSnapshot();

    // Обновляем плавающий виджет и кнопку в шапке
    if (this.refs.widgetCount) {
      this.refs.widgetCount.textContent = String(snapshot.totalCount);
    }
    if (this.refs.widgetTotal) {
      this.refs.widgetTotal.textContent =
        snapshot.totalPrice > 0 ? formatRub(snapshot.totalPrice) : 'Корзина';
    }
    const headerCount = document.getElementById('header-cart-count');
    if (headerCount) headerCount.textContent = String(snapshot.totalCount);

    this.refs.floatingWidget?.classList.toggle('has-items', snapshot.positionsCount > 0);
    if (snapshot.positionsCount > 0) {
      triggerTactile(this.refs.widgetCartBtn, 6);
    }

    // Обновляем только кнопки карточек без пересоздания сетки (нулевая задержка при добавлении)
    this.syncMenuCardBadges(snapshot);

    // Если открыт экран успешной заявки и корзина ещё не очищена
    if (this.state.lastOrder && snapshot.positionsCount > 0) {
      this.refs.orderSuccessBox?.classList.add('is-hidden');
      this.state.lastOrder = null;
    }

    // Обновляем список внутри шторки корзины
    this.renderCartDrawer(snapshot);
  }

  syncMenuCardBadges(snapshot) {
    const qtyByDish = new Map();
    snapshot.items.forEach((row) => {
      qtyByDish.set(row.dish.id, (qtyByDish.get(row.dish.id) || 0) + row.qty);
    });
    const buttons = this.refs.menuGrid?.querySelectorAll('[data-quick-dish-id]');
    if (!buttons) return;
    buttons.forEach((btn) => {
      const id = Number(btn.dataset.quickDishId);
      const dish = MENU_BY_ID.get(id);
      if (dish) {
        updateDishCardButton(btn, dish, qtyByDish.get(id) || 0);
      }
    });
  }

  renderCartDrawer(snapshot) {
    const listBox = this.refs.cartItemsBox;
    if (!listBox) return;
    listBox.replaceChildren();

    const isEmpty = snapshot.items.length === 0;
    this.refs.cartEmptyBox?.classList.toggle('is-hidden', !isEmpty || Boolean(this.state.lastOrder));
    this.refs.cartCheckoutWrap?.classList.toggle('is-hidden', isEmpty || Boolean(this.state.lastOrder));

    if (isEmpty) return;

    snapshot.items.forEach((row) => {
      const thumb = el('img', {
        className: 'cart-item__img',
        src: row.dish.image,
        alt: row.dish.name,
        loading: 'lazy',
      });
      thumb.addEventListener('error', () => {
        thumb.replaceWith(createDishFallbackNode(row.dish));
      });

      const minus = el('button', { type: 'button', className: 'mini-step__btn', 'aria-label': 'Уменьшить' }, '−');
      const plus = el('button', { type: 'button', className: 'mini-step__btn', 'aria-label': 'Увеличить' }, '+');
      const remove = el('button', { type: 'button', className: 'cart-item__remove', 'aria-label': 'Удалить позицию' }, '✕');

      minus.addEventListener('click', () => {
        triggerTactile(minus);
        this.cart.stepItem(row.key, -1);
      });
      plus.addEventListener('click', () => {
        triggerTactile(plus);
        this.cart.stepItem(row.key, 1);
      });
      remove.addEventListener('click', () => {
        triggerTactile(remove);
        this.cart.removeItem(row.key);
      });

      const qtyText = row.dish.isWeighted ? `${row.qty} кг` : `${row.qty} шт.`;
      const titleLine = row.variantLabel
        ? `${row.dish.name} (${row.variantLabel})`
        : row.dish.name;

      const itemNode = el(
        'div',
        { className: 'cart-item' },
        el('div', { className: 'cart-item__media' }, thumb),
        el(
          'div',
          { className: 'cart-item__info' },
          el('div', { className: 'cart-item__title', text: `№${row.dish.id} ${titleLine}` }),
          el(
            'div',
            { className: 'cart-item__meta' },
            el('span', { text: `${formatRub(row.unitPrice)} / ${row.dish.isWeighted ? 'кг' : 'шт.'}` }),
            row.dish.minQty > 1
              ? el('span', { className: 'cart-item__hint', text: `от ${row.dish.minQty} шт.` })
              : null
          ),
          el(
            'div',
            { className: 'cart-item__controls' },
            el('div', { className: 'mini-step' }, minus, el('span', { className: 'mini-step__val', text: qtyText }), plus),
            el('span', { className: 'cart-item__sum', text: formatRub(row.lineTotal) })
          )
        ),
        remove
      );

      listBox.appendChild(itemNode);
    });

    if (this.refs.cartTotalPrice) {
      this.refs.cartTotalPrice.textContent = formatRub(snapshot.totalPrice);
    }
    this.refs.cartWeightedNote?.classList.toggle('is-hidden', !snapshot.hasWeighted);
  }

  handleOrderSubmit() {
    const snapshot = this.cart.getSnapshot();
    if (snapshot.items.length === 0) return;

    const now = Date.now();
    if (this.lastSubmitAt && now - this.lastSubmitAt < 400) {
      return;
    }

    const validation = validateOrderForm({
      mode: this.state.mode,
      name: this.refs.inputName?.value || '',
      phone: this.refs.inputPhone?.value || '',
      address: this.refs.inputAddress?.value || '',
      comment: this.refs.inputComment?.value || '',
      pdConsent: Boolean(this.refs.inputConsent?.checked),
    });

    const errBox = this.refs.orderErrorBox;
    if (!validation.ok) {
      if (errBox) {
        errBox.replaceChildren(
          ...Object.values(validation.errors).map((msg) =>
            el('div', { className: 'form-error-line', text: `• ${msg}` })
          )
        );
        errBox.classList.remove('is-hidden');
      }
      triggerTactile(this.refs.orderSubmitBtn, 25);
      return;
    }

    errBox?.classList.add('is-hidden');
    this.lastSubmitAt = now;
    const payload = createOrderPayload(snapshot, validation.clean);
    this.state.lastOrder = payload;

    // Показываем карточку созданной заявки
    this.refs.cartCheckoutWrap?.classList.add('is-hidden');
    this.refs.cartItemsBox?.replaceChildren();
    this.refs.orderSuccessBox?.classList.remove('is-hidden');
    if (this.refs.orderSuccessId) {
      this.refs.orderSuccessId.textContent = `Заявка № ${payload.orderId}`;
    }
    if (this.refs.orderSuccessText) {
      this.refs.orderSuccessText.textContent = payload.text;
    }
    if (this.refs.orderReopenWa) {
      this.refs.orderReopenWa.setAttribute('href', payload.whatsappUrl);
    }

    triggerTactile(this.refs.orderSubmitBtn, 20);
    // Безопасное открытие WhatsApp администратора в новой вкладке без доступа к window.opener
    window.open(payload.whatsappUrl, '_blank', 'noopener,noreferrer');
  }

  showToast(message) {
    const toast = this.refs.toast;
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 1200);
  }

  initStorageNotice() {
    const ack = safeReadStorage(NOTICE_KEY, false, (v) => v === true);
    if (!ack) {
      this.refs.storageNotice?.classList.remove('is-hidden');
    }
    this.refs.storageNoticeClose?.addEventListener('click', () => {
      safeWriteStorage(NOTICE_KEY, true);
      this.refs.storageNotice?.classList.add('is-hidden');
    });
  }

  initDragonAuraCanvas() {
    const canvas = document.getElementById('dragon-aura');
    if (!canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sparks = Array.from({ length: 34 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.9 + Math.random() * 2.1,
      vy: 0.00035 + Math.random() * 0.00075,
      vx: (Math.random() - 0.5) * 0.00045,
      phase: Math.random() * Math.PI * 2,
      crimson: Math.random() < 0.28,
      alpha: 0.25 + Math.random() * 0.55,
    }));

    const resize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      if (!rect) return;
      canvas.width = Math.max(300, Math.floor(rect.width));
      canvas.height = Math.max(300, Math.floor(rect.height));
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    let active = true;
    document.addEventListener('visibilitychange', () => {
      active = !document.hidden;
    });

    let t = 0;
    const tick = () => {
      if (active) {
        t += 0.016;
        const w = canvas.width;
        const h = canvas.height;
        const isMobile = w <= 640;
        ctx.clearRect(0, 0, w, h);

        // Тонкая золотая энергетическая волна вокруг дракона
        ctx.save();
        ctx.beginPath();
        const originX = isMobile ? w * 0.5 : w * 0.78;
        const originY = isMobile ? h * 0.22 : h * 0.48;
        const amp = isMobile ? 22 : 34;
        for (let i = 0; i <= 40; i++) {
          const p = i / 40;
          const angle = p * Math.PI * 2.2 + t * 0.9;
          const rx = (isMobile ? w * 0.34 : w * 0.19) + Math.sin(angle * 2) * amp;
          const ry = (isMobile ? h * 0.14 : h * 0.34) + Math.cos(angle * 1.5) * amp;
          const x = originX + Math.cos(angle) * rx;
          const y = originY + Math.sin(angle) * ry;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const grad = ctx.createLinearGradient(originX - 180, originY - 120, originX + 180, originY + 120);
        grad.addColorStop(0, 'rgba(246, 213, 133, 0)');
        grad.addColorStop(0.5, 'rgba(246, 213, 133, 0.24)');
        grad.addColorStop(1, 'rgba(185, 36, 46, 0.16)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();

        for (const s of sparks) {
          s.y -= s.vy;
          s.x += s.vx + Math.sin(t * 1.4 + s.phase) * 0.0002;
          if (s.y < -0.05) {
            s.y = 1.05;
            s.x = isMobile ? Math.random() : 0.42 + Math.random() * 0.58;
          }
          const pulse = 0.65 + 0.35 * Math.sin(t * 2.4 + s.phase);
          ctx.beginPath();
          ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
          ctx.fillStyle = s.crimson
            ? `rgba(218, 56, 66, ${s.alpha * pulse})`
            : `rgba(246, 213, 133, ${s.alpha * pulse})`;
          ctx.fill();
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

// Изолированный хелпер вызова createDishCard для чистоты кода
function importCard(dish, qtyInCart, app) {
  return createDishCard(dish, qtyInCart, {
    onOpen: (d) => app.openDishModal(d),
    onQuickAdd: (d, btnEl) => {
      app.cart.addItem(d.id, null, null);
      animateFlyToWidget(btnEl, app.refs.widgetCartBtn);
      app.showToast(`Добавлено: ${d.name}`);
    },
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const app = new ChefZhangApp();
  app.init();
});
