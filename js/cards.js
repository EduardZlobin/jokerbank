import { sb, fmt, CUR } from './supabase.js';
import { esc, $, openModal, closeModal, toast, errText, refresh, once } from './ui.js';

export let cards = [];
export let current = null;
export const selected = () => cards.find(c => c.id === current);

export async function loadCards() {
  const { data, error } = await sb.from('cards')
    .select('id,number,name,holder_name,currency,brand,color,level,balance,expires_at,number_edit_count,number_edited_positions,cashback_balance,effects,stickers').order('created_at');
  if (error) throw error;
  cards = data;
  if (!cards.find(c => c.id === current)) current = cards[0]?.id ?? null;
}

const spaced = n => n.replace(/(\d{4})(?=\d)/g, '$1 ');
const exp = d => d.slice(5, 7) + '/' + d.slice(2, 4); // из ГГГГ-ММ-ДД, без сдвига часового пояса

export function cardHTML(c) {
  const fx = (c.effects || []).map(e => 'fx-' + e).join(' ');
  const stickers = (c.stickers || []).map(s => {
    const style = `left:${s.x}%;top:${s.y}%;transform:translate(-50%,-50%) rotate(${s.rot || 0}deg) scale(${s.scale || 1})`;
    const inner = s.image && (s.image.startsWith('/') || s.image.startsWith('http'))
      ? `<img src="${esc(s.image)}" alt="">`
      : esc(s.image || '⭐');
    return `<div class="sticker" style="${style}">${inner}</div>`;
  }).join('');

  const lvl = (c.level || 'Basic').toLowerCase();
  return `<div class="bank-card c-${esc(c.color)} ${fx}">
    <div class="row card-head">
      <div class="card-head-left">
        <strong>${esc(c.name)}</strong>
        <span class="brand">${esc(c.brand)}</span>
      </div>
      <span class="card-level level-${esc(lvl)}">${esc(c.level || 'Basic')}</span>
    </div>
    <div class="card-mid">
      <div class="bal">${esc(fmt(c.balance, c.currency))}</div>
      <div class="num">${spaced(esc(c.number))}</div>
    </div>
    <div class="row card-foot">
      <span>${esc(c.holder_name)}</span>
      <small>до ${exp(c.expires_at)} · ${esc(c.currency)}</small>
    </div>
    ${stickers ? `<div class="stickers-layer">${stickers}</div>` : ''}
  </div>`;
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
    el.querySelectorAll('.tabs button').forEach(b => b.onclick = once(() => { current = b.dataset.id; return refresh(false); }));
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
    if (!data) $('#create-price').textContent = 'Дополнительная карта: 50$. Точную сумму списания посчитать не удалось.';
    else $('#create-price').textContent = `Дополнительная карта: 50$ — спишется ${fmt(data.sent, data.currency)} с «${c.name}»` +
      (data.fee_percent ? ` (с учётом конвертации и комиссии ${data.fee_percent}%)` : '');
  }
}

export function initCreate() {
  $('#f-create').onsubmit = once(async e => {
    const v = Object.fromEntries(new FormData(e.target)), has = cards.length > 0;
    const { data, error } = await sb.rpc('create_card', {
      p_name: v.name, p_currency: v.currency, p_brand: v.brand, p_color: v.color, p_pin: v.pin, p_holder: v.holder,
      p_pay_card: has ? current : null, p_pay_pin: has ? v.pay_pin : null });
    if (error || !data?.ok) return toast(errText(error || data.error), true);
    closeModal('m-create');
    current = data.card_id;
    toast('Карта создана');
    await refresh(true);
  });
}
