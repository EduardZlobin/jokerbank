import { sb, fmt, CUR } from './supabase.js';
import { profile, signIn, signOut } from './auth.js';
import { esc, $, openModal, closeModal, toast, errText, once } from './ui.js';
import { cards, loadCards, cardHTML } from './cards.js';

let currentId = null;
let stickerCatalog = [];
let effectCatalog = [];

const sel = () => cards.find(c => c.id === currentId) || cards[0] || null;

async function loadRates() {
  const { data } = await sb.from('rates_history').select('day,code,value')
    .order('day', { ascending: false }).limit(5);
  if (!data?.length) return;
  $('#rates').innerHTML = data.filter(r => r.day === data[0].day)
    .map(r => `<span>${esc(r.code)} <b>${Number(r.value).toFixed(2)}</b></span>`).join('');
}

async function loadCatalog() {
  const [st, ef] = await Promise.all([
    sb.from('stickers').select('*').eq('active', true).order('price_usd'),
    sb.from('card_effects').select('*').eq('active', true).order('price_usd')
  ]);
  stickerCatalog = st.data || [];
  effectCatalog = ef.data || [];
}

function confirmDialog(title, text) {
  return new Promise(resolve => {
    $('#confirm-title').textContent = title;
    $('#confirm-text').innerHTML = text;
    const dlg = $('#m-confirm');
    let ok = false;
    // без preventDefault форма перезагружала страницу и обрывала покупку
    $('#f-confirm').onsubmit = e => { e.preventDefault(); ok = true; dlg.close(); };
    dlg.addEventListener('close', () => resolve(ok), { once: true });
    openModal('m-confirm');
  });
}

/* ---------- селектор карт ---------- */
function renderCardSelect() {
  const el = $('#shop-card-select');
  if (!cards.length) {
    el.innerHTML = `<div class="empty">У вас нет карт. <a href="./" style="color:var(--accent)">Создайте карту в кабинете →</a></div>`;
    return;
  }
  if (!cards.find(c => c.id === currentId)) currentId = cards[0].id;
  el.innerHTML = `<div class="tabs">${cards.map(c =>
    `<button aria-pressed="${c.id === currentId}" data-id="${c.id}">
       ${esc(c.name)} ${CUR[c.currency] || ''} ${c.level === 'Platinum' ? '✦' : ''}
     </button>`).join('')}</div>`;
  el.querySelectorAll('.tabs button').forEach(b => {
    b.onclick = () => { currentId = b.dataset.id; renderAll(); };
  });
}

/* ---------- цвета ---------- */
const COLORS = [
  { id: 'black',   label: 'Чёрный',   bg: 'linear-gradient(135deg,#1a1a1a,#2d2d2d)' },
  { id: 'white',   label: 'Белый',    bg: 'linear-gradient(135deg,#f0f0f0,#d0d0d0)' },
  { id: 'pink',    label: 'Розовый',  bg: 'linear-gradient(135deg,#ff7ab8,#ff4f9e)' },
  { id: 'purple',  label: 'Фиолетовый', bg: 'linear-gradient(135deg,#7b4fff,#b37bff)' },
  { id: 'silver',  label: 'Серебряный', bg: 'linear-gradient(135deg,#c0c0c0,#8a8a8a)' },
  { id: 'green',   label: 'Зелёный',  bg: 'linear-gradient(135deg,#2ecc71,#1a9e55)' },
  { id: 'yellow',  label: 'Жёлтый',   bg: 'linear-gradient(135deg,#ffe14d,#ffb800)' }
];

function renderColors() {
  const c = sel(); if (!c) return;
  $('#color-shop').innerHTML = COLORS.map(col => {
    const active = c.color === col.id;
    return `<button class="color-tile ${active ? 'active' : ''}" data-color="${col.id}" ${active ? 'disabled' : ''}>
      <span class="swatch" style="background:${col.bg}"></span>
      <span class="color-label">${col.label}</span>
      <span class="color-price">${active ? 'текущий' : '250$'}</span>
    </button>`;
  }).join('');
  $('#color-shop').querySelectorAll('.color-tile').forEach(btn => {
    btn.onclick = once(async () => {
      const card = sel(); const color = btn.dataset.color;
      const col = COLORS.find(x => x.id === color);
      const ok = await confirmDialog('Смена цвета',
        `Сменить цвет «${esc(card.name)}» на <b>${col.label}</b> за <b>250$</b>?`);
      if (!ok) return;
      const { data, error } = await sb.rpc('shop_buy_color', { p_card: card.id, p_color: color });
      if (error || !data?.ok) return toast(errText(error || data.error), true);
      toast(`Цвет изменён → ${col.label} (−${fmt(data.charged, data.currency)})`);
      await refreshShop();
    });
  });
}

