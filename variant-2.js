import { $, el, request } from './common.js?v=a0406cbf';
import { calm, dragScroll, image, status, work } from './variant.js?v=a0406cbf';

const paintings = await request('GET', '/paintings');

/* ---------- Рама: белая у светлых картин, тёмная у тёмных ---------- */

const pixels = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
pixels.canvas.width = pixels.canvas.height = 16;

// Воспринимаемая яркость от 0 до 255, средняя по картине.
function brightness(img) {
  pixels.drawImage(img, 0, 0, 16, 16);
  const { data } = pixels.getImageData(0, 0, 16, 16);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += Math.sqrt(.299 * data[i] ** 2 + .587 * data[i + 1] ** 2 + .114 * data[i + 2] ** 2);
  return sum / 256;
}
const isDark = (p, img) => p.category === 'deep' || p.category === 'neon' || brightness(img) < 112;

/* ---------- Первый экран: картины сменяют друг друга ---------- */

const PICK = ['turquoise-evening', 'three-palms-above-the-bay', 'silver-noon', 'motherly-love', 'lava-rock-cove'];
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
  img.classList.toggle('dark', isDark(p, img));
  for (const old of stage.children) {
    if (calm) { old.remove(); continue; }
    old.classList.add('leaving');
    old.alt = '';
    old.onanimationend = () => old.remove();
  }
  stage.append(img);
  $('now').href = work(p);
  $('now').textContent = `${p.title}, ${status(p)}`;
  plan();
}
function plan() {
  clearTimeout(timer);
  $('pause').textContent = paused ? 'Play' : 'Pause';
  if (!paused) timer = setTimeout(() => document.hidden || looking !== $('hero') ? plan() : turn(), 9000);
}
$('next').onclick = turn;
$('pause').onclick = () => { paused = !paused; plan(); };

/* ---------- Серии ---------- */

for (const rail of document.querySelectorAll('.rail')) {
  const list = paintings.filter(p => p.category === rail.dataset.category);
  rail.closest('section').hidden = !list.length;
  rail.append(...list.map(p => {
    const art = el('span', { className: 'art' },
      el('img', { src: image(p.thumb ?? p.image), alt: '', loading: 'lazy', draggable: false, onload: e => art.classList.toggle('dark', isDark(p, e.target)) }),
      p.uv && el('img', { className: 'uv', src: image(p.uvThumb ?? p.uv), alt: '', loading: 'lazy', draggable: false }));
    const card = el('a', { className: 'card', href: work(p) }, art,
      el('strong', { textContent: p.title }), el('span', { textContent: [p.size, status(p)].filter(Boolean).join(', ') }));
    card.style.setProperty('--r', p.width / p.height);
    return card;
  }));
  dragScroll(rail);
}

const lamp = $('lamp');
lamp.onclick = () => {
  const off = $('neon').classList.toggle('off');
  lamp.ariaPressed = String(off);
  lamp.textContent = off ? 'Turn on the lights' : 'Turn off the lights';
  document.body.classList.toggle('night', off);
};

/* ---------- Цвет страницы меняется вместе с разделом ---------- */

const parts = [...document.querySelectorAll('main > section')];
let looking = $('hero');
function look() {
  looking = parts.findLast(s => !s.hidden && s.getBoundingClientRect().top < innerHeight * .5) ?? parts[0];
  document.body.dataset.tone = looking.id;
}
addEventListener('scroll', look, { passive: true });
addEventListener('resize', look);
look();
turn();
