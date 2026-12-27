// Oyun kipi: tam ekran uygulama açılınca panel yavaşlar, kapanınca kısa bir özet verir.
import { listenEvent } from './tauri.js';
import { setSlow } from './pace.js';
import { percent, t } from './i18n.js';

const SUMMARY_MIN_MS = 60_000;

export function formatSpan(ms) {
  const min = Math.round(ms / 60_000);
  return min < 60 ? t('{m} dk', { m: min }) : t('{h} sa {m} dk', { h: Math.floor(min / 60), m: min % 60 });
}

export function createGameMode({ say, onChange }) {
  let session = null;

  function finish({ app, since, cpu, gpu, count, gpuCount, messages }) {
    const span = Date.now() - since;
    if (span < SUMMARY_MIN_MS) return;
    const parts = [`${app}: ${formatSpan(span)}`];
    if (count) parts.push(t('işlemci {n}', { n: percent(cpu / count) }));
    if (gpuCount) parts.push(t('grafik {n}', { n: percent(gpu / gpuCount) }));
    if (messages) parts.push(t('{n} yeni mesaj', { n: messages }));
    say(parts.join(' · '), 30_000);
  }

  listenEvent('otherscreen://game', ({ payload }) => {
    const ended = !payload.active && session;
    if (payload.active && !session) {
      session = { app: payload.app, since: Date.now(), cpu: 0, gpu: 0, count: 0, gpuCount: 0, messages: 0 };
      say(t('Oyun kipi: panel geri çekildi'), 5000);
    }
    setSlow(payload.active);
    onChange(payload);
    if (ended) {
      session = null;
      finish(ended);
    }
  });

  return {
    isOn: () => session !== null,
    addStats(stats) {
      if (!session) return;
      session.cpu += stats.cpu;
      session.count += 1;
      if (stats.gpu == null) return;
      session.gpu += stats.gpu;
      session.gpuCount += 1;
    },
    addMessages(n) {
      if (session) session.messages += n;
    },
  };
}
