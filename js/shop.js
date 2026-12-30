import { sb, fmt, fmtBal, CUR } from './supabase.js?v=202612301345';
import { profile, signIn, signOut } from './auth.js?v=202612301345';
import { esc, $, openModal, closeModal, toast, errText, once } from './ui.js?v=202612301345';
import { cards, loadCards, cardHTML, isImg, stickerFace, stickerStyle } from './cards.js?v=202612301345';

let currentId = null;
let stickerCatalog = [];
let effectCatalog = [];
let upgrades = [];         // во что превращаются наклейки и с каким шансом
let inventory = [];        // { sticker_id, qty }
const looks = { pattern: { items: [], owned: new Set() }, layout: { items: [], owned: new Set() } };
const sticker = id => stickerCatalog.find(s => s.id === id);

const sel = () => cards.find(c => c.id === currentId) || cards[0] || null;

import { headerRates } from './rates.js?v=202612301345';

async function loadCatalog() {
  const res = await Promise.all([
    sb.from('stickers').select('*').order('price_usd'), // вместе с неактивными: они бывают в инвентаре
    sb.from('card_effects').select('*').eq('active', true).order('price_usd'),
    sb.from('sticker_upgrades').select('*').order('weight', { ascending: false }),
    sb.from('card_layouts').select('*').order('sort'),
    sb.from('card_patterns').select('*').order('sort')
  ]);
  const bad = res.find(r => r.error);
  if (bad) throw bad.error;
  [stickerCatalog, effectCatalog, upgrades, looks.layout.items, looks.pattern.items] = res.map(r => r.data);
}

