// Alt çubuktaki uygulama destesi ve Ayarlar'daki uygulama arama kutusu.
import { loadJson, saveJson } from './state.js';
import { invokeCmd, isTauriAvailable } from './tauri.js';
import { createIcon } from './icons.js';
import { t, LOCALE } from './i18n.js';

const MAX_APPS = 10;
const MAX_RESULTS = 7;

export async function loadIcon(id) {
  const { size, pixels } = await invokeCmd('get_app_icon', { id });
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const bytes = Uint8ClampedArray.from(atob(pixels), (c) => c.charCodeAt(0));
  canvas.getContext('2d').putImageData(new ImageData(bytes, size, size), 0, 0);
  return canvas.toDataURL();
}

// Simgesi olmayan uygulama baş harfiyle görünür.
export function appIcon(app) {
  if (app.icon) {
    const img = document.createElement('img');
    img.src = app.icon;
    img.alt = '';
    img.draggable = false;
    return img;
  }
  const letter = document.createElement('span');
  letter.className = 'dock-letter';
  letter.textContent = app.name.slice(0, 1);
  return letter;
}

let installed = null;

export function listApps() {
  installed ??= invokeCmd('list_apps').catch(() => {
    installed = null;
    return [];
  });
  return installed;
}

// 0 baştan, 1 bir sözcüğün başından, 2 içinde geçer, 3 eşleşmez. query küçük harfli gelir.
export function matchRank(name, query) {
  const text = name.toLocaleLowerCase(LOCALE);
  return text.startsWith(query) ? 0 : text.includes(` ${query}`) ? 1 : text.includes(query) ? 2 : 3;
}

export function createDock({ onAdd, onLaunch }) {
  const dock = document.getElementById('dock');
  const search = document.getElementById('dockSearch');
  const results = document.getElementById('dockResults');
  const chosen = document.getElementById('dockChosen');
  const hint = document.getElementById('dockHint');

  let apps = loadJson('dock', []);
  if (!Array.isArray(apps)) apps = [];
  apps = apps.filter((a) => typeof a?.id === 'string' && typeof a.name === 'string').slice(0, MAX_APPS);
  let asked = 0;

  function save() {
    saveJson('dock', apps);
    render();
  }

  function render() {
    const items = apps.map((app) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dock-item';
      btn.title = app.name;
      btn.setAttribute('aria-label', t('{name} aç', app));
      btn.append(appIcon(app));
      btn.addEventListener('click', async () => {
        onLaunch(btn);
        btn.classList.remove('is-launching');
        void btn.offsetWidth;
        btn.classList.add('is-launching');
        try {
          await invokeCmd('launch_app', { id: app.id });
        } catch {
          btn.title = t('{name} açılamadı', app);
          btn.classList.add('is-broken');
        }
      });
      return btn;
    });
    if (apps.length < MAX_APPS) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = apps.length ? 'dock-add' : 'dock-add is-first';
      add.title = t('Uygulama ekle');
      add.setAttribute('aria-label', t('Uygulama ekle'));
      add.append(createIcon('plus'));
      if (!apps.length) add.append(t('Uygulama ekle'));
      add.addEventListener('click', () => onAdd(search));
      items.push(add);
    }
    dock.replaceChildren(...items);

    chosen.replaceChildren(...apps.map((app) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chosen-app';
      const label = t('{name} kısayolunu kaldır', app);
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.append(appIcon(app), createIcon('close'));
      btn.addEventListener('click', () => {
        apps = apps.filter((a) => a !== app);
        save();
        hint.textContent = t('Eklemek için uygulamanın adını yaz.');
        search.focus();
      });
      return btn;
    }));
  }

  async function showResults() {
    const turn = ++asked;
    const query = search.value.trim().toLocaleLowerCase(LOCALE);
    if (!query) {
      results.replaceChildren();
      hint.textContent = t('Eklemek için uygulamanın adını yaz.');
      return;
    }
    if (!isTauriAvailable()) {
      hint.textContent = t('Uygulama listesi yalnızca masaüstü uygulamasında açılır.');
      return;
    }
    const all = await listApps();
    if (turn !== asked) return;
    const rank = (a) => matchRank(a.name, query);
    const found = all.filter((a) => rank(a) < 3 && !apps.some((x) => x.id === a.id))
      .sort((a, b) => rank(a) - rank(b)).slice(0, MAX_RESULTS);
    hint.textContent = found.length ? '' : t('Eşleşen uygulama yok.');

    results.replaceChildren(...found.map((a) => {
      const app = { id: a.id, name: a.name, icon: '' };
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'app-result';
      const name = document.createElement('span');
      name.textContent = app.name;
      btn.append(appIcon(app), name);
      const ready = loadIcon(app.id).then((icon) => {
        app.icon = icon;
        btn.firstChild.replaceWith(appIcon(app));
      }).catch(() => {});
      btn.addEventListener('click', async () => {
        await ready;
        if (apps.length >= MAX_APPS) {
          hint.textContent = t('En fazla {n} kısayol eklenebilir.', { n: MAX_APPS });
          return;
        }
        if (!apps.some((x) => x.id === app.id)) apps.push(app);
        save();
        search.value = '';
        showResults();
        search.focus();
      });
      return btn;
    }));
  }

  search.addEventListener('input', showResults);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') results.querySelector('button')?.click();
  });
  render();
}
