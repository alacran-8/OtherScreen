// Saat ve tarih bileşeni — yalnız değişen rakamı ve tarihi günceller.
import { t, LOCALE } from './i18n.js';

const dateFmt = new Intl.DateTimeFormat(LOCALE, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

function isoWeekNumber(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

export function createClockWidget({ onMinute, onDay }) {
  const digitSlots = Array.from(document.querySelectorAll('#clockDisplay .digit-slot'));
  const secondsEl = document.getElementById('clockSeconds');
  const dateEl = document.getElementById('dateText');
  const weekEl = document.getElementById('weekText');

  const prevDigits = ['', '', '', ''];
  let prevSec = '';
  let prevDate = '';
  let prevWeek = '';
  let timerId = null;
  let running = false;

  function render() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const digits = [hh[0], hh[1], mm[0], mm[1]];

    for (let i = 0; i < 4; i += 1) {
      if (prevDigits[i] !== digits[i]) {
        const slot = digitSlots[i];
        slot.textContent = digits[i];
        if (prevDigits[i] !== '') {
          slot.dataset.old = prevDigits[i];
          slot.classList.remove('digit-tick');
          // Yalnız değişen tek rakamda hafif animasyonu tetikle.
          void slot.offsetWidth;
          slot.classList.add('digit-tick');
          if (i === 3) onMinute();
        }
        prevDigits[i] = digits[i];
      }
    }

    if (prevSec !== ss) {
      secondsEl.textContent = ss;
      prevSec = ss;
    }

    const dateStr = dateFmt.format(now);
    if (prevDate !== dateStr) {
      dateEl.textContent = dateStr;
      onDay();
      prevDate = dateStr;
    }

    const weekStr = t('{n}. hafta', { n: isoWeekNumber(now) });
    if (prevWeek !== weekStr) {
      weekEl.textContent = weekStr;
      prevWeek = weekStr;
    }
  }

  function scheduleNext() {
    if (!running) return;
    const delay = 1000 - (Date.now() % 1000) + 12;
    timerId = setTimeout(() => {
      render();
      scheduleNext();
    }, delay);
  }

  return {
    start() {
      if (running) return;
      running = true;
      render();
      scheduleNext();
    },
    stop() {
      running = false;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    },
  };
}
