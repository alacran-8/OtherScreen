// Odak sayacı: süre ilerledikçe saat kartı suyla dolar, molada boşalır (çizim liquid.js ve glass.js'de).
import { loadJson, saveJson } from './state.js';
import { createIcon } from './icons.js';
import { t } from './i18n.js';

const LOG_DAYS = 400;
export const isoDay = (date) => date.toLocaleDateString('sv');
const today = () => isoDay(new Date());

// Gün -> o gün biten odakların toplam dakikası.
export const loadFocusLog = () => loadJson('focusLog', {});

function logFocus(minutes) {
  const log = loadFocusLog();
  log[today()] = (log[today()] || 0) + minutes;
  saveJson('focusLog', Object.fromEntries(Object.entries(log).sort().slice(-LOG_DAYS)));
}

// Üç notalık kısa bitiş sesi.
export function chime() {
  const audio = new AudioContext();
  [523.25, 659.25, 783.99].forEach((hz, i) => {
    const at = audio.currentTime + i * 0.17;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.16, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + 1.1);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 1.15);
  });
  setTimeout(() => audio.close(), 2500);
}

const OFFER_MS = 10 * 60_000;
const HOLD_MS = 650; // styles.css .is-holding ile aynı

export function createFocusTimer({ onLevel, onDone, onHint }) {
  const pick = document.getElementById('focusPick');
  const run = document.getElementById('focusRun');
  const label = document.getElementById('focusLabel');
  const time = document.getElementById('focusTime');
  const pauseBtn = document.getElementById('focusPauseBtn');
  const stopBtn = document.getElementById('focusStopBtn');
  const restBtn = document.getElementById('focusRestBtn');
  const restLabel = document.getElementById('focusRestLabel');

  // total ve left ms; endsAt yalnız sayaç işlerken doludur.
  let state = loadJson('focus', null);
  if (!(state?.total > 0)) state = null;
  let timer = null;
  let offerTimer = null;

  // Biten odağın ardından bir süre mola düğmesi durur; 0 düğmeyi kaldırır.
  function offerRest(minutes) {
    clearTimeout(offerTimer);
    restBtn.hidden = !minutes;
    if (!minutes) return;
    restBtn.dataset.min = minutes;
    restBtn.textContent = t('{n} dk mola', { n: minutes });
    offerTimer = setTimeout(offerRest, OFFER_MS, 0);
  }

  function showCount() {
    const saved = loadJson('focusDone', {});
    const n = saved.day === today() ? saved.n : 0;
    label.textContent = n ? t('{n} odak', { n }) : t('Odak');
    label.title = t('Bugün biten odak: {n}', { n });
    return n;
  }

  function showButtons() {
    pick.hidden = Boolean(state);
    run.hidden = !state;
    if (!state) return;
    const running = Boolean(state.endsAt);
    const { rest } = state;
    restLabel.hidden = !rest;
    const stopText = t(rest ? 'Molayı bitir' : 'Odağı bitir');
    stopBtn.title = stopText;
    stopBtn.setAttribute('aria-label', stopText);
    const text = rest ? t(running ? 'Molayı duraklat' : 'Molaya devam et') : t(running ? 'Odağı duraklat' : 'Odağa devam et');
    pauseBtn.replaceChildren(createIcon(running ? 'pause' : 'play'));
    pauseBtn.title = text;
    pauseBtn.setAttribute('aria-label', text);
  }

  function set(next) {
    state = next;
    saveJson('focus', state);
    showButtons();
    tick();
  }

  function finish() {
    const { rest, total } = state;
    if (!rest) {
      saveJson('focusDone', { day: today(), n: showCount() + 1 });
      logFocus(Math.round(total / 60_000));
    }
    set(null);
    showCount();
    if (!rest) offerRest(total >= 45 * 60_000 ? 10 : 5);
    onDone(Boolean(rest));
    chime();
  }

  function tick() {
    clearTimeout(timer);
    if (!state) {
      onLevel(0);
      return;
    }
    const left = state.endsAt ? state.endsAt - Date.now() : state.left;
    if (left <= 0) {
      finish();
      return;
    }
    const sec = Math.ceil(left / 1000);
    time.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    onLevel(state.rest ? left / state.total : 1 - left / state.total);
    if (state.endsAt) timer = setTimeout(tick, (left % 1000) + 5);
  }

  function start(minutes, rest = false) {
    const total = minutes * 60_000;
    offerRest(0);
    set({ total, left: total, endsAt: Date.now() + total, rest });
  }

  pick.addEventListener('click', (e) => {
    const minutes = Number(e.target.dataset?.min);
    if (!minutes) return;
    start(minutes, e.target === restBtn);
    pauseBtn.focus({ preventScroll: true });
  });
  pauseBtn.addEventListener('click', () => {
    if (state.endsAt) set({ ...state, left: Math.max(1, state.endsAt - Date.now()), endsAt: 0 });
    else set({ ...state, endsAt: Date.now() + state.left });
  });

  // Yanlış dokunuş süren odağı silmesin: bitirmek için basılı tutulur. Molada tek dokunuş yeter.
  let hold = 0;
  function press() {
    if (hold) return;
    if (state.rest) {
      set(null);
      return;
    }
    stopBtn.classList.add('is-holding');
    hold = setTimeout(() => {
      release();
      set(null);
    }, HOLD_MS);
  }
  function release(hint) {
    if (!hold) return;
    clearTimeout(hold);
    hold = 0;
    stopBtn.classList.remove('is-holding');
    if (hint) onHint(t('Odağı bitirmek için basılı tut'));
  }
  const isPress = (e) => e.key === 'Enter' || e.key === ' ';
  stopBtn.addEventListener('pointerdown', (e) => { if (e.button === 0) press(); });
  stopBtn.addEventListener('pointerup', () => release(true));
  for (const name of ['pointerleave', 'pointercancel', 'blur']) stopBtn.addEventListener(name, () => release());
  stopBtn.addEventListener('keydown', (e) => {
    if (!isPress(e)) return;
    e.preventDefault();
    if (!e.repeat) press();
  });
  stopBtn.addEventListener('keyup', (e) => {
    if (!isPress(e)) return;
    e.preventDefault();
    release(true);
  });
  // Ekran okuyucu basılı tutamaz, onun tıklaması doğrudan bitirir.
  stopBtn.addEventListener('click', (e) => { if (e.detail === 0 && state) set(null); });

  showCount();
  showButtons();
  tick();

  return { start };
}
