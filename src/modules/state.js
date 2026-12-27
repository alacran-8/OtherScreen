// Yerel ayarlar, tema tanımları ve localStorage yönetimi.

// base ve glow duvar kâğıdını, tint camın rengini belirler (bkz. glass.js).
export const THEMES = [
  {
    id: 'gece', name: 'Gece', swatches: ['#060a16', '#2458d6', '#6fb1ff', '#ffa36b'],
    base: ['#04060c', '#0a1226'], glow: ['#3568e8', '#3f86ff', '#1b3f9c', '#ff9a5e'],
    tint: 'rgba(10, 13, 22, 0.54)',
  },
  {
    id: 'gun', name: 'Gündüz', light: true, swatches: ['#e9f1ff', '#8fb8ff', '#ffd9c2', '#ff9d73'],
    base: ['#eef4ff', '#cfdff8'], glow: ['#a9c8ff', '#7fafff', '#d5e4ff', '#ffb08a'],
    tint: 'rgba(255, 255, 255, 0.6)',
  },
  {
    id: 'okyanus', name: 'Okyanus', swatches: ['#021a26', '#0b7f94', '#3fd6c8', '#d8f5a2'],
    base: ['#02141f', '#04293a'], glow: ['#0c86a0', '#1cc0bd', '#06566c', '#c4f394'],
    tint: 'rgba(3, 22, 32, 0.6)',
  },
  {
    id: 'koz', name: 'Gün Batımı', swatches: ['#1d0813', '#c2324f', '#ff7a45', '#ffc46b'],
    base: ['#16060f', '#350d20'], glow: ['#b52a4c', '#ff6a42', '#6d1838', '#ffc668'],
    tint: 'rgba(28, 9, 18, 0.58)',
  },
  {
    id: 'orman', name: 'Orman', swatches: ['#061a14', '#1f7a55', '#8fce6a', '#f0df8c'],
    base: ['#04130f', '#0a2a20'], glow: ['#1d8058', '#66c46a', '#11553d', '#eedf86'],
    tint: 'rgba(5, 22, 17, 0.6)',
  },
  {
    id: 'grafit', name: 'Grafit', swatches: ['#0e0f12', '#4a505c', '#9aa3b2', '#e6e9ee'],
    base: ['#0a0b0d', '#17191e'], glow: ['#4d5461', '#8b95a6', '#2c3037', '#dfe4ec'],
    tint: 'rgba(16, 17, 20, 0.54)',
  },
];

export const WIDGET_DEFS = [
  { id: 'clock', label: 'Saat ve Hava' },
  { id: 'system', label: 'Sistem' },
  { id: 'claude', label: 'Claude Kullanımı' },
  { id: 'media', label: 'Medya' },
  { id: 'tasks', label: 'Görevler ve Notlar' },
  { id: 'discord', label: 'Mesajlar' },
];

export const DEFAULT_ORDER = ['clock', 'system', 'claude', 'media', 'tasks', 'discord'];

const DEFAULT_WIDGETS = {
  clock: true,
  system: true,
  claude: true,
  media: true,
  tasks: true,
  discord: true,
};

// Programın eski adı; değişirse kayıtlı görevler ve ayarlar kaybolur.
const STORAGE_PREFIX = 'yanpanel.';

export function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveJson(key, value) {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // Depolama doluysa sessizce yoksay.
  }
}

// İlk açılış şehri bilgisayarın saat diliminden gelir.
function localCity() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const city = zone.split('/').pop().replace(/_/g, ' ');
  return !city || city === 'Istanbul' || city === 'UTC' ? 'İstanbul' : city;
}

// Windows'u İngilizce kullanan herkes ABD'de değildir; saat dilimine de bakılır.
function localUnits() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  return navigator.language === 'en-US' && zone.startsWith('America/') ? 'imperial' : 'metric';
}

export function loadPrefs() {
  let saved = loadJson('prefs', {});
  if (typeof saved !== 'object') saved = {};
  const themeIds = new Set(THEMES.map((t) => t.id));
  const theme = themeIds.has(saved.theme) ? saved.theme : THEMES[0].id;
  const city = typeof saved.city === 'string' && saved.city.trim() ? saved.city.trim().slice(0, 64) : localCity();
  const discordGuildId = typeof saved.discordGuildId === 'string' && /^\d{15,22}$/.test(saved.discordGuildId)
    ? saved.discordGuildId
    : '';
  const units = ['metric', 'imperial'].includes(saved.units) ? saved.units : localUnits();
  const reducedMotion = Boolean(saved.reducedMotion);
  const beat = saved.beat !== false;
  const glassWeather = saved.glassWeather !== false;
  const lyrics = saved.lyrics === true;
  const gameMode = saved.gameMode !== false;
  const night = saved.night !== false;
  const hour = (value, fallback) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback);
  const nightFrom = hour(saved.nightFrom, '23:00');
  const nightTo = hour(saved.nightTo, '07:00');
  const lang = ['tr', 'en'].includes(saved.lang) ? saved.lang : undefined;
  const widgets = { ...DEFAULT_WIDGETS };
  if (saved.widgets && typeof saved.widgets === 'object') {
    for (const key of Object.keys(DEFAULT_WIDGETS)) {
      if (typeof saved.widgets[key] === 'boolean') {
        widgets[key] = saved.widgets[key];
      }
    }
  }
  // Eski sürümde bu kart yalnız sunucu özetiydi ve kapalı gelirdi; mesajlar gelince bir kez açılır.
  if (!('inboxOnlyDiscord' in saved)) widgets.discord = true;
  const inboxOnlyDiscord = Boolean(saved.inboxOnlyDiscord);
  const ids = WIDGET_DEFS.map((d) => d.id);
  const valid = Array.isArray(saved.order) && saved.order.length === ids.length && ids.every((id) => saved.order.includes(id));
  return { theme, city, units, discordGuildId, reducedMotion, beat, glassWeather, lyrics, gameMode, night, nightFrom, nightTo, lang, inboxOnlyDiscord, widgets, order: valid ? saved.order : [...DEFAULT_ORDER] };
}

export function savePrefs(prefs) {
  saveJson('prefs', prefs);
}

export function isReducedMotionActive(userReducedMotion) {
  if (userReducedMotion) return true;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
