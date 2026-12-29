// Управление для GitHub Pages. Правки копятся в браузере, «Опубликовать» сохраняет их одним коммитом в ветку gh-pages.
// Открыть страницу может любой, а изменить сайт — только владелец ключа GitHub с правом записи.
import { $, BASE, el, imageUrls, meta, onSubmit, useBackend } from './common.js?v=7805cb43';

const REPO = meta('github'), API = meta('github-api') + '/repos/' + REPO, RAW = meta('github-raw') + '/' + REPO;
const BRANCH = 'gh-pages';
const IMAGE_FIELDS = ['image', 'thumb', 'uv', 'uvThumb'];

let published = [];                                              // каталог на сайте
let added = new Map(), changed = new Map(), deleted = new Set(); // ещё не опубликованные правки
const files = new Map();                                         // новые фото: имя → Blob

const fail = (message, status) => Object.assign(new Error(message), { status });

/* ---------- GitHub ---------- */

async function github(path, { key, method = 'GET', body, raw } = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      method, cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...key && { Authorization: 'Bearer ' + key } },
    });
  } catch {
    throw fail('Нет связи с GitHub. Проверьте подключение и попробуйте ещё раз.');
  }
  if (res.ok) return raw ? res.text() : res.json();
  if (res.status === 401) throw fail('GitHub не принял ключ. Проверьте, что он скопирован целиком и не истёк.', 401);
  if (res.headers.get('x-ratelimit-remaining') === '0' || res.status === 429) throw fail('GitHub просит подождать. Попробуйте через час.', 429);
  if (key && method !== 'GET' && [403, 404].includes(res.status)) throw fail('У ключа нет права менять этот репозиторий. Нужны доступ к нему и Contents: Read and write.', 403);
  throw fail(`GitHub ответил ошибкой ${res.status}. Попробуйте ещё раз.`, res.status);
}

const headCommit = async key => (await github('/git/ref/heads/' + BRANCH, { key })).object.sha;
const readFile = (name, commit, key) => github(`/contents/${name}?ref=${commit}`, { key, raw: true });

function showImagesFrom(commit) {
  for (const p of published) for (const f of IMAGE_FIELDS) if (p[f] && !files.has(p[f])) imageUrls.set(p[f], `${RAW}/${commit}/images/${p[f]}`);
}

// Сайт обновляется с задержкой, поэтому каталог берём прямо из репозитория, а если GitHub не ответил, то с сайта.
const loaded = (async () => {
  try {
    const commit = await headCommit();
    published = JSON.parse(await readFile('paintings.json', commit));
    showImagesFrom(commit);
  } catch {
    const res = await fetch(BASE + '/paintings.json', { cache: 'no-store' }).catch(() => null);
    if (!res?.ok) throw fail('Не удалось загрузить картины. Обновите страницу.');
    published = await res.json();
  }
})();
loaded.catch(() => {});

/* ---------- Правки ---------- */

// Накладывает правки на каталог, поэтому изменения, сделанные тем временем в другом месте, не теряются.
const merge = list => [
  ...[...added.values()].reverse(),
  ...list.filter(p => !deleted.has(p.id) && !added.has(p.id)).map(p => ({ ...p, ...changed.get(p.id) })),
];

const find = id => {
  const p = merge(published).find(x => x.id === id);
  if (!p) throw fail('Картина не найдена. Обновите страницу.');
  return p;
};

function change(id, fields) {
  find(id);
  if (added.has(id)) Object.assign(added.get(id), fields);
  else {
    // Значение вернули к опубликованному — это уже не правка.
    const original = published.find(p => p.id === id);
    const left = Object.entries({ ...changed.get(id), ...fields }).filter(([name, value]) => value !== original[name]);
    if (left.length) changed.set(id, Object.fromEntries(left));
    else changed.delete(id);
  }
  showCount();
  return find(id);
}

function price(value) {
  if (!value) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 1e8) throw fail('Укажите цену целым числом больше нуля или оставьте поле пустым.');
  return number;
}

