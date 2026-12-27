// Uygulama başına ses. Oturumlar yalnız liste açıkken okunur; yoklamayı medya kartı kendi turunda çağırır.
import { invokeCmd } from './tauri.js';
import { createIcon } from './icons.js';
import { appLabel } from './system.js';
import { t } from './i18n.js';

const SEND_MS = 50;
const HOLD_MS = 1500;

export function createMixer(card) {
  const box = document.getElementById('mixer');
  const btn = document.getElementById('mixerBtn');
  const rows = new Map();
  let open = false;

  function createRow(app) {
    const label = appLabel(app.name);
    const el = document.createElement('div');
    const mute = document.createElement('button');
    const name = document.createElement('span');
    const slider = document.createElement('input');
    const level = document.createElement('span');
    const row = { el, slider, app, touchedAt: 0 };
    let sending = null;
    let drawnMute = null;

    mute.type = 'button';
    mute.className = 'media-btn media-btn-small';
    name.className = 'mixer-name';
    name.textContent = name.title = label;
    slider.type = 'range';
    slider.className = 'volume-slider';
    slider.max = 100;
    slider.setAttribute('aria-label', t('{name} sesi', { name: label }));
    level.className = 'mixer-level mono-num';
    el.append(mute, name, slider, level);

    row.render = () => {
      const { level: value, muted, active } = row.app;
      el.className = active ? 'mixer-row is-active' : 'mixer-row';
      slider.value = Math.round(value * 100);
      level.textContent = slider.value;
      if (drawnMute === muted) return;
      drawnMute = muted;
      mute.replaceChildren(createIcon(muted ? 'volumeOff' : 'volume'));
      mute.title = t(muted ? '{name} sesini aç' : '{name} sesini kapat', { name: label });
      mute.setAttribute('aria-label', mute.title);
      mute.setAttribute('aria-pressed', String(muted));
    };

    function change(next) {
      row.touchedAt = Date.now();
      Object.assign(row.app, next);
      row.render();
      sending ??= setTimeout(() => {
        sending = null;
        invokeCmd('set_app_volume', { name: row.app.name, level: row.app.level, muted: row.app.muted }).catch(() => {
          row.touchedAt = 0;
          sync();
        });
      }, SEND_MS);
    }
    slider.addEventListener('input', () => {
      const value = slider.value / 100;
      change({ level: value, muted: value > 0 ? false : row.app.muted });
    });
    mute.addEventListener('click', () => change({ muted: !row.app.muted }));
    return row;
  }

  function showNote(text) {
    rows.clear();
    const note = document.createElement('p');
    note.className = 'mixer-empty';
    note.textContent = text;
    box.replaceChildren(note);
  }

  function render(apps, asked) {
    if (!apps.length) return showNote(t('Şu an ses çıkaran uygulama yok.'));
    const names = new Set(apps.map((app) => app.name));
    const gone = [...rows.keys()].filter((name) => !names.has(name));
    const added = apps.filter((app) => !rows.has(app.name));
    gone.forEach((name) => rows.delete(name));
    added.forEach((app) => rows.set(app.name, createRow(app)));
    for (const app of apps) {
      const row = rows.get(app.name);
      // Kullanıcı bu sırada satıra dokunduysa gelen değer eskidir.
      if (row.touchedAt <= asked - HOLD_MS) row.app = app;
      row.render();
    }
    // Sıra yalnız liste değişince kurulur; satırlar elin altından kaymaz.
    if (gone.length || added.length) box.replaceChildren(...apps.map((app) => rows.get(app.name).el));
  }

  async function sync() {
    if (!open) return;
    const asked = Date.now();
    try {
      const apps = await invokeCmd('get_app_volumes');
      if (open) render(apps ?? [], asked);
    } catch {
      if (open && !rows.size) showNote(t('Uygulama sesleri okunamadı.'));
    }
  }

  btn.addEventListener('click', () => {
    open = !open;
    btn.setAttribute('aria-pressed', String(open));
    card.classList.toggle('is-mixing', open);
    box.hidden = !open;
    if (open) return sync();
    rows.clear();
    box.replaceChildren();
  });

  return { sync };
}
