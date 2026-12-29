import { $, el, formatPrice, imageUrl, meta, onSubmit, request } from './common.js?v=7805cb43';

const SECTIONS = { day: 'День', sunset: 'Закат', deep: 'Глубина', neon: 'Неон' };
let paintings = [], orders = [];
let editing = null;   // картина в окне правки, null — новая
let confirmed = null; // что сделать после подтверждения

const parsePrice = value => value.replace(/[\s\u00a0,$]/g, '');
const groupDigits = value => value === null ? '' : Number(value).toLocaleString('en-US');

/* ---------- Сообщения ---------- */

let statusTimer;
function say(message, bad = false) {
  clearTimeout(statusTimer);
  $('status').textContent = message;
  $('status').classList.toggle('bad', bad);
  statusTimer = setTimeout(() => { $('status').textContent = ''; }, bad ? 7000 : 2500);
}

async function attempt(action) {
  try {
    await action();
    return true;
  } catch (err) {
    if (err.status === 401) start();
    say(err.message, true);
    return false;
  }
}

for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();

function askDelete(title, details, action) {
  confirmed = action;
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = details;
  $('confirm-form').querySelector('.error').textContent = '';
  $('confirm').showModal();
}
onSubmit($('confirm-form'), async () => {
  await confirmed();
  $('confirm').close();
});

async function leave(row) {
  row.classList.add('leaving');
  await new Promise(done => setTimeout(done, 250));
}

/* ---------- Картины ---------- */

function paintingRow(p) {
  const input = el('input', { value: groupDigits(p.price), inputMode: 'numeric', autocomplete: 'off', placeholder: 'По запросу', ariaLabel: `Цена картины «${p.title}» в долларах` });
  const field = el('div', { className: 'price-field' }, input);
  input.onkeydown = e => {
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') { input.value = groupDigits(p.price); input.blur(); }
  };
  input.onblur = async () => {
    const next = parsePrice(input.value);
    if (next === String(p.price ?? '')) { input.value = groupDigits(p.price); return; }
    const ok = await attempt(async () => {
      Object.assign(p, await request('PATCH', '/admin/paintings/' + p.id, { price: next }));
      field.classList.add('saved');
      setTimeout(() => field.classList.remove('saved'), 1200);
      say(p.price === null ? 'Теперь цена по запросу' : 'Цена изменена');
    });
    input.value = groupDigits(p.price);
    if (!ok) input.focus();
  };

  const sold = el('input', { type: 'checkbox', checked: p.sold });
  sold.onchange = async () => {
    const ok = await attempt(async () => {
      Object.assign(p, await request('PATCH', '/admin/paintings/' + p.id, { sold: sold.checked }));
      say(p.sold ? 'Отмечена проданной' : 'Снова в продаже');
    });
    if (!ok) sold.checked = p.sold;
  };

  const row = el('li', {},
    el('img', { src: imageUrl(p.thumb ?? p.image), alt: '', loading: 'lazy' }),
    el('div', {}, el('p', { textContent: p.title }),
      el('p', { className: 'muted', textContent: [SECTIONS[p.category], p.size, p.prints && 'есть принты'].filter(Boolean).join(', ') }),
      p.draftTitle && el('p', { className: 'draft', textContent: 'Рабочее название, проверьте' })),
    field,
    el('label', { className: 'check' }, sold, 'Продано'),
    el('div', { className: 'actions' },
      el('button', { className: 'quiet', textContent: 'Изменить', ariaLabel: `Изменить «${p.title}»`, onclick: () => openEditor(p) }),
      el('button', {
        className: 'quiet', textContent: 'Удалить', ariaLabel: `Удалить «${p.title}»`,
        onclick: () => askDelete(`Удалить «${p.title}»?`, meta('github') ? 'Картина и её фото исчезнут с сайта после публикации.' : 'Картина и её изображение исчезнут с сайта. Вернуть их не получится.', async () => {
          await request('DELETE', '/admin/paintings/' + p.id);
          paintings = paintings.filter(x => x !== p);
          say('Картина удалена');
          leave(row).then(renderPaintings);
        }),
      })));
  return row;
}

