// İsteğe bağlı Discord sunucu özeti (60 sn): Ayarlar'da kimlik girilmişse tek satır görünür.
import { t } from './i18n.js';

const POLL_MS = 60_000;

export function createDiscordWidget({ getGuildId }) {
  const line = document.getElementById('guildLine');
  let timer = null;
  let active = false;

  function show(text) {
    line.hidden = !text;
    line.textContent = text;
    line.title = text;
  }

  async function poll() {
    const id = getGuildId();
    if (!id) {
      show('');
      return;
    }
    let text = t('Sunucu okunamadı. Kimliği ve sunucudaki "Widget" ayarını kontrol et.');
    try {
      const res = await fetch(`https://discord.com/api/guilds/${id}/widget.json`);
      if (res.ok) {
        const data = await res.json();
        const names = (data.members || []).slice(0, 24).map((m) => m.username);
        text = [data.name, t('{n} çevrimiçi', { n: Number(data.presence_count) || 0 }), names.join(', ')].filter(Boolean).join(' · ');
      }
    } catch {
      // İnternet yoksa hata metni görünür.
    }
    if (active && id === getGuildId()) show(text);
  }

  return {
    start() {
      if (active) return;
      active = true;
      poll();
      timer = setInterval(poll, POLL_MS);
    },
    stop() {
      active = false;
      clearInterval(timer);
    },
    refreshNow() {
      if (active) poll();
    },
  };
}
