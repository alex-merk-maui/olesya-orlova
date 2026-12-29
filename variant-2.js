import { $, el, request } from './common.js?v=6e1a0b15';
import { calm, dragScroll, image, status, work } from './variant.js?v=6e1a0b15';

const paintings = await request('GET', '/paintings');

/* ---------- Цвет от картины ---------- */

const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
pixel.canvas.width = pixel.canvas.height = 1;
const tones = new Map();

// Средний цвет картины: светлый оттенок для дневных работ, тёмный для глубины и неона.
function paint(img, dark) {
  if (!img?.naturalWidth) return;
  if (!tones.has(img.src)) {
    pixel.drawImage(img, 0, 0, 1, 1);
    tones.set(img.src, [...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3).join(' '));
  }
  document.body.classList.toggle('dark', dark);
  document.body.style.setProperty('--tone', `oklch(from rgb(${tones.get(img.src)}) ${dark ? .27 : .87} ${dark ? 'min(c, .1)' : 'min(c * 1.1, .075)'} h)`);
}
const isDark = p => p.category === 'deep' || p.category === 'neon';

/* ---------- Первый экран: картины сменяют друг друга ---------- */

const PICK = ['violet-bay', 'poppies-field', 'motherly-love', 'three-palms-above-the-bay', 'two-turtles', 'golden-tide'];
const picked = PICK.map(id => paintings.find(p => p.id === id)).filter(Boolean);
const show = picked.length ? picked : paintings.slice(0, 6);
const stage = $('stage');
let current = -1, timer = 0, paused = calm;

async function turn() {
  clearTimeout(timer);
  const index = current = (current + 1) % show.length, p = show[index];
  const img = el('img', { src: image(p.image), alt: p.title });
  await img.decode().catch(() => {});
  if (index !== current) return;
  for (const old of stage.children) {
    if (calm) { old.remove(); continue; }
    old.classList.add('leaving');
    old.alt = '';
    old.onanimationend = () => old.remove();
  }
  stage.append(img);
  $('now').href = work(p);
  $('now').textContent = `${p.title}, ${status(p)}`;
  look();
  plan();
}
function plan() {
  clearTimeout(timer);
  $('pause').textContent = paused ? 'Play' : 'Pause';
  if (!paused) timer = setTimeout(() => document.hidden || looking !== $('hero') ? plan() : turn(), 6000);
}
$('next').onclick = turn;
$('pause').onclick = () => { paused = !paused; plan(); };

/* ---------- Серии ---------- */

for (const rail of document.querySelectorAll('.rail')) {
  const list = paintings.filter(p => p.category === rail.dataset.category);
  rail.closest('section').hidden = !list.length;
  rail.append(...list.map(p => {
    const card = el('a', { className: 'card', href: work(p) },
      el('span', { className: 'art' },
        el('img', { src: image(p.thumb ?? p.image), alt: '', loading: 'lazy', draggable: false, onload: () => look() }),
        p.uv && el('img', { className: 'uv', src: image(p.uvThumb ?? p.uv), alt: '', loading: 'lazy', draggable: false, onload: () => look() })),
      el('strong', { textContent: p.title }), el('span', { textContent: [p.size, status(p)].filter(Boolean).join(', ') }));
    card.style.setProperty('--r', p.width / p.height);
    return card;
  }));
  rail.addEventListener('scroll', () => look(), { passive: true });
  dragScroll(rail);
}

const lamp = $('lamp');
lamp.onclick = () => {
  const off = $('neon').classList.toggle('off');
  lamp.ariaPressed = String(off);
  lamp.textContent = off ? 'Turn on the lights' : 'Turn off the lights';
  look();
};

/* ---------- На что сейчас смотрят ---------- */

const parts = [...document.querySelectorAll('main > section')];
let looking = $('hero'), waiting = false;
function look() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => {
    waiting = false;
    looking = parts.findLast(s => !s.hidden && s.getBoundingClientRect().top < innerHeight * .5) ?? parts[0];
    if (looking === $('hero')) return paint(stage.lastElementChild, false);
    const rail = looking.querySelector('.rail');
    if (!rail) return paint(looking.querySelector('img') ?? document.querySelector('.about img'), false);
    // Картина ближе всего к середине ленты; у начала ленты это первая.
    const seen = rail.scrollLeft / Math.max(1, rail.scrollWidth - rail.clientWidth) * rail.clientWidth;
    const left = rail.getBoundingClientRect().left + seen;
    const card = [...rail.children].find(c => c.getBoundingClientRect().right >= left) ?? rail.lastElementChild;
    const images = card.querySelectorAll('img');
    paint(looking.classList.contains('off') && images[1]?.naturalWidth ? images[1] : images[0], isDark({ category: rail.dataset.category }));
  });
}
addEventListener('scroll', look, { passive: true });
addEventListener('resize', look);
document.querySelector('.about img').onload = look;
turn();
