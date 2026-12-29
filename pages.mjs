// Собирает версию сайта без сервера для GitHub Pages: node pages.mjs <папка> <адрес>
// Заказы и управление там не работают: форма открывает готовое письмо художнице.
import { spawn } from 'node:child_process';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = import.meta.dirname;
const [out, address] = process.argv.slice(2);
if (!out || !address) throw new Error('Нужны папка и адрес: node pages.mjs dist https://имя.github.io/olesya-orlova');
const OUT = path.resolve(out);
const SITE_URL = address.replace(/\/$/, '');
const BASE = new URL(SITE_URL).pathname.replace(/\/$/, '');
const EMAIL = 'o.orlova.art@gmail.com';
const PORT = '4189';

// Прошлую сборку убираем, служебную папку .git не трогаем.
await mkdir(OUT, { recursive: true });
const old = await readdir(OUT);
if (old.some(name => name !== '.git') && !old.includes('.nojekyll')) throw new Error(`В папке ${OUT} лежит не сборка сайта, она не тронута.`);
for (const name of old) if (name !== '.git') await rm(path.join(OUT, name), { recursive: true });

const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT, HOST: '127.0.0.1', SITE_URL }, stdio: ['ignore', 'pipe', 'inherit'] });
try {
  await new Promise((done, fail) => { server.stdout.once('data', done); server.once('exit', () => fail(new Error('Сервер не запустился.'))); });
  const get = async url => {
    const res = await fetch(`http://127.0.0.1:${PORT}${url}`);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res;
  };
  const page = async url => (await (await get(url)).text())
    .replace(/\s*<a class="to-admin".*?<\/a>/, '') // управления в этой версии нет
    .replace(/(href|src)="\/(?!\/)/g, `$1="${BASE}/`)
    .replace('</title>', `</title>\n<meta name="base" content="${BASE}">\n<meta name="orders-email" content="${EMAIL}">`)
    .replace('>Send order<', '>Write the order email<').replace('>Send to Olesya<', '>Write the email<');
  const paintings = await (await get('/api/paintings')).json();

  await mkdir(path.join(OUT, 'work'));
  await mkdir(path.join(OUT, 'images'));
  const home = await page('/');
  await writeFile(path.join(OUT, 'index.html'), home);
  await writeFile(path.join(OUT, '404.html'), home);
  await writeFile(path.join(OUT, '.nojekyll'), '');
  await writeFile(path.join(OUT, 'paintings.json'), JSON.stringify(paintings));
  for (const name of ['site.css', 'site.js', 'common.js', 'fonts', 'img']) await cp(path.join(ROOT, 'public', name), path.join(OUT, name), { recursive: true });
  for (const p of paintings) {
    await writeFile(path.join(OUT, 'work', p.id + '.html'), await page('/work/' + p.id));
    for (const name of new Set([p.image, p.thumb, p.uv, p.uvThumb].filter(Boolean))) {
      await writeFile(path.join(OUT, 'images', name), Buffer.from(await (await get('/images/' + name)).arrayBuffer()));
    }
  }
  console.log(`Готово: ${paintings.length} картин, ${OUT}`);
} finally {
  server.kill();
}
