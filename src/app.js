// OtherScreen ana giriş noktası — bileşen yaşam döngüsü, görünürlük duraklatma ve tema yönetimi.
import { DEFAULT_ORDER, THEMES, loadJson, saveJson, loadPrefs, savePrefs, isReducedMotionActive } from './modules/state.js';
import { t, translatePage } from './modules/i18n.js';
import { createDock } from './modules/dock.js';
import { every } from './modules/pace.js';
import { createFocusTimer } from './modules/focus.js';
import { setSun } from './modules/wallpaper.js';
import { loadPhoto, savePhoto, clearPhoto } from './modules/photo.js';
import { hydrateStaticIcons } from './modules/icons.js';
import { createLiquid } from './modules/liquid.js';
import { setAnimationFlags } from './modules/anim.js';
import { invokeCmd, listenEvent } from './modules/tauri.js';
import { createClockWidget } from './modules/clock.js';
import { createCalendar } from './modules/calendar.js';
import { createWeatherWidget } from './modules/weather.js';
import { createSystemWidget } from './modules/system.js';
import { createClaudeWidget } from './modules/claude.js';
import { createMediaWidget } from './modules/media.js';
import { createTasksWidget, dueLabel, parseDue } from './modules/tasks.js';
import { createDiscordWidget } from './modules/discord.js';
import { createInboxWidget } from './modules/inbox.js';
import { createStage } from './modules/stage.js';
import { createSearch } from './modules/search.js';
import { createGameMode } from './modules/game.js';
import { createNight } from './modules/night.js';
import { createSettingsDrawer } from './modules/settings.js';

const firstRun = loadJson('prefs', null) === null;
const prefs = loadPrefs();
translatePage();
setSun(loadJson('sun', null)); // Son bilinen saatler: açılışta ışık yer değiştirmesin.
const gridEl = document.getElementById('dashboardGrid');
const emptyNoticeEl = document.getElementById('emptyDashboardNotice');
const themeCycleBtn = document.getElementById('themeCycleBtn');
const statusBadge = document.getElementById('statusBadge');
const hideBtn = document.getElementById('hideBtn');

let windowVisible = !document.hidden;
let covered = false; // Tam ekran bir uygulama panelin önünü kapatıyor.

hydrateStaticIcons(document);

const themeOf = (id) => THEMES.find((x) => x.id === id) || THEMES[0];

const liquid = createLiquid({
  grid: gridEl,
  canvas: document.getElementById('wallpaper'),
  dockbar: document.getElementById('dockbar'),
  notice: emptyNoticeEl,
  stageEl: document.getElementById('stage'),
  drawer: document.getElementById('settingsDrawer'),
  getTheme: () => themeOf(prefs.theme),
  isReduced: () => isReducedMotionActive(prefs.reducedMotion),
  onOrder: (order) => {
    prefs.order = order;
    savePrefs(prefs);
  },
});

// Alt çubuk kısa bilgi için genişler, süre dolunca daralır.
let sayTimer = null;
function say(text, ms = 7000) {
  statusBadge.textContent = text;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { statusBadge.textContent = ''; }, ms);
}

const stage = createStage({
  setStage: liquid.setStage,
  isReduced: () => isReducedMotionActive(prefs.reducedMotion),
  say,
});

