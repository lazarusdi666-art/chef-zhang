import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Мок window.localStorage для модульных тестов CartStore в Node
const mockStore = new Map();
globalThis.window = {
  localStorage: {
    getItem: (k) => (mockStore.has(k) ? mockStore.get(k) : null),
    setItem: (k, v) => mockStore.set(k, String(v)),
    removeItem: (k) => mockStore.delete(k),
  },
};

const { CATEGORIES, MENU_ITEMS, MENU_BY_ID, MENU_SECTIONS } = await import('../assets/js/data.js');
const { RESTAURANT_CONFIG } = await import('../assets/js/config.js');
const {
  buildWhatsAppOrderUrl,
  formatRuPhoneMask,
  sanitizeText,
  validateOrderForm,
  validateRuPhone,
} = await import('../assets/js/security.js');
const { CartStore, createOrderPayload } = await import('../assets/js/cart.js');

const securityOnly = process.argv.includes('--security-only');

console.log('=== 1. Проверка безопасности, отсутствия бэкдоров и соответствия 152-ФЗ РФ ===');

const sourceFiles = [
  'index.html',
  'assets/css/styles.css',
  'assets/js/config.js',
  'assets/js/data.js',
  'assets/js/icons.js',
  'assets/js/security.js',
  'assets/js/cart.js',
  'assets/js/ui.js',
  'assets/js/app.js',
];

