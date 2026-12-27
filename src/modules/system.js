// Sistem izleyicisi: ölçümler, istenince en çok yoran uygulamalar + 60 saniyelik çizgi grafik + ağ hızı (2 sn aralık).
import { invokeCmd } from './tauri.js';
import { animateNumber, isBigChange } from './anim.js';
import { every } from './pace.js';
import { t, percent, LOCALE } from './i18n.js';
import { loadJson, saveJson } from './state.js';

const MAX_POINTS = 30;
const POLL_MS = 2000;
const CHART_MIN_TOP = 40;
const DISK_FULL_PCT = 90; // Disk dolmaya yakınsa ayrıntı açılmadan da görünür.
const APP_ROW_PX = 26; // styles.css .top-app yüksekliği

const decimalFmt = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function formatGb(bytes) {
  return decimalFmt.format(bytes / 1024 ** 3);
}

function formatSpeed(bytesPerSec) {
  if (bytesPerSec >= 1024 ** 2) {
    return `${decimalFmt.format(bytesPerSec / 1024 ** 2)} MB/s`;
  }
  return `${Math.round(bytesPerSec / 1024)} KB/s`;
}

function buildLinePath(values, width, height) {
  if (values.length === 0) return '';
  const padY = 5;
  const usableH = height - padY * 2;
  // İlk dakikada az örnek varken çizgi yine de kartın tamamına yayılır.
  const stepX = width / Math.max(1, values.length - 1);

  const pts = (values.length === 1 ? [values[0], values[0]] : values).map((v, idx) => {
    const x = (idx * stepX).toFixed(1);
    const clamped = Math.max(0, Math.min(100, v));
    const y = (padY + usableH * (1 - clamped / 100)).toFixed(1);
    return [x, y];
  });
  return pts.reduce((path, [x, y], i) => {
    if (i === 0) return `M ${x},${y}`;
    const mid = ((Number(pts[i - 1][0]) + Number(x)) / 2).toFixed(1);
    return `${path} C ${mid},${pts[i - 1][1]} ${mid},${y} ${x},${y}`;
  }, '');
}

function buildAreaPath(values, width, height) {
  if (values.length === 0) return '';
  const line = buildLinePath(values, width, height);
  const endX = width.toFixed(1);
  return `${line} L ${endX},${height} L 0,${height} Z`;
}

