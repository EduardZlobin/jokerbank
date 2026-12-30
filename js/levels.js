import { sb, fmt, fmtBal } from './supabase.js?v=202612301321';
import { $, esc, openModal, closeModal, toast, errText, refresh, once } from './ui.js?v=202612301321';
import { selected } from './cards.js?v=202612301321';

const usd = n => '$' + Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 0 });
const bar = (title, value, goal, text) => {
  const pct = goal > 0 ? Math.min(100, value / goal * 100) : 100;
  return `<div class="lvl-bar ${pct >= 100 ? 'full' : ''}">
    <div class="lvl-bar-head"><span>${title}</span><b>${text}</b></div>
    <div class="lvl-track" role="progressbar" aria-label="${title}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(pct)}"><i style="width:${pct}%"></i></div></div>`;
};

function ladder(info, rank) {
  return `<ol class="lvl-list">${info.levels.map((l, i) => `<li class="${i < rank ? 'done' : i === rank ? 'now' : ''}">
      <span class="lvl-dot level-${esc(l.level.toLowerCase())}">${esc(l.level[0])}</span>
      <span class="lvl-name"><b>${esc(l.level)}</b><small>${i ? `${Number(l.need_count)} операций на ${usd(l.need_usd)}` : 'Начальный уровень'}</small></span>
      <span class="lvl-state">${i < rank ? '✓' : i === rank ? 'сейчас' : usd(l.price_usd)}</span></li>`).join('')}</ol>`;
}

export async function openLevel() {
  const c = selected(), body = $('#level-body');
  if (!c) return;
  body.innerHTML = '<p class="note">Загрузка…</p>';
  openModal('m-level');
  const { data: info, error } = await sb.rpc('card_level_info', { p_card: c.id });
  if (c.id !== selected()?.id) return;
  if (error) { body.innerHTML = `<p class="note">${esc(errText(error))}</p>`; return; }

  const rank = info.levels.findIndex(l => l.level === info.level);
  if (rank < 0) { // Platinum стоит отдельно от этих уровней
    body.innerHTML = `<p>У карты «${esc(c.name)}» статус <b>${esc(info.level)}</b>. Улучшений для него пока нет.</p>`;
    return;
  }
  const next = info.levels[rank + 1];
  if (!next) {
    body.innerHTML = `<p>У карты «${esc(c.name)}» максимальный уровень <b>${esc(info.level)}</b>.</p>${ladder(info, rank)}`;
    return;
  }
  const count = Number(info.count), sum = Number(info.usd), needCount = Number(next.need_count), needUsd = Number(next.need_usd);
  const ready = count >= needCount && sum >= needUsd;
  body.innerHTML = `<p class="note">Карта «${esc(c.name)}»: ${esc(info.level)} → <b>${esc(next.level)}</b></p>
    ${bar('Операции', count, needCount, `${count} из ${needCount}`)}
    ${bar('Сумма операций', sum, needUsd, `${usd(Math.floor(sum))} из ${usd(needUsd)}`)}
    <button class="btn lvl-up" id="btn-level-up" ${ready ? '' : 'disabled'}>Улучшить до ${esc(next.level)} · ${usd(next.price_usd)}</button>
    <p class="note" id="lvl-cost">${ready ? '' : 'Кнопка включится, когда обе полосы заполнятся.'}</p>
    ${ladder(info, rank)}
    <p class="note">Считаются оплаты, покупки в магазине и переводы другим людям с этой карты за всё время. Переводы между своими картами и плата за уровень не считаются.</p>`;
  $('#btn-level-up').onclick = once(async () => {
    const { data, error } = await sb.rpc('card_level_up', { p_card: c.id });
    if (error || !data?.ok) return toast(errText(error || data.error), true);
    closeModal('m-level');
    toast(`Уровень карты: ${data.level} (−${fmt(data.charged, data.currency)})`);
    await refresh(true);
  });
  if (ready && c.currency !== 'USD') {
    const { data } = await sb.rpc('quote_amount', { p_card: c.id, p_currency: 'USD', p_amount: next.price_usd });
    const el = $('#lvl-cost');
    if (data && el && c.id === selected()?.id) el.textContent = `Спишется ${fmt(data.sent, data.currency)}, на карте ${fmtBal(c.balance, c.currency)}.`;
  }
}
