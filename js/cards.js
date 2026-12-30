import { sb, fmt, fmtBal, CUR } from './supabase.js?v=202612301334';
import { splitImage } from './variants.js?v=202612301334';
import { openLevel } from './levels.js?v=202612301334';
import { esc, $, openModal, closeModal, toast, errText, refresh, once } from './ui.js?v=202612301334';

export let cards = [];
export let current = null;
export const selected = () => cards.find(c => c.id === current);

export async function loadCards() {
  const { data, error } = await sb.from('cards')
    .select('id,number,name,holder_name,currency,brand,color,level,balance,expires_at,number_edit_count,number_edited_positions,cashback_balance,effects,stickers,cvv,blocked,layout,pattern').order('created_at');
  if (error) throw error;
  cards = data;
  if (!cards.find(c => c.id === current)) current = cards[0]?.id ?? null;
}

const spaced = n => n.replace(/(.{4})(?=.)/g, '$1 ');
const exp = d => d.slice(5, 7) + '/' + d.slice(2, 4); // из ГГГГ-ММ-ДД, без сдвига часового пояса

// image: эмодзи или путь к картинке (img/stickers/….png), после # может стоять вариант улучшения
export const isImg = v => /^https?:|\.(png|webp|gif|jpe?g|svg)$/i.test(splitImage(v)[0]);
export const stickerFace = v => {
  const [src, variant] = splitImage(v), cls = variant ? ` sv sv-${variant}` : '';
  return isImg(v) ? `<img class="${cls.trim()}" src="${esc(src)}" alt="" draggable="false">` : `<span class="emoji${cls}">${esc(src || '⭐')}</span>`;
};
export const stickerStyle = s =>
  `left:${Number(s.x)}%;top:${Number(s.y)}%;transform:translate(-50%,-50%) rotate(${Number(s.rot) || 0}deg) scale(${Number(s.scale) || 1})`;
const stickerHTML = s => `<div class="sticker${isImg(s.image) ? ' img' : ''}" style="${stickerStyle(s)}">${stickerFace(s.image)}</div>`;

/* ---------- глазик: прячет баланс, номер, CVV и суммы на карте ---------- */
const EYE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="eye-off" d="M4 3l16 18"/></svg>';
let hidden = false;
try { hidden = localStorage.getItem('jb-hide') === '1'; } catch { /* хранилище выключено */ }
const secret = (value, mask) => `<span class="sec">${value}</span><span class="mask" aria-hidden="true">${mask}</span>`;
const secretNum = n => secret(spaced(esc(n)), spaced('•'.repeat(n.length - 4)) + ' ' + esc(n.slice(-4)));
const dots = '••••';

// eye и level включают кнопки: глазик и плашку уровня. В магазине карта без них.
const patternClass = c => c.pattern && c.pattern !== 'stripes' ? ' p-' + esc(c.pattern) : '';

