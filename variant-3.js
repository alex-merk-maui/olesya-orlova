import { $, el, request } from './common.js?v=6e1a0b15';
import { animate, calm, image, status, work } from './variant.js?v=6e1a0b15';

const paintings = await request('GET', '/paintings');
const film = $('film'), canvas = $('water');

/* ---------- Сцены ---------- */

// На вертикальном экране берём вертикальные работы, чтобы картины меньше обрезались.
const tall = innerHeight > innerWidth;
const PICK = tall
  ? ['palms-above-the-cove', 'poppies-field', 'walk-under-the-palms', 'depth', 'two-jellyfish', 'rising-whale']
  : ['sun-on-the-reef', 'poppies-field', 'violet-bay', 'motherly-love', 'two-turtles', 'nothing-is-impossible'];
const picked = PICK.map(id => paintings.find(p => p.id === id)).filter(Boolean);
const scenes = [];
for (const p of picked.length >= 3 ? picked : paintings.slice(0, 6)) {
  scenes.push({ p, src: image(p.image) });
  if (p === picked.at(-1) && p.uv) scenes.push({ p, src: image(p.uv), glow: true });
}
for (const [i, { p, glow }] of scenes.entries()) {
  if (!i) continue;
  film.append(el('section', { className: 'scene' },
    el('h2', { textContent: glow ? 'Lights off' : p.title }),
    el('p', { textContent: glow ? 'The same painting under ultraviolet light.' : [p.size, status(p)].filter(Boolean).join(', ') }),
    el('a', { className: 'button', href: work(p), textContent: 'View this painting' })));
}
const sections = [...film.querySelectorAll('.scene')];

/* ---------- Вода: рябь и смена картин ---------- */

const VERTEX = 'attribute vec2 a; varying vec2 v; void main() { v = a * .5 + .5; gl_Position = vec4(a, 0., 1.); }';
const FRAGMENT = `precision highp float;
varying vec2 v;
uniform sampler2D from, to;
uniform float fromRatio, toRatio, ratio, progress, time;
uniform vec4 drops[12]; // x, y, время, сила
uniform vec2 center;

vec2 cover(vec2 uv, float image) {
  uv -= .5;
  if (ratio > image) uv.y *= image / ratio; else uv.x *= ratio / image;
  return uv * .97 + .5;
}
void main() {
  vec2 q = vec2(v.x * ratio, v.y), shift = vec2(0.);
  float light = 0.;
  for (int i = 0; i < 12; i++) {
    float age = time - drops[i].z;
    if (age < 0. || age > 4.) continue;
    vec2 d = q - drops[i].xy;
    float r = length(d), x = r - age * .32;
    float w = drops[i].w * exp(-x * x * 160.) * exp(-age * 1.3) * min(1., age * 8.);
    float wave = sin(x * 75.) * w;
    shift += d / (r + .0001) * wave * .011;
    light += wave * .5;
  }
  shift += vec2(sin(q.y * 9. + time * .7), sin(q.x * 7. - time * .6)) * .0014;

  // Новая картина расходится кругом, как от упавшей капли.
  vec2 d = q - center;
  float r = length(d), reach = length(vec2(max(center.x, ratio - center.x), max(center.y, 1. - center.y))) + .16;
  float edge = r - (progress * reach - .08) + sin(atan(d.y, d.x) * 5. + time) * .012;
  float ring = exp(-edge * edge * 130.) * smoothstep(0., .08, progress) * smoothstep(1., .92, progress);
  shift += d / (r + .0001) * ring * sin(edge * 34.) * .018;
  light += ring * .25;

  vec2 uv = v + vec2(shift.x / ratio, shift.y);
  vec3 color = mix(texture2D(from, cover(uv, fromRatio)).rgb, texture2D(to, cover(uv, toRatio)).rgb, smoothstep(.02, -.02, edge) * step(.0001, progress));
  color += light * .16;
  color *= mix(.3, 1., smoothstep(0., .55, v.y)) * mix(1., .55, smoothstep(.84, 1., v.y));
  gl_FragColor = vec4(color, 1.);
}`;

