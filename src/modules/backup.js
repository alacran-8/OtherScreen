// Yedek: görevler, not, ayarlar, kısayollar ve odak geçmişi tek JSON dosyasında. Süren odak ve fotoğraf girmez.
import { loadJson, saveJson } from './state.js';
import { t, LOCALE } from './i18n.js';

const KEYS = ['prefs', 'todos', 'note', 'dock', 'focusLog', 'focusDone'];
const MAX_BYTES = 5_000_000;
const dayFmt = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long' });

export function makeBackup(now = new Date()) {
  const data = Object.fromEntries(KEYS.map((key) => [key, loadJson(key, null)]).filter(([, value]) => value !== null));
  return { app: 'otherscreen', version: 1, savedAt: now.toISOString(), data };
}

// OtherScreen yedeği değilse hata verir. İçerik ayrıca açılışta her bileşenin kendi denetiminden geçer.
export function readBackup(text) {
  const backup = JSON.parse(text);
  const { data } = backup ?? {};
  if (!['otherscreen', 'yanpanel'].includes(backup?.app) || backup.version !== 1 || !data || !KEYS.some((key) => key in data) || Number.isNaN(Date.parse(backup.savedAt))) throw new Error('Yedek değil');
  return backup;
}

export function createBackup() {
  const saveBtn = document.getElementById('backupSaveBtn');
  const pickBtn = document.getElementById('backupPickBtn');
  const applyBtn = document.getElementById('backupApplyBtn');
  const input = document.getElementById('backupInput');
  const hint = document.getElementById('backupHint');
  let picked = null;

  saveBtn.addEventListener('click', () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(makeBackup(), null, 1)], { type: 'application/json' }));
    link.download = `otherscreen-${new Date().toLocaleDateString('sv')}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    hint.textContent = t('Yedek indiriliyor: {name}', { name: link.download });
  });

  pickBtn.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    picked = null;
    try {
      if (file.size > MAX_BYTES) throw new Error('Dosya çok büyük');
      picked = readBackup(await file.text());
      const tasks = Array.isArray(picked.data.todos) ? picked.data.todos.length : 0;
      hint.textContent = t('{date} yedeği, {n} görev. Şimdiki görev, not ve ayarların yerine geçer.', { date: dayFmt.format(new Date(picked.savedAt)), n: tasks });
    } catch {
      hint.textContent = t('Bu dosya bir OtherScreen yedeği değil.');
    }
    applyBtn.hidden = !picked;
    if (picked) applyBtn.focus();
  });

  applyBtn.addEventListener('click', () => {
    for (const key of KEYS) saveJson(key, picked.data[key] ?? null);
    window.location.reload();
  });
}
