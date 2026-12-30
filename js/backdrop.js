// Фон старого прототипа: плавающие пятна и частицы. Ни от чего не зависит.
const shapes = document.createElement('div');
shapes.className = 'floating-shapes';
shapes.setAttribute('aria-hidden', 'true');
shapes.innerHTML = '<div class="shape shape-1"></div><div class="shape shape-2"></div><div class="shape shape-3"></div>';
const canvas = document.createElement('canvas');
canvas.id = 'particles';
canvas.setAttribute('aria-hidden', 'true');
document.body.prepend(shapes, canvas);

const ctx = canvas.getContext('2d');
let w, h, dots = [];

function resize() {
  const sameWidth = w === innerWidth;
  w = canvas.width = innerWidth;
  h = canvas.height = innerHeight;
  if (sameWidth) return; // на телефоне меняется только высота, когда прячется адресная строка
  dots = Array.from({ length: w < 640 ? 40 : 100 }, () => ({
    x: Math.random() * w, y: Math.random() * h,
    vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.5) * 0.5,
    r: Math.random() * 3, color: `rgba(125,249,255,${Math.random().toFixed(2)})`
  }));
}

function paint() {
  ctx.clearRect(0, 0, w, h);
  for (const d of dots) {
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

const still = matchMedia('(prefers-reduced-motion: reduce)');
let frame = 0;
function tick() {
  for (const d of dots) {
    d.x = (d.x + d.vx + w) % w;
    d.y = (d.y + d.vy + h) % h;
  }
  paint();
  frame = requestAnimationFrame(tick);
}
function start() {
  cancelAnimationFrame(frame);
  if (still.matches) paint(); else tick();
}

resize();
start();
addEventListener('resize', () => { resize(); paint(); });
still.addEventListener('change', start);