/* ---------- номер ---------- */
function renderNumber() {
  const c = sel(); if (!c) return;
  const next = Math.round(300 * Math.pow(1.5, c.number_edit_count || 0));
  $('#number-note').innerHTML =
    `Замен сделано: <b>${c.number_edit_count || 0}</b>. Следующая замена обычной цифры: <b>${next}$</b>` +
    (c.level === 'Platinum' ? ` · платиновой (последние 4): <b>${next + 200}$</b>` : '');
  const digits = c.number.split('');
  const edited = new Set((c.number_edited_positions || []).map(Number));
  $('#number-edit').innerHTML = `<div class="num-edit-row">
    ${digits.map((d, i) => {
      const isPlat = c.level === 'Platinum' && i >= 16;
      const isEdited = edited.has(i);
      return `<button class="digit-chip ${isPlat ? 'plat' : ''} ${isEdited ? 'edited' : ''}"
        data-pos="${i}" title="Позиция ${i+1}${isPlat ? ' (платиновая)' : ''}">
        ${esc(d)}
      </button>`;
    }).join('')}
  </div>`;
  $('#number-edit').querySelectorAll('.digit-chip').forEach(btn => {
    btn.onclick = () => openDigitModal(Number(btn.dataset.pos));
  });
}

async function openDigitModal(pos) {
  const c = sel(); if (!c) return;
  const cur = c.number[pos];
  const isPlat = c.level === 'Platinum' && pos >= 16;
  const next = Math.round(300 * Math.pow(1.5, c.number_edit_count || 0)) + (isPlat ? 200 : 0);
  $('#digit-info').innerHTML =
    `Позиция <b>${pos + 1}</b>${isPlat ? ' (платиновая)' : ''}, сейчас: <b>${esc(cur)}</b>.<br>Цена замены: <b>${next}$</b>.`;
  const f = $('#f-digit'); f.reset();
  f.onsubmit = once(async () => {
    const digit = new FormData(f).get('digit');
    if (!/^\d$/.test(digit)) return;
    if (digit === cur) return toast('Та же цифра', true);
    const { data, error } = await sb.rpc('shop_edit_number', {
      p_card: c.id, p_position: pos, p_digit: digit
    });
    if (error || !data?.ok) return toast(errText(error || data.error), true);
    closeModal('m-digit');
    toast(`Цифра заменена (−${fmt(data.charged, data.currency)})`);
    await refreshShop();
  });
  openModal('m-digit');
}

/* ---------- наклейки ---------- */
function renderStickers() {
  const c = sel(); if (!c) return;
  const max = c.level === 'Platinum' ? 5 : 2;
  const placed = c.stickers || [];
  $('#sticker-note').innerHTML =
    `Размещено: <b>${placed.length}/${max}</b>. Наклейку можно перетаскивать по карте, двойной клик убирает её.`;
  $('#sticker-shop').innerHTML = stickerCatalog.map(s => `
    <div class="sticker-card">
      <div class="sticker-visual">${esc(s.image)}</div>
      <div class="sticker-name">${esc(s.name)}</div>
      <div class="sticker-price">${s.price_usd}$</div>
      <button class="btn alt" data-buy="${s.id}" ${placed.length >= max ? 'disabled' : ''}>Купить</button>
    </div>`).join('');
  $('#sticker-shop').querySelectorAll('[data-buy]').forEach(btn => {
    btn.onclick = once(async () => {
      const card = sel(); const s = stickerCatalog.find(x => x.id === btn.dataset.buy);
      const ok = await confirmDialog('Купить наклейку',
        `«${esc(s.name)}» за <b>${s.price_usd}$</b>? Она появится на карте — потом можно перетащить.`);
      if (!ok) return;
      const { data, error } = await sb.rpc('shop_buy_sticker', { p_card: card.id, p_sticker: s.id });
      if (error || !data?.ok) return toast(errText(error || data.error), true);
      toast(`Наклейка «${s.name}» куплена`);
      await refreshShop();
    });
  });

  renderStickerPreview(c);
}

