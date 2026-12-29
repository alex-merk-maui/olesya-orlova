// Общее для вариантов главной: счётчик выбранных картин, подпись цены, перетаскивание ленты мышью.
import { $, BASE, formatPrice } from './common.js?v=6e1a0b15';

export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const image = name => BASE + '/images/' + name;
export const work = p => BASE + '/work/' + p.id;
export const status = p => p.sold ? (p.prints ? 'Sold, prints available' : 'Sold') : p.price ? formatPrice(p.price) : 'Price on request';

try { $('count').textContent = JSON.parse(localStorage.getItem('cart'))?.length || 0; } catch {}

// Вызывает frame(время, шаг) на каждом кадре, пока элемент на экране.
export function animate(element, frame) {
  let id = 0, last = 0;
  const tick = now => { frame(now / 1000, Math.min(.033, (now - last) / 1000)); last = now; id = requestAnimationFrame(tick); };
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(id);
    if (entry.isIntersecting) { last = performance.now(); id = requestAnimationFrame(tick); }
  }).observe(element);
}

export function dragScroll(rail) {
  let start = null, moved = false;
  rail.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && !e.button) { start = { x: e.clientX, left: rail.scrollLeft }; moved = false; } });
  addEventListener('pointermove', e => {
    if (!start) return;
    if (Math.abs(e.clientX - start.x) > 6) { moved = true; rail.classList.add('dragging'); }
    if (moved) rail.scrollLeft = start.left - (e.clientX - start.x);
  });
  addEventListener('pointerup', () => { start = null; rail.classList.remove('dragging'); });
  rail.addEventListener('dragstart', e => e.preventDefault());
  rail.addEventListener('click', e => { if (moved) { e.preventDefault(); moved = false; } }, true);
}
