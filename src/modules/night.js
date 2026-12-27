// Gece kipi: seçilen saatlerde panele bir süre dokunulmazsa yalnız saat ve çalan parça kısık ışıkta kalır.
import { every } from './pace.js';

const IDLE_MS = 5 * 60_000;

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

// Aralık gece yarısını aşabilir: 23:00-07:00.
export function inHours(now, from, to) {
  const [n, a, b] = [now, from, to].map(minutes);
  return a <= b ? n >= a && n < b : n >= a || n < b;
}

export function createNight({ prefs, canRest, onChange }) {
  const el = document.getElementById('night');
  const clockEl = document.getElementById('nightClock');
  const songEl = document.getElementById('nightSong');
  const shell = document.querySelector('.app-shell');
  let lastTouch = Date.now();
  let wasNight = false;

  function set(on) {
    if (on === !el.hidden) return;
    el.hidden = !on;
    shell.inert = on;
    document.documentElement.toggleAttribute('data-night', on);
    onChange();
  }

  function tick() {
    const now = new Date();
    const time = [now.getHours(), now.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
    clockEl.textContent = time;
    const night = prefs.night && inHours(time, prefs.nightFrom, prefs.nightTo);
    if (night && now - lastTouch >= IDLE_MS && canRest()) set(true);
    if (wasNight && !night) set(false);
    wasNight = night;
  }

  function wake() {
    lastTouch = Date.now();
    set(false);
  }

  // Uyandıran dokunuş alttaki düğmelere geçmez.
  function onInput(e) {
    if (!el.hidden) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (e.type !== 'pointerdown') wake();
    else lastTouch = Date.now();
  }
  for (const type of ['pointerdown', 'click', 'keydown']) window.addEventListener(type, onInput, true);

  document.getElementById('nightBtn').addEventListener('click', () => set(true));
  tick();
  every(60_000, tick, 60_000);

  return {
    isOn: () => !el.hidden,
    wake,
    setSong(track) {
      songEl.textContent = track ? [track.title, track.artist].filter(Boolean).join(' · ') : '';
    },
  };
}