function renderPaintings() {
  $('painting-list').replaceChildren(...paintings.map(paintingRow));
  if (!paintings.length) $('painting-list').append(el('li', { className: 'muted', textContent: 'Добавьте первую картину, и она появится на сайте.' }));
}

/* ---------- Окно картины ---------- */

// Два места для фото: обычный свет и ультрафиолет. chosen — подготовленные файлы, turn — номер последнего выбора.
const slots = {
  image: { empty: 'Фото картины', full: 'Заменить фото', chosen: null, turn: 0 },
  uv: { empty: 'Фото в ультрафиолете, если краски светятся', full: 'Заменить фото в ультрафиолете', chosen: null, turn: 0 },
};

function showPreview(name, src) {
  const drop = $('drop-' + name), img = drop.querySelector('img');
  img.hidden = !src;
  if (src) img.src = src;
  drop.querySelector('span').textContent = src ? slots[name].full : slots[name].empty;
}

function openEditor(p) {
  editing = p;
  const form = $('painting-form'), fields = form.elements;
  form.reset();
  form.querySelector('.error').textContent = '';
  $('editor-title').textContent = p ? 'Изменить картину' : 'Новая картина';
  if (p) {
    for (const name of ['title', 'size', 'medium', 'category', 'description']) fields[name].value = p[name];
    for (const name of ['price', 'printPrice']) fields[name].value = groupDigits(p[name]);
    fields.prints.checked = p.prints;
  }
  for (const name of ['image', 'uv']) {
    slots[name].chosen = null;
    slots[name].turn++;
    showPreview(name, p?.[name] && imageUrl(p[name]));
  }
  $('editor').showModal();
}
$('add').onclick = () => openEditor(null);

function shrink(bitmap, side, quality) {
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = el('canvas', { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((done, fail) => canvas.toBlob(blob => blob ? done({ blob, width: canvas.width, height: canvas.height }) : fail(new Error('Не удалось обработать изображение. Попробуйте другой файл.')), 'image/jpeg', quality));
}

// Уменьшаем фото в браузере: сайт грузится быстрее, а координаты съёмки из файла на него не попадают.
async function prepare(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Браузер не смог открыть этот файл. Сохраните фото как JPG или PNG.');
  }
  try {
    return { full: await shrink(bitmap, 1800, .88), thumb: await shrink(bitmap, 900, .82) };
  } finally {
    bitmap.close();
  }
}

async function choose(name, file) {
  if (!file) return;
  const slot = slots[name], turn = ++slot.turn;
  const error = $('painting-form').querySelector('.error');
  error.textContent = '';
  try {
    const ready = await prepare(file);
    if (turn !== slot.turn) return;
    slot.chosen = ready;
    const url = URL.createObjectURL(ready.thumb.blob);
    $('drop-' + name).querySelector('img').onload = () => URL.revokeObjectURL(url);
    showPreview(name, url);
  } catch (err) {
    if (turn === slot.turn) error.textContent = err.message;
  }
}
for (const name of Object.keys(slots)) {
  const drop = $('drop-' + name);
  $('file-' + name).onchange = e => choose(name, e.target.files[0]);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); choose(name, e.dataTransfer.files[0]); };
}

onSubmit($('painting-form'), async form => {
  const { image, uv } = slots;
  if (!editing && !image.chosen) throw new Error('Добавьте фото картины.');
  const data = new FormData(form);
  for (const name of ['price', 'printPrice']) data.set(name, parsePrice(data.get(name)));
  if (image.chosen) {
    data.set('image', image.chosen.full.blob, 'painting.jpg');
    data.set('thumb', image.chosen.thumb.blob, 'thumb.jpg');
    data.set('width', image.chosen.full.width);
    data.set('height', image.chosen.full.height);
  }
  if (uv.chosen) {
    data.set('uv', uv.chosen.full.blob, 'uv.jpg');
    data.set('uvThumb', uv.chosen.thumb.blob, 'uv-thumb.jpg');
  }
  if (editing) Object.assign(editing, await request('PUT', '/admin/paintings/' + editing.id, data));
  else paintings.unshift(await request('POST', '/admin/paintings', data));
  $('editor').close();
  renderPaintings();
  say(editing ? 'Картина изменена' : 'Картина добавлена');
});