export function cardHTML(c, { eye = false, level = false } = {}) {
  const fx = (c.effects || []).map(e => 'fx-' + e).join(' ');
  const stickers = (c.stickers || []).map(stickerHTML).join('');

  const name = c.level || 'Basic', lvl = name.toLowerCase();
  // пресет расположения: стили .laid.l-… в cards.css
  const laid = c.layout && c.layout !== 'classic' ? ` laid l-${esc(c.layout)}${c.number.length > 16 ? ' long' : ''}` : '';
  return `<div class="bank-card c-${esc(c.color)}${patternClass(c)} ${fx}${c.blocked ? ' blocked' : ''}${hidden ? ' masked' : ''}${laid}">
    <div class="row card-head">
      <div class="card-head-left">
        <strong>${esc(c.name)}</strong>
        <span class="brand">${esc(c.brand)}</span>
      </div>
      ${c.blocked ? '<span class="card-level level-blocked">🔒 Заблокирована</span>' : `<span class="card-level level-${esc(lvl)}">${level ? `<button type="button" class="level-btn" id="btn-level" title="Уровень карты" aria-label="Уровень карты: ${esc(name)}">${esc(name)}</button>` : esc(name)}</span>`}
    </div>
    <div class="card-mid">
      <div class="bal">${secret(esc(fmtBal(c.balance, c.currency)), '••••••')}${eye ? `<button type="button" class="eye" id="btn-eye">${EYE}</button>` : ''}</div>
      <div class="num">${secretNum(c.number)}</div>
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
  return `<div class="bank-card card-back c-${esc(c.color)}${patternClass(c)} ${(c.effects || []).includes('neon') ? 'fx-neon' : ''}${c.blocked ? ' blocked' : ''}${hidden ? ' masked' : ''}">
    <div class="back-stripe"></div>
    <div class="back-sign"><div><i>${esc(c.holder_name)}</i><span>${secretNum(c.number)}</span></div>
      <div class="back-cvv"><small>CVV</small><b>${secret(esc(c.cvv), '•••')}</b></div></div>
    <div class="back-cols">
      <div class="back-ops"><h4>Последние операции</h4><ul id="back-ops"><li>Загрузка…</li></ul></div>
      <div class="back-sum"><h4>За месяц</h4><dl>
        <dt>Потрачено</dt><dd id="back-spent">…</dd>
        <dt>Кешбек</dt><dd id="back-cash">…</dd>
        <dt>Баланс</dt><dd>${secret(esc(fmtBal(c.balance, c.currency)), dots)}</dd></dl></div>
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
    return `<li><span>${esc(name)}</span><b>${secret(out ? '−' + esc(fmt(r.sent_amount, r.sent_currency)) : '+' + esc(fmt(r.received_amount, r.received_currency)), dots)}</b></li>`;
  }).join('') || '<li>Пока пусто</li>';
  const now = new Date();
  const { data, error } = await sb.from('receipts')
    .select('type,sender_card_id,sender_discord_id,recipient_discord_id,sent_amount,description,created_at')
    .eq('sender_card_id', c.id).gte('created_at', new Date(now.getFullYear(), now.getMonth(), 1).toISOString())
    .order('created_at', { ascending: false }).limit(1000);
  if (!ops.isConnected) return; // уже открыта другая карта
  if (error) console.error(error);
  const t = error ? null : monthTotals(c, data);
  $('#back-spent').innerHTML = t ? secret(esc(fmt(t.spent, c.currency)), dots) : '—';
  $('#back-cash').innerHTML = !t ? '—' : t.cashback === null ? 'с Platinum' : secret(esc(fmt(t.cashback, c.currency)), dots);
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
  const btn = el.querySelector('#btn-flip'), eye = el.querySelector('#btn-eye');
  const turn = () => {
    const on = flip.classList.toggle('flipped');
    btn.setAttribute('aria-pressed', on);
    front.setAttribute('aria-hidden', on);
    back.setAttribute('aria-hidden', !on);
  };
  front.onpointerenter = () => markCovering(front);
  flip.onclick = () => { if (!String(getSelection())) turn(); }; // не мешаем выделять номер
  btn.onclick = turn; // то же самое с клавиатуры
  const label = () => { eye.title = hidden ? 'Показать баланс и номер' : 'Скрыть баланс и номер'; eye.setAttribute('aria-label', eye.title); };
  label();
  eye.onclick = e => {
    e.stopPropagation(); // не переворачиваем карту
    hidden = !hidden;
    try { localStorage.setItem('jb-hide', hidden ? '1' : '0'); } catch { /* хранилище выключено */ }
    [front, back].forEach(x => x.classList.toggle('masked', hidden));
    label();
  };
}