const calendar = createCalendar({
  onPick: (day) => {
    if (!tasksWidget.compose(day)) say(t('Görev eklemek için Görevler kartını aç'));
  },
});
const clockWidget = createClockWidget({
  onMinute: () => liquid.pulse(document.getElementById('clockDisplay')),
  onDay: () => {
    calendar.render();
    tasksWidget.refresh();
  },
});
const game = createGameMode({
  say,
  onChange: (state) => {
    covered = state.covered;
    liquid.setCalm(state.active);
    syncPollingLifecycle();
    mediaWidget.syncBeat();
  },
});
const night = createNight({
  prefs,
  // Kullanılan ekran karartılmaz: yerleşik pencere, oyun, odak sayacı ya da açık ayarlar.
  canRest: () => !stage.isOpen() && !game.isOn() && !settingsDrawer.isOpen() && document.getElementById('focusRun').hidden,
  onChange: () => {
    if (night.isOn()) stage.release();
    syncPollingLifecycle();
    mediaWidget.syncBeat();
  },
});
const systemWidget = createSystemWidget({ onStats: game.addStats });
const claudeWidget = createClaudeWidget({ say });
const mediaWidget = createMediaWidget({
  onTrack: () => liquid.pulse(document.getElementById('coverFrame')),
  hasLyrics: () => prefs.lyrics,
  setLyrics: (on) => {
    prefs.lyrics = on;
    savePrefs(prefs);
    say(t(on ? 'Sözler açık: parça ve sanatçı adı lrclib.net adresine sorulur' : 'Sözler kapalı'));
  },
  onNow: (track) => night.setSong(track),
  canBeat: () => prefs.beat && !night.isOn() && !game.isOn() && !isReducedMotionActive(prefs.reducedMotion),
});
const tasksWidget = createTasksWidget({
  isMotionReduced: () => prefs.reducedMotion,
  onDone: (el) => liquid.pulse(el, 6),
  onDue: (todo, li) => {
    night.wake();
    say(todo.text, 60_000);
    if (li) liquid.pulse(li, 22);
  },
  onChange: calendar.mark,
});

let settingsDrawer = null;

// Camdaki hava yalnız saat kartı açıkken görünür; kart kapalıyken hava okunmaz.
let sky = [0, 0];
function syncSky() {
  liquid.setWet(prefs.glassWeather && prefs.widgets.clock ? sky : [0, 0]);
}

const weatherWidget = createWeatherWidget({
  getCity: () => prefs.city,
  getUnits: () => prefs.units,
  onSun: (hours) => {
    if (!setSun(hours)) return;
    saveJson('sun', hours);
    drawnLight = -1;
    syncDaylight();
  },
  onOpenCitySettings: () => settingsDrawer?.focusCity(),
  onSky: (next) => {
    sky = next;
    syncSky();
  },
});

const discordWidget = createDiscordWidget({ getGuildId: () => prefs.discordGuildId });
const inboxWidget = createInboxWidget({
  getOnlyDiscord: () => prefs.inboxOnlyDiscord,
  setOnlyDiscord: (on) => {
    prefs.inboxOnlyDiscord = on;
    savePrefs(prefs);
  },
  onNew: (li, count) => {
    liquid.pulse(li, 14);
    game.addMessages(count);
  },
  onDiscord: stage.dockDiscord,
  say,
});
// Komutun adı ve simgesi düğmenin kendisinden gelir; görünmeyen ya da kapalı düğme listelenmez.
const COMMAND_BUTTONS = ['focusPauseBtn', 'focusStopBtn', 'mediaToggleBtn', 'mediaNextBtn', 'mediaPrevBtn', 'speakerBtn', 'micBtn', 'mixerBtn', 'nightBtn', 'settingsBtn', 'hideBtn'];
const FOCUS_MAX = 180;

