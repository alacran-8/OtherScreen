// Ayarlar çekmecesi: tema, şehir, Discord kimliği, monitör, autostart, widget'lar, animasyonlar.
import { THEMES, WIDGET_DEFS } from './state.js';
import { invokeCmd, isTauriAvailable } from './tauri.js';
import { every } from './pace.js';
import { createBackup } from './backup.js';
import { t, LANG, LOCALE } from './i18n.js';

const share = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });

export function createSettingsDrawer({ prefs, onPrefsChange, onCityChanged, onDiscordChanged, onToggle, onResetOrder, onPhoto }) {
  const drawer = document.getElementById('settingsDrawer');
  const backdrop = document.getElementById('drawerBackdrop');
  const openBtn = document.getElementById('settingsBtn');
  const closeBtn = document.getElementById('closeSettingsBtn');
  const emptyOpenBtn = document.getElementById('openSettingsFromEmpty');

  const themeGrid = document.getElementById('themeGrid');
  const cityForm = document.getElementById('citySettingsForm');
  const cityInput = document.getElementById('citySettingsInput');
  const unitsSelect = document.getElementById('unitsSelect');
  const cityHint = document.getElementById('citySettingsHint');

  const discordForm = document.getElementById('discordSettingsForm');
  const discordInput = document.getElementById('discordSettingsInput');
  const discordHint = document.getElementById('discordSettingsHint');

  const monitorSelect = document.getElementById('monitorSelect');
  const monitorHint = document.getElementById('monitorHint');
  const autostartToggle = document.getElementById('autostartToggle');
  const reducedMotionToggle = document.getElementById('reducedMotionToggle');
  const beatToggle = document.getElementById('beatToggle');
  const glassWeatherToggle = document.getElementById('glassWeatherToggle');
  const nightToggle = document.getElementById('nightToggle');
  const nightTimes = ['nightFrom', 'nightTo'].map((id) => document.getElementById(id));
  const gameToggle = document.getElementById('gameToggle');
  const usageHint = document.getElementById('usageHint');
  let stopUsage = null;
  const langSelect = document.getElementById('langSelect');
  const photoInput = document.getElementById('photoInput');
  const photoPickBtn = document.getElementById('photoPickBtn');
  const photoClearBtn = document.getElementById('photoClearBtn');
  const photoHint = document.getElementById('photoHint');
  const widgetTogglesEl = document.getElementById('widgetToggles');

  let isOpen = false;
  let lastFocused = null;

  function buildThemeOptions() {
    const frag = document.createDocumentFragment();
    for (const theme of THEMES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-option';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(prefs.theme === theme.id));
      btn.dataset.themeId = theme.id;

      const name = document.createElement('span');
      name.className = 'theme-option-name';
      name.textContent = t(theme.name);

      const swatches = document.createElement('span');
      swatches.className = 'theme-swatches';
      const [deep, main, light, warm] = theme.swatches;
      swatches.style.background = `radial-gradient(circle at 85% 130%, ${warm}, ${light} 28%, ${main} 52%, ${deep} 82%)`;

      btn.append(name, swatches);
      btn.addEventListener('click', () => {
        prefs.theme = theme.id;
        syncThemeSelection();
        onPrefsChange();
      });
      frag.append(btn);
    }
    themeGrid.replaceChildren(frag);
  }

  function syncThemeSelection() {
    for (const el of themeGrid.querySelectorAll('.theme-option')) {
      el.setAttribute('aria-checked', String(el.dataset.themeId === prefs.theme));
    }
  }

  function buildWidgetToggles() {
    const frag = document.createDocumentFragment();
    for (const def of WIDGET_DEFS) {
      const label = document.createElement('label');
      label.className = 'switch-row';

      const text = document.createElement('span');
      text.textContent = t(def.label);

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(prefs.widgets[def.id]);
      input.addEventListener('change', () => {
        prefs.widgets[def.id] = input.checked;
        onPrefsChange();
      });

      label.append(text, input);
      frag.append(label);
    }
    widgetTogglesEl.replaceChildren(frag);
  }

  async function refreshNativeControls() {
    if (!isTauriAvailable()) {
      monitorSelect.disabled = true;
      autostartToggle.disabled = true;
      monitorHint.textContent = t('Monitör ve başlangıç ayarları yalnızca masaüstü uygulamasında etkindir.');
      return;
    }

    try {
      const res = await invokeCmd('get_monitors');
      const frag = document.createDocumentFragment();

      const autoOpt = document.createElement('option');
      autoOpt.value = 'auto';
      autoOpt.textContent = t('Otomatik (ikincil monitör)');
      frag.append(autoOpt);

      for (const mon of res.monitors || []) {
        const opt = document.createElement('option');
        opt.value = mon.id;
        const tag = t(mon.isPrimary ? 'Birincil' : 'İkincil');
        opt.textContent = `${mon.name} · ${mon.width}×${mon.height} (${tag})`;
        frag.append(opt);
      }

      monitorSelect.replaceChildren(frag);
      monitorSelect.value = res.selected || 'auto';
      monitorSelect.disabled = false;
    } catch {
      monitorHint.textContent = t('Monitör listesi okunamadı.');
    }

    try {
      const enabled = await invokeCmd('get_autostart');
      autostartToggle.checked = Boolean(enabled);
      autostartToggle.disabled = false;
    } catch {
      autostartToggle.disabled = true;
    }
  }

  // Bölümler: yalnız seçilen sekmenin grupları görünür.
  const tabs = [...document.querySelectorAll('#settingsTabs [role="tab"]')];
  const body = document.getElementById('settingsBody');
  function showTab(name) {
    tabs.forEach((tab, i) => {
      const on = tab.dataset.show === name;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on) tab.parentElement.style.setProperty('--at', i);
    });
    for (const group of body.children) group.hidden = group.dataset.tab !== name;
    body.scrollTop = 0;
  }
  showTab(tabs[0].dataset.show);
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => showTab(tab.dataset.show));
    tab.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      const next = tabs[(i + step + tabs.length) % tabs.length];
      showTab(next.dataset.show);
      next.focus();
    });
  });

  function open(focusTarget = null) {
    if (focusTarget) showTab(focusTarget.closest('[data-tab]').dataset.tab);
    if (isOpen) {
      if (focusTarget) focusTarget.focus();
      return;
    }
    isOpen = true;
    lastFocused = document.activeElement;
    cityInput.value = prefs.city;
    discordInput.value = prefs.discordGuildId;
    reducedMotionToggle.checked = prefs.reducedMotion;
    beatToggle.checked = prefs.beat;
    glassWeatherToggle.checked = prefs.glassWeather;
    gameToggle.checked = prefs.gameMode;
    nightToggle.checked = prefs.night;
    for (const input of nightTimes) input.value = prefs[input.id];
    syncThemeSelection();

    backdrop.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    onToggle(true);

    refreshNativeControls();
    showUsage();
    stopUsage = every(2000, showUsage);
    (focusTarget || closeBtn).focus();
  }

  // Panelin kendi tüketimi yalnız ayarlar açıkken ölçülür.
  async function showUsage() {
    try {
      const { memory, cpu } = await invokeCmd('get_self_usage');
      const load = LANG === 'tr' ? `%${share.format(cpu)}` : `${share.format(cpu)}%`;
      usageHint.textContent = t('OtherScreen şu an {mb} MB bellek ve {cpu} işlemci kullanıyor.', { mb: Math.round(memory / 1024 ** 2), cpu: load });
    } catch {
      usageHint.textContent = '';
    }
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    stopUsage();
    onToggle(false);
    backdrop.hidden = true;
    // Açan düğme bu arada yenilenmiş olabilir (uygulama destesi); odak çekmecede kalmasın.
    (lastFocused?.isConnected ? lastFocused : openBtn).focus();
    drawer.setAttribute('aria-hidden', 'true');
  }

  openBtn.addEventListener('click', () => open());
  emptyOpenBtn.addEventListener('click', () => open());
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', close);

  cityForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = cityInput.value.trim().slice(0, 64);
    if (!value) {
      cityHint.textContent = t('Geçerli bir şehir adı girin.');
      return;
    }
    prefs.city = value;
    onPrefsChange();
    onCityChanged();
    cityHint.textContent = t('"{city}" kaydedildi ve hava durumu yenilendi.', { city: value });
  });

  unitsSelect.value = prefs.units;
  unitsSelect.addEventListener('change', () => {
    prefs.units = unitsSelect.value;
    onPrefsChange();
    onCityChanged();
  });

  discordForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = discordInput.value.trim();
    if (value === '') {
      prefs.discordGuildId = '';
      onPrefsChange();
      onDiscordChanged();
      discordHint.textContent = t('Discord sunucu bağlantısı kaldırıldı.');
      return;
    }
    if (!/^\d{15,22}$/.test(value)) {
      discordHint.textContent = t('Sunucu kimliği yalnız 15-22 haneli rakamlardan oluşmalıdır.');
      return;
    }
    prefs.discordGuildId = value;
    onPrefsChange();
    onDiscordChanged();
    discordHint.textContent = t('Sunucu kimliği kaydedildi.');
  });

  monitorSelect.addEventListener('change', async () => {
    const val = monitorSelect.value;
    try {
      const borderless = await invokeCmd('set_monitor', { monitorId: val });
      monitorHint.textContent = borderless
        ? t('Seçilen monitörde kenarlıksız tam ekran moduna geçildi.')
        : t('Normal pencere moduna geçildi.');
    } catch {
      monitorHint.textContent = t('Monitör değiştirilemedi.');
    }
  });

  autostartToggle.addEventListener('change', async () => {
    const target = autostartToggle.checked;
    try {
      const actual = await invokeCmd('set_autostart', { enabled: target });
      autostartToggle.checked = Boolean(actual);
    } catch {
      autostartToggle.checked = !target;
    }
  });

  reducedMotionToggle.addEventListener('change', () => {
    prefs.reducedMotion = reducedMotionToggle.checked;
    onPrefsChange();
  });

  glassWeatherToggle.addEventListener('change', () => {
    prefs.glassWeather = glassWeatherToggle.checked;
    onPrefsChange();
  });

  beatToggle.addEventListener('change', () => {
    prefs.beat = beatToggle.checked;
    onPrefsChange();
  });

  gameToggle.addEventListener('change', () => {
    prefs.gameMode = gameToggle.checked;
    onPrefsChange();
  });

  nightToggle.addEventListener('change', () => {
    prefs.night = nightToggle.checked;
    onPrefsChange();
  });
  for (const input of nightTimes) {
    input.addEventListener('change', () => {
      if (!input.value) return;
      prefs[input.id] = input.value;
      onPrefsChange();
    });
  }

  langSelect.value = LANG;
  langSelect.addEventListener('change', () => {
    prefs.lang = langSelect.value;
    onPrefsChange();
    window.location.reload();
  });

  photoPickBtn.addEventListener('click', () => photoInput.click());
  photoInput.addEventListener('change', async () => {
    const [file] = photoInput.files;
    photoInput.value = '';
    if (!file) return;
    try {
      await onPhoto(file, photoPickBtn);
      photoClearBtn.hidden = false;
      photoHint.textContent = t('Kendi fotoğrafın camın arkasında görünür. Bilgisayarından çıkmaz.');
    } catch {
      photoHint.textContent = t('Bu dosya açılamadı. JPG, PNG ya da WebP seç.');
    }
  });
  photoClearBtn.addEventListener('click', async () => {
    await onPhoto(null, photoClearBtn);
    photoClearBtn.hidden = true;
    photoPickBtn.focus();
  });

  document.getElementById('resetOrderBtn').addEventListener('click', onResetOrder);
  createBackup();

  buildThemeOptions();
  buildWidgetToggles();

  return {
    open,
    close,
    isOpen: () => isOpen,
    showPhotoClear: () => { photoClearBtn.hidden = false; },
    syncThemeSelection,
    syncWidgets: buildWidgetToggles,
    focusCity: () => open(cityInput),
  };
}
