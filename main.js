import { startInk } from './ink.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

startInk(document.querySelector('.hero'), calm);

/* ---------- Work: names drive one picture, which swaps square by square ---------- */

// shortcut: images load from weareimpulse.com, move them into this project before launch
const UPLOADS = 'https://www.weareimpulse.com/wp-content/uploads/';
const PROJECTS = [
  ['Heritage Wealth Solutions', 'Branding, design, web', 'heritage', '2026/02/Heritage-768x768.jpg'],
  ['Roost Coffee', 'Digital, web', 'roost-coffee', '2025/12/Roost-1-768x768.jpg'],
  ['Demon Conversions', 'Digital, web', 'demon-conversions', '2025/07/Demon-768x768.jpg'],
  ['Slice by TIP', 'Branding, design, digital, web', 'slice-by-tip', '2024/10/Slice-768x768.jpg'],
  ['Wonder Learning Partnership', 'Branding, design, digital, web', 'wonder-learning-partnership', '2024/10/Wonder-13-768x768.jpg'],
  ['Premote', 'Branding, design, digital, web', 'premote', '2024/09/Premote-768x768.jpg'],
  ['Integrated Utility Services', 'Digital, web', 'integrated-utility-services', '2024/05/IUS-10-768x768.jpg'],
  ['NASS Schools', 'Design, hosting, web', 'nass-schools', '2024/03/Nass-4-768x768.jpg'],
];

const list = document.querySelector('.work ul');
const frame = document.querySelector('.frame');
const pen = frame.getContext('2d');
const items = PROJECTS.map(([name, kind, slug, src]) => {
  const li = document.createElement('li');
  li.innerHTML = `<a href="https://www.weareimpulse.com/portfolio/${slug}/"><strong>${name}</strong><span>${kind}</span></a>`;
  list.append(li);
  const img = new Image();
  img.src = UPLOADS + src;
  return { li, img };
});

const CELLS = 12;
const order = Array.from({ length: CELLS * CELLS }, (_, i) => i).sort(() => Math.random() - .5);
let current = -1, swap = 0;

function paintCell(img, cell) {
  const { width: w, height: h } = frame;
  const col = cell % CELLS, row = Math.floor(cell / CELLS);
  const x = Math.floor(col * w / CELLS), y = Math.floor(row * h / CELLS);
  const cw = Math.floor((col + 1) * w / CELLS) - x, ch = Math.floor((row + 1) * h / CELLS) - y;
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight); // cover
  const ox = (img.naturalWidth - w / scale) / 2, oy = (img.naturalHeight - h / scale) / 2;
  pen.drawImage(img, ox + x / scale, oy + y / scale, cw / scale, ch / scale, x, y, cw, ch);
}

async function show(index, instant = calm) {
  if (index === current && !instant) return;
  items[current]?.li.classList.remove('on');
  current = index;
  const { li, img } = items[index];
  li.classList.add('on');
  const mine = ++swap;
  try { await img.decode(); } catch { return; } // picture missing: keep the last one
  if (mine !== swap) return;
  let done = 0;
  const start = performance.now();
  (function step(now) {
    if (mine !== swap) return;
    const until = instant ? order.length : Math.min(order.length, Math.ceil(Math.max(0, now - start) / 420 * order.length));
    while (done < until) paintCell(img, order[done++]);
    if (done < order.length) requestAnimationFrame(step);
  })(start);
}

function nearest() {
  const line = innerWidth > 760 ? innerHeight / 2 : (frame.offsetHeight + innerHeight) / 2;
  let best = 0, distance = Infinity;
  items.forEach(({ li }, i) => {
    const r = li.getBoundingClientRect();
    const d = Math.abs(r.top + r.height / 2 - line);
    if (d < distance) { distance = d; best = i; }
  });
  show(best);
}

items.forEach(({ li }, i) => {
  li.addEventListener('pointerenter', e => e.pointerType === 'mouse' && show(i));
  li.addEventListener('focusin', () => show(i));
});
addEventListener('scroll', nearest, { passive: true });
new ResizeObserver(() => {
  const dpr = Math.min(devicePixelRatio, 2);
  frame.width = frame.offsetWidth * dpr;
  frame.height = frame.offsetHeight * dpr;
  if (current < 0) nearest(); else show(current, true);
}).observe(frame);

/* ---------- Services: each word opens inside the sentence ---------- */

document.querySelectorAll('.sentence button').forEach(button => {
  const detail = document.createElement('i');
  detail.hidden = true;
  detail.innerHTML = ' ' + `(${button.dataset.list})`.split(' ')
    .map((word, n) => `<b style="animation-delay:${n * 35}ms">${word}</b>`).join(' ');
  button.after(detail);
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', () => {
    detail.hidden = !detail.hidden;
    button.setAttribute('aria-expanded', String(!detail.hidden));
  });
});

/* ---------- Process: the same 49 squares, tidier at every step ---------- */

document.querySelectorAll('.process li').forEach((li, step, all) => {
  const mess = (1 - step / (all.length - 1)) ** 1.4;
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5; // seeded: same scatter every visit
  let squares = '';
  for (let i = 0; i < 49; i++) {
    const x = i % 7 * 15 + 5 + random() * 62 * mess;
    const y = Math.min(92, Math.floor(i / 7) * 15 + 5 + random() * 62 * mess); // stay clear of the heading below
    const size = 10 + random() * 13 * mess;
    squares += `<rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" transform="translate(${x} ${y}) rotate(${random() * 170 * mess})"/>`;
  }
  li.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 100 100" aria-hidden="true">${squares}</svg>`);
});
