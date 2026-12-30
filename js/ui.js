import { sb, fmt } from './supabase.js?v=202612301345';
import { profile, signIn, signOut } from './auth.js?v=202612301345';
import { loadCards, renderCardPanel, fillBack, selected, initCreate } from './cards.js?v=202612301345';
import { initTransfer } from './transfers.js?v=202612301345';
import { loadReceipts, renderTx, initReceipts } from './receipts.js?v=202612301345';

import { loadAchievements, renderAchievements } from './achievements.js?v=202612301345';

export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const openModal  = id => document.getElementById(id).showModal();
export const closeModal = id => document.getElementById(id).close();

const ERR = {
  bad_pin: 'Неверный PIN',
  locked: 'Неверный PIN введён слишком много раз, попробуйте через 15 минут',
  insufficient_funds: 'Недостаточно средств',
  recipient_not_found: 'Карта получателя не найдена',
  same_card: 'Нельзя переводить на ту же карту',
  bad_amount: 'Некорректная сумма',
  bad_pin_format: 'PIN — ровно 4 цифры',
  bad_name: 'Название и имя: от 1 до 32 символов',
  pay_card_required: 'Нужна карта для оплаты 50$',
  rates_unavailable: 'Курсы ещё не загружены',
  card_blocked: 'Карта заблокирована. Разблокируйте её в кабинете',
  expired: 'Запрос истёк',
  not_pending: 'Запрос уже обработан',
  card_not_found: 'Карта не найдена',
  not_authenticated: 'Войдите в аккаунт',
  achievement_not_found: 'Ачивка не найдена',
  achievement_not_earned: 'Ачивка ещё не выполнена',
  already_claimed: 'Награда уже получена',
  max_level: 'У карты уже максимальный уровень',
  level_not_ready: 'Условия уровня ещё не выполнены',
  // shop
  not_in_inventory: 'Этой наклейки нет в инвентаре',
  not_upgradable: 'Эту наклейку нельзя улучшить',
  layout_not_found: 'Расположение не найдено',
  pattern_not_found: 'Узор не найден',
  pattern_not_owned: 'Узор ещё не куплен',
  layout_not_owned: 'Расположение ещё не куплено',
  bad_color: 'Неизвестный цвет',
  same_color: 'У карты уже этот цвет',
  bad_digit: 'Цифра должна быть 0–9',
  same_digit: 'Та же цифра',
  bad_position: 'Некорректная позиция',
  sticker_not_found: 'Наклейка не найдена',
  sticker_limit: 'Достигнут лимит наклеек на этой карте',
  bad_index: 'Наклейка не найдена, обновите страницу',
  bad_transform: 'Некорректное положение наклейки',
  already_platinum: 'Карта уже Platinum',
  number_taken: 'Такой номер карты уже занят',
  bad_number_length: 'Номер должен быть 16-значным',
  effect_not_found: 'Эффект не найден',
  platinum_required: 'Нужен статус Platinum',
  already_have_effect: 'Эффект уже куплен',
  not_platinum: 'Карта не Platinum',
  insufficient_cashback: 'Недостаточно кешбека'
};
export const errText = e => ERR[e?.message || e] || String(e?.message || e);

// Пока запрос идёт, повторный клик или Enter не отправляет его второй раз.
export const once = fn => {
  let busy = false;
  return async (...a) => {
    a[0]?.preventDefault?.();
    if (busy) return;
    busy = true;
    try { return await fn(...a); }
    catch (e) { console.error(e); toast(errText(e), true); }
    finally { busy = false; }
  };
};

export function toast(msg, bad) {
  const t = Object.assign(document.createElement('div'), {
    className: 'toast' + (bad ? ' bad' : ''),
    textContent: msg,
    role: 'status'
  });
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

async function renderRecent() {
  const c = selected();
  const rows = c ? await loadReceipts(c.id, 6) : [];
  if (c?.id !== selected()?.id) return; // пока грузили, выбрали другую карту
  renderTx($('#recent'), rows, c?.id);
  if (c) await fillBack(c, rows);
}

export async function refresh(reload = true) {
  if (reload) await loadCards();
  renderCardPanel();
  renderAchievements();
  await Promise.all([renderRecent(), reload && loadAchievements()]);
}

import { headerRates } from './rates.js?v=202612301345';

export async function boot() {
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
  headerRates();
  const p = await profile();
  $('#guest').hidden = !!p;
  $('#cabinet').hidden = !p;
  if (!p) { $('#login').onclick = signIn; return; }
  $('#user').innerHTML = `<div class="me">
    ${p.avatar_url ? `<img src="${esc(p.avatar_url)}" alt="">` : ''}
    <span>${esc(p.username)}</span>
    <button class="link" id="logout">Выйти</button>
  </div>`;
  $('#logout').onclick = signOut;
  initCreate(); initTransfer(); initReceipts();
  try { await refresh(true); }
  catch (e) { console.error(e); toast('Не удалось загрузить карты. Обновите страницу.', true); }
}