/* ---------- Заказы ---------- */

function orderRow(o) {
  const done = el('input', { type: 'checkbox', checked: o.done });
  done.onchange = async () => {
    await attempt(async () => Object.assign(o, await request('PATCH', '/admin/orders/' + o.id, { done: done.checked })));
    renderOrders();
  };
  const date = new Date(o.created).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const row = el('li', { className: o.done ? 'done' : '' },
    el('div', {},
      el('p', { textContent: `№ ${o.number}, ${date}` }),
      el('p', { textContent: o.name + (o.country ? ', ' + o.country : '') }),
      el('p', { textContent: o.contact }),
      o.comment && el('p', { className: 'muted', textContent: o.comment })),
    el('div', {},
      (o.commission || o.question) && el('p', {}, el('strong', { textContent: o.question ? 'Вопрос о цене' : 'Картина на заказ' })),
      ...o.items.map(i => el('p', { textContent: `${i.title}, ${i.kind === 'print' ? 'принт' : 'оригинал'}, ${i.price ? formatPrice(i.price) : 'цена по запросу'}` })),
      o.total > 0 && el('p', {}, el('strong', { textContent: 'Итого ' + formatPrice(o.total) }))),
    el('div', { className: 'actions' },
      el('label', { className: 'check' }, done, 'Выполнен'),
      el('button', {
        className: 'quiet', textContent: 'Удалить', ariaLabel: `Удалить заказ № ${o.number}`,
        onclick: () => askDelete(`Удалить заказ № ${o.number}?`, 'Контакты покупателя тоже удалятся. Вернуть заказ не получится.', async () => {
          await request('DELETE', '/admin/orders/' + o.id);
          orders = orders.filter(x => x !== o);
          leave(row).then(renderOrders);
        }),
      })));
  return row;
}

function renderOrders() {
  $('order-list').replaceChildren(...orders.map(orderRow));
  if (!orders.length) $('order-list').append(el('li', { className: 'muted', textContent: 'Заказов пока нет.' }));
  $('new-orders').textContent = orders.filter(o => !o.done).length || '';
}

/* ---------- Вход и разделы ---------- */

function openTab(name) {
  for (const button of document.querySelectorAll('[data-tab]')) button.ariaPressed = String(button.dataset.tab === name);
  $('paintings').hidden = name !== 'paintings';
  $('orders').hidden = name !== 'orders';
}
for (const button of document.querySelectorAll('[data-tab]')) button.onclick = () => attempt(async () => {
  if (button.dataset.tab === 'orders') { orders = await request('GET', '/admin/orders'); renderOrders(); }
  openTab(button.dataset.tab);
});
$('logout').onclick = () => attempt(async () => { await request('POST', '/admin/logout'); await start(); });

let setup = false;
onSubmit($('login'), async form => {
  await request('POST', setup ? '/admin/setup' : '/admin/login', { password: form.elements.password.value });
  form.reset();
  await start();
});

async function start() {
  const session = await request('GET', '/admin/session');
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  $('tabs').hidden = !session.admin;
  $('login').hidden = session.admin;
  $('logout').hidden = session.open;
  if (!session.admin) {
    $('paintings').hidden = $('orders').hidden = true;
    paintings = orders = [];
    $('painting-list').replaceChildren();
    $('order-list').replaceChildren();
    setup = session.needsSetup;
    const password = $('login').elements.password;
    password.autocomplete = setup ? 'new-password' : 'current-password';
    password.minLength = setup ? 10 : 0;
    $('login-title').textContent = setup ? 'Задайте пароль' : 'Вход';
    $('login-hint').textContent = !setup ? '' : session.canSetup
      ? 'Он понадобится, чтобы менять картины и смотреть заказы. Не короче 10 знаков.'
      : 'Первый пароль можно задать только на компьютере, где запущен магазин.';
    $('login').querySelector('[type=submit]').textContent = setup ? 'Сохранить пароль' : 'Войти';
    return;
  }
  [paintings, orders] = await Promise.all([request('GET', '/paintings'), request('GET', '/admin/orders')]);
  renderPaintings();
  renderOrders();
  openTab('paintings');
}
start().catch(err => say(err.message, true));
