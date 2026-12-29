import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const DATA = path.resolve(process.env.DATA_DIR || path.join(import.meta.dirname, 'data'));
export const IMAGES = path.join(DATA, 'images');
const FILE = path.join(DATA, 'shop.json');

// Первый запуск: магазина ещё нет, берём начальный каталог из репозитория.
// shop.json копируется последним: прерванное копирование повторится при следующем запуске.
const START = path.join(import.meta.dirname, 'catalog');
if (!existsSync(FILE) && existsSync(path.join(START, 'shop.json'))) {
  await cp(path.join(START, 'images'), IMAGES, { recursive: true });
  await cp(path.join(START, 'shop.json'), FILE);
}

await mkdir(IMAGES, { recursive: true });

async function load() {
  try {
    return JSON.parse(await readFile(FILE, 'utf8'));
  } catch (err) {
    // Повреждённый файл не затираем пустым: пусть запуск упадёт с ошибкой.
    if (err.code !== 'ENOENT') throw err;
    return { admin: null, paintings: [], orders: [] };
  }
}

export let db = await load();
let queue = Promise.resolve();

// Меняет копию и подменяет данные только после записи на диск; изменения идут по очереди.
export function update(change) {
  const run = queue.then(async () => {
    const next = structuredClone(db);
    const result = change(next);
    await writeFile(FILE + '.tmp', JSON.stringify(next, null, 2));
    await rename(FILE + '.tmp', FILE);
    db = next;
    return result;
  });
  queue = run.catch(() => {});
  return run;
}
