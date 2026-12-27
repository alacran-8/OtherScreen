// Görevler ve hızlı not bileşeni — localStorage üzerinde saklanır, animasyonlu ekleme/silme.
import { loadJson, saveJson, isReducedMotionActive } from './state.js';
import { createIcon } from './icons.js';
import { t, LOCALE } from './i18n.js';
import { chime } from './focus.js';

const LATE_MS = 3600_000;
const UNDO_MS = 6000;
const DAY_MS = 86400_000; // setTimeout 24,8 günden uzun beklemeyi hemen çalıştırır.

const EXAMPLES = [['10 dk sonra', 'çay'], ['yarın 10:00', 'dişçi'], ['her gün 09:00', 'ilaç']];

const monthFmt = new Intl.DateTimeFormat(LOCALE, { month: 'long' });
const MONTHS = Array.from({ length: 12 }, (_, i) => monthFmt.format(new Date(2026, i, 1)).toLocaleLowerCase(LOCALE));

// 1 Kasım 2026 pazardır; sıra Date.getDay() ile aynıdır.
const weekdayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'long' });
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => weekdayFmt.format(new Date(2026, 10, 1 + i)));
const weekdayOf = (word) => WEEKDAYS.findIndex((d) => d.toLocaleLowerCase(LOCALE) === word.toLocaleLowerCase(LOCALE));

const SOON = [/^(\d{1,3})\s*(dk|dakika|sa|saat)\s+sonra\s+(\S.*)$/i, /^in\s+(\d{1,3})\s*(min|minutes?|h|hours?)\s+(\S.*)$/i];

const MONTHLY = [/^her\s+ayın\s+(\d{1,2})\S*\s+(?:günü\s+)?(\S.*)$/iu, /^every\s+month\s+on\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(\S.*)$/i];

// Ayın 31'i kısa aylarda son güne iner.
const monthDay = (year, month, on) => new Date(year, month, Math.min(on, new Date(year, month + 1, 0).getDate()));

function parseMonthly(text, today) {
  const m = MONTHLY.map((re) => re.exec(text)).find(Boolean);
  const on = m ? Number(m[1]) : 0;
  if (on < 1 || on > 31) return null;
  let day = monthDay(today.getFullYear(), today.getMonth(), on);
  if (day < today) day = monthDay(today.getFullYear(), today.getMonth() + 1, on);
  return { day, rest: m[2], step: 'month', repeat: 'month', on };
}

// "her gün ilaç", "every monday class", "cuma 15:00 sınav" -> ilk gün, kaç günde bir geldiği ve kalan metin.
function parseWeekday(text, today) {
  const every = /^(?:her|every)\s+(\p{L}+)\s+(\S.*)$/iu.exec(text);
  // Saat şart: "pazar alışverişi" bir gün değil, işin adıdır.
  const m = every || /^(\p{L}+)\s+(\d{1,2}[:.]\d{2}\s+\S.*)$/u.exec(text);
  if (!m) return null;
  if (every && /^(gün|day)$/i.test(m[1])) return { day: today, rest: m[2], step: 1, repeat: 1 };
  const weekday = weekdayOf(m[1]);
  if (weekday < 0) return null;
  today.setDate(today.getDate() + ((weekday - today.getDay() + 7) % 7));
  return { day: today, rest: m[2], step: 7, ...(every && { repeat: 7 }) };
}

// "25 Aralık dişçi", "December 25, 2027 dentist", "yarın dişçi" -> gün ve kalan metin.
function parseDay(text, now) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const cycle = parseMonthly(text, today) || parseWeekday(text, today);
  if (cycle) return cycle;
  const [first, ...rest] = text.split(/\s+/);
  if (first.toLocaleLowerCase(LOCALE) === t('yarın')) {
    today.setDate(today.getDate() + 1);
    return { day: today, rest: rest.join(' ') };
  }
  const m = /^(?:(\d{1,2})\s+(\p{L}+)|(\p{L}+)\s+(\d{1,2}))(?:,?\s+(\d{4}))?,?\s+(\S.*)$/u.exec(text);
  const month = m ? MONTHS.indexOf((m[2] || m[3]).toLocaleLowerCase(LOCALE)) : -1;
  if (month < 0) return null;
  const date = Number(m[1] || m[4]);
  const day = new Date(Number(m[5]) || now.getFullYear(), month, date);
  if (!m[5] && day < today) day.setFullYear(day.getFullYear() + 1);
  return day.getDate() === date && day.getMonth() === month ? { day, rest: m[6] } : null;
}

