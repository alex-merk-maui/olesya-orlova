import { $, el, request } from './common.js?v=bb953979';
import { calm, image, status, work } from './variant.js?v=bb953979';

const paintings = await request('GET', '/paintings');
const SELECTED = ['turquoise-evening', 'silver-noon', 'wide-sky-quiet-water', 'mother-and-calf', 'mountains', 'soft-shore'];
const picked = SELECTED.map(id => paintings.find(p => p.id === id)).filter(Boolean);
const lists = { selected: picked.length ? picked : paintings.slice(0, 6) };
for (const p of paintings) (lists[p.category] ??= []).push(p);

const wall = $('paintings'), links = [...$('series').children];
for (const link of links) link.hidden = !lists[link.hash.slice(1)];

function show(name) {
  for (const link of links) link.hash === '#' + name ? link.setAttribute('aria-current', 'true') : link.removeAttribute('aria-current');
  wall.classList.toggle('many', name !== 'selected');
  wall.replaceChildren(...lists[name].map((p, i) => el('a', { href: work(p) },
    el('img', { alt: '', width: p.width, height: p.height, loading: i < 2 ? 'eager' : 'lazy', src: image(name === 'selected' ? p.image : p.thumb ?? p.image) }),
    el('p', { textContent: [p.title, p.size, status(p)].filter(Boolean).join(', ') }))));
}
const asked = () => location.hash.slice(1);
addEventListener('hashchange', () => {
  if (!Object.hasOwn(lists, asked())) return;
  show(asked());
  // На телефоне список начинается под меню, поэтому прокручиваем к началу страницы, а не к картинам.
  scrollTo({ top: 0, behavior: calm ? 'instant' : 'smooth' });
});
show(Object.hasOwn(lists, asked()) ? asked() : 'selected');
if (['about', 'order'].includes(asked())) $(asked()).scrollIntoView();