function renderStickerPreview(c) {
  const wrap = $('#sticker-preview');
  wrap.innerHTML = cardHTML({ ...c, stickers: [] }); // наклейки рисуем ниже, иначе они двоятся
  const cardEl = wrap.querySelector('.bank-card');
  if (!cardEl) return;

  // интерактивные наклейки поверх
  const layer = document.createElement('div');
  layer.className = 'stickers-interactive';
  cardEl.appendChild(layer);

  (c.stickers || []).forEach((s, i) => {
    const el = document.createElement('div');
    el.className = 'sticker-drag';
    el.style.left = s.x + '%';
    el.style.top = s.y + '%';
    el.style.transform = `translate(-50%,-50%) rotate(${s.rot || 0}deg) scale(${s.scale || 1})`;
    el.textContent = s.image || '⭐';
    layer.appendChild(el);

    let dragging = false, moved = false, startX, startY, startL, startT;
    el.addEventListener('pointerdown', e => {
      dragging = true; moved = false; el.setPointerCapture(e.pointerId);
      startX = e.clientX; startY = e.clientY;
      startL = s.x; startT = s.y;
      el.style.cursor = 'grabbing';
    });
    el.addEventListener('pointermove', e => {
      if (!dragging) return;
      moved = true;
      const rect = cardEl.getBoundingClientRect();
      const dx = (e.clientX - startX) / rect.width * 100;
      const dy = (e.clientY - startY) / rect.height * 100;
      s.x = Math.max(0, Math.min(100, startL + dx));
      s.y = Math.max(0, Math.min(100, startT + dy));
      el.style.left = s.x + '%';
      el.style.top = s.y + '%';
    });
    const drop = async () => {
      if (!dragging) return;
      dragging = false; el.style.cursor = 'grab';
      if (!moved) return;
      const { data, error } = await sb.rpc('shop_move_sticker', {
        p_card: c.id, p_index: i, p_x: Number(s.x.toFixed(2)), p_y: Number(s.y.toFixed(2))
      });
      if (error || !data?.ok) toast('Не удалось сохранить место наклейки', true);
    };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);

    // удалить по двойному клику
    el.addEventListener('dblclick', once(async () => {
      const ok = await confirmDialog('Убрать наклейку',
        'Убрать наклейку с карты? Деньги не возвращаются.');
      if (!ok) return;
      const { data, error } = await sb.rpc('shop_remove_sticker', { p_card: c.id, p_index: i });
      if (error || !data?.ok) return toast(errText(error || data.error), true);
      toast('Наклейка убрана');
      await refreshShop();
    }));
  });
}

/* ---------- platinum ---------- */
function renderPlatinum() {
  const c = sel(); if (!c) return;
  const panel = $('#platinum-panel');
  if (c.level === 'Platinum') {
    panel.innerHTML = `
      <div class="platinum-active">
        <div class="platinum-badge">✦ Platinum активен</div>
        <p class="note">Номер 20 цифр · 5 наклеек · кешбек 4% · уникальные эффекты.</p>
      </div>`;
    $('#sec-effects').hidden = false;
    $('#sec-cashback').hidden = false;
    renderEffects();
    renderCashback();
  } else {
    panel.innerHTML = `
      <p class="note">Апгрейд до <b>Platinum</b> за <b>1500$</b>:</p>
      <ul class="platinum-perks">
        <li>+4 случайных цифры в номере (всего 20), их можно менять (+200$ к обычной цене)</li>
        <li>Кешбек 4% с каждой оплаты, вывод на любую свою карту</li>
        <li>5 наклеек вместо 2</li>
        <li>Доступ к уникальным эффектам (переливание, иней, неон)</li>
      </ul>
      <button class="btn" id="buy-platinum">Активировать Platinum · 1500$</button>`;
    $('#sec-effects').hidden = true;
    $('#sec-cashback').hidden = true;
    $('#buy-platinum').onclick = once(async () => {
      const card = sel();
      const ok = await confirmDialog('Активация Platinum',
        `Апгрейд «${esc(card.name)}» до Platinum за <b>1500$</b>?<br>Номер станет 20-значным (последние 4 — платиновые).`);
      if (!ok) return;
      const { data, error } = await sb.rpc('shop_buy_platinum', { p_card: card.id });
      if (error || !data?.ok) return toast(errText(error || data.error), true);
      toast(`Platinum активирован! Новый номер: ${data.number}`);
      await refreshShop();
    });
  }
}

