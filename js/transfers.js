import { sb, fmtBal } from './supabase.js?v=202612300127';
import { $, openModal, closeModal, toast, errText, refresh, once } from './ui.js?v=202612300127';
import { selected } from './cards.js?v=202612300127';
import { openReceipt } from './receipts.js?v=202612300127';

export function initTransfer() {
  document.addEventListener('click', e => {
    if (e.target.id !== 'btn-transfer') return;
    const c = selected(); if (!c) return;
    $('#f-transfer').reset();
    $('#tr-from').textContent = `С карты «${c.name}», доступно ${fmtBal(c.balance, c.currency)}`;
    openModal('m-transfer');
  });
  $('#f-transfer').onsubmit = once(async e => {
    const v = Object.fromEntries(new FormData(e.target)), c = selected();
    const { data, error } = await sb.rpc('transfer_between_cards', {
      p_from: c.id, p_to_number: v.to, p_amount: Number(v.amount), p_pin: v.pin, p_description: v.desc || null });
    if (error || !data?.ok) return toast(errText(error || data.error), true);
    closeModal('m-transfer');
    await refresh(true);
    openReceipt(data.receipt_id);
  });
}
