// Hızlı arama (Ctrl+K): görev, odak, panel komutları, hesap, açık pencereler, uygulamalar ve web araması.
import { invokeCmd } from './tauri.js';
import { appIcon, listApps, loadIcon, matchRank } from './dock.js';
import { calculate } from './calc.js';
import { createIcon } from './icons.js';
import { t, LOCALE } from './i18n.js';

const MAX_ROWS = 8;
const MAX_WINDOWS = 4;
const MIN_COMMANDS = 3;
const MIN_SIDE = 380;

export function createSearch({ stage, say, typedCommand, commands }) {
  const box = document.getElementById('searchBox');
  const input = document.getElementById('searchInput');
  const list = document.getElementById('searchList');
  const openBtn = document.getElementById('searchBtn');

  const icons = new Map();
  let windows = [];
  let apps = [];
  let rows = [];
  let active = 0;
  let lastFocused = null;

  function find(items, name, query) {
    return items.map((item) => [matchRank(name(item), query), item]).filter(([rank]) => rank < 3)
      .sort((a, b) => a[0] - b[0]).map(([, item]) => item);
  }

  function collect() {
    const typed = input.value.trim();
    const query = typed.toLocaleLowerCase(LOCALE);
    const out = [];
    const command = typedCommand(typed);
    if (command) out.push(command);
    const sum = calculate(typed);
    if (sum !== null) {
      const text = sum.toLocaleString(LOCALE, { maximumFractionDigits: 10 });
      out.push({ icon: 'equals', name: text, hint: t('Kopyala'), run: async () => {
        await navigator.clipboard.writeText(text);
        say(t('{text} kopyalandı', { text }));
      } });
    }
    for (const win of find(windows, (w) => `${w.app} ${w.title}`, query).slice(0, query ? MAX_WINDOWS : MAX_ROWS)) {
      out.push({ icon: 'window', name: win.title, hint: t('Panele al'), run: () => stage.dockWindow(win) });
    }
    if (!query) return out;
    const room = MAX_ROWS - 1 - out.length;
    // Tek harf bütün komutları getirirdi.
    const actions = query.length > 1 ? find(commands(), (c) => c.name, query) : [];
    const found = find(apps, (a) => a.name, query).slice(0, room - Math.min(MIN_COMMANDS, actions.length));
    for (const app of found) {
      out.push({ app, name: app.name, hint: t('Aç'), run: () => invokeCmd('launch_app', { id: app.id }).catch(() => say(t('{name} açılamadı', app))) });
    }
    out.push(...actions.slice(0, Math.max(0, room - found.length)));
    out.push({ icon: 'search', name: typed, hint: t("Google'da ara"), run: () => invokeCmd('open_search', { query: typed }) });
    return out;
  }

  function iconOf(row) {
    if (!row.app) {
      const wrap = document.createElement('span');
      wrap.className = 'search-icon';
      wrap.append(row.svg ?? createIcon(row.icon));
      return wrap;
    }
    const { app } = row;
    const el = appIcon({ name: app.name, icon: icons.get(app.id) });
    if (!icons.has(app.id)) {
      loadIcon(app.id).then((icon) => {
        icons.set(app.id, icon);
        el.replaceWith(appIcon({ name: app.name, icon }));
      }).catch(() => {});
    }
    return el;
  }

  function select(i) {
    active = i;
    [...list.children].forEach((li, n) => {
      li.setAttribute('aria-selected', String(n === i));
      if (n === i) li.scrollIntoView({ block: 'nearest' });
    });
    if (rows.length) input.setAttribute('aria-activedescendant', `search-${i}`);
    else input.removeAttribute('aria-activedescendant');
  }

  function render() {
    rows = collect();
    list.replaceChildren(...rows.map((row, i) => {
      const li = document.createElement('li');
      li.id = `search-${i}`;
      li.className = 'search-row';
      li.setAttribute('role', 'option');
      const name = document.createElement('span');
      name.className = 'search-name';
      name.textContent = row.name;
      const hint = document.createElement('span');
      hint.className = 'search-hint';
      hint.textContent = row.hint;
      li.append(iconOf(row), name, hint);
      li.addEventListener('pointermove', () => { if (active !== i) select(i); });
      li.addEventListener('click', () => pick(i));
      return li;
    }));
    select(0);
  }

  function pick(i) {
    const row = rows[i];
    if (!row) return;
    close();
    Promise.resolve(row.run()).catch(() => say(t('İşlem tamamlanamadı')));
  }

  async function open() {
    if (!box.hidden) return;
    // Yerleşik pencere panelin üstündedir; arama onun yanına sığmıyorsa pencere önce bırakılır.
    const side = stage.sideWidth();
    if (stage.isOpen() && side < MIN_SIDE) stage.release();
    box.classList.toggle('is-side', side >= MIN_SIDE);
    box.style.width = side >= MIN_SIDE ? `${side - 24}px` : '';
    lastFocused = document.activeElement;
    input.value = '';
    windows = [];
    box.hidden = false;
    render();
    input.focus();
    const refresh = () => { if (!box.hidden) render(); };
    invokeCmd('list_windows').then((found) => { windows = found; refresh(); }).catch(() => {});
    listApps().then((found) => { apps = found; refresh(); });
  }

  function close() {
    if (box.hidden) return;
    box.hidden = true;
    (lastFocused?.isConnected ? lastFocused : openBtn).focus({ preventScroll: true });
  }

  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && rows.length) select((active + step + rows.length) % rows.length);
    else if (e.key === 'Enter' && !e.isComposing) pick(active);
    else if (e.key === 'Escape') close();
    else if (e.key !== 'Tab' && !step) return;
    e.preventDefault();
    e.stopPropagation();
  });
  document.addEventListener('pointerdown', (e) => { if (!box.contains(e.target) && !openBtn.contains(e.target)) close(); });
  openBtn.addEventListener('click', () => (box.hidden ? open() : close()));

  return { open, close, toggle: () => (box.hidden ? open() : close()) };
}
