// Kullanıcının duvar kâğıdı fotoğrafı: küçültülür ve yalnız bu bilgisayarda (IndexedDB) saklanır.
const MAX_WIDTH = 2560;

function store(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('yanpanel', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('photo');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('photo', mode);
      const request = action(tx.objectStore('photo'));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

export async function loadPhoto() {
  const blob = await store('readonly', (s) => s.get('wall'));
  return blob ? createImageBitmap(blob) : null;
}

export async function savePhoto(file) {
  const full = await createImageBitmap(file);
  const scale = Math.min(1, MAX_WIDTH / full.width);
  const canvas = new OffscreenCanvas(Math.round(full.width * scale), Math.round(full.height * scale));
  canvas.getContext('2d').drawImage(full, 0, 0, canvas.width, canvas.height);
  full.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  await store('readwrite', (s) => s.put(blob, 'wall'));
  return createImageBitmap(blob);
}

export const clearPhoto = () => store('readwrite', (s) => s.delete('wall'));