function details(form) {
  const text = name => form.get(name).trim();
  if (!text('title')) throw fail('Заполните поле «Название».');
  const fields = {
    title: text('title'), draftTitle: false, category: form.get('category'), price: price(form.get('price')), size: text('size'), medium: text('medium'),
    description: text('description'), prints: form.get('prints') === 'on', printPrice: price(form.get('printPrice')),
  };
  if (form.has('image')) Object.assign(fields, { width: Number(form.get('width')), height: Number(form.get('height')) });
  for (const name of IMAGE_FIELDS) {
    if (!form.has(name)) continue;
    fields[name] = crypto.randomUUID() + '.jpg';
    files.set(fields[name], form.get(name));
    imageUrls.set(fields[name], URL.createObjectURL(form.get(name)));
  }
  return fields;
}

const actions = {
  'GET /admin/session': () => ({ admin: true, open: true }),
  'GET /admin/orders': () => [],
  'GET /paintings': () => merge(published),
  'POST /admin/paintings': (id, form) => {
    const painting = { id: crypto.randomUUID(), sold: false, uv: null, uvThumb: null, ...details(form) };
    added.set(painting.id, painting);
    showCount();
    return { ...painting };
  },
  'PUT /admin/paintings': (id, form) => change(id, details(form)),
  'PATCH /admin/paintings': (id, body) => change(id, 'price' in body ? { price: price(body.price) } : { sold: body.sold }),
  'DELETE /admin/paintings': id => {
    if (!added.delete(id)) { changed.delete(id); deleted.add(id); }
    showCount();
    return {};
  },
};

useBackend(async (method, path, body) => {
  await loaded;
  const [, route, id] = /^(\/paintings|\/admin\/\w+)(?:\/(.+))?$/.exec(path);
  return actions[`${method} ${route}`](id, body);
});

/* ---------- Публикация ---------- */

const escapeHtml = value => value.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

// Страница картины — это главная с другим названием и картинкой для превью ссылок.
function workPage(home, p) {
  const title = escapeHtml(p.title + ' by Olesya Orlova');
  const description = escapeHtml([p.medium, p.size, p.sold ? 'Original sold' : 'Original painting'].filter(Boolean).join(', '));
  const set = (html, name, value) => html.replace(new RegExp(`(<meta (?:name|property)="${name}" content=")[^"]*`), (_, start) => start + value);
  let html = home.replace(/<title>[^<]*/, () => '<title>' + title);
  html = set(html, 'description', description);
  html = set(html, 'og:title', title);
  html = set(html, 'og:description', description);
  return set(html, 'og:image', `${location.origin}${BASE}/images/${p.thumb}`);
}

const toBase64 = blob => new Promise((done, failed) => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => failed(fail('Не удалось прочитать фото. Добавьте его ещё раз.'));
  reader.readAsDataURL(blob);
});

const imagesOf = list => new Set(list.flatMap(p => IMAGE_FIELDS.map(f => p[f]).filter(Boolean)));

async function commitChanges(key, uploaded) {
  const parent = await headCommit(key);
  const { tree: { sha: base } } = await github('/git/commits/' + parent, { key });
  const [before, home, old] = await Promise.all([
    readFile('paintings.json', parent, key).then(JSON.parse), readFile('index.html', parent, key), github(`/git/trees/${base}?recursive=1`, { key }),
  ]);
  const next = merge(before);
  const exists = new Set(old.tree.map(file => file.path)), used = imagesOf(next);
  const put = (path, content) => ({ path, mode: '100644', type: 'blob', content });
  const tree = [put('paintings.json', JSON.stringify(next))];

  for (const p of next) if (added.has(p.id) || changed.has(p.id)) tree.push(put(`work/${p.id}.html`, workPage(home, p)));
  for (const [name, blob] of files) {
    if (!used.has(name) || exists.has('images/' + name)) continue;
    if (!uploaded.has(name)) uploaded.set(name, (await github('/git/blobs', { key, method: 'POST', body: { content: await toBase64(blob), encoding: 'base64' } })).sha);
    tree.push({ path: 'images/' + name, mode: '100644', type: 'blob', sha: uploaded.get(name) });
  }
  const gone = [...[...deleted].map(id => `work/${id}.html`), ...[...imagesOf(before)].filter(name => !used.has(name)).map(name => 'images/' + name)];
  for (const path of gone) if (exists.has(path)) tree.push({ path, mode: '100644', type: 'blob', sha: null });

  const { sha } = await github('/git/trees', { key, method: 'POST', body: { base_tree: base, tree } });
  const message = `Правки каталога: добавлено ${added.size}, изменено ${changed.size}, удалено ${deleted.size}`;
  const commit = await github('/git/commits', { key, method: 'POST', body: { message, tree: sha, parents: [parent] } });
  await github('/git/refs/heads/' + BRANCH, { key, method: 'PATCH', body: { sha: commit.sha } });
  published = next;
}