// "18:30 toplantı" -> bir sonraki 18:30; başına gün de yazılabilir. Gün ya da saatle başlamayan metin null döner.
export function parseDue(text, now = new Date()) {
  const soon = SOON.map((re) => re.exec(text)).find(Boolean);
  if (soon) return { text: soon[3], dueAt: now.getTime() + soon[1] * (/^[sh]/i.test(soon[2]) ? 3600_000 : 60_000) };
  const dated = parseDay(text, now);
  const repeat = dated?.repeat && { repeat: dated.repeat, ...(dated.on && { on: dated.on }) };
  const rest = dated ? dated.rest : text;
  const m = /^(\d{1,2})[:.](\d{2})\s+(\S.*)$/.exec(rest);
  if (!m || m[1] > 23 || m[2] > 59) return dated && rest ? { text: rest, dueAt: dated.day.getTime(), allDay: true, ...repeat } : null;
  const at = new Date(dated ? dated.day : now);
  at.setHours(m[1], m[2], 0, 0);
  const step = dated ? dated.step : 1;
  const dueAt = step && at <= now ? nextDue({ dueAt: at, repeat: step, on: dated?.on }) : at.getTime();
  return { text: m[3], dueAt, ...repeat };
}

// Tekrarlayan görevin sıradaki zamanı; takvim günü eklenir, yaz saati geçişinde saat kaymaz.
export function nextDue({ dueAt, repeat, on }) {
  const at = new Date(dueAt);
  if (repeat === 'month') {
    const day = monthDay(at.getFullYear(), at.getMonth() + 1, on);
    return day.setHours(at.getHours(), at.getMinutes());
  }
  at.setDate(at.getDate() + repeat);
  return at.getTime();
}

const repeatLabel = ({ dueAt, repeat, on }) => (repeat === 'month' ? t('her ayın {n}. günü', { n: on }) : repeat === 1 ? t('her gün') : t('her {day}', { day: LOCALE === 'tr-TR' ? weekdayFmt.format(dueAt).toLocaleLowerCase(LOCALE) : weekdayFmt.format(dueAt) }));

// Tarihli görevler önce ve sırayla, tarihsizler eklendiği sırada durur.
const byDue = (a, b) => (a.dueAt || Number.MAX_VALUE) - (b.dueAt || Number.MAX_VALUE);

