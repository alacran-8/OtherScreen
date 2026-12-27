// Sahne: gerçek bir pencereyi (Discord, Spotify...) panelin içindeki boş alana oturtur.
// Pencereyi Rust taşır; burada yalnız yer açılır ve yeri bildirilir.
import { invokeCmd, listenEvent } from './tauri.js';
import { t } from './i18n.js';

const SETTLE_MS = 650;
const MOVE_MS = 60;
// Rust'ın çevirisi olan hataları; kalanı genel iletiyle görünür.
const KNOWN = ['Bu pencere yönetici olarak çalışıyor', 'Discord penceresi bulunamadı (zaman aşımı)'];

export function createStage({ setStage, isReduced, say }) {
  const el = document.getElementById('stage');
  const slot = document.getElementById('stageSlot');
  const title = document.getElementById('stageTitle');
  const status = document.getElementById('stageStatus');
  const backBtn = document.getElementById('stageBackBtn');

  let open = false;
  let busy = false;
  let docked = false;
  let moveTimer = null;

  // offset* değerleri yay hareketinden etkilenmez; kart daha yerine otururken de son yer bilinir.
  function rect() {
    const area = el.offsetParent.getBoundingClientRect();
    return { x: area.left + el.offsetLeft + slot.offsetLeft, y: area.top + el.offsetTop + slot.offsetTop, w: slot.offsetWidth, h: slot.offsetHeight };
  }

  function close() {
    if (!open) return;
    open = false;
    docked = false;
    setStage(false);
  }

  async function release() {
    const held = docked;
    close();
    if (held) await invokeCmd('release_docked').catch(() => {});
  }

  async function dock(name, command, args) {
    if (busy) return;
    busy = true;
    open = true;
    title.textContent = name;
    status.textContent = t('{name} yerleştiriliyor...', { name });
    setStage(true);
    try {
      if (!isReduced()) await new Promise((done) => { setTimeout(done, SETTLE_MS); });
      if (!open) return;
      await invokeCmd(command, { ...args, rect: rect() });
      // Beklerken vazgeçildiyse sonradan gelen pencere geri bırakılır.
      if (!open) {
        await invokeCmd('release_docked').catch(() => {});
        return;
      }
      docked = true;
      // Discord açılırken panel taşınmış olabilir.
      follow();
      status.textContent = '';
    } catch (error) {
      close();
      await invokeCmd('release_docked').catch(() => {});
      say(KNOWN.includes(error) ? t(error) : t('{name} panele alınamadı', { name }));
    } finally {
      busy = false;
    }
  }

  backBtn.addEventListener('click', release);
  listenEvent('otherscreen://undocked', () => { if (docked) close(); });
  function follow() {
    moveTimer ??= setTimeout(() => {
      moveTimer = null;
      if (docked) invokeCmd('move_docked', { rect: rect() }).catch(() => {});
    }, MOVE_MS);
  }
  window.addEventListener('resize', follow);
  listenEvent('tauri://move', follow);

  return {
    release,
    isOpen: () => open,
    dockDiscord: () => dock('Discord', 'dock_discord'),
    dockWindow: (win) => dock(win.title, 'dock_window', { id: win.id }),
    // Sahnenin solunda kalan boşluk; arama paneli oraya sığar.
    sideWidth: () => (open ? el.offsetLeft : 0),
  };
}
