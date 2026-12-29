import http from 'node:http';
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { db, IMAGES, update } from './store.js';

const PUBLIC = path.join(import.meta.dirname, 'public');
const PORT = Number(process.env.PORT) || 4180;
const HOST = process.env.HOST || '127.0.0.1';
const MAX_IMAGE = 25 * 1024 * 1024;
const SITE_URL = (process.env.SITE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const CATEGORIES = ['day', 'sunset', 'deep', 'neon'];
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2',
};

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

/* ---------- Запрос и ответ ---------- */

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Слишком большой файл или запрос.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const body = await readBody(req, 64 * 1024);
  try {
    const data = JSON.parse(body);
    if (data && typeof data === 'object') return data;
  } catch {}
  throw new HttpError(400, 'Неверный запрос.');
}

async function readForm(req) {
  const body = await readBody(req, MAX_IMAGE + 64 * 1024);
  try {
    return await new Response(body, { headers: { 'Content-Type': req.headers['content-type'] ?? '' } }).formData();
  } catch {
    throw new HttpError(400, 'Неверный запрос.');
  }
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function sendFile(res, base, rel, cache) {
  const full = path.resolve(base, '.' + path.sep + rel);
  const type = TYPES[path.extname(full).toLowerCase()];
  const info = full.startsWith(base + path.sep) && type && await stat(full).catch(() => null);
  if (!info || !info.isFile()) throw new HttpError(404, 'Не найдено.');
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': cache });
  createReadStream(full).on('error', () => res.destroy()).pipe(res);
}

/* ---------- Вход ---------- */

const hashPassword = (password, salt) => promisify(scrypt)(password, salt, 32);
const sessions = new Map();
const attempts = new Map();

// Не больше max действий с одного адреса за окно времени.
function limit(req, action, max, windowMs) {
  const now = Date.now();
  if (attempts.size > 5000) for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
  const key = action + ' ' + req.socket.remoteAddress;
  let entry = attempts.get(key);
  if (!entry || entry.until < now) attempts.set(key, entry = { count: 0, until: now + windowMs });
  if (++entry.count > max) throw new HttpError(429, 'Слишком много попыток. Попробуйте через несколько минут.');
  return () => attempts.delete(key);
}

const sessionToken = req => /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
// Временный режим без пароля: node server.js --open-admin. Действует только на самом компьютере с магазином.
// Не включать на сервере: за прокси все посетители могут выглядеть местными.
const OPEN_ADMIN = process.argv.includes('--open-admin');
const isOpen = req => OPEN_ADMIN && isLocal(req);
const isAdmin = req => isOpen(req) || (sessions.get(sessionToken(req)) ?? 0) > Date.now();

function requireAdmin(req) {
  if (!isAdmin(req)) throw new HttpError(401, 'Войдите ещё раз.');
}

function startSession(res) {
  const now = Date.now();
  for (const [token, until] of sessions) if (until < now) sessions.delete(token);
  const token = randomBytes(32).toString('base64url');
  sessions.set(token, now + SESSION_MS);
  res.setHeader('Set-Cookie', `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`);
}

// Первый пароль задаётся только на самом компьютере с магазином, чтобы его не занял посторонний.
function isLocal(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')
    && !req.headers['x-forwarded-for'] && !req.headers.forwarded;
}

/* ---------- Проверка данных ---------- */

function text(value, label, max, required = false) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (required && !clean) throw new HttpError(400, `Заполните поле «${label}».`);
  if (clean.length > max) throw new HttpError(400, `Поле «${label}» длиннее ${max} знаков.`);
  return clean;
}

// Пустая цена означает «по запросу».
function price(value) {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 1e8) throw new HttpError(400, 'Укажите цену целым числом больше нуля или оставьте поле пустым.');
  return number;
}

function imageType(bytes) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return '.jpg';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return '.png';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  throw new HttpError(400, 'Подойдёт изображение JPG, PNG или WebP.');
}

async function saveFile(file) {
  const bytes = Buffer.from(await file.arrayBuffer());
  const name = randomUUID() + imageType(bytes);
  await writeFile(path.join(IMAGES, name), bytes);
  return name;
}

// Поля формы: image + thumb (обычный свет) и uv + uvThumb (ультрафиолет).
async function saveImages(form) {
  const file = name => { const f = form.get(name); return f && typeof f !== 'string' && f.size ? f : null; };
  const result = {};
  if (file('image') && file('thumb')) {
    for (const side of ['width', 'height']) {
      const n = Number(form.get(side));
      if (!Number.isInteger(n) || n < 1 || n > 20000) throw new HttpError(400, 'Не удалось определить размер изображения.');
      result[side] = n;
    }
    result.image = await saveFile(file('image'));
    result.thumb = await saveFile(file('thumb'));
  }
  if (file('uv') && file('uvThumb')) {
    result.uv = await saveFile(file('uv'));
    result.uvThumb = await saveFile(file('uvThumb'));
  }
  return result;
}