async function publish(key) {
  const uploaded = new Map();
  try {
    await commitChanges(key, uploaded);
  } catch (err) {
    if (![409, 422].includes(err.status)) throw err;
    await commitChanges(key, uploaded); // пока сохраняли, ветку изменили: собираем заново поверх неё
  }
  added = new Map(); changed = new Map(); deleted = new Set();
  showCount();
}

/* ---------- Кнопка и окно ключа ---------- */

const button = el('button', { className: 'primary', hidden: true });
const note = el('p', { className: 'muted', role: 'status' });
const link = (href, textContent) => el('a', { href, textContent, target: '_blank', rel: 'noreferrer' });
const form = el('form', {},
  el('h2', { id: 'key-title', textContent: 'Ключ GitHub' }),
  el('p', { className: 'muted', textContent: 'Без ключа изменить сайт нельзя. Он нужен один раз, пока открыта эта вкладка.' }),
  el('ol', {},
    el('li', {}, 'Откройте ', link('https://github.com/settings/personal-access-tokens/new', 'создание ключа на GitHub'), '.'),
    el('li', {}, `В Repository access выберите Only select repositories и ${REPO.split('/')[1]}.`),
    el('li', {}, 'В Permissions добавьте Contents и выберите Read and write.'),
    el('li', {}, 'Создайте ключ и вставьте его сюда.')),
  el('label', {}, 'Ключ', el('input', { type: 'password', name: 'key', autocomplete: 'off', spellcheck: false, required: true })),
  el('p', { className: 'error', role: 'alert' }),
  el('div', { className: 'actions' }, el('button', { className: 'primary', type: 'submit', textContent: 'Опубликовать' }), el('button', { className: 'quiet', type: 'button', textContent: 'Отмена', onclick: () => dialog.close() })));
const dialog = el('dialog', { id: 'key', ariaLabel: 'Ключ GitHub' }, form);
document.querySelector('.bar').append(button);
document.querySelector('main').prepend(note);
document.body.append(dialog);
document.querySelector('[data-tab="orders"]').hidden = true; // заказы приходят письмом

const count = () => added.size + changed.size + deleted.size;
const HINT = 'Правки появятся на сайте после кнопки «Опубликовать». Заказы приходят письмом.';
note.textContent = HINT;
function showCount() {
  button.hidden = !count();
  button.textContent = `Опубликовать (${count()})`;
  if (count()) note.textContent = HINT;
}
addEventListener('beforeunload', e => { if (count()) e.preventDefault(); });

const saved = {
  get: () => { try { return sessionStorage.getItem('github-key'); } catch { return null; } },
  set: key => { try { key ? sessionStorage.setItem('github-key', key) : sessionStorage.removeItem('github-key'); } catch {} },
};

// На время публикации страница не принимает правок: иначе они потерялись бы после неё.
async function run(key) {
  const parts = document.querySelectorAll('.bar, main');
  for (const part of parts) part.inert = true;
  button.textContent = 'Публикуем…';
  try {
    await publish(key);
    saved.set(key);
    note.textContent = 'Опубликовано. На сайте правки появятся через 1–2 минуты.';
  } catch (err) {
    if ([401, 403].includes(err.status)) saved.set(null);
    showCount();
    throw err;
  } finally {
    for (const part of parts) part.inert = false;
  }
}

function askKey(message = '') {
  form.querySelector('.error').textContent = message;
  if (!dialog.open) dialog.showModal();
}
button.onclick = () => {
  const key = saved.get();
  if (!key) return askKey();
  run(key).then(() => scrollTo({ top: 0 }), err => [401, 403].includes(err.status) ? askKey(err.message) : (note.textContent = err.message, scrollTo({ top: 0 })));
};
onSubmit(form, async () => {
  await run(form.elements.key.value.trim());
  form.reset();
  dialog.close();
  scrollTo({ top: 0 });
});
