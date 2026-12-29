// Собирает версию сайта без сервера для GitHub Pages: node pages.mjs <папка> <адрес>
// Форма заказа там открывает готовое письмо художнице, а управление (/admin) сохраняет правки прямо в ветку gh-pages.
// Каталог берётся из прошлой сборки в этой папке, чтобы не затереть правки с сайта. Взять его из магазина на компьютере: --shop
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const ROOT = import.meta.dirname;
const [out, address] = process.argv.slice(2).filter(a => a !== '--shop');
if (!out || !address) throw new Error('Нужны папка и адрес: node pages.mjs dist https://имя.github.io/olesya-orlova');
const OUT = path.resolve(out);
const SITE_URL = address.replace(/\/$/, '');
const BASE = new URL(SITE_URL).pathname.replace(/\/$/, '');
const EMAIL = 'o.orlova.art@gmail.com';
const REPO = process.env.GITHUB_REPO || new URL(SITE_URL).hostname.split('.')[0] + BASE;
const GITHUB_API = process.env.GITHUB_API || 'https://api.github.com';
const GITHUB_RAW = process.env.GITHUB_RAW || 'https://raw.githubusercontent.com';
const PORT = '4189';

// Версия в адресах скриптов и стилей: после обновления браузер не смешает старые файлы с новыми.
const assets = await Promise.all(['site.css', 'site.js', 'common.js', 'admin.css', 'admin.js', 'pages-admin.js', 'variant.js', 'variant-2.css', 'variant-2.js', 'variant-3.css', 'variant-3.js'].map(async name => [name, await readFile(path.join(ROOT, 'public', name), 'utf8')]));
const VERSION = createHash('sha256').update(JSON.stringify(assets)).digest('hex').slice(0, 8);

// Прошлую сборку убираем, служебную папку .git не трогаем.
await mkdir(OUT, { recursive: true });
if ((await readdir(OUT)).includes('.git')) execFileSync('git', ['-C', OUT, 'pull', '-q', '--ff-only'], { stdio: 'inherit' });
const old = await readdir(OUT);
if (old.some(name => name !== '.git') && !old.includes('.nojekyll')) throw new Error(`В папке ${OUT} лежит не сборка сайта, она не тронута.`);
let data = null;
if (old.includes('paintings.json') && !process.argv.includes('--shop')) {
  data = await mkdtemp(path.join(os.tmpdir(), 'olesya-'));
  await cp(path.join(OUT, 'images'), path.join(data, 'images'), { recursive: true });
  await writeFile(path.join(data, 'shop.json'), JSON.stringify({ admin: null, paintings: JSON.parse(await readFile(path.join(OUT, 'paintings.json'), 'utf8')), orders: [] }));
}
for (const name of old) if (name !== '.git') await rm(path.join(OUT, name), { recursive: true });

const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT, HOST: '127.0.0.1', SITE_URL, ...data && { DATA_DIR: data } }, stdio: ['ignore', 'pipe', 'inherit'] });
try {
  await new Promise((done, fail) => { server.stdout.once('data', done); server.once('exit', () => fail(new Error('Сервер не запустился.'))); });
  const get = async url => {
    const res = await fetch(`http://127.0.0.1:${PORT}${url}`);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res;
  };
  const page = async url => (await (await get(url)).text())
    .replace(/(href|src)="\/(?!\/)/g, `$1="${BASE}/`)
    .replace('</title>', `</title>\n<meta name="base" content="${BASE}">\n<meta name="orders-email" content="${EMAIL}">`)
    .replace('>Send the order to Olesya<', '>Write the order email<').replace('>Send the message<', '>Write the email<').replace('>Send to Olesya<', '>Write the email<')
    .replace(/(\/[\w-]+\.(?:js|css))"/g, `$1?v=${VERSION}"`);
  const paintings = await (await get('/api/paintings')).json();

  await mkdir(path.join(OUT, 'work'));
  await mkdir(path.join(OUT, 'images'));
  const home = await page('/');
  await writeFile(path.join(OUT, 'index.html'), home);
  await writeFile(path.join(OUT, '404.html'), home);
  for (const name of ['account', 'pay', 'variant-2', 'variant-3']) await writeFile(path.join(OUT, name + '.html'), await page('/' + name));
  // Ключ GitHub вводится на этой странице, поэтому чужие скрипты и адреса на ней запрещены.
  const csp = `default-src 'self'; connect-src 'self' ${GITHUB_API}; img-src 'self' blob: data: ${GITHUB_RAW}; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'`;
  await writeFile(path.join(OUT, 'admin.html'), (await page('/admin'))
    .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${csp}">\n<meta name="github" content="${REPO}">\n<meta name="github-api" content="${GITHUB_API}">\n<meta name="github-raw" content="${GITHUB_RAW}">`)
    .replace('<script type="module"', `<script type="module" src="${BASE}/pages-admin.js?v=${VERSION}"></script>\n<script type="module"`));
  await writeFile(path.join(OUT, '.nojekyll'), '');
  await writeFile(path.join(OUT, 'paintings.json'), JSON.stringify(paintings));
  for (const name of ['fonts', 'img']) await cp(path.join(ROOT, 'public', name), path.join(OUT, name), { recursive: true });
  for (const [name, code] of assets) await writeFile(path.join(OUT, name), code.replace(/'\.\/(common|variant)\.js'/g, `'./$1.js?v=${VERSION}'`));
  for (const p of paintings) {
    await writeFile(path.join(OUT, 'work', p.id + '.html'), await page('/work/' + p.id));
    for (const name of new Set([p.image, p.thumb, p.uv, p.uvThumb].filter(Boolean))) {
      await writeFile(path.join(OUT, 'images', name), Buffer.from(await (await get('/images/' + name)).arrayBuffer()));
    }
  }
  console.log(`Готово: ${paintings.length} картин, ${OUT}`);
} finally {
  server.kill();
  if (data) await rm(data, { recursive: true, force: true });
}
