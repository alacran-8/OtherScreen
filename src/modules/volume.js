// Hoparlör düzeyi ve mikrofon susturma. Yoklamayı medya kartı kendi turunda çağırır.
import { invokeCmd } from './tauri.js';
import { createIcon } from './icons.js';
import { t } from './i18n.js';

const SEND_MS = 50;

export function createVolume() {
  const micBtn = document.getElementById('micBtn');
  const speakerBtn = document.getElementById('speakerBtn');
  const slider = document.getElementById('volumeSlider');
  let state = null;
  let sending = null;
  let touchedAt = 0;

  function button(btn, off, icon, label) {
    if (btn.title === label) return;
    btn.replaceChildren(createIcon(icon));
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(off));
  }

  function render() {
    micBtn.hidden = state.micMuted === null;
    button(micBtn, state.micMuted, state.micMuted ? 'micOff' : 'mic', t(state.micMuted ? 'Mikrofonu aç' : 'Mikrofonu sustur'));
    button(speakerBtn, state.muted, state.muted ? 'volumeOff' : 'volume', t(state.muted ? 'Sesi aç' : 'Sesi kapat'));
    // Hoparlör takılı değilse düzey null gelir; mikrofon yine de kullanılabilir.
    speakerBtn.disabled = slider.disabled = state.level === null;
    slider.value = Math.round((state.level ?? 0) * 100);
  }

  async function sync() {
    const asked = Date.now();
    try {
      const next = await invokeCmd('get_volume');
      // Kullanıcı bu sırada kaydırıcıya dokunduysa gelen değer eskidir.
      if (!next || touchedAt > asked - 400) return;
      state = next;
      render();
    } catch {
      speakerBtn.disabled = true;
      slider.disabled = true;
    }
  }

  slider.addEventListener('input', () => {
    if (!state) return;
    touchedAt = Date.now();
    state.level = slider.value / 100;
    if (state.level > 0) state.muted = false;
    render();
    sending ??= setTimeout(() => {
      sending = null;
      invokeCmd('set_volume', { level: state.level }).catch(() => {});
    }, SEND_MS);
  });

  async function toggle(target, key) {
    if (!state) return;
    touchedAt = Date.now();
    state[key] = !state[key];
    render();
    try {
      await invokeCmd('set_muted', { target, muted: state[key] });
    } catch {
      touchedAt = 0;
      sync();
    }
  }
  micBtn.addEventListener('click', () => toggle('mic', 'micMuted'));
  speakerBtn.addEventListener('click', () => toggle('speaker', 'muted'));

  return { sync };
}