const IMAGE_FIELDS = ['image', 'thumb', 'uv', 'uvThumb'];
const removeImages = (painting, fields = IMAGE_FIELDS) => Promise.all(fields.map(f => painting[f] && removeImage(painting[f])));
const removeImage = name => unlink(path.join(IMAGES, name)).catch(err => {
  if (err.code !== 'ENOENT') console.error(err);
});

function details(form) {
  const category = form.get('category');
  if (!CATEGORIES.includes(category)) throw new HttpError(400, 'Выберите раздел.');
  return {
    title: text(form.get('title'), 'Название', 120, true),
    draftTitle: false,
    category,
    price: price(form.get('price')),
    size: text(form.get('size'), 'Размер', 60),
    medium: text(form.get('medium'), 'Техника', 120),
    description: text(form.get('description'), 'Описание', 2000),
    prints: form.get('prints') === 'on',
    printPrice: price(form.get('printPrice')),
  };
}

function find(list, id) {
  const item = list.find(x => x.id === id);
  if (!item) throw new HttpError(404, 'Запись не найдена. Обновите страницу.');
  return item;
}

/* ---------- API ---------- */

const api = {
  'GET /paintings': () => db.paintings,

  // Вопрос о цене: question и текст в comment.
  // Покупка: items — [{ id, kind: 'original' | 'print' }]. Заявка на картину под заказ: commission и описание в comment.
  'POST /orders': async req => {
    const body = await readJson(req);
    const question = body.question === true;
    const commission = !question && body.commission === true;
    const letter = question || commission;
    const customer = {
      name: text(body.name, 'Имя', 100, true),
      contact: text(body.contact, 'Контакт', 150, true),
      country: text(body.country, 'Страна', 100),
      comment: text(body.comment, 'Комментарий', 2000, letter),
    };
    const lines = new Map();
    for (const line of !letter && Array.isArray(body.items) ? body.items.slice(0, 100) : []) {
      if (line && typeof line.id === 'string' && ['original', 'print'].includes(line.kind)) lines.set(line.id + ' ' + line.kind, line);
    }
    if (!letter && !lines.size) throw new HttpError(400, 'Корзина пуста.');
    limit(req, 'order', 10, 10 * 60 * 1000);
    return update(next => {
      const items = [...lines.values()].map(({ id, kind }) => {
        const p = next.paintings.find(x => x.id === id);
        if (!p || (kind === 'original' ? p.sold : !p.prints)) throw new HttpError(409, 'Работы уже нет в продаже.', 'gone');
        return { id, kind, title: p.title, price: kind === 'original' ? p.price : p.printPrice };
      });
      const total = items.reduce((sum, i) => sum + (i.price ?? 0), 0);
      // Покупатель видел другую сумму: цену успели поменять.
      if (!letter && total !== body.total) throw new HttpError(409, 'Цены изменились.', 'price');
      const number = (next.lastOrder ?? 0) + 1;
      next.lastOrder = number;
      next.orders.unshift({ id: randomUUID(), number, created: Date.now(), done: false, commission, question, ...customer, total, items });
      return { number };
    });
  },

  'GET /admin/session': req => ({ admin: isAdmin(req), open: isOpen(req), needsSetup: !db.admin, canSetup: isLocal(req) }),

  'POST /admin/setup': async (req, res) => {
    if (!isLocal(req)) throw new HttpError(403, 'Первый пароль можно задать только на компьютере, где запущен магазин.');
    const { password } = await readJson(req);
    if (typeof password !== 'string' || password.length < 10 || password.length > 200) throw new HttpError(400, 'Пароль должен быть не короче 10 знаков.');
    const salt = randomBytes(16).toString('hex');
    const hash = (await hashPassword(password, salt)).toString('hex');
    await update(next => {
      if (next.admin) throw new HttpError(409, 'Пароль уже задан. Обновите страницу и войдите.');
      next.admin = { salt, hash };
    });
    startSession(res);
    return {};
  },

  'POST /admin/login': async (req, res) => {
    const { password } = await readJson(req);
    const reset = limit(req, 'login', 10, 5 * 60 * 1000);
    if (typeof password !== 'string' || password.length > 200 || !db.admin) throw new HttpError(401, 'Неверный пароль.');
    const hash = await hashPassword(password, db.admin.salt);
    if (!timingSafeEqual(hash, Buffer.from(db.admin.hash, 'hex'))) throw new HttpError(401, 'Неверный пароль.');
    reset();
    startSession(res);
    return {};
  },

  'POST /admin/logout': (req, res) => {
    sessions.delete(sessionToken(req));
    res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    return {};
  },

  'POST /admin/paintings': async req => {
    const form = await readForm(req);
    const fields = details(form);
    const images = await saveImages(form);
    if (!images.image) { await removeImages(images); throw new HttpError(400, 'Добавьте изображение картины.'); }
    const painting = { id: randomUUID(), ...fields, sold: false, uv: null, uvThumb: null, ...images };
    await update(next => { next.paintings.unshift(painting); });
    return painting;
  },

  'PUT /admin/paintings/:id': async (req, res, id) => {
    const form = await readForm(req);
    const fields = details(form);
    const old = find(db.paintings, id);
    const images = await saveImages(form);
    const painting = await update(next => Object.assign(find(next.paintings, id), fields, images));
    await removeImages(old, IMAGE_FIELDS.filter(f => images[f]));
    return painting;
  },

  'PATCH /admin/paintings/:id': async (req, res, id) => {
    const body = await readJson(req);
    const change = {};
    if ('price' in body) change.price = price(body.price);
    if ('sold' in body) change.sold = body.sold === true;
    return update(next => Object.assign(find(next.paintings, id), change));
  },

  'DELETE /admin/paintings/:id': async (req, res, id) => {
    const painting = find(db.paintings, id);
    await update(next => { next.paintings = next.paintings.filter(p => p.id !== id); });
    await removeImages(painting);
    return {};
  },

  'GET /admin/orders': () => db.orders,

  'PATCH /admin/orders/:id': async (req, res, id) => {
    const { done } = await readJson(req);
    return update(next => Object.assign(find(next.orders, id), { done: done === true }));
  },

  'DELETE /admin/orders/:id': async (req, res, id) => {
    await update(next => {
      find(next.orders, id);
      next.orders = next.orders.filter(o => o.id !== id);
    });
    return {};
  },
};