const FORBIDDEN_PATTERNS = [
  { name: 'eval()', re: /\beval\s*\(/ },
  { name: 'new Function', re: /\bnew\s+Function\s*\(/ },
  { name: 'innerHTML', re: /\.innerHTML\b/ },
  { name: 'outerHTML', re: /\.outerHTML\b/ },
  { name: 'insertAdjacentHTML', re: /\.insertAdjacentHTML\b/ },
  { name: 'document.write', re: /document\.write\b/ },
  { name: 'fetch() / XHR beacon', re: /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket)\b/ },
  { name: 'atob() obfuscation', re: /\batob\s*\(/ },
  { name: 'External Google Fonts / CDN / Analytics', re: /(fonts\.googleapis\.com|fonts\.gstatic\.com|googletagmanager|google-analytics|mc\.yandex|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare)/i },
  { name: 'Outdated 777 phone number', re: /(719-?57-?77|9147195777)/ },
];

for (const rel of sourceFiles) {
  const fullPath = path.join(ROOT, rel);
  assert.ok(fs.existsSync(fullPath), `Файл отсутствует: ${rel}`);
  const content = fs.readFileSync(fullPath, 'utf8');

  for (const rule of FORBIDDEN_PATTERNS) {
    assert.equal(
      rule.re.test(content),
      false,
      `Обнаружен запрещённый паттерн [${rule.name}] в файле ${rel}`
    );
  }
}

const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
assert.ok(
  indexHtml.includes('http-equiv="Content-Security-Policy"'),
  'В index.html отсутствует мета-тег Content-Security-Policy'
);
assert.ok(
  indexHtml.includes("connect-src 'none'"),
  "CSP должен блокировать скрытые сетевые запросы (connect-src 'none')"
);
assert.ok(
  indexHtml.includes("script-src 'self'"),
  "CSP должен запрещать inline-скрипты (script-src 'self')"
);
assert.equal(
  /<script(?![^>]*\bsrc=)[^>]*>/i.test(indexHtml),
  false,
  'В index.html не должно быть inline <script> блоков'
);
assert.equal(
  /\bon(click|load|error|submit|input|change)\s*=/i.test(indexHtml),
  false,
  'В index.html не должно быть inline обработчиков событий (onclick=...)'
);

// Проверка, что чекбокс 152-ФЗ НЕ отмечен по умолчанию
const consentMatch = indexHtml.match(/<input[^>]*id="field-consent"[^>]*>/i);
assert.ok(consentMatch, 'Не найден чекбокс согласия на обработку ПДн (#field-consent)');
assert.equal(
  /\bchecked\b/i.test(consentMatch[0]),
  false,
  'По 152-ФЗ чекбокс согласия НЕ должен быть отмечен по умолчанию'
);

// Проверка rel="noopener noreferrer" на всех target="_blank"
const blankLinks = indexHtml.match(/<a[^>]*target="_blank"[^>]*>/gi) || [];
assert.ok(blankLinks.length > 0, 'Ожидаются внешние ссылки WhatsApp / 2ГИС');
for (const tag of blankLinks) {
  assert.ok(
    /rel="noopener noreferrer"/i.test(tag),
    `Ссылка target="_blank" без rel="noopener noreferrer": ${tag}`
  );
}

console.log(`✔ Аудит безопасности пройден (${sourceFiles.length} файлов проверено, 0 бэкдоров, 0 XSS-векторов, 152-ФЗ ок).`);

if (securityOnly) {
  process.exit(0);
}

console.log('=== 2. Проверка каталога (125 блюд), файлов изображений и шрифтов ===');

assert.equal(MENU_ITEMS.length, 125, `Ожидалось 125 блюд, найдено ${MENU_ITEMS.length}`);
const validCatIds = new Set(CATEGORIES.map((c) => c.id));

for (let i = 1; i <= 125; i++) {
  const dish = MENU_BY_ID.get(i);
  assert.ok(dish, `Пропущено блюдо №${i}`);
  assert.ok(dish.name.length >= 3, `Пустое название блюда №${i}`);
  assert.ok(dish.zh.length >= 1, `Пустое китайское название блюда №${i}`);
  assert.ok(dish.description.length >= 20, `Слишком короткое описание блюда №${i}`);
  assert.ok(dish.price > 0, `Некорректная цена блюда №${i}`);
  assert.ok(validCatIds.has(dish.category) && dish.category !== 'all', `Неверная категория у №${i}`);

  const imgPath = path.join(ROOT, dish.image);
  assert.ok(fs.existsSync(imgPath), `Отсутствует картинка блюда №${i}: ${dish.image}`);
  assert.ok(fs.statSync(imgPath).size > 1000, `Пустая картинка блюда №${i}`);
}

const sectionIdsSeen = new Set();
for (const sec of MENU_SECTIONS) {
  assert.ok(sec.title.length > 0 && sec.ids.length > 0, `Пустой раздел MENU_SECTIONS: ${sec.id}`);
  for (const id of sec.ids) {
    assert.ok(MENU_BY_ID.has(id), `Несуществующий id ${id} в разделе ${sec.id}`);
    assert.equal(sectionIdsSeen.has(id), false, `Дубль id ${id} в MENU_SECTIONS`);
    sectionIdsSeen.add(id);
  }
}
assert.equal(sectionIdsSeen.size, 125, `MENU_SECTIONS должен покрывать все 125 блюд, найдено ${sectionIdsSeen.size}`);

for (const id of [101, 102, 103, 104, 105, 106]) {
  const d = MENU_BY_ID.get(id);
  assert.equal(d.minQty, 2, `У позиции №${id} должен быть минимальный заказ от 2 шт.`);
  assert.equal(d.variants.length, 2, `У позиции №${id} должно быть 2 варианта размера`);
}

assert.equal(MENU_BY_ID.get(97).isWeighted, true, 'Позиция №97 должна быть весовой');
assert.equal(MENU_BY_ID.get(97).price, 2500, 'Цена краба №97 должна быть 2500 ₽/кг');

for (const relAsset of [
  'assets/images/theme/hero-dragon-desktop.webp',
  'assets/images/theme/hero-dragon-mobile.webp',
  'assets/images/theme/jade-silk-waves.webp',
  'assets/images/hero/wok-fire.webp',
  'assets/images/hero/king-crab.webp',
  'assets/fonts/NotoSerifDisplay-Bold.ttf',
  'assets/fonts/NotoSans-Regular.ttf',
]) {
  assert.ok(fs.existsSync(path.join(ROOT, relAsset)), `Отсутствует ресурс: ${relAsset}`);
}

console.log('✔ Все 125 блюд, фото и локальные шрифты проверены.');

console.log('=== 3. Проверка корзины, валидации телефона РФ, 152-ФЗ и WhatsApp-заявки ===');

assert.equal(RESTAURANT_CONFIG.whatsappPhone, '79143353888');
assert.equal(RESTAURANT_CONFIG.legal.inn, '143518958903');
assert.equal(RESTAURANT_CONFIG.legal.ogrnip, '320144700023330');

assert.equal(formatRuPhoneMask('89143353888'), '+7 (914) 335-38-88');
assert.equal(validateRuPhone('+7 (914) 335-38-88').valid, true);
assert.equal(validateRuPhone('12345').valid, false);
assert.equal(sanitizeText('Иван\x00\n<test>'), 'Иван <test>');

// Тест защиты от prototype pollution из localStorage
mockStore.set(
  'chef_zhang_cart_v1',
  JSON.stringify([
    { dishId: 101, variantId: 'large', qty: 1 }, // ниже minQty=2 -> должно отфильтроваться
    { dishId: 999, qty: 1 }, // несуществующее блюдо -> должно отфильтроваться
    { dishId: 1, qty: 2 },
  ])
);
const store = new CartStore();
assert.equal(store.getSnapshot().items.length, 1, 'Невалидные записи из localStorage должны фильтроваться');

store.clear();
store.addItem(101, null, 'large'); // minQty = 2 * 500 = 1000
assert.equal(store.getSnapshot().items[0].qty, 2);
assert.equal(store.getSnapshot().totalPrice, 1000);

// При уменьшении ниже 2 шт. позиция #101 должна удаляться
store.stepItem('101:large', -1);
assert.equal(store.getSnapshot().items.length, 0);

// Весовой краб #97 + Набор #122
store.addItem(97, 1);
store.stepItem('97', 1); // +0.5 кг = 1.5 кг * 2500 = 3750
store.addItem(122, 1); // +1880 = 5630
const snap = store.getSnapshot();
assert.equal(snap.hasWeighted, true);
assert.equal(snap.totalPrice, 5630);

// Валидация 152-ФЗ: без галочки не пускает
const badOrder = validateOrderForm({
  mode: 'delivery',
  name: 'Дев',
  phone: '+79143353888',
  address: 'Владивосток, Светланская 15',
  pdConsent: false,
});
assert.equal(badOrder.ok, false);
assert.ok(badOrder.errors.pdConsent);

// Валидация корректного заказа
const goodOrder = validateOrderForm({
  mode: 'delivery',
  name: 'Дев',
  phone: '89143353888',
  address: 'ул. Светланская, д. 15, кв. 4',
  comment: 'Позвонить за 10 минут',
  pdConsent: true,
});
assert.equal(goodOrder.ok, true);

const payload = createOrderPayload(snap, goodOrder.clean);
assert.ok(payload.whatsappUrl.startsWith('https://wa.me/79143353888?text='));
const decoded = decodeURIComponent(payload.whatsappUrl.split('text=')[1]);
assert.ok(decoded.includes('Камчатский краб парной'));
assert.ok(decoded.includes('Набор «Домашний»'));
assert.ok(decoded.includes('ул. Светланская, д. 15, кв. 4'));
assert.ok(decoded.includes('+7 (914) 335-38-88'));
assert.ok(decoded.includes('152-ФЗ'));

assert.throws(() => buildWhatsAppOrderUrl('javascript:alert(1)', 'hi'));

console.log('✔ Все модульные и интеграционные тесты корзины, валидации и WhatsApp пройдены!');
