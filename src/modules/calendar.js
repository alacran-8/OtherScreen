// Aylık takvim: tarihe tıklayınca saatin yanında açılır.
import { t, LOCALE } from './i18n.js';
import { isoDay, loadFocusLog } from './focus.js';
import { loadJson, saveJson } from './state.js';

const monthFmt = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' });
const dayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
const fullFmt = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'full' });

// Günün rengi odak süresiyle koyulaşır: bir saatten az, üç saatten az, fazlası.
const focusLevel = (min) => (min < 60 ? 1 : min < 180 ? 2 : 3);
const span = (min) => (min < 60 ? t('{m} dk', { m: min }) : t('{h} sa {m} dk', { h: Math.floor(min / 60), m: min % 60 }));

// Ayı kapsayan haftalar; her hafta pazartesi başlar.
export function monthWeeks(year, month) {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const count = Math.ceil((lead + new Date(year, month + 1, 0).getDate()) / 7);
  return Array.from({ length: count }, (_, w) => Array.from({ length: 7 }, (_, d) => new Date(year, month, w * 7 + d + 1 - lead)));
}

export function createCalendar({ onPick }) {
  const button = document.getElementById('dateBtn');
  const root = document.getElementById('calendar');
  const title = document.getElementById('calTitle');
  const head = document.getElementById('calHead');
  const body = document.getElementById('calBody');
  const total = document.getElementById('calFocus');
  let offset = 0; // Bu aydan kaç ay uzakta
  let marks = new Map(); // Gün -> o günün görevleri

  head.append(...monthWeeks(2026, 5)[0].map((day) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = dayFmt.format(day);
    return th;
  }));

  function render() {
    if (root.hidden) return;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    title.textContent = monthFmt.format(first);
    const log = loadFocusLog();
    const month = isoDay(first).slice(0, 7);
    const sum = Object.entries(log).reduce((all, [day, min]) => all + (day.startsWith(month) ? min : 0), 0);
    total.hidden = !sum;
    total.textContent = sum < 60 ? t('{m} dk odak', { m: sum }) : t('{h} sa odak', { h: Math.round(sum / 60) });
    total.title = t('Odak: {span}', { span: span(sum) });
    body.replaceChildren(...monthWeeks(first.getFullYear(), first.getMonth()).map((week) => {
      const row = document.createElement('tr');
      row.append(...week.map((day) => {
        const cell = document.createElement('td');
        const pick = document.createElement('button');
        const tasks = marks.get(day.toDateString());
        pick.type = 'button';
        pick.textContent = day.getDate();
        const focused = log[isoDay(day)];
        pick.title = [fullFmt.format(day), ...(focused ? [t('Odak: {span}', { span: span(focused) })] : []), ...(tasks || [])].join('\n');
        pick.setAttribute('aria-label', pick.title.replaceAll('\n', ', '));
        pick.tabIndex = -1;
        if (tasks) pick.className = 'has-task';
        if (focused) pick.classList.add(`focus-${focusLevel(focused)}`);
        if (day < today) pick.setAttribute('aria-disabled', 'true');
        else pick.addEventListener('click', () => onPick(day));
        if (day.getMonth() !== first.getMonth()) cell.className = 'is-other';
        if (day.toDateString() === now.toDateString()) cell.setAttribute('aria-current', 'date');
        cell.append(pick);
        return cell;
      }));
      return row;
    }));
    (body.querySelector('[aria-current] button') || body.querySelector('td:not(.is-other) button')).tabIndex = 0;
  }

  // Günler tek Tab durağıdır, aralarında ok tuşlarıyla gezilir.
  body.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const days = [...body.querySelectorAll('button')];
    const next = days[days.indexOf(e.target) + step];
    if (!next) return;
    e.target.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  });

  function toggle(open) {
    root.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    offset = 0;
    render();
  }

  function move(step) {
    offset = step ? offset + step : 0;
    render();
  }

  button.addEventListener('click', () => {
    toggle(root.hidden);
    saveJson('calendar', !root.hidden);
  });
  document.getElementById('calPrev').addEventListener('click', () => move(-1));
  document.getElementById('calNext').addEventListener('click', () => move(1));
  title.addEventListener('click', () => move(0));
  toggle(loadJson('calendar', false) === true);

  return {
    render,
    mark(todos) {
      marks = new Map();
      for (const todo of todos) {
        if (!todo.dueAt || todo.done) continue;
        const key = new Date(todo.dueAt).toDateString();
        marks.set(key, [...(marks.get(key) || []), todo.text]);
      }
      render();
    },
  };
}
