import { $, BASE, ORDERS_EMAIL, el, formatPrice, onSubmit, request } from './common.js?v=a0406cbf';

const FIRST = matchMedia('(max-width: 600px)').matches ? 5 : 9; // сколько картин раздела видно до кнопки «Show all»
const NAMES = { day: 'daylight', sunset: 'sunset', deep: 'deep', neon: 'after dark' };
const home = $('home'), work = $('work'), account = $('account'), pay = $('pay');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const expanded = new Set();
let paintings = [];
let lines = readCart(); // [{ id, kind: 'original' | 'print' }]
let homeScroll = 0;
let shown = null;       // картина, открытая отдельной страницей
const WORK = BASE + '/work/', ACCOUNT = BASE + '/account', PAY = BASE + '/pay';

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
  document.querySelector('.to-account').ariaCurrent = account.hidden ? null : 'page';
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

const sumOf = items => items.reduce((sum, i) => sum + (i.price ?? 0), 0);
function sumText(items) {
  const total = sumOf(items), open = items.some(i => !i.price);
  return total ? formatPrice(total) + (open ? ' + on request' : '') : 'On request';
}
const lineText = ({ kind, price }) => (kind === 'print' ? 'Print, ' : 'Original, ') + (price ? formatPrice(price) : 'price on request');

function renderCart() {
  const items = inCart();
  for (const list of document.querySelectorAll('.chosen')) {
    list.replaceChildren(...items.map(({ painting: p, kind, price }) => el('li', {},
      el('img', { src: BASE + '/images/' + (p.thumb ?? p.image), alt: '' }),
      el('div', {}, el('a', { href: WORK + p.id, textContent: p.title }), el('p', { className: 'hint', textContent: lineText({ kind, price }) })),
      list.closest('#account') && el('div', { className: 'row-actions' },
        el('button', { className: 'link', textContent: 'Discuss price', ariaLabel: `Discuss the price of ${p.title}`, onclick: () => discuss(p.id) }),
        el('button', {
          className: 'link', textContent: 'Remove', ariaLabel: `Remove ${p.title}`,
          onclick: () => { setCart(lines.filter(l => l.id !== p.id || l.kind !== kind)); account.querySelector('h1').focus({ preventScroll: true }); },
        })))));
  }
  for (const sum of document.querySelectorAll('.sum')) sum.textContent = sumText(items);
  $('chosen-end').hidden = $('pay-body').hidden = !items.length;
  $('pay-empty').hidden = items.length > 0;
  $('chosen-note').textContent = items.length ? '' : 'Nothing here yet. Open a painting and choose it.';
  $('pay-now').textContent = items.length && items.every(i => i.price) ? 'Pay ' + formatPrice(sumOf(items)) : 'Pay';
  renderSubjects();
}

function add(id, kind) {
  if (has(id, kind)) return visit(BASE + '/account');
  setCart([...lines, { id, kind }]);
}

/* ---------- Личный кабинет ---------- */

// Входа нет: имя, заказы и сообщения лежат только в браузере покупателя.
const KEYS = { profile: 'olesya-profile', orders: 'olesya-orders', messages: 'olesya-messages' };
function load(key, empty) {
  try { return JSON.parse(localStorage.getItem(KEYS[key])) ?? empty; } catch { return empty; }
}
function save(key, value) {
  try { localStorage.setItem(KEYS[key], JSON.stringify(value)); } catch {}
}
let profile = load('profile', {}), orders = load('orders', []), messages = load('messages', []);
let subject = ''; // картина, о цене которой спрашивают