export function dueLabel({ dueAt, allDay }) {
  const at = new Date(dueAt);
  const today = at.toDateString() === new Date().toDateString();
  return at.toLocaleString(LOCALE, {
    ...((allDay || !today) && { day: 'numeric', month: 'short' }),
    ...(!allDay && { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  });
}

// Görevin zamanı, kutuya yazılınca aynı güne çıkan biçimde.
function duePrefix(todo) {
  if (!todo.dueAt) return '';
  const at = new Date(todo.dueAt);
  const day = todo.repeat ? repeatLabel(todo) : at.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')} `;
  return `${day} ${todo.allDay ? '' : time}`;
}

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createTasksWidget({ isMotionReduced, onDone, onDue, onChange }) {
  const form = document.getElementById('todoForm');
  const input = document.getElementById('todoInput');
  const list = document.getElementById('todoList');
  const counterEl = document.getElementById('todoCounter');
  const noteInput = document.getElementById('noteInput');
  const noteStatus = document.getElementById('noteStatus');

  let todos = loadJson('todos', []);
  if (!Array.isArray(todos)) todos = [];
  todos = todos
    .filter((x) => x && typeof x.text === 'string' && x.text.trim())
    .map((x) => ({
      id: typeof x.id === 'string' ? x.id : makeId(),
      text: x.text.trim().slice(0, 160),
      done: Boolean(x.done),
      ...(Number.isFinite(x.dueAt) && { dueAt: x.dueAt, rung: Boolean(x.rung), allDay: Boolean(x.allDay) }),
      ...(Number.isFinite(x.dueAt) && (x.repeat === 1 || x.repeat === 7) && { repeat: x.repeat, done: false }),
      ...(Number.isFinite(x.dueAt) && x.repeat === 'month' && x.on >= 1 && x.on <= 31 && { repeat: 'month', on: x.on, done: false }),
    }))
    .sort(byDue);
  let dueTimer = null;
  let editing = null;

  // Tek zamanlayıcı en yakın göreve kurulur.
  function schedule() {
    clearTimeout(dueTimer);
    // Çalmış ama işaretlenmemiş tekrarlı görev, bir sonraki zamanında yeniden çalar.
    const next = Math.min(...todos.filter((x) => x.dueAt && !x.done && (!x.rung || x.repeat)).map((x) => (x.rung ? nextDue(x) : x.dueAt)));
    if (Number.isFinite(next)) dueTimer = setTimeout(ring, Math.min(DAY_MS, Math.max(0, next - Date.now())));
  }

  function ring() {
    const now = Date.now();
    let heard = false;
    let moved = false;
    for (const todo of todos) {
      while (todo.repeat && nextDue(todo) <= now) {
        todo.dueAt = nextDue(todo);
        todo.rung = false;
        moved = true;
      }
    }
    if (moved) {
      todos.sort(byDue);
      renderAll();
    }
    for (const todo of todos) {
      if (!todo.dueAt || todo.rung || todo.done || todo.dueAt > now) continue;
      todo.rung = true;
      const li = list.querySelector(`[data-id="${CSS.escape(todo.id)}"]`);
      li?.classList.add('is-due');
      // Saatsiz görev ve bilgisayar kapalıyken geçmiş eski görev çalmaz, yalnız vurgulu kalır.
      if (todo.allDay || now - todo.dueAt > LATE_MS) continue;
      heard = true;
      onDue(todo, li);
    }
    if (heard) chime();
    persistTodos();
  }

  function persistTodos() {
    saveJson('todos', todos);
    updateCounter();
    schedule();
    onChange(todos);
  }

  function updateCounter() {
    const remaining = todos.filter((x) => !x.done).length;
    const text = todos.length === 0 ? '' : remaining === 0 ? t('Hepsi bitti') : t('{n} görev kaldı', { n: remaining });
    if (counterEl.textContent !== text) counterEl.textContent = text;
  }

  function buildTodoElement(todo, animateIn = false) {
    const li = document.createElement('li');
    li.className = 'todo-item';
    if (todo.done) li.classList.add('is-done');
    if (todo.rung) li.classList.add('is-due');
    if (animateIn) li.classList.add('is-entering');
    if (todo === editing) li.classList.add('is-editing');
    li.dataset.id = todo.id;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'todo-check';
    checkbox.checked = todo.done;
    checkbox.setAttribute('aria-label', t('{text} tamamlandı', todo));
    checkbox.addEventListener('change', () => {
      li.classList.toggle('is-ticked', checkbox.checked);
      if (todo.repeat) {
        // Tik kısa süre görünür, sonra satır sıradaki güne geçer.
        checkbox.disabled = true;
        li.classList.add('is-done');
        onDone(checkbox);
        do todo.dueAt = nextDue(todo); while (todo.dueAt <= Date.now());
        todo.rung = false;
        todos.sort(byDue);
        persistTodos();
        setTimeout(renderAll, 900);
        return;
      }
      todo.done = checkbox.checked;
      li.classList.toggle('is-done', todo.done);
      if (todo.done) onDone(checkbox);
      persistTodos();
    });

    const span = document.createElement('button');
    span.type = 'button';
    span.className = 'todo-text';
    span.title = t('Düzenle');
    span.addEventListener('click', () => startEdit(todo));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'todo-del';
    delBtn.setAttribute('aria-label', t('{text} görevini sil', todo));
    delBtn.title = t('Sil');
    delBtn.append(createIcon('trash'));
    delBtn.addEventListener('click', () => removeTodo(todo, li));

    if (todo.dueAt) {
      const time = document.createElement('time');
      time.className = 'todo-time';
      time.textContent = dueLabel(todo);
      span.append(time);
    }
    const name = document.createElement('span');
    name.className = 'todo-name';
    name.textContent = todo.text;
    span.append(name);
    if (todo.repeat) {
      const every = document.createElement('span');
      every.className = 'todo-every';
      every.textContent = repeatLabel(todo);
      span.append(every);
    }
    li.append(checkbox, span, delBtn);
    return li;
  }

  function renderEmptyIfNeeded() {
    if (todos.length > 0 || list.querySelector('.todo-undo')) return;
    const empty = document.createElement('li');
    empty.className = 'todo-empty';
    empty.append(t('Görevin yok. Şöyle yazabilirsin:'));
    for (const [when, what] of EXAMPLES) {
      const example = document.createElement('button');
      const time = document.createElement('span');
      example.type = 'button';
      example.className = 'todo-example';
      time.className = 'todo-time';
      time.textContent = t(when);
      example.append(time, t(what));
      example.addEventListener('click', () => {
        input.value = `${t(when)} ${t(what)}`;
        input.focus();
      });
      empty.append(example);
    }
    list.replaceChildren(empty);
  }

  function renderAll() {
    updateCounter();
    if (todos.length === 0) {
      list.replaceChildren();
      renderEmptyIfNeeded();
      return;
    }
    const frag = document.createDocumentFragment();
    for (const todo of todos) {
      frag.append(buildTodoElement(todo, false));
    }
    list.replaceChildren(frag);
  }

  function startEdit(todo) {
    editing = todo;
    input.value = duePrefix(todo) + todo.text;
    renderAll();
    input.focus();
  }

  function stopEdit() {
    if (!editing) return;
    editing = null;
    input.value = '';
    renderAll();
  }

  function applyEdit(value) {
    const todo = editing;
    const prefix = duePrefix(todo);
    const rest = value.slice(prefix.length).trim();
    if (prefix && rest && value.startsWith(prefix)) {
      // Zamana dokunulmadıysa çalmış ya da bekleyen hâli korunur.
      todo.text = rest;
    } else {
      todos[todos.indexOf(todo)] = { id: todo.id, text: value, done: todo.done, ...parseDue(value) };
      todos.sort(byDue);
    }
    persistTodos();
    stopEdit();
  }

  // Silinen satırın yerinde birkaç saniye "Geri al" durur.
  function removeTodo(todo, li) {
    if (todo === editing) stopEdit();
    li = list.querySelector(`[data-id="${CSS.escape(todo.id)}"]`) ?? li;
    todos = todos.filter((x) => x !== todo);
    persistTodos();

    const label = document.createElement('span');
    const undo = document.createElement('button');
    label.className = 'todo-gone';
    label.textContent = t('{text} silindi', todo);
    undo.type = 'button';
    undo.className = 'filter-chip';
    undo.textContent = t('Geri al');
    delete li.dataset.id;
    li.className = 'todo-item todo-undo';
    li.replaceChildren(label, undo);
    const timer = setTimeout(() => dropRow(li), UNDO_MS);
    undo.addEventListener('click', () => {
      clearTimeout(timer);
      todos.push(todo);
      todos.sort(byDue);
      persistTodos();
      renderAll();
    });
  }

  function dropRow(li) {
    if (isReducedMotionActive(isMotionReduced())) {
      li.remove();
      renderEmptyIfNeeded();
      return;
    }

    li.classList.add('is-leaving');
    setTimeout(() => {
      li.remove();
      renderEmptyIfNeeded();
    }, 210);
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim().slice(0, 160);
    if (editing) {
      if (text) applyEdit(text);
      else stopEdit();
      return;
    }
    if (!text) return;
    add(text);
    input.value = '';
  });

  function add(text) {
    const todo = { id: makeId(), text, done: false, ...parseDue(text) };
    const hadEmpty = todos.length === 0;
    todos.unshift(todo);
    todos.sort(byDue);
    persistTodos();

    const li = buildTodoElement(todo, true);
    const next = todos[todos.indexOf(todo) + 1];
    if (hadEmpty) list.replaceChildren(li);
    else list.insertBefore(li, next ? list.querySelector(`[data-id="${CSS.escape(next.id)}"]`) : null);
    li.scrollIntoView({ block: 'nearest' });
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') stopEdit();
  });

  // Hızlı not
  const savedNote = loadJson('note', '');
  noteInput.value = typeof savedNote === 'string' ? savedNote : '';
  let noteTimer = null;

  noteInput.addEventListener('input', () => {
    noteStatus.textContent = t('Kaydediliyor...');
    if (noteTimer !== null) clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      saveJson('note', noteInput.value);
      noteStatus.textContent = t('Kaydedildi');
      noteTimer = null;
    }, 350);
  });

  renderAll();
  schedule();
  onChange(todos);

  return {
    add,
    refresh() {
      renderAll();
    },
    // Takvimden seçilen günü görev kutusuna yazar; kart kapalıysa false döner.
    compose(day) {
      if (!input.offsetParent) return false;
      stopEdit();
      const sameYear = day.getFullYear() === new Date().getFullYear();
      const label = day.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', ...(!sameYear && { year: 'numeric' }) });
      input.value = `${label} `;
      input.focus();
      return true;
    },
  };
}
