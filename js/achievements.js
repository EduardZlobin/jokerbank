import { sb, fmt } from './supabase.js?v=202612301334';
import { $, esc, toast, errText, refresh, once } from './ui.js?v=202612301334';
import { selected } from './cards.js?v=202612301334';

const PREVIEW = 6;
let list = null;   // null, пока не загружено
let showAll = false;

const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CARD = '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M3 10h18"/>';
const ICON = {
  first_card: CARD,
  transfer_first: '<path d="M5 12h13M13 7l5 5-5 5"/>',
  received_first: '<rect x="4" y="10" width="16" height="10" rx="1.5"/><path d="M3 7h18v3H3zM12 7v13M12 7c-5 0-5-4-2.5-4S12 7 12 7s0-4 2.5-4S17 7 12 7"/>',
  note: '<path d="M4 5h16v11H10l-4 4v-4H4zM8 9h8M8 12h5"/>',
  exchange: '<path d="M4 9h14l-4-4M20 15H6l4 4"/>',
  lucky_777: '<path d="M3 7h5l-3 10M9.5 7h5l-3 10M16 7h5l-3 10"/>',
  kzr: '<path d="M12 3c3 4 7 6 7 10a3.5 3.5 0 0 1-6 2.5L14 20h-4l1-4.5A3.5 3.5 0 0 1 5 13c0-4 4-6 7-10z"/>',
  sticker_first: '<path d="M5 4h14v10l-6 6H5zM19 14h-6v6"/>',
  color: '<path d="M12 3c4 5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2-6 6-11z"/>',
  number: '<path d="M9 4 7 20M17 4l-2 16M4 9h16M4 15h16"/>',
  currencies_3: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3 3 7 3s7-1.3 7-3v-6"/>',
  cards_3: '<rect x="9" y="4" width="8" height="13" rx="1.5" transform="rotate(14 13 10)"/><path d="M8.5 6 4 7.5l4 12 6-2"/>',
  brands_4: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  stickers_5: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14c1.8 2.5 5.2 2.5 7 0M9 9.5v.1M15 9.5v.1"/>',
  effect: '<path d="m11 4 1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8zM18.5 16v4M16.5 18h4"/>',
  transfers_10: '<path d="M4 7h12l-3-3M4 12h16M4 17h12l-3 3"/>',
  friends_3: '<circle cx="9" cy="8" r="3"/><path d="M3 19c0-3.5 2.5-5.5 6-5.5s6 2 6 5.5M16 5.5a3 3 0 0 1 0 5M17.5 14c2.2.7 3.5 2.5 3.5 5"/>',
  veteran: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  platinum: '<path d="M7 4h10l4 5-9 11L3 9zM3 9h18M9 9l3 11 3-11"/>',
  level_bronze: '<circle cx="12" cy="9" r="5"/><path d="m9 13-2 8 5-3 5 3-2-8"/>',
  level_silver: '<path d="m5 11 7-6 7 6M5 18l7-6 7 6"/>',
  level_gold: '<path d="M4 18h16M4 7l4 5 4-7 4 7 4-5-2 11H6z"/>',
  payout_first: '<path d="M12 3v11M7.5 10l4.5 4.5L16.5 10M4 19h16"/>',
  payment_first: '<path d="M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0"/>',
  cashback: '<path d="M5 12a7 7 0 1 1 2.5 5.4M5 18v-6h6"/>',
  payments_10: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
  collector: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4c0 3 1.5 5 4 5M16 6h4c0 3-1.5 5-4 5M12 14v4M8 20h8"/>'
};

const done = a => a.progress >= a.goal;
const ready = a => done(a) && !a.claimed_at;
const rank = a => ready(a) ? 0 : a.claimed_at ? 2 : 1;
const usd = n => `${Number(n).toLocaleString('ru-RU')}$`;

function tile(a) {
  const state = ready(a) ? 'ready' : a.claimed_at ? 'claimed' : '';
  const side = ready(a)
    ? `<button class="btn" data-claim="${esc(a.id)}" aria-label="Забрать ${usd(a.reward_usd)} за «${esc(a.title)}»">Забрать ${usd(a.reward_usd)}</button>`
    : `<span class="ach-reward">${a.claimed_at ? 'Получено' : '+' + usd(a.reward_usd)}</span>`;
  const bar = !done(a) && a.goal > 1
    ? `<div class="ach-bar"><progress value="${Number(a.progress)}" max="${Number(a.goal)}" aria-label="${esc(a.title)}"></progress><small>${Number(a.progress)} из ${Number(a.goal)}</small></div>` : '';
  return `<li class="ach ${state}"><span class="ach-icon">${svg(ICON[a.id] || ICON.collector)}</span>
    <div class="ach-text"><b>${esc(a.title)}</b><small>${esc(a.description)}</small>${bar}</div>${side}</li>`;
}

export function renderAchievements() {
  const box = $('#achievements');
  if (!box || !list) return;
  box.hidden = !list.length;
  const waiting = list.filter(ready).length, card = selected();
  $('#ach-count').textContent = `${list.filter(done).length} из ${list.length}`;
  $('#ach-note').textContent = waiting && card ? `Награда придёт на выбранную карту «${card.name}».`
    : 'Награда приходит на карту один раз за каждую ачивку.';
  // сначала то, что можно забрать, потом незакрытые, в конце полученные
  const sorted = [...list].sort((a, b) => rank(a) - rank(b));
  const limit = Math.max(PREVIEW, waiting);
  $('#ach-list').innerHTML = (showAll ? sorted : sorted.slice(0, limit)).map(tile).join('');
  const more = $('#ach-more');
  more.hidden = list.length <= limit;
  more.textContent = showAll ? 'Свернуть' : `Показать все (${list.length})`;
  more.onclick = () => { showAll = !showAll; renderAchievements(); };
  $('#ach-list').querySelectorAll('[data-claim]').forEach(b => b.onclick = once(() => claim(b.dataset.claim)));
}

// Сбой ачивок не должен мешать картам и переводам, поэтому ошибка остаётся в консоли.
export async function loadAchievements() {
  const { data, error } = await sb.rpc('achievements_list');
  if (error) return console.error(error);
  const before = list;
  list = data || [];
  if (before) {
    const fresh = list.filter(a => ready(a) && !before.some(b => b.id === a.id && done(b)));
    // тосты появляются в одном месте, поэтому ждём, пока исчезнет предыдущий
    if (fresh.length) setTimeout(() => toast(`Новая ачивка: ${fresh.map(a => a.title).join(', ')}`),
      document.querySelector('.toast') ? 3600 : 0);
  }
  renderAchievements();
}

async function claim(id) {
  const card = selected();
  if (!card) return toast('Сначала создайте карту', true);
  const { data, error } = await sb.rpc('achievement_claim', { p_id: id, p_card: card.id });
  if (error || !data?.ok) toast(errText(error || data.error), true);
  else toast(`Награда зачислена: +${fmt(data.received, data.currency)}`);
  await refresh(true);
}
