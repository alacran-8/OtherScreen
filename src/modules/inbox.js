// Mesajlar kartı: Windows'un bildirim merkezini okur (Discord, WhatsApp...). İçerik saklanmaz, dışarı gitmez.
import { invokeCmd, isTauriAvailable } from './tauri.js';
import { loadIcon } from './dock.js';
import { createIcon } from './icons.js';
import { every } from './pace.js';
import { t, LANG } from './i18n.js';

const POLL_MS = 4000;
const isDiscord = (n) => /discord/i.test(`${n.app} ${n.appId}`);
const ago = new Intl.RelativeTimeFormat(LANG, { style: 'narrow', numeric: 'auto' });

export function timeAgo(ms, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - ms) / 60_000));
  if (min < 1) return t('şimdi');
  if (min < 60) return ago.format(-min, 'minute');
  return min < 1440 ? ago.format(-Math.floor(min / 60), 'hour') : ago.format(-Math.floor(min / 1440), 'day');
}

export function createInboxWidget({ getOnlyDiscord, setOnlyDiscord, onNew, onDiscord, say }) {
  const list = document.getElementById('inboxList');
  const empty = document.getElementById('inboxEmpty');
  const emptyText = document.getElementById('inboxEmptyText');
  const allowBtn = document.getElementById('inboxAllowBtn');
  const filterBtn = document.getElementById('inboxFilterBtn');

  let rows = new Map(); // anahtar -> { li, time }
  let known = null; // İlk okumada gelenler yeni sayılmaz.
  let state = { access: isTauriAvailable() ? 'allowed' : 'desktop', items: [] };
  let stopPolling = null;
  let active = false;
  let inFlight = false;

  // Uygulama simgesi bir kez okunur; okunamayanın yerinde yalnız baş harf kalır.
  const icons = new Map();
  function iconOf(id) {
    if (!icons.has(id)) icons.set(id, loadIcon(id).catch(() => null));
    return icons.get(id);
  }

  const keyOf = (n) => `${n.id}|${n.title}|${n.body}`;

  function text(tag, className, value) {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = value;
    return el;
  }

  function buildRow(n) {
    const li = document.createElement('li');
    li.className = 'inbox-item';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'inbox-open';
    const head = text('span', 'inbox-head', '');
    const time = text('span', 'inbox-time', '');
    const name = n.title || n.app;
    head.append(text('strong', 'inbox-title', name), text('span', 'inbox-app', n.app), time);
    const face = text('span', 'inbox-face', name.slice(0, 1));
    face.setAttribute('aria-hidden', 'true');
    face.dataset.tone = String([...name].reduce((sum, c) => sum + c.codePointAt(0), 0) % 3);
    if (n.appId) {
      iconOf(n.appId).then((src) => {
        if (!src) return;
        const img = document.createElement('img');
        img.alt = '';
        img.src = src;
        face.append(img);
      });
    }
    open.append(face, head);
    if (n.body) open.append(text('span', 'inbox-body', n.body));
    open.title = t(isDiscord(n) ? "Discord'u panele al" : '{name} aç', { name: n.app });
    open.addEventListener('click', () => {
      if (isDiscord(n)) onDiscord();
      else if (n.appId) invokeCmd('launch_app', { id: n.appId }).catch(() => say(t('{name} açılamadı', { name: n.app })));
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'todo-del';
    del.title = t('Bildirimi kaldır');
    del.setAttribute('aria-label', t('Bildirimi kaldır'));
    del.append(createIcon('close'));
    del.addEventListener('click', () => {
      state.items = state.items.filter((x) => x !== n);
      render();
      invokeCmd('dismiss_notification', { id: n.id }).catch(() => {});
    });
    li.append(open, del);
    return { li, time };
  }

  function render(fresh = new Set()) {
    const only = getOnlyDiscord();
    filterBtn.setAttribute('aria-pressed', String(only));
    const shown = state.items.filter((n) => !only || isDiscord(n));
    const next = new Map();
    for (const n of shown) {
      const key = keyOf(n);
      const row = rows.get(key) || buildRow(n);
      if (fresh.has(key)) row.li.classList.add('is-entering');
      const when = timeAgo(n.time);
      if (row.time.textContent !== when) row.time.textContent = when;
      next.set(key, row);
    }
    // Sıra aynıysa listeye dokunma; odak ve kaydırma yeri korunur.
    if ([...next.keys()].join('\n') !== [...rows.keys()].join('\n')) list.replaceChildren(...[...next.values()].map((r) => r.li));
    rows = next;

    list.hidden = !shown.length;
    empty.hidden = Boolean(shown.length);
    allowBtn.hidden = state.access !== 'unspecified';
    emptyText.textContent = {
      allowed: t('Yeni mesaj yok. Discord, WhatsApp ve diğer uygulamaların bildirimleri burada görünür.'),
      unspecified: t('Mesajların burada görünmesi için bildirim izni gerekir. İçerik bilgisayarından çıkmaz.'),
      denied: t('Bildirim izni kapalı. Windows Ayarları, Gizlilik, Bildirimler bölümünden açabilirsin.'),
      desktop: t('Mesajlar yalnızca masaüstü uygulamasında görünür.'),
    }[state.access];
    return [...next].find(([key]) => fresh.has(key))?.[1].li;
  }

  async function poll() {
    if (!active || inFlight || !isTauriAvailable()) return;
    inFlight = true;
    try {
      const next = await invokeCmd('get_notifications');
      const keys = new Set(next.items.map(keyOf));
      const fresh = known ? new Set([...keys].filter((k) => !known.has(k))) : new Set();
      known = keys;
      state = next;
      const first = render(fresh);
      if (first) onNew(first, fresh.size);
    } catch {
      // Windows geçici hata verirse son liste kalır.
    } finally {
      inFlight = false;
    }
  }

  filterBtn.addEventListener('click', () => {
    setOnlyDiscord(!getOnlyDiscord());
    render();
  });
  allowBtn.addEventListener('click', async () => {
    try {
      state.access = await invokeCmd('request_notification_access');
    } catch {
      state.access = 'denied';
    }
    render();
    poll();
  });
  render();

  return {
    start() {
      if (active) return;
      active = true;
      poll();
      stopPolling = every(POLL_MS, poll);
    },
    stop() {
      active = false;
      stopPolling?.();
    },
  };
}
