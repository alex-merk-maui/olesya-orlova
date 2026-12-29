import { $, BASE, ORDERS_EMAIL, el, formatPrice, onSubmit, request } from './common.js';

const FIRST = matchMedia('(max-width: 600px)').matches ? 5 : 9; // сколько картин раздела видно до кнопки «Show all»
const NAMES = { day: 'daylight', sunset: 'sunset', deep: 'deep', neon: 'after dark' };
const home = $('home'), work = $('work'), cart = $('cart');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const expanded = new Set();
let paintings = [];
let lines = readCart(); // [{ id, kind: 'original' | 'print' }]
let homeScroll = 0;
let shown = null;       // картина, открытая отдельной страницей

history.scrollRestoration = 'manual';

/* ---------- Картины ---------- */

function frame(p, large) {
  const pick = (big, small) => BASE + '/images/' + (large ? big : small ?? big);
  const node = el('span', { className: 'frame' },
    el('img', { src: pick(p.image, p.thumb), alt: p.title, loading: large ? 'eager' : 'lazy' }),
    p.uv && el('img', { className: 'uv', src: pick(p.uv, p.uvThumb), alt: '', loading: large ? 'eager' : 'lazy' }));
  node.style.setProperty('--r', p.width / p.height);
  return node;
}

function status(p) {
  if (p.sold) return p.prints ? 'Sold, prints available' : 'Sold';
  return p.price ? formatPrice(p.price) : 'Price on request';
}

function card(p) {
  const node = el('a', { className: 'card', href: BASE + '/work/' + p.id },
    frame(p), el('h3', { textContent: p.title }), el('p', {}, p.size && el('span', { textContent: p.size }), el('span', { textContent: status(p) })));
  node.style.setProperty('--r', p.width / p.height);
  node.dataset.id = p.id;
  return node;
}

function renderWalls() {
  for (const wall of document.querySelectorAll('.wall')) {
    const { category } = wall.dataset;
    const all = paintings.filter(p => p.category === category);
    const cut = !expanded.has(category) && all.length > FIRST + 2;
    wall.replaceChildren(...(cut ? all.slice(0, FIRST) : all).map(card));
    if (cut) wall.append(el('div', { className: 'more' }, el('button', {
      className: 'button ghost', textContent: `Show all ${all.length} ${NAMES[category]} paintings`,
      onclick: () => { expanded.add(category); renderWalls(); wall.children[FIRST]?.focus({ preventScroll: true }); },
    })));
    wall.closest('section').hidden = !all.length;
    document.querySelector(`.bar a[href$="/#${category}"]`).hidden = !all.length;
  }
}

/* ---------- Свет ---------- */

function setLights(on) {
  document.documentElement.classList.toggle('lights-off', !on);
  for (const button of document.querySelectorAll('.switch')) {
    button.ariaChecked = String(on);
    button.querySelector('.switch-text').textContent = on ? 'Lights on' : 'Lights off';
  }
}
document.addEventListener('click', e => {
  if (!e.target.closest('.switch')) return;
  touched = true;
  setLights(document.documentElement.classList.contains('lights-off'));
});
let touched = false;

// Когда раздел впервые виден, свет один раз гаснет сам и показывает, как картины светятся.
new IntersectionObserver((entries, observer) => {
  if (!entries[0].isIntersecting) return;
  observer.disconnect();
  if (!calm.matches) setTimeout(() => { if (!touched) setLights(false); }, 1400);
}, { threshold: .4 }).observe(document.querySelector('[data-category="neon"]').previousElementSibling);

/* ---------- Цвет страницы ---------- */

