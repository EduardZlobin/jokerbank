import { sb, fmt, fmtDate } from './supabase.js?v=202612301338';
import { esc, $, openModal, once } from './ui.js?v=202612301338';
import { selected } from './cards.js?v=202612301338';

const TYPE = { card_transfer: 'Перевод между картами', topup: 'Пополнение от сервиса', payment: 'Оплата сервису', card_purchase: 'Покупка карты' };
const typeName = r => r.type === 'card_purchase' && r.recipient === 'JokerBank Shop' ? 'Покупка в магазине'
  : r.type === 'topup' && r.sender === 'Ачивки JokerBank' ? 'Награда за ачивку' : TYPE[r.type];
const STATUS = { completed: 'Выполнено' };

export async function loadReceipts(cardId, limit = 50) {
  const { data, error } = await sb.from('receipts').select('*')
    .or(`sender_card_id.eq.${cardId},recipient_card_id.eq.${cardId}`)
    .order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return data;
}

export function renderTx(ul, rows, cardId) {
  ul.innerHTML = rows.length ? rows.map(r => {
    const out = r.sender_card_id === cardId;
    return `<li><button data-id="${esc(r.id)}"><span>${esc(typeName(r))}<small>${out ? '→ ' + esc(r.recipient) : '← ' + esc(r.sender)}</small></span>
      <b class="${out ? 'out' : 'in'}">${out ? '−' + esc(fmt(r.sent_amount, r.sent_currency)) : '+' + esc(fmt(r.received_amount, r.received_currency))}</b></button></li>`;
  }).join('') : '<li class="empty">Пока пусто. Операции появятся здесь.</li>';
  ul.querySelectorAll('button').forEach(b => b.onclick = () => openReceipt(b.dataset.id));
}

export async function openReceipt(id) {
  const { data: r } = await sb.from('receipts').select('*').eq('id', id).maybeSingle();
  if (!r) return;
  const rows = [
    ['Номер', r.id], ['Тип', typeName(r)], ['Статус', STATUS[r.status] || r.status], ['Дата', fmtDate(r.created_at)],
    ['Отправитель', r.sender], ['Получатель', r.recipient],
    ['Списано', fmt(r.sent_amount, r.sent_currency)], ['Зачислено', fmt(r.received_amount, r.received_currency)],
    ['Комиссия', `${r.fee_percent}% (${fmt(r.fee_amount, r.sent_currency)})`],
    ['Курс на момент операции', r.exchange_rate ? Number(r.exchange_rate).toFixed(4) : '—'], ['Описание', r.description ?? '—'], ['Внешний ID заказа', r.external_ref ?? '—']];
  $('#receipt-body').innerHTML = '<dl class="receipt">' + rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('') + '</dl>';
  if (!$('#m-receipt').open) openModal('m-receipt');
}

export function initReceipts() {
  $('#btn-history').onclick = once(async () => {
    const c = selected(); if (!c) return;
    renderTx($('#history'), await loadReceipts(c.id, 200), c.id);
    openModal('m-history');
  });
}
