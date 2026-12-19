import { sb, fmt } from './supabase.js';
import { signIn } from './auth.js';
import { esc, errText } from './ui.js';

const reqId = new URLSearchParams(location.search).get('request');

export async function initPay() {
  const root = document.getElementById('pay');
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    root.innerHTML = '<p>Войдите, чтобы подтвердить платёж.</p><button class="btn" id="login">Войти через Discord</button>';
    return (document.getElementById('login').onclick = signIn);
  }
  const { data: r } = await sb.from('payment_requests').select('*').eq('id', reqId).maybeSingle();
  if (!r) return (root.textContent = 'Запрос не найден или адресован другому аккаунту.');
  if (r.status !== 'pending') return (root.innerHTML = `<p>Статус запроса: <b>${esc(r.status)}</b>${r.receipt_id ? ', чек ' + esc(r.receipt_id) : ''}.</p>`);
  const { data: cards } = await sb.from('cards').select('id,name,number,currency,balance');
  if (!cards?.length) return (root.innerHTML = '<p>У вас нет карт. <a href="./" style="color:var(--lemon)">Создайте карту в JokerBank</a>.</p>');

  root.innerHTML = `<p><b>${esc(r.merchant_name)}</b> просит <b>${esc(fmt(r.amount, r.currency))}</b><br><span class="note">${esc(r.description || '')} · заказ ${esc(r.external_ref)}</span></p>
    <label>Карта<select id="card">${cards.map(c => `<option value="${c.id}">${esc(c.name)} ••${esc(c.number.slice(-4))} — ${esc(fmt(c.balance, c.currency))}</option>`).join('')}</select></label>
    <p id="quote" class="note"></p>
    <label>PIN карты<input id="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></label>
    <div class="modal-actions"><button class="btn alt" id="no">Отклонить</button><button class="btn" id="yes">Оплатить</button></div><p id="msg"></p>`;
  const $ = s => document.querySelector(s);
  const quote = async () => {
    const { data } = await sb.rpc('quote_amount', { p_card: $('#card').value, p_currency: r.currency, p_amount: r.amount });
    if (data) $('#quote').textContent = `Спишется: ${fmt(data.sent, data.currency)}` +
      (data.fee_percent ? ` (комиссия ${data.fee_percent}% = ${fmt(data.fee, data.currency)}, курс ${Number(data.rate).toFixed(4)})` : ' (без комиссии)');
  };
  $('#card').onchange = quote; quote();
  $('#yes').onclick = async () => {
    const { data, error } = await sb.rpc('payment_pay', { p_request: r.id, p_card: $('#card').value, p_pin: $('#pin').value });
    if (error || !data?.ok) $('#msg').textContent = errText(error || data.error);
    else root.innerHTML = `<p>Оплачено. Чек <b>${esc(data.receipt_id)}</b>. Можно вернуться на сайт.</p>`;
  };
  $('#no').onclick = async () => { await sb.rpc('payment_decline', { p_request: r.id }); root.innerHTML = '<p>Платёж отклонён.</p>'; };
}
