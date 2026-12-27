// Medya bileşeni: Windows SMTC üzerinden parça, sanatçı, albüm kapağı, ilerleme ve kontroller (2 sn).
import { createVolume } from './volume.js';
import { createMixer } from './mixer.js';
import { invokeCmd, listenEvent } from './tauri.js';
import { every } from './pace.js';
import { createIcon } from './icons.js';
import { t } from './i18n.js';
import { createLyrics } from './lyrics.js';

const POLL_MS = 2000;
const SEEK_STEP_MS = 5000;

function formatTime(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

// Kapağın baskın rengi, müzik ışığı için tam parlaklığa çekilir.
function mainColor(ctx, w, h) {
  const { data } = ctx.getImageData(0, 0, w, h);
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const px = [data[i], data[i + 1], data[i + 2]];
    const weight = Math.max(...px) - Math.min(...px) + 4;
    px.forEach((c, k) => { sum[k] += c * weight; });
  }
  const top = Math.max(...sum, 1);
  return `rgb(${sum.map((c) => Math.round((c / top) * 255)).join(' ')})`;
}

// Kapağın renklerini kenara doğru sönen küçük bir lekeye çevirir; parlaklığı sabitlenir ki yazı okunsun.
function paintAura(canvas, img) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  ctx.globalCompositeOperation = 'copy';
  ctx.filter = 'blur(5px) saturate(1.8)';
  ctx.drawImage(img, -6, -6, w + 12, h + 12);
  ctx.filter = 'none';
  const color = mainColor(ctx, w, h);
  ctx.globalCompositeOperation = 'luminosity';
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.setTransform(w / 2, 0, 0, h / 2, w / 2, h / 2);
  const fade = ctx.createRadialGradient(0, 0, 0.25, 0, 0, 1.05);
  fade.addColorStop(0, '#000');
  fade.addColorStop(1, 'transparent');
  ctx.fillStyle = fade;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.resetTransform();
  return color;
}