/* ---------- Страницы ---------- */

const escapeHtml = value => value.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

// Название и картинка для поисковиков и для превью ссылки в мессенджерах.
async function sendPage(res, url) {
  const id = url.startsWith('/work/') ? url.slice(6) : null;
  const painting = db.paintings.find(p => p.id === id);
  const title = painting ? painting.title + ' by Olesya Orlova' : { '/account': 'Your account, Olesya Orlova', '/pay': 'Payment, Olesya Orlova' }[url] ?? 'Olesya Orlova, ocean paintings';
  const description = painting
    ? [painting.medium, painting.size, painting.sold ? 'Original sold' : 'Original painting'].filter(Boolean).join(', ')
    : 'Original ocean paintings, glow-in-UV canvases and prints by artist Olesya Orlova.';
  const image = SITE_URL + (painting ? '/images/' + painting.thumb : '/img/hero.jpg');
  const meta = `<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:image" content="${escapeHtml(image)}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">`;
  const html = await readFile(path.join(PUBLIC, 'index.html'), 'utf8');
  res.writeHead(id && !painting ? 404 : 200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache' });
  res.end(html.replace('<!--meta-->', () => meta));
}

const OPEN = new Set(['/admin/session', '/admin/setup', '/admin/login']);

async function handleApi(req, res, route) {
  const id = /^\/admin\/(?:paintings|orders)\/([\w-]+)$/.exec(route)?.[1];
  const handler = api[`${req.method} ${id ? route.slice(0, -id.length) + ':id' : route}`];
  if (!handler) throw new HttpError(404, 'Не найдено.');
  // Запросы на изменение принимаем только со страниц самого магазина.
  if (req.method !== 'GET' && req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) throw new HttpError(403, 'Запрос с чужого сайта отклонён.');
  if (route.startsWith('/admin/') && !OPEN.has(route)) requireAdmin(req);
  sendJson(res, await handler(req, res, id));
}

http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'");
  try {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url.startsWith('/api/')) return await handleApi(req, res, url.slice(4));
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Метод не поддерживается.');
    if (url.startsWith('/images/')) return await sendFile(res, IMAGES, url.slice(8), 'public, max-age=86400');
    if (/^\/variant-[23]$/.test(url)) return await sendFile(res, PUBLIC, url.slice(1) + '.html', 'no-cache');
    if (url === '/admin') return await sendFile(res, PUBLIC, 'admin.html', 'no-cache');
    if (['/', '/account', '/pay'].includes(url) || url.startsWith('/work/')) return await sendPage(res, url);
    return await sendFile(res, PUBLIC, url.slice(1), /^\/(fonts|img)\//.test(url) ? 'public, max-age=86400' : 'no-cache');
  } catch (err) {
    const status = err.status ?? (err instanceof URIError ? 400 : 500);
    if (status === 500) console.error(err);
    if (res.headersSent) return res.destroy();
    if (status === 413) res.setHeader('Connection', 'close');
    sendJson(res, { error: status === 500 ? 'Ошибка на сервере. Попробуйте ещё раз.' : err.message, code: status === 500 ? undefined : err.code }, status);
  }
}).listen(PORT, HOST, () => console.log(`Сайт: http://${HOST}:${PORT}  Управление: http://${HOST}:${PORT}/admin${OPEN_ADMIN ? ' (без пароля, только с этого компьютера)' : ''}`));