const sections = [...home.querySelectorAll('section[data-tone]')];
function paintPage() {
  let tone = shown?.category ?? 'day', current = shown?.category;
  if (!home.hidden) {
    const section = sections.findLast(s => !s.hidden && s.getBoundingClientRect().top < innerHeight * .45) ?? sections[0];
    tone = section.dataset.tone;
    current = section.id;
  }
  if (document.body.dataset.tone !== tone) document.body.dataset.tone = tone;
  for (const link of document.querySelectorAll('.bar nav a')) {
    if (link.hash === '#' + current) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
}
addEventListener('scroll', paintPage, { passive: true });
addEventListener('resize', paintPage);

/* ---------- Корзина ---------- */

function readCart() {
  try {
    const saved = JSON.parse(localStorage.getItem('cart'));
    return Array.isArray(saved) ? saved.filter(l => l && l.id && l.kind) : [];
  } catch { return []; }
}

const resolve = line => {
  const p = paintings.find(x => x.id === line.id);
  if (!p || (line.kind === 'print' ? !p.prints : p.sold)) return null;
  return { ...line, painting: p, price: line.kind === 'print' ? p.printPrice : p.price };
};
const inCart = () => lines.map(resolve).filter(Boolean);
const has = (id, kind) => lines.some(l => l.id === id && l.kind === kind);

function setCart(next) {
  lines = next.filter(resolve);
  try { localStorage.setItem('cart', JSON.stringify(lines)); } catch {}
  if ($('count').textContent !== String(lines.length)) {
    $('count').textContent = lines.length;
    if (!calm.matches) $('count').animate([{ transform: 'translateY(-70%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'ease-out' });
  }
  renderCart();
  refreshButtons();
}

function renderCart() {
  const items = inCart();
  $('cart-items').replaceChildren(...items.map(({ painting: p, kind, price }) => el('li', {},
    el('img', { src: BASE + '/images/' + (p.thumb ?? p.image), alt: '' }),
    el('div', {}, el('p', { textContent: p.title }), el('p', { className: 'hint', textContent: (kind === 'print' ? 'Print, ' : 'Original, ') + (price ? formatPrice(price) : 'price on request') })),
    el('button', {
      className: 'link', textContent: 'Remove', ariaLabel: `Remove ${p.title} from cart`,
      onclick: () => { setCart(lines.filter(l => l.id !== p.id || l.kind !== kind)); $('cart-title').focus(); },
    }))));
  const total = items.reduce((sum, i) => sum + (i.price ?? 0), 0);
  $('order').hidden = !items.length;
  $('total-row').hidden = !total;
  $('total').textContent = formatPrice(total) + (items.some(i => !i.price) ? ' + on request' : '');
  $('cart-note').textContent = items.length ? '' : 'Your cart is empty. Open a painting to add it.';
}

function add(id, kind) {
  if (has(id, kind)) { renderCart(); cart.showModal(); return; }
  setCart([...lines, { id, kind }]);
}

$('open-cart').onclick = () => { renderCart(); cart.showModal(); };
$('close-cart').onclick = () => cart.close();
cart.addEventListener('click', e => { if (e.target === cart) cart.close(); });

// Без сервера заказ не сохраняется: открываем готовое письмо и даём скопировать текст, если почта не открылась.
function writeEmail(note, subject, fields, rows = []) {
  const body = [...rows, ...rows.length ? [''] : [], ...fields.filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`)].join('\n');
  const copy = el('button', { type: 'button', className: 'link', textContent: 'Copy the text', onclick: async () => {
    try { await navigator.clipboard.writeText(body); copy.textContent = 'Copied'; } catch { copy.replaceWith(el('span', { className: 'letter', textContent: body })); }
  } });
  note.replaceChildren(`Not sent yet. Press Send in the email that opens. If no email opened, write to ${ORDERS_EMAIL}. `, copy);
  location.href = `mailto:${ORDERS_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replaceAll('\n', '\r\n'))}`;
}

onSubmit($('order'), async form => {
  const items = inCart();
  if (ORDERS_EMAIL) {
    writeEmail($('cart-note'), 'Order from the website',
      [['Name', form.name.value], ['Contact', form.contact.value], ['Delivery country', form.country.value], ['Comment', form.comment.value]],
      items.map(({ painting: p, kind, price }) => `${p.title}, ${kind}, ${price ? formatPrice(price) : 'price on request'}\n${location.origin}${BASE}/work/${p.id}`));
    $('cart-title').focus();
    return;
  }
  try {
    const { number } = await request('POST', '/orders', {
      ...Object.fromEntries(new FormData(form)),
      items: items.map(({ id, kind }) => ({ id, kind })),
      total: items.reduce((sum, i) => sum + (i.price ?? 0), 0),
    });
    form.reset();
    setCart([]);
    $('cart-note').textContent = `Thank you. Order ${number} is with Olesya, and she will write to you soon.`;
    $('cart-title').focus();
  } catch (err) {
    if (err.status !== 409) throw err;
    paintings = await request('GET', '/paintings');
    renderWalls();
    if (shown) renderWork();
    setCart(lines);
    const message = err.code === 'gone' ? 'One of these works has just been sold. We have updated your cart.' : 'A price has changed. Check the new total and send the order again.';
    if (!lines.length) $('cart-note').textContent = message;
    throw new Error(message);
  }
});

onSubmit($('commission-form'), async form => {
  $('commission-note').textContent = '';
  if (ORDERS_EMAIL) return writeEmail($('commission-note'), 'A painting to order', [['Name', form.name.value], ['Contact', form.contact.value], ['Request', form.comment.value]]);
  await request('POST', '/orders', { ...Object.fromEntries(new FormData(form)), commission: true });
  form.reset();
  $('commission-note').textContent = 'Thank you. Your request is with Olesya, and she will reply to you soon.';
});

/* ---------- Страница картины ---------- */

function refreshButtons() {
  for (const button of work.querySelectorAll('[data-kind]')) {
    button.textContent = has(shown.id, button.dataset.kind) ? 'In your cart, open it' : button.dataset.label;
  }
}

function buyButton(p, kind, label, ghost) {
  const button = el('button', { className: ghost ? 'button ghost' : 'button', onclick: () => add(p.id, kind) });
  Object.assign(button.dataset, { kind, label });
  return button;
}

function renderWork() {
  const p = shown;
  const back = el('a', { className: 'back', href: BASE + (p ? '/#' + p.category : '/'), textContent: 'All paintings' });
  if (!p) return work.replaceChildren(back, el('p', { className: 'empty', textContent: 'This painting is no longer on the site.' }));
  const print = p.printPrice ? `Order a print, ${formatPrice(p.printPrice)}` : 'Order a print';
  const lamp = p.uv && document.querySelector('#neon .switch').cloneNode(true);
  work.replaceChildren(back, el('article', { className: 'detail' },
    frame(p, true),
    el('div', { className: 'detail-text' },
      el('h1', { textContent: p.title, tabIndex: -1 }),
      (p.medium || p.size) && el('p', { textContent: [p.medium, p.size].filter(Boolean).join(', ') }),
      p.description && el('p', { className: 'description', textContent: p.description }),
      lamp,
      el('p', { className: 'price', textContent: status(p) }),
      el('div', { className: 'actions' },
        !p.sold && buyButton(p, 'original', p.price ? 'Add to cart' : 'Request this painting'),
        p.prints && buyButton(p, 'print', print, !p.sold)),
      el('p', { className: 'hint' }, p.sold ? 'The original has found a home. ' : 'Want another size? ', el('a', { href: BASE + '/#commission', textContent: 'Commission a similar painting' })))));
  refreshButtons();
}

/* ---------- Переходы ---------- */

const WORK = BASE + '/work/';
const openId = () => location.pathname.startsWith(WORK) ? location.pathname.slice(WORK.length).replace(/(\.html|\/)$/, '') : null;

function show() {
  const id = openId();
  shown = paintings.find(p => p.id === id) ?? null;
  home.hidden = id !== null;
  work.hidden = id === null;
  if (id !== null) renderWork(); else work.replaceChildren();
  document.title = shown ? `${shown.title} by Olesya Orlova` : 'Olesya Orlova, ocean paintings';
}

const frameOf = id => home.hidden ? work.querySelector('.frame') : home.querySelector(`[data-id="${CSS.escape(id)}"] .frame`);

// Картина «перелетает» со стены на свою страницу и обратно.
async function go(restore) {
  const moving = openId() ?? shown?.id;
  if (!home.hidden) homeScroll = scrollY;
  const swap = async () => {
    show();
    const target = home.hidden ? null : location.hash && document.getElementById(location.hash.slice(1));
    if (target && !restore) target.scrollIntoView({ behavior: 'instant' });
    else scrollTo({ top: home.hidden ? 0 : homeScroll, behavior: 'instant' });
    paintPage();
    const next = moving && frameOf(moving);
    if (next && before) {
      next.style.viewTransitionName = 'painting';
      await Promise.race([next.querySelector('img').decode().catch(() => {}), new Promise(done => setTimeout(done, 500))]);
    }
  };
  const before = moving && frameOf(moving);
  if (!document.startViewTransition || calm.matches) return swap();
  if (before) before.style.viewTransitionName = 'painting';
  const transition = document.startViewTransition(swap);
  transition.ready.catch(() => {});
  await transition.finished.catch(() => {});
  for (const node of document.querySelectorAll('.frame')) node.style.viewTransitionName = '';
}

let path = location.pathname;
document.addEventListener('click', e => {
  const link = e.target.closest('a');
  if (!link || link.origin !== location.origin || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  if (link.pathname !== BASE + '/' && !link.pathname.startsWith(WORK)) return;
  // Внутри главной ссылки на разделы обрабатывает сам браузер.
  if (link.pathname === location.pathname && link.hash) return;
  e.preventDefault();
  if (link.pathname === location.pathname) { history.replaceState(null, '', link.pathname); return scrollTo({ top: 0 }); }
  // «All paintings» возвращает на то же место стены, откуда открыли картину.
  const restore = link.classList.contains('back') && homeScroll > 0;
  history.pushState(null, '', link.href);
  path = location.pathname;
  go(restore).then(() => { if (shown) work.querySelector('h1').focus({ preventScroll: true }); });
});
addEventListener('popstate', () => {
  if (cart.open) cart.close();
  if (location.pathname === path) return;
  path = location.pathname;
  go(true);
});

try {
  paintings = await request('GET', '/paintings');
  renderWalls();
  setCart(lines);
  show();
  if (!home.hidden && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
  paintPage();
} catch (err) {
  document.querySelector('.wall').replaceChildren(el('p', { textContent: err.message }));
}
