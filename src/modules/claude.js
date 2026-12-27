// Claude Code: kalan hak, o an çalışan oturumlar ve token kullanımı: büyük 5 saatlik sayı, 7 günlük çubuk grafik ve model dağılımı (60 sn).
import { invokeCmd } from './tauri.js';
import { animateNumber } from './anim.js';
import { t, percent, LOCALE } from './i18n.js';
import { loadJson, saveJson } from './state.js';

const POLL_MS = 60_000;
const LIVE_MS = 5_000;
// Hak okumak kısa süre bir claude süreci açar; Claude çalışmıyorken seyrek sorulur.
const LIMITS_BUSY_MS = 5 * 60_000;
const LIMITS_IDLE_MS = 30 * 60_000;
const LOW_PCT = 10;
const HOUR_MS = 3_600_000;
const SESSION_MS = 5 * HOUR_MS;
const WEEK_MS = 7 * 24 * HOUR_MS;
// Pencerenin başında tek istek bile hızı şişirir; tahmin bu kadar süre ve kullanım birikince yapılır.
const PACE_MIN_MS = 20 * 60_000;
const PACE_MIN_PCT = 5;
const DONE_MS = 10 * 60_000;
// Kısa yanıtlar haber edilmez, yoksa alt çubuk gün boyu konuşur.
const NEWS_MIN_MS = 60_000;
const NEWS_MS = 15_000;
const LIVE_ROW_PX = 44;
// Bu yükseklikten sonra oturumların altına haftalık grafik de sığar.
const ROOMY_PX = 400;
const ROOMY_ROWS = 3;
const compactFmt = new Intl.NumberFormat(LOCALE, {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const dayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
const dateFmt = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', weekday: 'long' });
const exactFmt = new Intl.NumberFormat(LOCALE);

function formatCompact(n) {
  return compactFmt.format(Math.max(0, Math.round(n)));
}

const clockFmt = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayClockFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function formatSpan(ms) {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min < 60 ? t('{n} dk', { n: min }) : t('{h} sa {m} dk', { h: Math.floor(min / 60), m: min % 60 });
}

/** Şimdiye kadarki ortalama hızla hak yenilenmeden biterse bitiş anı, yoksa null. */
export function runsOutAt({ used, resetsAt }, windowMs, now) {
  const elapsed = windowMs - (resetsAt - now);
  if (!resetsAt || used >= 100 || used < PACE_MIN_PCT || elapsed < PACE_MIN_MS) return null;
  const at = now + ((100 - used) * elapsed) / used;
  return at < resetsAt ? at : null;
}

function describe({ status, activity, doneAt }) {
  if (doneAt) return t('Bitirdi, {span} önce', { span: formatSpan(Date.now() - doneAt) });
  if (status === 'done') return t('Bitirdi');
  if (status === 'waiting') return t('Senden yanıt bekliyor');
  if (!activity) return t('Düşünüyor');
  const { tool, detail } = activity;
  if (/^(Edit|Write|NotebookEdit)$/.test(tool)) return t('{file} dosyasını yazıyor', { file: detail });
  if (tool === 'Read') return t('{file} dosyasını okuyor', { file: detail });
  if (/^(Grep|Glob|WebSearch|WebFetch)$/.test(tool)) return t('Araştırıyor');
  return detail || t(/^(Bash|PowerShell)$/.test(tool) ? 'Komut çalıştırıyor' : 'Araç kullanıyor');
}

function shortModelName(name) {
  return name.replace(/^claude-/i, '');
}

export function createClaudeWidget({ say }) {
  const fiveEl = document.getElementById('claudeFiveHours');
  const todayEl = document.getElementById('claudeToday');
  const weekEl = document.getElementById('claudeWeek');
  const cachePill = document.getElementById('claudeCachePill');
  const dailyChartEl = document.getElementById('claudeDailyChart');
  const modelsEl = document.getElementById('claudeModels');
  const stackEl = document.getElementById('claudeStack');

  const prev = {
    fiveHours: null,
    today: '',
    week: '',
    cache: '',
    dailySig: '',
    modelsSig: '',
  };

  const card = document.querySelector('.card-claude');
  const moreBtn = document.getElementById('claudeMoreBtn');
  function setOpen(on) {
    card.classList.toggle('is-open', on);
    moreBtn.setAttribute('aria-pressed', String(on));
    saveJson('claudeDetails', on);
  }
  setOpen(loadJson('claudeDetails', false) === true);
  moreBtn.addEventListener('click', () => setOpen(!card.classList.contains('is-open')));

  const limitsEl = document.getElementById('claudeLimits');
  const liveEl = document.getElementById('claudeLive');
  let limits = [];
  let sessions = [];
  let finished = [];
  let liveAt = 0;
  let limitsAt = 0;
  let limitsBusy = false;
  let liveTimer = null;

  function drawLimit(limit, windowMs, valueId, barId) {
    const left = 100 - limit.used;
    const bar = document.getElementById(barId);
    const value = document.getElementById(valueId);
    value.textContent = value.matches('.pct') ? left : percent(left);
    bar.style.transform = `scaleX(${left / 100})`;
    const track = bar.parentElement;
    track.classList.toggle('is-low', left <= LOW_PCT);
    track.style.setProperty('--time', limit.resetsAt ? (limit.resetsAt - Date.now()) / windowMs : -1);
    track.title = t('Çizgi: eşit harcansaydı kalacak hak');
  }

  function renderLimits() {
    // Yenilenme anı geçen sınır artık doğru değildir; yeni okuma gelene dek dolu sayılır.
    const fresh = limits.map((l) => (l.resetsAt && l.resetsAt <= Date.now() ? { ...l, used: 0, resetsAt: null } : l));
    const now = fresh.find((l) => l.name === 'session');
    const week = fresh.filter((l) => l !== now).sort((a, b) => b.used - a.used)[0];
    limitsEl.hidden = !now;
    card.classList.toggle('has-limits', Boolean(now));
    if (!now) return;
    drawLimit(now, SESSION_MS, 'limitNow', 'limitNowBar');
    document.getElementById('limitNowReset').textContent = now.resetsAt
      ? t('{time} yenilenir ({span})', { time: clockFmt.format(now.resetsAt), span: formatSpan(now.resetsAt - Date.now()) })
      : '';
    const pace = document.getElementById('limitNowPace');
    const out = runsOutAt(now, SESSION_MS, Date.now());
    pace.hidden = !out;
    pace.textContent = out ? t('Bu hızla {time} gibi biter', { time: clockFmt.format(out) }) : '';
    const weekRow = limitsEl.querySelector('.limit-week');
    weekRow.hidden = !week;
    if (!week) return;
    drawLimit(week, WEEK_MS, 'limitWeek', 'limitWeekBar');
    document.getElementById('limitWeekName').textContent = week.name === 'all models' ? t('Haftalık') : t('Haftalık {model}', { model: week.name });
    weekRow.title = week.resetsAt ? t('{time} yenilenir', { time: dayClockFmt.format(week.resetsAt) }) : '';
  }

  async function pollLimits(isBusy) {
    const reset = limits.some((l) => l.resetsAt && l.resetsAt <= Date.now() && l.resetsAt > limitsAt);
    const age = Date.now() - limitsAt;
    if (limitsBusy || !(reset || age >= (isBusy ? LIMITS_BUSY_MS : LIMITS_IDLE_MS))) return;
    limitsBusy = true;
    limitsAt = Date.now();
    try {
      const usedNow = () => limits.find((l) => l.name === 'session')?.used ?? 0;
      const before = usedNow();
      limits = (await invokeCmd('get_claude_limits')) ?? [];
      if (limits.length && before >= 100 - LOW_PCT && usedNow() < before) say(t('5 saatlik Claude hakkı yenilendi'), NEWS_MS);
    } catch {
      // Claude Code yoksa kart token sayılarıyla kalır, eski değer varsa durur.
    } finally {
      limitsBusy = false;
    }
    renderLimits();
    renderLive();
  }

  function renderLive() {
    const roomy = card.clientHeight >= ROOMY_PX;
    card.classList.toggle('is-roomy', roomy);
    const rows = [...sessions, ...finished];
    card.classList.toggle('is-working', rows.length > 0);
    liveEl.hidden = !rows.length;
    const fit = roomy ? ROOMY_ROWS : Math.max(1, Math.floor(liveEl.clientHeight / LIVE_ROW_PX));
    liveEl.replaceChildren(...rows.slice(0, fit).map((session, i) => {
      const li = document.createElement('li');
      const name = document.createElement('strong');
      const doing = document.createElement('span');
      const hidden = i === fit - 1 ? rows.length - fit : 0;
      li.classList.toggle('is-done', session.status === 'done');
      name.textContent = hidden > 0 ? t('{name} ve {n} oturum daha', { name: session.name, n: hidden }) : session.name;
      doing.textContent = describe(session);
      li.title = `${session.name}\n${doing.textContent}`;
      li.append(name, doing);
      return li;
    }));
  }

  function tellNews(next, running, now) {
    const news = sessions
      .filter((s) => !running.has(s.id) && now - s.since >= NEWS_MIN_MS)
      .map((s) => t('{name} bitirdi', { name: s.name }));
    for (const s of next) {
      const old = sessions.find((o) => o.id === s.id);
      if (s.status === 'waiting' && old && old.status !== 'waiting') news.unshift(t('{name} senden yanıt bekliyor', { name: s.name }));
    }
    if (news.length) say(news.join(' · '), NEWS_MS);
  }

  async function pollLive() {
    let next;
    try {
      next = (await invokeCmd('get_claude_sessions')) ?? [];
    } catch {
      return;
    }
    if (!active) return;
    const now = Date.now();
    const running = new Set(next.map((s) => s.id));
    // Panel bir süre bakmadıysa (oyun, gece) bitiş anı bilinmez, süre yazılmaz.
    const doneAt = now - liveAt < 3 * LIVE_MS ? now : null;
    finished = [...sessions.map((s) => ({ ...s, status: 'done', doneAt, seenAt: now })), ...finished]
      .filter((s) => !running.has(s.id) && now - s.seenAt < DONE_MS);
    if (doneAt) tellNews(next, running, now);
    sessions = next;
    liveAt = now;
    renderLimits();
    renderLive();
    pollLimits(sessions.length > 0);
  }

  let timerId = null;
  let active = false;
  let inFlight = false;

  function renderDaily(daily) {
    const sig = daily.map((d) => `${d.date}:${d.tokens}:${d.isToday ? 1 : 0}`).join('|');
    if (prev.dailySig === sig) return;
    prev.dailySig = sig;

    const maxVal = Math.max(1, ...daily.map((d) => d.tokens));
    const frag = document.createDocumentFragment();

    for (const day of daily) {
      const col = document.createElement('div');
      col.className = day.isToday ? 'day-col is-today' : 'day-col';
      const date = new Date(`${day.date}T00:00`);
      col.title = `${dateFmt.format(date)}: ${exactFmt.format(day.tokens)} token`;

      const track = document.createElement('div');
      track.className = 'day-bar-track';

      const fill = document.createElement('div');
      fill.className = 'day-bar-fill';
      const ratio = day.tokens > 0 ? Math.max(0.08, day.tokens / maxVal) : 0.03;
      fill.style.transform = `translateY(${((1 - ratio) * 100).toFixed(1)}%)`;

      const label = document.createElement('span');
      label.className = 'day-label';
      label.textContent = dayFmt.format(date);
      const value = document.createElement('span');
      value.className = 'day-label day-value';
      value.textContent = formatCompact(day.tokens);

      track.append(fill);
      col.append(track, label, value);
      frag.append(col);
    }

    dailyChartEl.replaceChildren(frag);
  }

  function renderModels(modelsObj) {
    const entries = Object.entries(modelsObj || {}).sort((a, b) => b[1] - a[1]);
    const sig = entries.map(([k, v]) => `${k}:${v}`).join('|');
    if (prev.modelsSig === sig) return;
    prev.modelsSig = sig;

    if (entries.length === 0) {
      const li = document.createElement('li');
      li.className = 'model-empty';
      li.textContent = t('Son 7 günde kayıt bulunamadı');
      modelsEl.replaceChildren(li);
      stackEl.replaceChildren();
      return;
    }

    const stack = document.createDocumentFragment();
    const list = document.createDocumentFragment();
    for (const [model, count] of entries.slice(0, 3)) {
      const part = document.createElement('span');
      part.style.flexGrow = count;
      stack.append(part);

      const li = document.createElement('li');
      li.title = `${model}: ${exactFmt.format(count)} token`;
      const value = document.createElement('strong');
      value.className = 'mono-num';
      value.textContent = formatCompact(count);
      li.append(shortModelName(model), value);
      list.append(li);
    }
    stackEl.replaceChildren(stack);
    modelsEl.replaceChildren(list);
  }

  function updateDom(u) {
    if (prev.fiveHours !== u.fiveHours) {
      const from = prev.fiveHours === null ? u.fiveHours : prev.fiveHours;
      animateNumber(fiveEl, from, u.fiveHours, formatCompact);
      fiveEl.title = `${exactFmt.format(u.fiveHours)} token`;
      prev.fiveHours = u.fiveHours;
    }

    const todayStr = formatCompact(u.today);
    if (prev.today !== todayStr) {
      todayEl.textContent = todayStr;
      prev.today = todayStr;
    }

    const weekStr = formatCompact(u.week);
    if (prev.week !== weekStr) {
      weekEl.textContent = weekStr;
      prev.week = weekStr;
    }

    const cacheStr = t('Önbellek: {n}', { n: formatCompact(u.cacheWeek) });
    if (prev.cache !== cacheStr) {
      cachePill.textContent = cacheStr;
      prev.cache = cacheStr;
    }

    renderDaily(Array.isArray(u.daily) ? u.daily : []);
    renderModels(u.models);
  }

  async function poll() {
    if (!active || inFlight) return;
    inFlight = true;
    try {
      const usage = await invokeCmd('get_claude_usage');
      if (active) updateDom(usage);
    } catch {
      if (prev.fiveHours === null) {
        fiveEl.textContent = '--';
      }
    } finally {
      inFlight = false;
    }
  }

  return {
    start() {
      if (active) return;
      active = true;
      poll();
      pollLive();
      timerId = setInterval(poll, POLL_MS);
      liveTimer = setInterval(pollLive, LIVE_MS);
    },
    stop() {
      active = false;
      clearInterval(liveTimer);
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
    },
  };
}
