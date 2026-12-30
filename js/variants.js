// Улучшенные наклейки: та же картинка, перекрашенная по яркости.
// В базе у них адрес с пометкой, например img/stickers/ace.png#gold или ⭐#gold.
// Цвета в каждой строке идут от тёмных мест картинки к светлым.
const RAMPS = {
  ruby:     ['#2a0008', '#a1001f', '#ff2d4d', '#ff9aa6', '#ffffff'],
  emerald:  ['#00210f', '#00713a', '#12c46b', '#8df5bd', '#ffffff'],
  sapphire: ['#020c33', '#0b3fb8', '#2f86ff', '#a3d0ff', '#ffffff'],
  amethyst: ['#1a0433', '#6418b8', '#a855f7', '#dcb8ff', '#ffffff'],
  gold:     ['#331600', '#a85f00', '#f5b301', '#ffe37a', '#fffbe6'],
  ice:      ['#0d3a52', '#3fa3c9', '#93e0f5', '#d6f7ff', '#ffffff'],
  neon:     ['#0b0220', '#2b0a6b', '#ff1fc0', '#29f3ff', '#eaffff'],
  holo:     ['#1b1464', '#c026d3', '#ff8a3d', '#5ef7c0', '#ffffff']
};
const channel = (stops, i) => stops.map(c => (parseInt(c.slice(1 + i * 2, 3 + i * 2), 16) / 255).toFixed(3)).join(' ');
const GRAY = '.3 .45 .25 0 0 '.repeat(3) + '0 0 0 1 0';

const defs = document.createElement('div');
defs.setAttribute('aria-hidden', 'true');
defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
defs.innerHTML = `<svg width="0" height="0">${Object.entries(RAMPS).map(([id, stops]) =>
  `<filter id="sv-${id}" color-interpolation-filters="sRGB"><feColorMatrix values="${GRAY}"/><feComponentTransfer>${
    ['R', 'G', 'B'].map((c, i) => `<feFunc${c} type="table" tableValues="${channel(stops, i)}"/>`).join('')}</feComponentTransfer></filter>`).join('')}</svg>`;
document.body.append(defs);

// 'ace.png#gold' → ['ace.png', 'gold']
export function splitImage(v) {
  const [src, variant] = String(v || '').split('#');
  return [src, variant in RAMPS ? variant : ''];
}