async function loadOwned() {
  const [inv, lay, pat] = await Promise.all([
    sb.from('user_stickers').select('sticker_id,qty'),
    sb.from('user_layouts').select('layout_id'),
    sb.from('user_patterns').select('pattern_id')
  ]);
  const error = inv.error || lay.error || pat.error;
  if (error) throw error;
  inventory = inv.data;
  looks.layout.owned = new Set(lay.data.map(x => x.layout_id));
  looks.pattern.owned = new Set(pat.data.map(x => x.pattern_id));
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
       ${esc(c.name)} ${CUR[c.currency] || ''} ${c.level === 'Platinum' ? '✦' : ''}${c.blocked ? ' 🔒' : ''}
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

/* ---------- узоры и расположение: купленное подходит ко всем своим картам ---------- */
const LOOKS = {
  pattern: { box: '#pattern-shop', rpc: 'card_set_pattern', arg: 'p_pattern', buy: 'Купить узор', it: 'Он', name: 'Узор', done: ['куплен', 'выбран'] },
  layout: { box: '#layout-shop', rpc: 'card_set_layout', arg: 'p_layout', buy: 'Купить расположение', it: 'Оно', name: 'Расположение', done: ['куплено', 'выбрано'] }
};

function renderLook(kind) {
  const c = sel(), t = LOOKS[kind], { items, owned } = looks[kind], box = $(t.box);
  const has = l => Number(l.price_usd) === 0 || owned.has(l.id);
  box.innerHTML = items.filter(l => l.active || has(l)).map(l => {
    const on = c[kind] === l.id;
    return `<div class="layout-tile ${on ? 'active' : ''}">
      <div class="layout-mini" aria-hidden="true">${cardHTML({ ...c, [kind]: l.id, stickers: [], effects: [], blocked: false })}</div>
      <div class="sticker-name">${esc(l.name)}</div>
      <button class="btn alt" data-${kind}="${esc(l.id)}" ${on ? 'disabled' : ''}>${on ? 'Выбрано' : has(l) ? 'Поставить' : `Купить · ${Number(l.price_usd)}$`}</button>
    </div>`;
  }).join('');
  box.querySelectorAll('button[data-' + kind + ']').forEach(btn => {
    btn.onclick = once(async () => {
      const card = sel(), l = items.find(x => x.id === btn.dataset[kind]), buy = !has(l);
      if (buy && !await confirmDialog(t.buy,
        `«${esc(l.name)}» за <b>${Number(l.price_usd)}$</b>? ${t.it} сразу встанет на карту «${esc(card.name)}» и подойдёт к остальным вашим картам.`)) return;
      const { data, error } = await sb.rpc(t.rpc, { p_card: card.id, [t.arg]: l.id, p_buy: buy });
      if (error || !data?.ok) return toast(errText(error || data.error), true);
      toast(`${t.name} «${l.name}» ` + (Number(data.charged) ? `${t.done[0]} (−${fmt(data.charged, data.currency)})` : t.done[1]));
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
    `Размещено: <b>${placed.length}/${max}</b>. ${placed.length ? 'Нажмите на наклейку на карте: тяните её, чтобы переместить, ↻ вращает, ⤡ меняет размер, ✕ возвращает в инвентарь.' : 'Купленные наклейки лежат в инвентаре, оттуда их можно клеить на любую карту.'}`;
  $('#sticker-shop').innerHTML = stickerCatalog.filter(s => s.active).map(s => `
    <div class="sticker-card">
      <div class="sticker-visual">${stickerFace(s.image)}</div>
      <div class="sticker-name">${esc(s.name)}</div>
      <div class="sticker-price">${s.price_usd}$</div>
      <button class="btn alt" data-buy="${s.id}">Купить</button>
    </div>`).join('');
  $('#sticker-shop').querySelectorAll('[data-buy]').forEach(btn => {
    btn.onclick = once(async () => {
      const card = sel(); const s = stickerCatalog.find(x => x.id === btn.dataset.buy);
      const ok = await confirmDialog('Купить наклейку',
        `«${esc(s.name)}» за <b>${s.price_usd}$</b>? Она попадёт в инвентарь.`);
      if (!ok) return;
      const { data, error } = await sb.rpc('shop_buy_sticker', { p_card: card.id, p_sticker: s.id });
      if (error || !data?.ok) return toast(errText(error || data.error), true);
      toast(`Наклейка «${s.name}» в инвентаре`);
      await refreshShop();
    });
  });

  renderInventory(c, placed.length >= max);
  renderStickerPreview(c);
}

/* ---------- инвентарь ---------- */
function renderInventory(c, full) {
  const box = $('#inventory');
  const items = inventory.map(i => ({ ...sticker(i.sticker_id), qty: i.qty })).filter(s => s.id)
    .sort((a, b) => b.price_usd - a.price_usd);
  box.innerHTML = items.map(s => `
    <div class="sticker-card">
      <div class="sticker-visual">${stickerFace(s.image)}</div>
      <div class="sticker-name">${esc(s.name)}</div>
      <div class="sticker-price">${Number(s.qty)} шт.</div>
      <button class="btn alt" data-place="${esc(s.id)}" ${full ? 'disabled title="На карте нет места"' : ''}>На карту</button>
      ${s.upgrade_price_usd ? `<button class="btn" data-upgrade="${esc(s.id)}">Улучшить ${Number(s.upgrade_price_usd)}$</button>` : ''}
    </div>`).join('') || '<p class="note empty-inv">Пока пусто. Купите наклейку или снимите её с карты.</p>';
  box.querySelectorAll('[data-place]').forEach(b => { b.onclick = once(() => placeSticker(b.dataset.place)); });
  box.querySelectorAll('[data-upgrade]').forEach(b => { b.onclick = once(() => upgradeSticker(b.dataset.upgrade)); });
}

async function placeSticker(id) {
  const card = sel();
  const { data, error } = await sb.rpc('sticker_place', { p_card: card.id, p_sticker: id });
  if (error || !data?.ok) return toast(errText(error || data.error), true);
  picked = { card: card.id, index: data.index };
  await refreshShop();
  $('#sticker-preview').scrollIntoView({ block: 'center', behavior: 'smooth' });
}

async function upgradeSticker(id) {
  const card = sel(), s = sticker(id), ways = upgrades.filter(u => u.from_id === id).sort((a, b) => b.weight - a.weight);
  const total = ways.reduce((n, u) => n + u.weight, 0);
  const ok = await confirmDialog(`Улучшить: ${s.name}`,
    `За <b>${Number(s.upgrade_price_usd)}$</b> с карты «${esc(card.name)}» наклейка превратится в одну случайную:
     <span class="odds">${ways.map(u => { const t = sticker(u.to_id); return t ? `<span title="${esc(t.name)}">${stickerFace(t.image)}<em>${esc(t.name.replace(`${s.name} · `, ''))}</em><b>${(u.weight / total * 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%</b></span>` : ''; }).join('')}</span>`);
  if (!ok) return;
  const { data, error } = await sb.rpc('sticker_upgrade', { p_card: card.id, p_sticker: id });
  if (error || !data?.ok) return toast(errText(error || data.error), true);
  await refreshShop();
  $('#prize').innerHTML = `<div class="face">${stickerFace(data.image)}</div><b>${esc(data.name)}</b>`;
  const place = $('#prize-place');
  place.disabled = (sel().stickers || []).length >= (sel().level === 'Platinum' ? 5 : 2);
  place.title = place.disabled ? 'На карте нет места' : '';
  place.onclick = once(async () => { closeModal('m-prize'); await placeSticker(data.sticker); });
  openModal('m-prize');
}

let picked = null;                 // { card, index } выбранной наклейки
let saving = Promise.resolve();    // сохранения идут по очереди, чтобы старое не перезаписало новое

function saveSticker(card, index, s) {
  const args = { p_card: card, p_index: index, p_x: s.x, p_y: s.y, p_rot: s.rot || 0, p_scale: s.scale || 1 };
  saving = saving.then(async () => {
    const { data, error } = await sb.rpc('shop_transform_sticker', args);
    if (error || !data?.ok) toast('Не удалось сохранить наклейку: ' + errText(error || data.error), true);
  }).catch(e => { console.error(e); toast('Не удалось сохранить наклейку', true); });
}

function renderStickerPreview(c) {
  const wrap = $('#sticker-preview');
  wrap.innerHTML = `<div class="sticker-stage">${cardHTML(c)}<div class="stickers-interactive"></div></div>`;
  const layer = wrap.querySelector('.stickers-interactive');
  const faces = wrap.querySelectorAll('.sticker');
  const boxes = [];
  if (picked && (picked.card !== c.id || !c.stickers?.[picked.index])) picked = null;

  const pick = i => {
    picked = i === null ? null : { card: c.id, index: i };
    boxes.forEach((b, n) => b.classList.toggle('picked', n === i));
  };
  // клик мимо наклеек снимает выделение
  wrap.onpointerdown = e => { if (!e.target.closest('.sticker-box')) pick(null); };

  (c.stickers || []).forEach((s, i) => {
    s.x = Number(s.x); s.y = Number(s.y); s.rot = Number(s.rot) || 0; s.scale = Number(s.scale) || 1;
    const box = document.createElement('div');
    box.className = 'sticker-box' + (isImg(s.image) ? ' img' : '');
    box.innerHTML = `<button type="button" class="st-h st-del" title="Убрать" aria-label="Убрать наклейку">✕</button>
      <span class="st-h st-rot" title="Вращать">↻</span>
      <span class="st-h st-size" title="Размер">⤡</span>`;
    layer.append(box);
    boxes.push(box);

    const draw = () => {
      faces[i].style.cssText = stickerStyle(s);
      box.style.cssText = `left:${s.x}%;top:${s.y}%;--k:${s.scale};transform:translate(-50%,-50%) rotate(${s.rot}deg)`;
    };
    draw();

    let act = null;
    box.onpointerdown = e => {
      if (act || e.button || e.target.closest('.st-del')) return;
      e.preventDefault();
      pick(i);
      const area = layer.getBoundingClientRect();
      const cx = area.left + area.width * s.x / 100, cy = area.top + area.height * s.y / 100;
      act = {
        mode: e.target.closest('.st-rot') ? 'rot' : e.target.closest('.st-size') ? 'size' : 'move',
        id: e.pointerId, area, cx, cy, px: e.clientX, py: e.clientY,
        angle: Math.atan2(e.clientY - cy, e.clientX - cx), dist: Math.hypot(e.clientX - cx, e.clientY - cy) || 1,
        from: { ...s }, moved: false
      };
      box.setPointerCapture(e.pointerId);
    };
    box.onpointermove = e => {
      if (!act || e.pointerId !== act.id) return;
      const { area, cx, cy, from } = act;
      act.moved = true;
      const lim = (v, a, b) => Math.max(a, Math.min(b, v));
      if (act.mode === 'move') {
        s.x = lim(from.x + (e.clientX - act.px) / area.width * 100, 0, 100);
        s.y = lim(from.y + (e.clientY - act.py) / area.height * 100, 0, 100);
      } else if (act.mode === 'rot') {
        s.rot = (from.rot + (Math.atan2(e.clientY - cy, e.clientX - cx) - act.angle) * 180 / Math.PI) % 360;
      } else {
        s.scale = lim(from.scale * Math.hypot(e.clientX - cx, e.clientY - cy) / act.dist, 0.5, 3);
      }
      draw();
    };
    const drop = e => {
      if (!act || e.pointerId !== act.id) return;
      const { moved } = act;
      act = null;
      if (moved) saveSticker(c.id, i, s);
    };
    box.onpointerup = drop;
    box.onpointercancel = drop;

    box.querySelector('.st-del').onclick = once(async () => {
      const ok = await confirmDialog('Убрать наклейку', 'Снять наклейку с карты? Она вернётся в инвентарь.');
      if (!ok) return;
      await saving;
      const { data, error } = await sb.rpc('shop_remove_sticker', { p_card: c.id, p_index: i });
      if (error || !data?.ok) return toast(errText(error || data.error), true);
      picked = null;
      toast('Наклейка в инвентаре');
      await refreshShop();
    });
  });
  if (picked) pick(picked.index);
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
      Накоплено: <b>${fmtBal(bal, c.currency)}</b>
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
  $('#shop-blocked').hidden = !sel().blocked;
  renderColors();
  renderLook('pattern');
  renderLook('layout');
  renderNumber();
  renderStickers();
  renderPlatinum();
}

async function refreshShop() {
  await saving;
  await Promise.all([loadCards(), loadOwned()]);
  if (!cards.find(c => c.id === currentId)) currentId = cards[0]?.id ?? null;
  renderAll();
}

export async function initShop() {
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
  headerRates();
  const p = await profile();
  $('#shop-guest').hidden = !!p;
  $('#shop-app').hidden = !p;
  if (!p) { $('#login').onclick = signIn; return; }
  $('#user').innerHTML = `<div class="me">${p.avatar_url ? `<img src="${esc(p.avatar_url)}" alt="">` : ''}<span>${esc(p.username)}</span><button class="link" id="logout">Выйти</button></div>`;
  $('#logout').onclick = signOut;
  try { await Promise.all([loadCatalog(), loadCards(), loadOwned()]); }
  catch (e) { console.error(e); return toast('Не удалось загрузить магазин. Обновите страницу.', true); }
  currentId = cards[0]?.id ?? null;
  renderAll();
}