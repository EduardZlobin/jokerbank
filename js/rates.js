import { sb, CUR } from './supabase.js?v=202612300117';
import { profile, signIn, signOut } from './auth.js?v=202612300117';
import { $, esc } from './ui.js?v=202612300117';

// В базе у каждой валюты условное число (100 = доллар в первый день). Людям его не показываем:
// курс пары — это отношение двух таких чисел, так же считает и сам банк при переводах.
const cross = (values, from, to) => values[from] / values[to];

const ORDER = Object.keys(CUR);
const byOrder = (a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99);
const sym = c => CUR[c] || c;
const num = (n, o) => Number(n).toLocaleString('ru-RU', o);

// Мелкие курсы (рубль к доллару) показываем четырьмя значащими цифрами, иначе вышло бы 0,01.
export const fmtRate = n => n >= 10 ? num(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  : n >= 1 ? num(n, { minimumFractionDigits: 2, maximumFractionDigits: 4 })
  : num(n, { maximumSignificantDigits: 4 });

const store = {
  get: k => { try { return localStorage.getItem('jb-' + k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('jb-' + k, v); } catch { /* приватный режим */ } }
};

const groupDays = rows => {
  const days = new Map();
  for (const r of rows) {
    if (!days.has(r.day)) days.set(r.day, {});
    days.get(r.day)[r.code] = Number(r.value);
  }
  return [...days].map(([day, values]) => ({ day, values })).sort((a, b) => a.day < b.day ? -1 : 1);
};

/* ---------- строка курсов в шапке ---------- */
export async function headerRates() {
  const { data } = await sb.from('rates_history').select('day,code,value').order('day', { ascending: false }).limit(20);
  const last = groupDays(data || []).at(-1)?.values;
  if (!last) return;
  const codes = Object.keys(last).sort(byOrder);
  let to = store.get('to');
  if (!codes.includes(to)) to = codes.includes('UAH') ? 'UAH' : codes[0];
  const draw = () => {
    $('#rates').innerHTML = codes.filter(c => c !== to).map(c =>
      `<a class="rate" href="rates.html?from=${esc(c)}&to=${esc(to)}">1 ${esc(sym(c))} = <b>${fmtRate(cross(last, c, to))} ${esc(sym(to))}</b></a>`).join('') +
      `<select id="rates-to" aria-label="В какой валюте показывать курсы">${codes.map(c =>
        `<option value="${esc(c)}"${c === to ? ' selected' : ''}>в ${esc(sym(c))} ${esc(c)}</option>`).join('')}</select>
       <a class="rate-all" href="rates.html">Графики валют</a>`;
    $('#rates-to').onchange = e => { store.set('to', to = e.target.value); draw(); $('#rates-to').focus(); };
  };
  draw();
}

/* ---------- страница курсов ---------- */
const DAY = 864e5;
const time = d => Date.parse(d + 'T00:00:00Z');
const dateText = (d, o = { day: 'numeric', month: 'short' }) => new Date(time(d)).toLocaleDateString('ru-RU', { ...o, timeZone: 'UTC' });
const fullDate = d => dateText(d, { day: 'numeric', month: 'long', year: 'numeric' });

let days = [], codes = [], names = {}, from, to, period = Infinity;

async function loadHistory() {
  const size = 1000, rows = []; // сервер отдаёт не больше 1000 строк за раз
  for (let i = 0; ; i += size) {
    const { data, error } = await sb.from('rates_history').select('day,code,value').order('day').order('code').range(i, i + size - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return groupDays(rows);
  }
}

const series = (a, b) => {
  const since = period === Infinity ? -Infinity : time(days.at(-1).day) - period * DAY;
  return days.filter(d => d.values[a] && d.values[b] && time(d.day) >= since)
    .map(d => ({ day: d.day, v: cross(d.values, a, b) }));
};
const rateNow = (a, b) => cross(days.at(-1).values, a, b);

function deltaHTML(pts) {
  const pct = (pts.at(-1).v / pts[0].v - 1) * 100, flat = Math.abs(pct) < 0.005;
  return `<span class="delta ${flat ? '' : pct > 0 ? 'up' : 'down'}">${flat ? 'без изменений' :
    `${pct > 0 ? '▲ +' : '▼ −'}${num(Math.abs(pct), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`}</span>`;
}

function scale(pts, w, h, pad) {
  let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  const gap = (hi - lo) * 0.12 || hi * 0.01;
  lo -= gap; hi += gap;
  const t0 = time(pts[0].day), t1 = time(pts.at(-1).day);
  const x = p => t1 === t0 ? (pad.l + w - pad.r) / 2 : pad.l + (time(p.day) - t0) / (t1 - t0) * (w - pad.l - pad.r);
  const y = v => pad.t + (hi - v) / (hi - lo) * (h - pad.t - pad.b);
  return { lo, hi, x, y };
}
const linePath = (pts, s) => pts.map((p, i) => `${i ? 'L' : 'M'}${s.x(p).toFixed(1)},${s.y(p.v).toFixed(1)}`).join('');

function ticks(lo, hi, n) {
  const raw = (hi - lo) / n, pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(m => m * pow).find(s => s >= raw);
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)), out = [];
  for (let i = Math.ceil(lo / step); i * step <= hi; i++) out.push(i * step);
  return { out, text: v => num(v, { minimumFractionDigits: digits, maximumFractionDigits: digits }) };
}

/* большой график выбранной пары */
function drawChart() {
  const box = $('#chart'), pts = series(from, to);
  const w = Math.max(280, box.clientWidth), h = w < 520 ? 240 : 320;
  const pad = { t: 14, r: 16, b: 30, l: 0 };
  const s = scale(pts, w, h, pad), tk = ticks(s.lo, s.hi, 6);
  pad.l = Math.max(...tk.out.map(v => tk.text(v).length)) * 7.4 + 14;
  const long = time(pts.at(-1).day) - time(pts[0].day) > 300 * DAY;
  // подписи дат через равное число дней, считая от последнего
  const every = Math.ceil(pts.length / Math.max(2, Math.floor((w - pad.l) / (long ? 120 : 84))));
  const marks = pts.map((_, i) => i).filter(i => (pts.length - 1 - i) % every === 0);
  const last = pts.at(-1), base = h - pad.b, line = linePath(pts, s);
  box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" tabindex="0" role="img"
      aria-label="График ${esc(from)} к ${esc(to)}. Сейчас ${fmtRate(last.v)}. Стрелки влево и вправо переключают дни.">
    <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#7df9ff" stop-opacity=".2"/><stop offset="1" stop-color="#7df9ff" stop-opacity="0"/></linearGradient></defs>
    ${tk.out.map(v => `<line class="gridline" x1="${pad.l}" x2="${w - pad.r}" y1="${s.y(v)}" y2="${s.y(v)}"/><text class="tick" x="${pad.l - 10}" y="${s.y(v) + 4}" text-anchor="end">${tk.text(v)}</text>`).join('')}
    ${marks.map((i, k) => `<text class="tick" x="${s.x(pts[i])}" y="${h - 8}" text-anchor="${pts.length === 1 ? 'middle' : pts[i] === pts[0] ? 'start' : k === marks.length - 1 ? 'end' : 'middle'}">${dateText(pts[i].day, long ? { month: 'short', year: '2-digit' } : undefined)}</text>`).join('')}
    <path d="${line}L${s.x(last)},${base}L${s.x(pts[0])},${base}Z" fill="url(#fill)"/>
    <path class="line" d="${line}"/>
    <line class="cross" y1="${pad.t}" y2="${base}" hidden/>
    <circle class="dot" r="5" cx="${s.x(last)}" cy="${s.y(last.v)}"/>
  </svg><div class="tip" hidden></div>`;
  const svg = box.querySelector('svg'), hair = box.querySelector('.cross'), dot = box.querySelector('.dot'), tip = box.querySelector('.tip');
  let at = pts.length - 1;
  const show = i => {
    at = Math.max(0, Math.min(pts.length - 1, i));
    const p = pts[at], x = s.x(p);
    hair.setAttribute('x1', x); hair.setAttribute('x2', x); hair.removeAttribute('hidden');
    dot.setAttribute('cx', x); dot.setAttribute('cy', s.y(p.v));
    tip.innerHTML = `<b>${fmtRate(p.v)} ${esc(sym(to))}</b><span>${fullDate(p.day)}</span>`;
    tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth, x - tip.offsetWidth / 2)) + 'px';
    tip.style.top = (s.y(p.v) > tip.offsetHeight + 24 ? s.y(p.v) - tip.offsetHeight - 14 : s.y(p.v) + 16) + 'px';
  };
  const hide = () => {
    hair.setAttribute('hidden', ''); tip.hidden = true; at = pts.length - 1;
    dot.setAttribute('cx', s.x(last)); dot.setAttribute('cy', s.y(last.v));
  };
  svg.onpointermove = svg.onpointerdown = e => {
    const mx = e.clientX - svg.getBoundingClientRect().left;
    show(pts.reduce((b, p, i) => Math.abs(s.x(p) - mx) < Math.abs(s.x(pts[b]) - mx) ? i : b, 0));
  };
  svg.onpointerleave = hide;
  svg.onfocus = () => { if (svg.matches(':focus-visible')) show(at); };
  svg.onblur = hide;
  svg.onkeydown = e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); show(at + step); }
  };

  const vs = pts.map(p => p.v);
  $('#stats').innerHTML = [['Минимум', Math.min(...vs)], ['Максимум', Math.max(...vs)], ['В начале', vs[0]]]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${fmtRate(v)} ${esc(sym(to))}</dd></div>`).join('') +
    `<div><dt>Изменение</dt><dd>${deltaHTML(pts)}</dd></div>`;
  $('#days').innerHTML = [...pts].reverse().map(p => `<tr><td>${fullDate(p.day)}</td><td>${fmtRate(p.v)} ${esc(sym(to))}</td></tr>`).join('');
}

/* карточка с маленьким графиком для каждой валюты */
function drawCards() {
  $('#cards-note').textContent = `Цена в валюте ${sym(to)} ${to}, а сама ${sym(to)} ${to} — в ${sym(from)} ${from}. Нажмите на карточку, чтобы открыть большой график.`;
  $('#currency-cards').innerHTML = codes.map(c => {
    // саму валюту цены сравнивать с собой бессмысленно, поэтому берём вторую валюту пары
    const q = c === to ? from : to, pts = series(c, q);
    const W = 260, H = 72, s = scale(pts, W, H, { t: 6, r: 6, b: 6, l: 6 }), last = pts.at(-1);
    return `<button class="cur-card" data-from="${esc(c)}" data-to="${esc(q)}" aria-pressed="${c === from && q === to}">
      <span class="cur-top"><span><i>${esc(sym(c))}</i> ${esc(names[c] || c)}</span>${deltaHTML(pts)}</span>
      <span class="cur-rate">1 ${esc(c)} = <b>${fmtRate(last.v)} ${esc(q)}</b></span>
      <svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><path class="line" d="${linePath(pts, s)}"/><circle class="dot" r="4" cx="${s.x(last)}" cy="${s.y(last.v)}"/></svg>
    </button>`;
  }).join('');
  document.querySelectorAll('.cur-card').forEach(b => b.onclick = () => {
    setPair(b.dataset.from, b.dataset.to);
    $('#pair').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
}

function drawPeriods() {
  const span = (time(days.at(-1).day) - time(days[0].day)) / DAY;
  const list = [[7, 'Неделя'], [30, 'Месяц'], [365, 'Год']].filter(([n]) => n < span).concat([[Infinity, 'Всё время']]);
  $('#periods').innerHTML = list.map(([n, t]) => `<button data-n="${n}" aria-pressed="${n === period}">${t}</button>`).join('');
  document.querySelectorAll('#periods button').forEach(b => b.onclick = () => {
    period = Number(b.dataset.n);
    document.querySelectorAll('#periods button').forEach(x => x.setAttribute('aria-pressed', x === b));
    drawChart(); drawCards();
  });
}

/* ---------- конвертер ---------- */
const parse = s => { const t = s.replace(/\s/g, '').replace(',', '.'); return /^\d*\.?\d*$/.test(t) && /\d/.test(t) ? Number(t) : NaN; };
const amount = n => !Number.isFinite(n) ? '' : n && n < 1 ? num(n, { maximumSignificantDigits: 4 }) : num(n, { maximumFractionDigits: 2 });
let typed = 'from'; // какое поле заполнил человек, второе считаем от него

function convert() {
  const a = $('#amount-from'), b = $('#amount-to'), r = rateNow(from, to);
  if (typed === 'from') b.value = amount(parse(a.value) * r);
  else a.value = amount(parse(b.value) / r);
}

function setPair(f, t) {
  if (f === t) [f, t] = [to, from]; // выбрали ту же валюту — меняем местами
  from = f; to = t;
  store.set('from', from); store.set('to', to);
  history.replaceState(null, '', `?from=${from}&to=${to}`);
  $('#cur-from').value = from; $('#cur-to').value = to;
  $('#rate-small').textContent = `1 ${names[from] || from} =`;
  $('#rate-big').textContent = `${fmtRate(rateNow(from, to))} ${sym(to)}`;
  $('#rate-back').textContent = `1 ${sym(to)} = ${fmtRate(rateNow(to, from))} ${sym(from)} · курс на ${fullDate(days.at(-1).day)}`;
  $('#chart-title').textContent = `${from} к ${to}`;
  convert(); drawChart(); drawCards();
}

async function initUser() {
  const p = await profile();
  $('#user').innerHTML = `<div class="me">${p?.avatar_url ? `<img src="${esc(p.avatar_url)}" alt="">` : ''}
    ${p ? `<span>${esc(p.username)}</span><a class="btn alt nav" href="./">Кабинет</a><a class="btn alt nav" href="shop.html">Магазин</a><button class="link" id="logout">Выйти</button>`
        : '<a class="btn alt nav" href="./">Главная</a><button class="btn nav" id="login">Войти</button>'}</div>`;
  if (p) $('#logout').onclick = signOut; else $('#login').onclick = signIn;
}

export async function initRates() {
  initUser().catch(console.error);
  try {
    const [h, c] = await Promise.all([loadHistory(), sb.from('currencies').select('code,name')]);
    days = h;
    names = Object.fromEntries((c.data || []).map(x => [x.code, x.name]));
  } catch (e) {
    console.error(e);
    $('#rates-status').textContent = 'Не удалось загрузить курсы. Обновите страницу.';
    return;
  }
  codes = Object.keys(days.at(-1)?.values || {}).sort(byOrder);
  if (codes.length < 2) { $('#rates-status').textContent = 'Курсов пока нет, загляните позже.'; return; }

  const q = new URLSearchParams(location.search), pick = (...v) => v.find(x => codes.includes(x));
  to = pick(q.get('to'), store.get('to'), 'UAH', codes[1]);
  from = [q.get('from'), store.get('from'), 'USD', ...codes].find(x => codes.includes(x) && x !== to);

  const options = codes.map(c => `<option value="${esc(c)}">${esc(sym(c))} ${esc(c)} — ${esc(names[c] || c)}</option>`).join('');
  $('#cur-from').innerHTML = $('#cur-to').innerHTML = options;
  $('#cur-from').onchange = e => setPair(e.target.value, to);
  $('#cur-to').onchange = e => setPair(from, e.target.value);
  $('#swap').onclick = () => setPair(to, from);
  $('#amount-from').oninput = () => { typed = 'from'; convert(); };
  $('#amount-to').oninput = () => { typed = 'to'; convert(); };
  $('#rates-status').hidden = true;
  $('#rates-app').hidden = false;
  drawPeriods();
  setPair(from, to);
  let width = $('#chart').clientWidth;
  new ResizeObserver(() => { const n = $('#chart').clientWidth; if (n !== width) { width = n; drawChart(); } }).observe($('#chart'));
}