export function appLabel(name) {
  if (name.toLowerCase() === 'svchost') return t('Windows hizmetleri');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const loadLabel = (pct) => t(pct >= 80 ? 'Yüksek yük' : pct >= 40 ? 'Orta yük' : 'Sakin');

export function createSystemWidget({ onStats }) {
  const gpuMetric = document.getElementById('gpuMetric');
  const gpuMeter = document.getElementById('gpuMeter');
  const gpuPctEl = document.getElementById('gpuPct');
  const gpuSubEl = document.getElementById('gpuSub');
  const cpuMeter = document.getElementById('cpuMeter');
  const ramMeter = document.getElementById('ramMeter');
  const diskMeter = document.getElementById('diskMeter');

  const cpuPctEl = document.getElementById('cpuPct');
  const ramPctEl = document.getElementById('ramPct');
  const diskPctEl = document.getElementById('diskPct');

  const cpuSubEl = document.getElementById('cpuSub');
  const ramSubEl = document.getElementById('ramSub');
  const diskSubEl = document.getElementById('diskSub');

  const netDownEl = document.getElementById('netDown');
  const netUpEl = document.getElementById('netUp');

  const cpuLinePath = document.getElementById('cpuLinePath');
  const gpuLinePath = document.getElementById('gpuLinePath');
  const cpuAreaPath = document.getElementById('cpuAreaPath');
  const card = document.querySelector('.card-system');
  const diskMetric = document.getElementById('diskMetric');

  const chartEl = document.getElementById('systemChart');
  const appsEl = document.getElementById('topApps');
  const appsBtn = document.getElementById('topAppsBtn');
  let showApps = loadJson('topApps', false) === true;

  const cpuHistory = [];
  const gpuHistory = [];

  const prev = {
    cpu: -1,
    gpu: -1,
    ramPct: -1,
    diskPct: -1,
    cpuSub: '',
    gpuSub: '',
    ramSub: '',
    diskSub: '',
    down: '',
    up: '',
  };

  let stopPolling = null;
  let active = false;
  let inFlight = false;

  function setText(el, key, text) {
    if (prev[key] === text) return;
    el.textContent = text;
    prev[key] = text;
  }

  function setPercent(key, meter, el, pct) {
    if (prev[key] === pct) return;
    const from = prev[key] < 0 ? pct : prev[key];
    meter.style.transitionDuration = isBigChange(from, pct) ? '' : '0s';
    setMeter(meter, pct);
    animateNumber(el, from, pct, (n) => String(Math.round(n)));
    prev[key] = pct;
  }

  function setMeter(el, pct) {
    el.style.transform = `translateX(${Math.max(0, Math.min(100, pct)) - 100}%)`;
  }

  function updateDom(stats) {
    const cpu = Math.round(stats.cpu);
    const ramPct = stats.ram.total > 0 ? Math.round((stats.ram.used / stats.ram.total) * 100) : 0;
    const diskPct = stats.disk.total > 0 ? Math.round((stats.disk.used / stats.disk.total) * 100) : 0;

    setPercent('cpu', cpuMeter, cpuPctEl, cpu);
    setText(cpuSubEl, 'cpuSub', loadLabel(cpu));

    gpuMetric.hidden = stats.gpu == null;
    if (stats.gpu != null) {
      const gpu = Math.round(stats.gpu);
      setPercent('gpu', gpuMeter, gpuPctEl, gpu);
      setText(gpuSubEl, 'gpuSub', loadLabel(gpu));
    }

    setPercent('ramPct', ramMeter, ramPctEl, ramPct);
    setText(ramSubEl, 'ramSub', `${formatGb(stats.ram.used)} / ${formatGb(stats.ram.total)} GB`);

    setPercent('diskPct', diskMeter, diskPctEl, diskPct);
    syncDisk();
    const freeGb = Math.round(Math.max(0, stats.disk.total - stats.disk.used) / 1024 ** 3);
    setText(diskSubEl, 'diskSub', t('{n} GB boş', { n: freeGb }));

    setText(netDownEl, 'down', formatSpeed(stats.net.down));
    setText(netUpEl, 'up', formatSpeed(stats.net.up));

    cpuHistory.push(stats.cpu);
    if (cpuHistory.length > MAX_POINTS) cpuHistory.shift();
    if (stats.gpu != null) gpuHistory.push(stats.gpu);
    if (gpuHistory.length > MAX_POINTS) gpuHistory.shift();

    // Düşük yükte de çizgi okunsun diye tavan son dakikaya uyar.
    const top = Math.max(CHART_MIN_TOP, ...cpuHistory, ...gpuHistory);
    const scale = (history) => history.map((v) => (v / top) * 100);
    const scaled = scale(cpuHistory);
    gpuLinePath.setAttribute('d', buildLinePath(scale(gpuHistory), 300, 68));
    cpuLinePath.setAttribute('d', buildLinePath(scaled, 300, 68));
    cpuAreaPath.setAttribute('d', buildAreaPath(scaled, 300, 68));
  }

  function cell(className, text) {
    const el = document.createElement('span');
    el.className = className;
    el.textContent = text;
    return el;
  }

  // Yarım satır görünmesin diye yalnız sığan kadarı yazılır.
  function renderApps(apps) {
    const rows = apps.slice(0, Math.floor(appsEl.clientHeight / APP_ROW_PX)).map((app) => {
      const row = document.createElement('div');
      row.className = 'top-app';
      row.setAttribute('role', 'listitem');
      row.append(
        cell('top-app-name', appLabel(app.name)),
        cell('mono-num', percent(app.cpu, decimalFmt.format(app.cpu))),
        cell('mono-num', app.memory >= 1024 ** 3 ? `${formatGb(app.memory)} GB` : `${Math.round(app.memory / 1024 ** 2)} MB`),
      );
      return row;
    });
    appsEl.replaceChildren(...rows);
  }

  async function pollApps() {
    if (!active || !showApps) return;
    try {
      const apps = await invokeCmd('get_top_apps');
      if (showApps) renderApps(apps);
    } catch {
      // Eski liste kalır, sonraki okuma yeniler.
    }
  }

  function syncDisk() {
    diskMetric.hidden = !showApps && prev.diskPct < DISK_FULL_PCT;
  }

  function setAppsView() {
    card.classList.toggle('is-open', showApps);
    syncDisk();
    appsBtn.setAttribute('aria-pressed', String(showApps));
    chartEl.toggleAttribute('hidden', showApps);
    appsEl.hidden = !showApps;
    pollApps();
  }

  appsBtn.addEventListener('click', () => {
    showApps = !showApps;
    saveJson('topApps', showApps);
    setAppsView();
  });
  setAppsView();

  async function poll() {
    if (!active || inFlight) return;
    inFlight = true;
    try {
      const stats = await invokeCmd('get_system_stats');
      if (!active) return;
      updateDom(stats);
      onStats(stats);
    } catch {
      // Arka uç geçici olarak yanıt vermezse mevcut görünümü koru.
    } finally {
      inFlight = false;
    }
  }

  return {
    start() {
      if (active) return;
      active = true;
      const tick = () => {
        poll();
        pollApps();
      };
      tick();
      stopPolling = every(POLL_MS, tick);
    },
    stop() {
      active = false;
      stopPolling?.();
    },
  };
}
