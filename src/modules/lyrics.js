// Şarkı sözleri: parçayla birlikte ilerler. Yalnız düğmesi açıkken lrclib.net'e parça ve sanatçı adı gider.
import { t } from './i18n.js';

const API = 'https://lrclib.net/api/';
const TIMEOUT_MS = 12_000;
const MAX_SONG_MS = 15 * 60_000; // Daha uzunu şarkı değil, video ya da yayındır.
const MATCH_SEC = 3;
const LEAD_MS = 150; // Göz satırı şarkıcıdan az önce görsün.

// "[01:02.50]söz" satırları -> süreye göre sıralı [{ at, text }].
export function parseLrc(lrc) {
  return lrc.split('\n').flatMap((line) => {
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    return [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => ({ at: Math.round((m[1] * 60 + Number(m[2])) * 1000), text }));
  }).sort((a, b) => a.at - b.at);
}

// Tarayıcı ve YouTube başlıklarındaki fazlalıkları atar: "A - B (Official Video)" -> A, B.
export function cleanTrack(title, artist) {
  const who = artist.replace(/\s*-\s*Topic$|\s*VEVO$/i, '').trim();
  const name = title.replace(/\s*[([][^)\]]*(official|video|audio|lyric|remaster|visuali[sz]er|klip|şarkı sözü)[^)\]]*[)\]]/giu, '').trim();
  const [left, ...rest] = name.split(/\s+[-–]\s+/);
  const right = rest.join(' - ');
  if (!right) return { title: name, artist: who };
  if (/remaster|version|edit|mix|live|single|mono|stereo/i.test(right)) return { title: left, artist: who };
  return { title: right, artist: left };
}

async function find(track, seconds, signal) {
  const get = async (path, extra) => {
    const query = new URLSearchParams({ track_name: track.title, artist_name: track.artist, ...extra });
    const res = await fetch(`${API}${path}?${query}`, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`lrclib ${res.status}`);
    return res.json();
  };
  const exact = await get('get', { duration: Math.round(seconds) });
  if (exact?.syncedLyrics) return exact.syncedLyrics;
  const gap = (x) => Math.abs(x.duration - seconds);
  const near = (await get('search')) || [];
  return near.filter((x) => x.syncedLyrics && gap(x) <= MATCH_SEC).sort((a, b) => gap(a) - gap(b))[0]?.syncedLyrics || '';
}

export function createLyrics({ card, isOn, setOn }) {
  const button = document.getElementById('lyricsBtn');
  const nowEl = document.getElementById('lyricNow');
  const nextEl = document.getElementById('lyricNext');
  let lines = [];
  let key = '';
  let song = null; // { posMs, at, playing }
  let request = null;
  let timer = null;

  function show(now, next) {
    if (nowEl.textContent !== now) nowEl.textContent = now;
    if (nextEl.textContent !== next) nextEl.textContent = next;
  }

  // Yalnız satır değişince uyanır.
  function step() {
    clearTimeout(timer);
    if (!song || !lines.length) return;
    const pos = song.posMs + LEAD_MS + (song.playing ? Date.now() - song.at : 0);
    const upcoming = lines.findIndex((line) => line.at > pos);
    const index = (upcoming < 0 ? lines.length : upcoming) - 1;
    show(lines[index]?.text || '♪', lines[index + 1]?.text || '');
    if (song.playing && upcoming >= 0) timer = setTimeout(step, lines[upcoming].at - pos + 10);
  }

  function clear() {
    request?.abort();
    request = null;
    key = '';
    lines = [];
    show('', '');
    card.classList.remove('has-lyrics');
  }

  async function load(title, artist, durMs) {
    const mine = new AbortController();
    request = mine;
    const late = setTimeout(() => mine.abort(), TIMEOUT_MS);
    let found = '';
    let failed = false;
    try {
      found = await find(cleanTrack(title, artist), durMs / 1000, mine.signal);
    } catch {
      failed = true;
    }
    clearTimeout(late);
    if (request !== mine) return;
    lines = parseLrc(found);
    card.classList.toggle('has-lyrics', lines.length > 0);
    if (lines.length) step();
    else show('', t(failed ? 'Sözlere ulaşılamadı' : 'Bu parçanın sözü bulunamadı'));
  }

  function sync(status) {
    const on = isOn();
    button.setAttribute('aria-pressed', String(on));
    song = status && { posMs: status.posMs, at: Date.now(), playing: status.playing };
    const wanted = on && status?.title && status.artist && status.durMs > 0 && status.durMs < MAX_SONG_MS
      ? JSON.stringify([status.title, status.artist, Math.round(status.durMs / 1000)])
      : '';
    if (wanted !== key) {
      clear();
      key = wanted;
      if (wanted) load(status.title, status.artist, status.durMs);
    }
    step();
  }

  button.addEventListener('click', () => setOn(!isOn()));

  return { sync, stop: () => clearTimeout(timer) };
}
