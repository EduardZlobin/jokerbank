import { sb, fmt, fmtBal, CUR } from './supabase.js?v=202612300053';
import { esc, $, openModal, closeModal, toast, errText, refresh, once } from './ui.js?v=202612300053';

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

// image: эмодзи или путь к картинке (img/stickers/….png)
export const isImg = v => /^https?:|\.(png|webp|gif|jpe?g|svg)$/i.test(v || '');
export const stickerFace = v => isImg(v) ? `<img src="${esc(v)}" alt="" draggable="false">` : esc(v || '⭐');
export const stickerStyle = s =>
  `left:${Number(s.x)}%;top:${Number(s.y)}%;transform:translate(-50%,-50%) rotate(${Number(s.rot) || 0}deg) scale(${Number(s.scale) || 1})`;
const stickerHTML = s => `<div class="sticker${isImg(s.image) ? ' img' : ''}" style="${stickerStyle(s)}">${stickerFace(s.image)}</div>`;

export function cardHTML(c) {
  const fx = (c.effects || []).map(e => 'fx-' + e).join(' ');
  const stickers = (c.stickers || []).map(stickerHTML).join('');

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
      <div class="bal">${esc(fmtBal(c.balance, c.currency))}</div>
      <div class="num">${spaced(esc(c.number))}</div>
    </div>
    <div class="row card-foot">
      <span>${esc(c.holder_name)}</span>
      <small>до ${exp(c.expires_at)} · ${esc(c.currency)}</small>
    </div>
    ${stickers ? `<div class="stickers-layer">${stickers}</div>` : ''}
  </div>`;
}

/* ---------- оборот карты ---------- */
function backHTML(c) {
  return `<div class="bank-card card-back c-${esc(c.color)} ${(c.effects || []).includes('neon') ? 'fx-neon' : ''}">
    <div class="back-stripe"></div>
    <div class="back-sign"><i>${esc(c.holder_name)}</i><span>${spaced(esc(c.number))}</span></div>
    <div class="back-cols">
      <div class="back-ops"><h4>Последние операции</h4><ul id="back-ops"><li>Загрузка…</li></ul></div>
      <div class="back-sum"><h4>За месяц</h4><dl>
        <dt>Потрачено</dt><dd id="back-spent">…</dd>
        <dt>Кешбек</dt><dd id="back-cash">…</dd>
        <dt>Баланс</dt><dd>${esc(fmtBal(c.balance, c.currency))}</dd></dl></div>
    </div>
  </div>`;
}

// Траты: покупки, оплаты и переводы другим людям. Переводы между своими картами не считаются.
export function monthTotals(c, rows) {
  const out = rows.filter(r => r.sender_card_id === c.id);
  const spent = out.filter(r => !(r.type === 'card_transfer' && r.recipient_discord_id === r.sender_discord_id))
    .reduce((s, r) => s + Number(r.sent_amount), 0);
  if (c.level !== 'Platinum') return { spent, cashback: null };
  // если Platinum куплен в этом месяце, кешбек идёт только с оплат после покупки
  const since = out.find(r => r.type === 'card_purchase' && r.description === 'Активация Platinum статуса')?.created_at;
  const cashback = out.filter(r => r.type === 'payment' && (!since || new Date(r.created_at) > new Date(since)))
    .reduce((s, r) => s + Number(r.sent_amount) * 0.04, 0);
  return { spent, cashback };
}

export async function fillBack(c, recent) {
  const ops = $('#back-ops');
  if (!ops) return;
  ops.innerHTML = recent.slice(0, 3).map(r => {
    const out = r.sender_card_id === c.id;
    const name = r.type === 'card_purchase' && r.description ? r.description : out ? r.recipient : r.sender;
    return `<li><span>${esc(name)}</span><b>${out ? '−' + esc(fmt(r.sent_amount, r.sent_currency)) : '+' + esc(fmt(r.received_amount, r.received_currency))}</b></li>`;
  }).join('') || '<li>Пока пусто</li>';
  const now = new Date();
  const { data, error } = await sb.from('receipts')
    .select('type,sender_card_id,sender_discord_id,recipient_discord_id,sent_amount,description,created_at')
    .eq('sender_card_id', c.id).gte('created_at', new Date(now.getFullYear(), now.getMonth(), 1).toISOString())
    .order('created_at', { ascending: false }).limit(1000);
  if (!ops.isConnected) return; // уже открыта другая карта
  if (error) console.error(error);
  const t = error ? null : monthTotals(c, data);
  $('#back-spent').textContent = t ? fmt(t.spent, c.currency) : '—';
  $('#back-cash').textContent = !t ? '—' : t.cashback === null ? 'с Platinum' : fmt(t.cashback, c.currency);
}

// Помечаем наклейки, которые закрывают текст: при наведении на карту они бледнеют.
function markCovering(card) {
  const range = document.createRange();
  const texts = [...card.querySelectorAll('.card-head strong, .brand, .card-level, .bal, .num, .card-foot span, .card-foot small')]
    .map(el => { range.selectNodeContents(el); return range.getBoundingClientRect(); });
  card.querySelectorAll('.sticker').forEach(s => {
    const r = s.getBoundingClientRect(), p = r.width * 0.12; // у картинок прозрачные края
    s.classList.toggle('over-text', texts.some(t =>
      t.left < r.right - p && t.right > r.left + p && t.top < r.bottom - p && t.bottom > r.top + p));
  });
}

function initFlip(el) {
  const flip = el.querySelector('.flip'), front = flip.querySelector('.bank-card'), back = flip.querySelector('.card-back');
  const turn = () => {
    const on = flip.classList.toggle('flipped');
    flip.setAttribute('aria-pressed', on);
    front.setAttribute('aria-hidden', on);
    back.setAttribute('aria-hidden', !on);
  };
  front.onpointerenter = () => markCovering(front);
  flip.onclick = () => { if (!String(getSelection())) turn(); }; // не мешаем выделять номер
  flip.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turn(); } };
}

export function renderCardPanel() {
  const el = $('#card-panel'), c = selected();
  $('#level').innerHTML = `Уровень карты: <b>${esc(c?.level || 'Basic')}</b>`;
  if (!c) {
    el.innerHTML = `<p class="empty">У вас пока нет карт. Первая — бесплатно.</p><button class="btn" id="btn-new">Создание карты</button>`;
  } else {
    el.innerHTML = `<div class="flip" role="button" tabindex="0" aria-pressed="false" aria-label="Перевернуть карту"><div class="flip-inner">${cardHTML(c)}${backHTML(c)}</div></div>
       <p class="note flip-hint">Нажмите на карту, чтобы перевернуть</p>
       <div class="tabs">${cards.map(x => `<button aria-pressed="${x.id === c.id}" data-id="${x.id}">${esc(x.name)} ${CUR[x.currency]}</button>`).join('')}</div>
       <div class="actions"><button class="btn lemon" id="btn-transfer">Перевод</button><button class="btn alt" id="btn-new">Новая карта · 50$</button></div>`;
    el.querySelector('.card-back').setAttribute('aria-hidden', 'true');
    initFlip(el);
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