const when = time => new Date(time).toLocaleString('en-US', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
const forms = [$('order'), $('talk-form')];

// Имя и контакт вводят один раз: они общие для заказа и сообщений.
function fillProfile() {
  for (const form of forms) for (const name of ['name', 'contact', 'country']) if (form.elements[name]) form.elements[name].value = profile[name] ?? '';
}
for (const form of forms) form.addEventListener('input', e => {
  if (!['name', 'contact', 'country'].includes(e.target.name)) return;
  profile = { ...profile, [e.target.name]: e.target.value };
  save('profile', profile);
  for (const other of forms) if (other !== form && other.elements[e.target.name]) other.elements[e.target.name].value = e.target.value;
});

function renderSubjects() {
  const select = $('talk-form').elements.painting;
  const ids = new Set([subject, ...lines.map(l => l.id)]);
  select.replaceChildren(new Option('General question', ''), ...paintings.filter(p => ids.has(p.id)).map(p => new Option(p.title, p.id)));
  select.value = subject;
}
$('talk-form').elements.painting.onchange = e => { subject = e.target.value; };

function discuss(id) {
  subject = id;
  renderSubjects();
  visit(BASE + '/account#talk').then(() => $('talk-form').elements.offer.focus({ preventScroll: true }));
}

const againButtons = letter => ORDERS_EMAIL && letter && el('div', { className: 'row-actions' },
  el('button', { className: 'link', textContent: 'Open the email again', onclick: () => openEmail(letter) }), copyButton(letter.body));

function renderAccount() {
  $('messages').replaceChildren(...messages.map(m => el('li', {},
    el('p', { className: 'hint', textContent: [m.title || 'General question', when(m.created)].join(', ') }),
    m.offer && el('p', {}, el('strong', { textContent: 'My price: ' + formatPrice(m.offer) })),
    el('p', { className: 'message-text', textContent: m.text }),
    againButtons(m.letter))));
  $('order-list').replaceChildren(...orders.map(o => el('li', {},
    el('p', {}, el('strong', { textContent: 'Order ' + o.number })),
    el('p', { className: 'hint', textContent: when(o.created) }),
    ...o.items.map(i => el('p', { textContent: i.title + '. ' + lineText(i) })),
    el('p', { textContent: 'Total: ' + sumText(o.items) }),
    el('p', { className: 'hint', textContent: (ORDERS_EMAIL ? 'Olesya gets it once you press Send in the email.' : 'Sent to Olesya.') + ' Not paid.' }),
    againButtons(o.letter))));
  if (!orders.length) $('order-list').append(el('li', { textContent: 'You have no orders yet.' }));
}

$('forget').onclick = () => {
  if (!confirm('Clear your chosen paintings, details, messages and orders from this browser? Emails you have already sent stay with Olesya.')) return;
  profile = {}; orders = []; messages = []; subject = '';
  try { for (const key of Object.values(KEYS)) localStorage.removeItem(key); } catch {}
  for (const form of forms) form.reset();
  for (const id of ['orders-note', 'talk-note']) $(id).textContent = '';
  setCart([]);
  renderAccount();
  scrollTo({ top: 0 });
};

/* ---------- Заказ и сообщения ---------- */

// Без сервера ничего не отправляется само: открываем готовое письмо и даём скопировать текст, если почта не открылась.
const openEmail = ({ title, body }) => {
  location.href = `mailto:${ORDERS_EMAIL}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body.replaceAll('\n', '\r\n'))}`;
};
function copyButton(body) {
  const copy = el('button', { type: 'button', className: 'link', textContent: 'Copy the text', onclick: async () => {
    try { await navigator.clipboard.writeText(body); copy.textContent = 'Copied'; } catch { copy.replaceWith(el('span', { className: 'letter', textContent: body })); }
  } });
  return copy;
}
const fieldLines = fields => fields.filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`).join('\n');
function sendEmail(note, letter) {
  note.replaceChildren(`Not sent yet. Press Send in the email that opens. If no email opened, write to ${ORDERS_EMAIL}. `, copyButton(letter.body));
  openEmail(letter);
}

onSubmit($('order'), async form => {
  const items = inCart(), { name, contact, country, comment } = Object.fromEntries(new FormData(form));
  const order = { created: Date.now(), items: items.map(({ id, kind, price, painting }) => ({ id, kind, price, title: painting.title })) };
  if (ORDERS_EMAIL) {
    order.number = 'W' + order.created.toString(36).slice(-6).toUpperCase();
    order.letter = {
      title: `Order ${order.number} from the website`,
      body: items.map(i => `${i.painting.title}. ${lineText(i)}\n${location.origin}${WORK}${i.id}`).join('\n') + '\nTotal: ' + sumText(items) + '\n\n'
        + fieldLines([['Name', name], ['Contact', contact], ['Delivery country', country], ['Comment', comment]]),
    };
  } else {
    try {
      order.number = (await request('POST', '/orders', { name, contact, country, comment, items: items.map(({ id, kind }) => ({ id, kind })), total: sumOf(items) })).number;
    } catch (err) {
      if (err.status !== 409) throw err;
      paintings = await request('GET', '/paintings');
      renderWalls();
      setCart(lines);
      throw new Error(err.code === 'gone' ? 'One of these works has just been sold. We have updated your order.' : 'A price has changed. Check the new total and send the order again.');
    }
  }
  orders.unshift(order);
  save('orders', orders);
  form.elements.comment.value = '';
  setCart([]);
  renderAccount();
  await visit(BASE + '/account#orders');
  if (ORDERS_EMAIL) sendEmail($('orders-note'), order.letter);
  else $('orders-note').textContent = `Thank you. Order ${order.number} is with Olesya, and she will write to you soon.`;
});

onSubmit($('talk-form'), async form => {
  $('talk-note').textContent = '';
  const { offer, text, name, contact } = Object.fromEntries(new FormData(form));
  const price = Number(offer.replace(/[\s,$]/g, ''));
  if (offer.trim() && (!Number.isInteger(price) || price < 1)) throw new Error('Write your price as a whole number, for example 1500.');
  const p = paintings.find(x => x.id === subject);
  const message = { created: Date.now(), title: p?.title ?? '', offer: price || null, text: text.trim() };
  const about = [['Painting', p?.title], ['Price offered', price && formatPrice(price)], ['Message', message.text]];
  if (ORDERS_EMAIL) message.letter = {
    title: p ? `About "${p.title}"` : 'A question from the website',
    body: fieldLines([...about, ['Page', p && location.origin + WORK + p.id], ['Name', name], ['Contact', contact]]),
  };
  else await request('POST', '/orders', { question: true, name, contact, comment: fieldLines(about) });
  messages.push(message);
  save('messages', messages);
  form.elements.offer.value = form.elements.text.value = '';
  renderAccount();
  if (ORDERS_EMAIL) sendEmail($('talk-note'), message.letter);
  else $('talk-note').textContent = 'Thank you. Your message is with Olesya, and she will reply to you soon.';
});

onSubmit($('commission-form'), async form => {
  $('commission-note').textContent = '';
  if (ORDERS_EMAIL) return sendEmail($('commission-note'), { title: 'A painting to order', body: fieldLines([['Name', form.name.value], ['Contact', form.contact.value], ['Request', form.comment.value]]) });
  await request('POST', '/orders', { ...Object.fromEntries(new FormData(form)), commission: true });
  form.reset();
  $('commission-note').textContent = 'Thank you. Your request is with Olesya, and she will reply to you soon.';
});

/* ---------- Страница картины ---------- */

function refreshButtons() {
  for (const button of work.querySelectorAll('[data-kind]')) {
    button.textContent = has(shown.id, button.dataset.kind) ? 'Chosen, open your account' : button.dataset.label;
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
  const print = p.printPrice ? `Choose a print, ${formatPrice(p.printPrice)}` : 'Choose a print';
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
        !p.sold && buyButton(p, 'original', 'Choose this painting'),
        p.prints && buyButton(p, 'print', print, !p.sold)),
      (!p.sold || p.prints) && el('button', { className: 'link underlined', textContent: 'Discuss the price', onclick: () => discuss(p.id) }),
      el('p', { className: 'hint' }, p.sold ? 'The original has found a home. ' : 'Want another size? ', el('a', { href: BASE + '/#commission', textContent: 'Commission a similar painting' })))));
  refreshButtons();
}

/* ---------- Переходы ---------- */

const pathname = () => location.pathname.replace(/(\.html|\/)$/, '');
const openId = () => location.pathname.startsWith(WORK) ? location.pathname.slice(WORK.length).replace(/(\.html|\/)$/, '') : null;

function show() {
  const id = openId();
  shown = paintings.find(p => p.id === id) ?? null;
  account.hidden = pathname() !== ACCOUNT;
  pay.hidden = pathname() !== PAY;
  home.hidden = id !== null || !account.hidden || !pay.hidden;
  work.hidden = id === null;
  if (id !== null) renderWork(); else work.replaceChildren();
  document.title = shown ? `${shown.title} by Olesya Orlova` : !account.hidden ? 'Your account, Olesya Orlova' : !pay.hidden ? 'Payment, Olesya Orlova' : 'Olesya Orlova, ocean paintings';
}

const frameOf = id => home.hidden ? work.querySelector('.frame') : home.querySelector(`[data-id="${CSS.escape(id)}"] .frame`);

// Картина «перелетает» со стены на свою страницу и обратно.
async function go(restore) {
  const moving = openId() ?? shown?.id;
  if (!home.hidden) homeScroll = scrollY;
  const swap = async () => {
    show();
    const target = location.hash && document.getElementById(location.hash.slice(1));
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
  if (![BASE + '/', ACCOUNT, PAY].includes(link.pathname) && !link.pathname.startsWith(WORK)) return;
  // Внутри главной ссылки на разделы обрабатывает сам браузер.
  if (link.pathname === location.pathname && link.hash) return;
  e.preventDefault();
  if (link.pathname === location.pathname) { history.replaceState(null, '', link.pathname); return scrollTo({ top: 0 }); }
  // «All paintings» возвращает на то же место стены, откуда открыли картину.
  visit(link.href, link.classList.contains('back') && homeScroll > 0);
});
async function visit(href, restore = false) {
  history.pushState(null, '', href);
  path = location.pathname;
  await go(restore);
  if (home.hidden) document.querySelector('main:not([hidden]) h1')?.focus({ preventScroll: true });
}
addEventListener('popstate', () => {
  if (location.pathname === path) return;
  path = location.pathname;
  go(true);
});

try {
  paintings = await request('GET', '/paintings');
  renderWalls();
  setCart(lines);
  fillProfile();
  renderAccount();
  show();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
  paintPage();
} catch (err) {
  document.querySelector('.wall').replaceChildren(el('p', { textContent: err.message }));
}