export function createMediaWidget({ onTrack, canBeat, hasLyrics, setLyrics, onNow }) {
  const volume = createVolume();
  const statePill = document.getElementById('mediaStatePill');
  const coverFrame = document.getElementById('coverFrame');
  const coverFallback = document.getElementById('mediaCoverFallback');
  const card = coverFrame.closest('.card');
  const mixer = createMixer(card);
  const aura = document.getElementById('mediaAura');
  const light = document.getElementById('beatLight');
  const lyrics = createLyrics({
    card,
    isOn: hasLyrics,
    setOn: (on) => {
      setLyrics(on);
      syncLyrics();
    },
  });
  let track = null;
  let coverImg = null;
  const titleEl = document.getElementById('mediaTitle');
  const artistEl = document.getElementById('mediaArtist');
  const albumEl = document.getElementById('mediaAlbum');
  const progressFill = document.getElementById('mediaProgressFill');
  const progressRole = document.getElementById('mediaProgressRole');
  const elapsedEl = document.getElementById('mediaElapsed');
  const durationEl = document.getElementById('mediaDuration');

  const prevBtn = document.getElementById('mediaPrevBtn');
  const toggleBtn = document.getElementById('mediaToggleBtn');
  const toggleIcon = document.getElementById('mediaToggleIcon');
  const nextBtn = document.getElementById('mediaNextBtn');

  const prev = {
    title: '',
    artist: '',
    album: '',
    playing: null,
    available: null,
    thumbId: 0,
    elapsedStr: '',
    durationStr: '',
    ratio: -1,
  };

  let lastKnownPosMs = 0;
  let lastKnownDurMs = 0;
  let lastSyncedAt = 0;
  let isPlaying = false;
  let stopPolling = null;
  let stopTicking = null;
  let polls = 0;
  let canSeek = false;
  let seekMs = null; // Parmak çubuktayken gösterilen yer
  let active = false;
  let inFlight = false;
  let watching = null;

  function setText(el, val, key) {
    if (prev[key] !== val) {
      el.textContent = val;
      prev[key] = val;
    }
  }

  function renderProgress(posMs, durMs) {
    const safeDur = Math.max(0, durMs);
    const safePos = safeDur > 0 ? Math.min(safeDur, Math.max(0, posMs)) : 0;
    const ratio = safeDur > 0 ? safePos / safeDur : 0;

    if (Math.abs(prev.ratio - ratio) >= 0.002) {
      progressFill.style.transform = `translateX(${((ratio - 1) * 100).toFixed(2)}%)`;
      progressRole.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      prev.ratio = ratio;
    }
    if (prev.elapsedStr !== formatTime(safePos)) progressRole.setAttribute('aria-valuetext', `${formatTime(safePos)} / ${formatTime(safeDur)}`);

    setText(elapsedEl, formatTime(safePos), 'elapsedStr');
    setText(durationEl, formatTime(safeDur), 'durationStr');
  }

  function updateDom(status) {
    const avail = Boolean(status?.available);
    const playing = Boolean(status?.playing);

    isPlaying = avail && playing;
    lastKnownPosMs = Number(status?.positionMs || 0);
    lastKnownDurMs = Number(status?.durationMs || 0);
    lastSyncedAt = Date.now();

    const title = avail ? status.title || t('İsimsiz parça') : t('Bir şey çalmıyor');
    const changed = prev.title !== '' && prev.title !== title;
    setText(titleEl, title, 'title');
    if (changed) onTrack();
    setText(artistEl, avail ? status.artist || '' : t('Oynatıcı bekleniyor'), 'artist');
    setText(albumEl, avail ? status.album || '' : '', 'album');

    if (prev.playing !== playing || prev.available !== avail) {
      prev.playing = playing;
      prev.available = avail;
      statePill.textContent = t(!avail ? 'Hazır' : playing ? 'Çalıyor' : 'Duraklatıldı');
      card.classList.toggle('is-playing', avail && playing);
      card.classList.toggle('is-idle', !avail);
      toggleIcon.replaceChildren(createIcon(playing ? 'pause' : 'play'));
      toggleBtn.setAttribute('aria-label', t(playing ? 'Durdur' : 'Oynat'));
      toggleBtn.title = t(playing ? 'Durdur' : 'Oynat');
    }

    prevBtn.disabled = !avail || status.canPrev === false;
    toggleBtn.disabled = !avail || status.canToggle === false;
    nextBtn.disabled = !avail || status.canNext === false;

    canSeek = avail && Boolean(status.canSeek) && lastKnownDurMs > 0;
    progressRole.tabIndex = canSeek ? 0 : -1;
    progressRole.setAttribute('aria-disabled', String(!canSeek));

    const thumbId = (avail && status.thumbId) || 0;

    if (prev.thumbId !== thumbId) {
      prev.thumbId = thumbId;
      const thumb = typeof status.thumbnail === 'string' && status.thumbnail.startsWith('data:image/') ? status.thumbnail : null;
      if (thumb) {
        if (!coverImg) {
          coverImg = document.createElement('img');
          coverImg.className = 'cover-img';
          coverImg.alt = t('Albüm kapağı');
          coverImg.addEventListener('load', () => {
            light.style.color = paintAura(aura, coverImg);
            aura.classList.add('is-on');
          });
          coverFrame.prepend(coverImg);
        }
        coverImg.src = thumb;
        coverImg.classList.remove('cover-in');
        void coverImg.offsetWidth;
        coverImg.classList.add('cover-in');
        coverFallback.hidden = true;
      } else {
        if (coverImg) {
          coverImg.remove();
          coverImg = null;
        }
        coverFallback.hidden = false;
        aura.classList.remove('is-on');
        light.style.color = '';
      }
    }

    if (seekMs === null) renderProgress(lastKnownPosMs, lastKnownDurMs);
    track = avail ? { title: status.title || '', artist: status.artist || '' } : null;
    onNow(isPlaying ? track : null);
    syncLyrics();
    syncProgressTicker();
    syncBeat();
  }

  function syncLyrics() {
    lyrics.sync(track && {
      ...track,
      playing: isPlaying,
      posMs: lastKnownPosMs + (isPlaying ? Date.now() - lastSyncedAt : 0),
      durMs: lastKnownDurMs,
    });
  }

  function syncProgressTicker() {
    const shouldTick = active && isPlaying && lastKnownDurMs > 0;
    if (shouldTick && !stopTicking) {
      stopTicking = every(1000, () => {
        if (seekMs === null) renderProgress(lastKnownPosMs + (Date.now() - lastSyncedAt), lastKnownDurMs);
      }, 1000);
    } else if (!shouldTick && stopTicking) {
      stopTicking();
      stopTicking = null;
    }
  }

  function commitSeek(ms) {
    lastKnownPosMs = Math.min(lastKnownDurMs, Math.max(0, ms));
    lastSyncedAt = Date.now();
    renderProgress(lastKnownPosMs, lastKnownDurMs);
    syncLyrics();
    invokeCmd('media_seek', { positionMs: Math.round(lastKnownPosMs) }).catch(() => {});
  }

  function seekTo(e) {
    const box = progressRole.getBoundingClientRect();
    seekMs = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * lastKnownDurMs;
    renderProgress(seekMs, lastKnownDurMs);
  }

  progressRole.addEventListener('pointerdown', (e) => {
    if (!canSeek || e.button !== 0) return;
    progressRole.setPointerCapture(e.pointerId);
    seekTo(e);
  });
  progressRole.addEventListener('pointermove', (e) => { if (seekMs !== null) seekTo(e); });
  progressRole.addEventListener('pointerup', () => {
    if (seekMs === null) return;
    commitSeek(seekMs);
    seekMs = null;
  });
  progressRole.addEventListener('pointercancel', () => { seekMs = null; });
  progressRole.addEventListener('keydown', (e) => {
    const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!canSeek || !side || e.altKey) return;
    e.preventDefault();
    commitSeek(lastKnownPosMs + (isPlaying ? Date.now() - lastSyncedAt : 0) + side * SEEK_STEP_MS);
  });

  // Düzeyi arka uç yalnız değiştikçe yollar. Işık kendi katmanında durur, duvar kâğıdı yeniden çizilmez.
  function showBeat(level) {
    coverFrame.style.scale = level ? (1 + level * 0.035).toFixed(4) : '';
    light.style.opacity = level ? level.toFixed(2) : '';
  }

  listenEvent('otherscreen://beat', ({ payload }) => { if (watching) showBeat(payload); });

  function syncBeat() {
    const wanted = active && isPlaying && canBeat();
    if (wanted === watching) return;
    watching = wanted;
    invokeCmd('watch_beat', { on: wanted }).catch(() => {});
    if (!wanted) showBeat(0);
  }

  async function poll() {
    if (!active || inFlight) return;
    inFlight = true;
    if (polls % 2 === 0) {
      volume.sync();
      mixer.sync();
    }
    polls += 1;
    try {
      const status = await invokeCmd('get_media_status', { known: prev.thumbId });
      if (active) updateDom(status);
    } catch {
      // SMTC geçici hata verirse son durumu koru.
    } finally {
      inFlight = false;
    }
  }

  async function sendControl(action) {
    try {
      await invokeCmd('media_control', { action });
      setTimeout(() => {
        if (active) poll();
      }, 240);
    } catch {
      // Komut desteklenmiyorsa sessizce geç.
    }
  }

  for (const btn of [prevBtn, toggleBtn, nextBtn]) {
    btn.addEventListener('click', () => {
      const action = btn.dataset.media;
      if (action === 'prev' || action === 'toggle' || action === 'next') {
        sendControl(action);
      }
    });
  }

  return {
    start() {
      if (active) return;
      active = true;
      poll();
      stopPolling = every(POLL_MS, poll);
      syncProgressTicker();
    },
    syncBeat,
    stop() {
      active = false;
      syncBeat();
      stopPolling?.();
      lyrics.stop();
      syncProgressTicker();
    },
  };
}
