export const $ = id => document.getElementById(id);

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const formatPrice = value => money.format(value);

// el('button', { className: 'x', onclick }, 'Текст') — всё вставляется как текст, не как HTML.
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(c => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}

// Версия без сервера (GitHub Pages, собирает pages.mjs): сайт лежит в подпапке, заказы уходят письмом.
export const meta = name => document.querySelector(`meta[name="${name}"]`)?.content ?? '';
export const BASE = meta('base');
export const ORDERS_EMAIL = meta('orders-email');

// Адреса фото, которых ещё нет на самом сайте (управление на GitHub Pages).
export const imageUrls = new Map();
export const imageUrl = name => imageUrls.get(name) ?? BASE + '/images/' + name;

// На GitHub Pages сервера нет: запросы управления выполняет pages-admin.js.
let backend = null;
export const useBackend = handler => { backend = handler; };

const english = document.documentElement.lang === 'en';
const OFFLINE = english ? 'No connection. Check your internet and try again.' : 'Нет связи с сайтом. Проверьте подключение и попробуйте ещё раз.';
const FAILED = english ? 'Something went wrong. Please try again.' : 'Что-то пошло не так. Попробуйте ещё раз.';

export async function request(method, path, body) {
  if (backend) return backend(method, path, body);
  const form = body instanceof FormData;
  let res;
  try {
    res = await fetch(ORDERS_EMAIL ? BASE + path + '.json' : '/api' + path, {
      method,
      headers: body && !form ? { 'Content-Type': 'application/json' } : {},
      body: body && !form ? JSON.stringify(body) : body,
    });
  } catch {
    throw new Error(OFFLINE);
  }
  const data = await res.json().catch(() => ({}));
  // Сервер отвечает по-русски, для владельца; покупателю показываем английский текст.
  if (!res.ok) throw Object.assign(new Error((!english && data.error) || (res.status === 429 && english ? 'Too many requests. Please try again in a few minutes.' : FAILED)), { status: res.status, code: data.code });
  return data;
}

// Блокирует форму на время отправки и показывает ошибку в её элементе .error.
export function onSubmit(form, send) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    const error = form.querySelector('.error');
    if (button.disabled) return;
    button.disabled = true;
    error.textContent = '';
    try {
      await send(form);
    } catch (err) {
      error.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });
}