/* ---------- блокировка ---------- */
function openBlock() {
  const c = selected(), f = $('#f-block');
  f.reset();
  $('#block-title').textContent = c.blocked ? 'Разблокировать карту' : 'Заблокировать карту';
  $('#block-text').textContent = c.blocked
    ? `Введите PIN карты «${c.name}», чтобы снова платить и переводить с неё.`
    : `С карты «${c.name}» нельзя будет платить, переводить и покупать. Пополнения продолжат приходить. Разблокировать можно в любой момент по PIN.`;
  $('#block-pin').hidden = !c.blocked;
  f.pin.required = c.blocked;
  $('#block-ok').textContent = c.blocked ? 'Разблокировать' : 'Заблокировать';
  f.onsubmit = once(async () => {
    const { data, error } = await sb.rpc('card_set_blocked', { p_card: c.id, p_blocked: !c.blocked, p_pin: c.blocked ? f.pin.value : null });
    if (error || !data?.ok) return toast(errText(error || data.error), true);
    closeModal('m-block');
    toast(data.blocked ? 'Карта заблокирована' : 'Карта разблокирована');
    await refresh(true);
  });
  openModal('m-block');
}

// Соседняя карта, выглядывающая сбоку. С клавиатуры карты листаются стрелками под блоком.
const sideCard = (side, c) => `<div class="side-card ${side}-card ${c ? 'c-' + esc(c.color) : 'empty-side'}" aria-hidden="true"></div>`;

export function renderCardPanel() {
  const el = $('#card-panel'), c = selected();
  if (!c) {
    el.innerHTML = `<div class="card-display"><div class="no-card"><h3>Оформите новую карту</h3><p class="empty">У вас пока нет карт. Первая — бесплатно.</p><button class="btn" id="btn-new">Создание карты</button></div></div>`;
  } else {
    const i = cards.indexOf(c), many = cards.length > 1;
    const near = step => cards[(i + step + cards.length) % cards.length];
    const focused = el.contains(document.activeElement) && document.activeElement.id;
    el.innerHTML = `<div class="card-display"><div class="cards-container">
        ${sideCard('left', many && near(-1))}
        <div class="main-card-container">
          <div class="card-title" aria-hidden="true">${esc(c.name)}</div>
          <div class="flip"><div class="flip-inner">${cardHTML(c, { eye: true, level: true })}${backHTML(c)}</div></div>
        </div>
        ${sideCard('right', many && near(1))}
      </div></div>
      <div class="card-controls">
        <div class="card-actions">
          <button class="action-btn" id="btn-transfer" ${c.blocked ? 'disabled title="Карта заблокирована"' : ''}>Перевод</button>
          <button class="action-btn" id="btn-block">${c.blocked ? 'Разблокировать' : 'Заблокировать'}</button>
          <button class="action-btn" id="btn-flip" aria-pressed="false">Перевернуть</button>
        </div>
        <div class="card-navigation">
          <button class="nav-btn" id="btn-prev" aria-label="Предыдущая карта" ${many ? '' : 'disabled'}>‹</button>
          <div class="nav-info">
            <div class="card-name-display">${c.blocked ? '🔒 ' : ''}${esc(c.name)} ${CUR[c.currency]}</div>
            <div class="card-counter">${i + 1} из ${cards.length}</div>
          </div>
          <button class="add-card-link" id="btn-new" title="Новая карта за 50$">Новая<span class="wide"> карта</span> · 50$</button>
          <button class="nav-btn" id="btn-next" aria-label="Следующая карта" ${many ? '' : 'disabled'}>›</button>
        </div>
      </div>`;
    el.querySelector('.card-back').setAttribute('aria-hidden', 'true');
    initFlip(el);
    $('#btn-block').onclick = openBlock;
    const lvl = $('#btn-level'); // у заблокированной карты вместо уровня замок
    if (lvl) lvl.onclick = e => { e.stopPropagation(); openLevel(); };
    // без once: карты можно листать, не дожидаясь загрузки операций
    const go = step => () => {
      current = near(step).id;
      refresh(false).catch(e => { console.error(e); toast(errText(e), true); });
    };
    $('#btn-prev').onclick = go(-1);
    $('#btn-next').onclick = go(1);
    if (many) {
      el.querySelector('.left-card').onclick = go(-1);
      el.querySelector('.right-card').onclick = go(1);
    }
    if (focused) document.getElementById(focused)?.focus();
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
