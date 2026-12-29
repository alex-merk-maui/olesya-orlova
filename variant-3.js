import { $, el, request } from './common.js?v=a0406cbf';
import { image, status, work } from './variant.js?v=a0406cbf';

const paintings = await request('GET', '/paintings');
const FIRST = 6; // столько картин раздела видно сразу, остальные открывает кнопка

const lead = paintings.find(p => p.id === 'only-forward') ?? paintings.find(p => p.category === 'deep') ?? paintings[0];
if (lead) $('lead').append(el('a', { href: work(lead) }, el('img', { src: image(lead.image), alt: `${lead.title}, a painting by Olesya Orlova`, width: lead.width, height: lead.height })));

function card(p) {
  const link = el('a', { className: 'card', href: work(p) },
    el('span', { className: 'art' }, el('span', { className: 'picture' },
      el('img', { src: image(p.image), alt: '', loading: 'lazy' }),
      p.uv && el('img', { className: 'uv', src: image(p.uv), alt: '', loading: 'lazy' }))),
    el('span', { className: 'label' }, el('span', { textContent: p.title }), el('span', { textContent: [p.size, status(p)].filter(Boolean).join(', ') })));
  link.style.setProperty('--r', p.width / p.height);
  return link;
}

for (const wall of document.querySelectorAll('.wall')) {
  const list = paintings.filter(p => p.category === wall.dataset.category);
  wall.closest('section').hidden = !list.length;
  // Одну-две последние картины за кнопку не прячем.
  const shown = list.length > FIRST + 2 ? FIRST : list.length;
  wall.append(...list.slice(0, shown).map(card));
  if (shown === list.length) continue;
  const all = el('button', { className: 'all', textContent: `Show all ${list.length} paintings` });
  all.onclick = () => {
    const rest = list.slice(shown).map(card);
    for (const node of rest) node.classList.add('new');
    wall.append(...rest);
    all.remove();
    rest[0].focus({ preventScroll: true });
  };
  wall.after(all);
}

const lamp = $('lamp');
lamp.onclick = () => {
  const off = document.body.classList.toggle('night');
  lamp.ariaPressed = String(off);
  lamp.textContent = off ? 'Turn on the lights' : 'Turn off the lights';
};
