// Tauri v2 withGlobalTauri köprüsü için güvenli yardımcı modül.

function getTauriCore() {
  return window.__TAURI__?.core ?? null;
}

function getTauriEvent() {
  return window.__TAURI__?.event ?? null;
}

export function isTauriAvailable() {
  return Boolean(getTauriCore()?.invoke);
}

export async function invokeCmd(command, args = {}) {
  const core = getTauriCore();
  if (!core?.invoke) {
    throw new Error('Tauri arka ucu erişilebilir değil');
  }
  return core.invoke(command, args);
}

export async function listenEvent(eventName, handler) {
  const ev = getTauriEvent();
  if (!ev?.listen) {
    return () => {};
  }
  return ev.listen(eventName, handler);
}
