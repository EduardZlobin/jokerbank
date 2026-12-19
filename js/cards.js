import { sb, fmt, CUR } from './supabase.js';
import { esc, $, openModal, closeModal, toast, errText, refresh } from './ui.js';

export let cards = [];
export let current = null;
export const selected = () => cards.find(c => c.id === current);

export async function loadCards() {
  const { data, error } = await sb.from('cards')
    .select('id,number,name,holder_name,currency,brand,color,level,balance,expires_at').order('created_at');
  if (error) throw error;
  cards = data;
  if (!cards.find(c => c.id === current)) current = cards[0]?.id ?? null;
}

const spaced = n => n.replace(/(\d{4})(?=\d)/g, '$1 ');
const exp = d => { const x = new Date(d); return String(x.getMonth() + 1).padStart(2, '0') + '/' + String(x.getFullYear()).slice(2); };

export function cardHTML(c) {
  return `<div class="bank-card c-${esc(c.color)}">
    <div class="row"><strong>${esc(c.name)}</strong><span>${esc(c.brand)}</span></div>
    <div><div class="bal">${esc(fmt(c.balance, c.currency))}</div><div class="num">${spaced(esc(c.number))}</div></div>
    <div class="row"><span>${esc(c.holder_name)}</span><small>до ${exp(c.expires_at)} · ${esc(c.currency)}</small></div></div>`;
}

export function renderCardPanel() {
  const el = $('#card-panel'), c = selected();
  $('#level').innerHTML = `Уровень карты: <b>${esc(c?.level || 'Basic')}</b>`;
  if (!c) {
    el.innerHTML = `<p class="empty">У вас пока нет карт. Первая — бесплатно.</p><button class="btn" id="btn-new">Создание карты</button>`;
  } else {
    el.innerHTML = cardHTML(c) +
      `<div class="tabs">${cards.map(x => `<button aria-pressed="${x.id === c.id}" data-id="${x.id}">${esc(x.name)} ${CUR[x.currency]}</button>`).join('')}</div>
       <div class="actions"><button class="btn lemon" id="btn-transfer">Перевод</button><button class="btn alt" id="btn-new">Новая карта · 50$</button></div>`;
    el.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { current = b.dataset.id; refresh(false); });
  }
  $('#btn-new').onclick = openCreate;
}

async function openCreate() {
  const c = selected(), f = $('#f-create');
  f.reset();
  $('#pay-block').hidden = !c;
  f.pay_pin.required = !!c;
  $('#create-price').textContent = c ? 'Дополнительная карта: 50$ (считаем…)' : 'Первая карта — бесплатно.';
  openModal('m-create');
  if (c) {
    const { data } = await sb.rpc('quote_amount', { p_card: c.id, p_currency: 'USD', p_amount: 50 });
    if (data) $('#create-price').textContent = `Дополнительная карта: 50$ — спишется ${fmt(data.sent, data.currency)} с «${c.name}»` +
      (data.fee_percent ? ` (с учётом конвертации и комиссии ${data.fee_percent}%)` : '');
  }
}

export function initCreate() {
  $('#f-create').onsubmit = async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target)), has = cards.length > 0;
    const { data, error } = await sb.rpc('create_card', {
      p_name: v.name, p_currency: v.currency, p_brand: v.brand, p_color: v.color, p_pin: v.pin, p_holder: v.holder,
      p_pay_card: has ? current : null, p_pay_pin: has ? v.pay_pin : null });
    if (error || !data?.ok) return toast(errText(error || data.error), true);
    closeModal('m-create');
    current = data.card_id;
    toast('Карта создана');
    refresh(true);
  };
}