const search = createSearch({
  stage,
  say,
  // "odak 40", "mola 5", "görev süt al" ya da zamanla başlayan her görev.
  typedCommand(typed) {
    const [, kind, count] = /^(odak|focus|mola|break)\s+(\d{1,3})$/i.exec(typed) ?? [];
    const minutes = Number(count);
    if (minutes >= 1 && minutes <= FOCUS_MAX) {
      const rest = /^(mola|break)$/i.test(kind);
      return { icon: 'play', name: t(rest ? '{n} dakika mola' : '{n} dakika odaklan', { n: minutes }), hint: t('Başlat'), run: () => focusTimer.start(minutes, rest) };
    }
    const text = (/^(?:görev|task)\s+(\S.*)$/iu.exec(typed)?.[1] ?? typed).slice(0, 160);
    const due = parseDue(text);
    if (!due && text === typed) return null;
    const name = due ? `${dueLabel(due)} ${due.text}` : text;
    return { icon: 'plus', name, hint: t('Görev ekle'), run: () => {
      tasksWidget.add(text);
      say(t('Görev eklendi: {name}', { name }));
    } };
  },
  commands: () => [
    ...COMMAND_BUTTONS.map((id) => document.getElementById(id)).filter((el) => el.offsetParent && !el.disabled).map((el) => ({
      svg: el.querySelector('svg').cloneNode(true), name: el.getAttribute('aria-label') || el.title, hint: t('Panel'), run: () => el.click(),
    })),
    ...THEMES.filter((x) => x.id !== prefs.theme).map((x) => ({
      icon: 'palette', name: t('Tema: {name}', { name: t(x.name) }), hint: t('Panel'), run: () => setTheme(x.id),
    })),
  ],
});
document.getElementById('dockDiscordBtn').addEventListener('click', stage.dockDiscord);
document.getElementById('pickWindowBtn').addEventListener('click', search.open);

let drawnTheme = prefs.theme;

function applyThemeAndMotion() {
  document.documentElement.dataset.theme = prefs.theme;
  themeCycleBtn.title = `${t('Temayı değiştir')} (${t(themeOf(prefs.theme).name)})`;
  if (drawnTheme !== prefs.theme) {
    const old = drawnTheme;
    drawnTheme = prefs.theme;
    // Yeni tema, seçildiği düğmeden dalga gibi yayılır.
    liquid.setTheme(themeOf(prefs.theme), document.activeElement?.closest('.theme-option') || themeCycleBtn, old);
  }

  const reduced = isReducedMotionActive(prefs.reducedMotion);
  document.documentElement.dataset.reducedMotion = prefs.reducedMotion ? 'true' : 'false';
  setAnimationFlags({ reduced });
  mediaWidget.syncBeat();
}

// Duvar kâğıdının ışığı günün saatini izler: 20 dakikada bir tek çizim.
const lightStep = () => Math.floor(Date.now() / (20 * 60_000));
let drawnLight = lightStep();

function syncDaylight() {
  if (drawnLight === lightStep() || document.documentElement.dataset.paused === 'true') return;
  drawnLight = lightStep();
  liquid.setTheme(themeOf(prefs.theme), null, prefs.theme);
}

function syncPollingLifecycle() {
  const visible = windowVisible && !covered;
  const seen = visible && !night.isOn();
  const paused = !seen;
  document.documentElement.dataset.paused = paused ? 'true' : 'false';
  setAnimationFlags({ paused });
  if (paused) liquid.hide();
  else liquid.show();
  syncDaylight();

  const activeClock = seen && prefs.widgets.clock;
  const activeSystem = seen && prefs.widgets.system;
  const activeClaude = seen && prefs.widgets.claude;
  const activeMedia = visible && // Gece ekranı da çalan parçayı yazar.
     prefs.widgets.media;
  const activeDiscord = seen && prefs.widgets.discord;

  if (activeClock) {
    clockWidget.start();
    weatherWidget.start();
  } else {
    clockWidget.stop();
    weatherWidget.stop();
  }

  if (activeSystem) systemWidget.start();
  else systemWidget.stop();

  if (activeClaude) claudeWidget.start();
  else claudeWidget.stop();

  if (activeMedia) mediaWidget.start();
  else mediaWidget.stop();

  if (activeDiscord) {
    discordWidget.start();
    inboxWidget.start();
  } else {
    discordWidget.stop();
    inboxWidget.stop();
  }
}

function applyWidgetVisibility() {
  liquid.setVisible(new Set(Object.keys(prefs.widgets).filter((id) => prefs.widgets[id])));
  syncPollingLifecycle();
}

function handlePrefsChange() {
  savePrefs(prefs);
  applyThemeAndMotion();
  applyWidgetVisibility();
  syncSky();
  syncGameMode();
}

