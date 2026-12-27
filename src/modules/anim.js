// Sayı geçişi. Küçük oynamalar doğrudan yazılır, yalnız belirgin değişim kısa bir geçişle gelir:
// 240 Hz ekranda her ara kare ekran kartını uyandırır, panel ise bütün gün açıktır.
const BIG_CHANGE = 6;
const STEP_MS = 33;

const running = new WeakMap();
let animationsPaused = false;
let motionReduced = false;

export function setAnimationFlags({ paused, reduced }) {
  if (typeof paused === 'boolean') animationsPaused = paused;
  if (typeof reduced === 'boolean') motionReduced = reduced;
}

export const isBigChange = (from, to) => Math.abs(to - from) >= BIG_CHANGE;

export function animateNumber(el, from, to, format, duration = 330) {
  clearTimeout(running.get(el));
  const write = (value) => {
    const text = format(value);
    if (el.textContent !== text) el.textContent = text;
  };
  const start = performance.now();
  (function step() {
    const t = Math.min(1, (performance.now() - start) / duration);
    if (t === 1 || animationsPaused || motionReduced || !isBigChange(from, to)) {
      write(to);
      return;
    }
    write(from + (to - from) * (1 - (1 - t) ** 3));
    running.set(el, setTimeout(step, STEP_MS));
  }());
}