function startWater() {
  const gl = !calm && canvas.getContext('webgl', { antialias: false, alpha: false });
  if (!gl) return false;
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(shader)); return false; }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const at = Object.fromEntries(['from', 'to', 'fromRatio', 'toRatio', 'ratio', 'progress', 'time', 'drops', 'center'].map(name => [name, gl.getUniformLocation(program, name)]));
  gl.uniform1i(at.from, 0);
  gl.uniform1i(at.to, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

  // Фото загружаются по мере прокрутки: текущее и следующее.
  function loadScene(scene) {
    if (!scene || scene.asked) return;
    scene.asked = true;
    const img = new Image();
    img.onload = () => {
      scene.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, scene.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
      scene.ratio = img.naturalWidth / img.naturalHeight;
    };
    img.src = scene.src;
  }

  const origin = performance.now() / 1000, drops = new Float32Array(48).fill(-100);
  let next = 0, ratio = 1, last = null, quiet = 0;
  const drop = (x, y, power) => { drops.set([x, y, performance.now() / 1000 - origin, power], next * 4); next = (next + 1) % 12; };
  const point = e => { const box = canvas.getBoundingClientRect(); return [(e.clientX - box.left) / box.width * ratio, 1 - (e.clientY - box.top) / box.height]; };
  film.addEventListener('pointermove', e => {
    const [x, y] = point(e);
    if (last && Math.hypot(x - last[0], y - last[1]) < .07) return;
    if (last) drop(x, y, .5);
    last = [x, y];
  }, { passive: true });
  film.addEventListener('pointerdown', e => drop(...point(e), 1.2), { passive: true });

  function resize() {
    const scale = Math.min(devicePixelRatio, 1.5);
    canvas.width = canvas.clientWidth * scale;
    canvas.height = canvas.clientHeight * scale;
    gl.viewport(0, 0, canvas.width, canvas.height);
    ratio = canvas.width / canvas.height;
  }
  addEventListener('resize', resize);
  resize();
  loadScene(scenes[0]);

  animate(film, now => {
    // Сцена сменяется, пока подпись следующей входит на экран снизу.
    let current = 0, progress = 0;
    for (let i = 1; i < sections.length; i++) {
      const shown = (innerHeight - sections[i].getBoundingClientRect().top) / innerHeight;
      if (shown <= 0) break;
      current = i - 1;
      progress = Math.min(1, shown / .9);
      if (progress === 1) { current = i; progress = 0; }
    }
    loadScene(scenes[current]);
    if (scenes[0].texture) loadScene(scenes[current + 1]);
    const from = scenes[current], to = scenes[current + 1];
    if (!from.texture) return;
    const time = now - origin;
    if (time - quiet > 4) { quiet = time; drop(Math.random() * ratio, .35 + Math.random() * .6, 1); }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from.texture);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, (to?.texture ? to : from).texture);
    gl.uniform1f(at.fromRatio, from.ratio);
    gl.uniform1f(at.toRatio, (to?.texture ? to : from).ratio);
    gl.uniform1f(at.ratio, ratio);
    gl.uniform1f(at.progress, to?.texture ? progress : 0);
    gl.uniform1f(at.time, time);
    gl.uniform4fv(at.drops, drops);
    gl.uniform2f(at.center, ratio * (current % 2 ? .68 : .32), .55);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  });
  return true;
}

// Без WebGL или при отключённых анимациях картины просто стоят фоном своих сцен.
if (!startWater()) {
  canvas.remove();
  sections.forEach((section, i) => { section.classList.add('plain'); section.style.setProperty('--picture', `url("${scenes[i].src}")`); });
}

/* ---------- Все картины ---------- */

const peek = $('peek'), all = $('all');
$('names').append(...paintings.flatMap(p => {
  // Миниатюра не отрывается от первого слова названия.
  const [first, ...rest] = p.title.split(' ');
  const link = el('a', { href: work(p) }, el('span', {}, el('img', { src: image(p.thumb ?? p.image), alt: '', loading: 'lazy', width: p.width, height: p.height }), first), rest.length ? ' ' + rest.join(' ') : '', p.sold && el('small', { textContent: 'sold' }));
  link.onpointerenter = e => {
    if (e.pointerType !== 'mouse') return;
    peek.querySelector('img').src = image(p.thumb ?? p.image);
    peek.querySelector('p').textContent = [p.size, status(p)].filter(Boolean).join(', ');
    peek.classList.add('on');
    document.body.style.setProperty('--tone', tone(link.querySelector('img')));
  };
  return [link, ' '];
}));
$('names').onpointerleave = () => { peek.classList.remove('on'); document.body.style.removeProperty('--tone'); };

// Фон страницы берёт тёмный оттенок картины под курсором.
const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
pixel.canvas.width = pixel.canvas.height = 1;
function tone(img) {
  try {
    pixel.drawImage(img, 0, 0, 1, 1);
    const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data.map(c => c * .5);
    return `rgb(${r} ${g} ${b})`;
  } catch { return ''; }
}
all.addEventListener('pointermove', e => {
  const x = Math.max(16, Math.min(e.clientX + 28, innerWidth - peek.offsetWidth - 16));
  const y = Math.max(16, Math.min(e.clientY + 28, innerHeight - peek.offsetHeight - 16));
  peek.style.transform = `translate(${e.clientX > innerWidth / 2 ? Math.max(16, e.clientX - peek.offsetWidth - 28) : x}px, ${y}px)`;
});