function syncGameMode() {
  invokeCmd('set_game_mode', { enabled: prefs.gameMode }).catch(() => {});
}

settingsDrawer = createSettingsDrawer({
  prefs,
  onPrefsChange: handlePrefsChange,
  onToggle: (open) => {
    // Yerleşik pencere çekmecenin üstünde kalırdı.
    if (open) stage.release();
    liquid.setDrawer(open);
  },
  onResetOrder: () => {
    prefs.order = [...DEFAULT_ORDER];
    savePrefs(prefs);
    liquid.setOrder(prefs.order);
  },
  onCityChanged: () => weatherWidget.refreshNow(),
  onDiscordChanged: () => discordWidget.refreshNow(),
  onPhoto: async (file, from) => {
    const bitmap = file ? await savePhoto(file) : await clearPhoto().then(() => null);
    liquid.setPhoto(bitmap, from);
  },
});

createDock({
  onAdd: (field) => settingsDrawer.open(field),
  onLaunch: (el) => liquid.pulse(el, 12),
});

const focusTimer = createFocusTimer({
  onLevel: liquid.setWater,
  onHint: say,
  onDone: (rest) => {
    night.wake();
    say(t(rest ? 'Mola bitti' : 'Odak bitti'));
    calendar.render();
    liquid.pulse(document.getElementById('clockDisplay'), 26);
  },
});

function setTheme(id) {
  prefs.theme = id;
  settingsDrawer.syncThemeSelection();
  handlePrefsChange();
}

// Tema hızlı geçiş düğmesi
themeCycleBtn.addEventListener('click', () => {
  const idx = THEMES.findIndex((x) => x.id === prefs.theme);
  setTheme(THEMES[(idx + 1) % THEMES.length].id);
});

// Sistem tepsisine gizle düğmesi
hideBtn.addEventListener('click', () => {
  invokeCmd('hide_window').catch(() => {});
});

// Klavye kısayolları
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && settingsDrawer.isOpen()) {
    e.preventDefault();
    settingsDrawer.close();
    return;
  }
  if (e.ctrlKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (settingsDrawer.isOpen()) settingsDrawer.close();
    search.toggle();
    return;
  }
  if (e.ctrlKey && e.key === ',') {
    e.preventDefault();
    if (settingsDrawer.isOpen()) settingsDrawer.close();
    else settingsDrawer.open();
  }
});

every(60_000, syncDaylight);

// Pencere gizliyken tüm yoklamayı ve animasyonları durdur
document.addEventListener('visibilitychange', () => {
  windowVisible = !document.hidden;
  syncPollingLifecycle();
});

listenEvent('otherscreen://visibility', (event) => {
  windowVisible = Boolean(event?.payload?.visible) && !document.hidden;
  syncPollingLifecycle();
});

listenEvent('otherscreen://open-settings', () => {
  night.wake();
  windowVisible = true;
  syncPollingLifecycle();
  settingsDrawer.open();
});

window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => {
  applyThemeAndMotion();
});

// Başlangıç
liquid.setOrder(prefs.order);
applyThemeAndMotion();
applyWidgetVisibility();
syncGameMode();
tasksWidget.refresh();
loadPhoto().then((bitmap) => {
  if (!bitmap) return;
  liquid.setPhoto(bitmap, null);
  settingsDrawer.showPhotoClear();
}).catch(() => {});
invokeCmd('set_tray_labels', { labels: [t('Göster / Gizle'), t('Ayarlar'), t('Çıkış')] }).catch(() => {});
if (firstRun) {
  savePrefs(prefs);
  // Claude Code kullanmayan biri boş kart görmesin.
  invokeCmd('get_claude_usage').then((u) => {
    if (u.week || u.cacheWeek) return;
    prefs.widgets.claude = false;
    settingsDrawer.syncWidgets();
    handlePrefsChange();
  }).catch(() => {});
}