function renderEffects() {
  const c = sel(); if (!c) return;
  const owned = new Set(c.effects || []);
  $('#effects-shop').innerHTML = effectCatalog.map(e => {
    const has = owned.has(e.id);
    return `<div class="effect-card ${has ? 'owned' : ''}">
      <div class="effect-preview fx-preview-${e.id}"></div>
      <div class="effect-name">${esc(e.name)}</div>
      <div class="effect-price">${e.price_usd}$</div>
      <button class="btn alt" data-eff="${e.id}" ${has ? 'disabled' : ''}>${has ? 'Куплено' : 'Купить'}</button>
    </div>`;
  }).join('');
  $('#effects-shop').querySelectorAll('[data-eff]').forEach(btn => {
    btn.onclick = once(async () => {
      const card = sel(); const e = effectCatalog.find(x => x.id === btn.dataset.eff);
      const ok = await confirmDialog('Купить эффект',
        `Эффект «${esc(e.name)}» за <b>${e.price_usd}$</b>?`);
      if (!ok) return;
      const { data, error } = await sb.rpc('shop_buy_effect', { p_card: card.id, p_effect: e.id });
      if (error || !data?.ok) return toast(errText(error || data.error), true);
      toast(`Эффект «${e.name}» куплен`);
      await refreshShop();
    });
  });
}

/* ---------- кешбек ---------- */
function renderCashback() {
  const c = sel(); if (!c || c.level !== 'Platinum') return;
  const bal = Number(c.cashback_balance || 0);
  const targets = cards.filter(x => x.id !== c.id);
  $('#cashback-panel').innerHTML = `
    <div class="cashback-balance">
      Накоплено: <b>${fmt(bal, c.currency)}</b>
    </div>
    ${bal > 0 && targets.length ? `
      <div class="cashback-withdraw">
        <label>Куда вывести
          <select id="cb-to">
            ${targets.map(t => `<option value="${t.id}">${esc(t.name)} ••${esc(t.number.slice(-4))} (${esc(t.currency)})</option>`).join('')}
          </select>
        </label>
        <div class="actions">
          <button class="btn" id="cb-all">Вывести всё</button>
        </div>
      </div>` : bal > 0 ? `<p class="note">Нужна ещё одна карта, чтобы вывести кешбек.</p>` : `<p class="note">Кешбек начисляется по 4% с каждой оплаты этой картой.</p>`}`;
  if (bal > 0 && targets.length) {
    $('#cb-all').onclick = once(async () => {
      const to = $('#cb-to').value;
      const { data, error } = await sb.rpc('shop_withdraw_cashback', {
        p_from: c.id, p_to: to, p_amount: null
      });
      if (error || !data?.ok) return toast(errText(error || data.error), true);
      toast(`Выведено ${fmt(data.received, data.currency)}`);
      await refreshShop();
    });
  }
}

/* ---------- общий рендер ---------- */
function renderAll() {
  renderCardSelect();
  document.querySelectorAll('.shop-section').forEach(s => { s.hidden = !cards.length; });
  if (!cards.length) return;
  renderColors();
  renderNumber();
  renderStickers();
  renderPlatinum();
}

async function refreshShop() {
  await loadCards();
  if (!cards.find(c => c.id === currentId)) currentId = cards[0]?.id ?? null;
  renderAll();
}

export async function initShop() {
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
  loadRates();
  const p = await profile();
  $('#shop-guest').hidden = !!p;
  $('#shop-app').hidden = !p;
  if (!p) { $('#login').onclick = signIn; return; }
  $('#user').innerHTML = `<div class="me">${p.avatar_url ? `<img src="${esc(p.avatar_url)}" alt="">` : ''}<span>${esc(p.username)}</span><button class="link" id="logout">Выйти</button></div>`;
  $('#logout').onclick = signOut;
  try { await Promise.all([loadCatalog(), loadCards()]); }
  catch (e) { console.error(e); return toast('Не удалось загрузить магазин. Обновите страницу.', true); }
  currentId = cards[0]?.id ?? null;
  renderAll();
}