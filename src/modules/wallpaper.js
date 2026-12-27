// Duvar kâğıdı: tema ya da günün ışığı değişince bir kez 2B tuvalde çizilir, sonra ekran kartı dokusu olur.

// Doğuş ve batış saati; hava servisi yanıt verene dek 07 ve 19.
let sunHours = [7, 19];

// Saatler değiştiyse true döner. Güneşin hiç doğmadığı ya da batmadığı günlerde eski saatler kalır.
export function setSun(hours) {
  const [rise, set] = Array.isArray(hours) ? hours : [];
  if (!(rise >= 0 && set <= 24 && set - rise >= 1 && set - rise <= 23)) return false;
  const changed = rise !== sunHours[0] || set !== sunHours[1];
  sunHours = [rise, set];
  return changed;
}

// Güneş ufukta soldan sağa gider; doğarken ve batarken ısınır, gece ışık kısılır.
// Hiçbir saat 1'in üstüne çıkmaz ki yazının altındaki zemin parlamasın.
export function daylight(date, [rise, set] = sunHours) {
  const hour = date.getHours() + date.getMinutes() / 60;
  const day = set - rise;
  const height = hour >= rise && hour <= set
    ? Math.sin(((hour - rise) / day) * Math.PI)
    : -Math.sin((((hour - set + 24) % 24) / (24 - day)) * Math.PI);
  const golden = Math.exp(-((height * 2.2) ** 2));
  return {
    x: Math.min(0.92, Math.max(0.08, (hour - rise) / day)),
    warm: height > 0 ? 0.35 + 0.65 * golden : 0.25 + 0.75 * golden,
    sky: 0.62 + 0.38 * Math.min(1, Math.max(0, (height + 0.5) / 0.6)),
  };
}

export function drawWallpaper(w, h, theme, photo) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (photo) {
    const scale = Math.max(w / photo.width, h / photo.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(photo, (w - photo.width * scale) / 2, (h - photo.height * scale) / 2, photo.width * scale, photo.height * scale);
    return canvas;
  }
  const base = ctx.createLinearGradient(0, 0, w * 0.5, h);
  theme.base.forEach((c, i) => base.addColorStop(i, c));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Ufuk: karanlık bir kürenin arkasından doğan ışık. Yukarısı ve aşağısı sakin kalır ki yazı okunsun.
  const [near, bright, far, warm] = theme.glow;
  const sun = daylight(new Date());
  const mist = (color, pct) => `color-mix(in oklab, ${color} ${pct * (color === warm ? sun.warm : sun.sky)}%, transparent)`;
  const x = w * 0.36;
  const r = w * 1.25;
  const y = h * 0.6 + r;
  const paint = (cx, cy, from, to, stops) => {
    const g = ctx.createRadialGradient(cx, cy, from, cx, cy, to);
    stops.forEach(([at, color]) => g.addColorStop(at, color));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  if (!theme.light) ctx.globalCompositeOperation = 'screen'; // Işıklar üst üste binince kararmaz, parlar.
  paint(x, y, r, r + h * 1.05, [[0, mist(bright, 92)], [0.14, mist(near, 84)], [0.42, mist(far, 74)], [1, mist(far, 0)]]);
  paint(w * sun.x, h * 0.66, 0, w * 0.46, [[0, mist(warm, 72)], [0.3, mist(warm, 40)], [1, mist(warm, 0)]]);
  paint(w * 0.02, h * 0.5, 0, w * 0.4, [[0, mist(near, 46)], [1, mist(near, 0)]]);

  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.save();
  ctx.clip();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = theme.base[0];
  ctx.fillRect(0, 0, w, h);
  paint(x, y, r - h * 0.5, r, [[0, mist(far, 0)], [0.7, mist(far, 34)], [1, mist(near, 62)]]);
  paint(w * sun.x, h * 0.84, 0, w * 0.34, [[0, mist(warm, 34)], [1, mist(warm, 0)]]);
  ctx.restore();

  // Kürenin ışıklı kenarı
  const rim = ctx.createLinearGradient(0, 0, w, 0);
  rim.addColorStop(0, mist(bright, 40));
  for (const side of [-0.4, 0.4]) {
    const at = sun.x + side;
    if (at > 0 && at < 1) rim.addColorStop(at, mist(`color-mix(in oklab, ${bright} 55%, white)`, 100));
  }
  rim.addColorStop(sun.x, mist(`color-mix(in oklab, ${warm} 65%, white)`, 100));
  rim.addColorStop(1, mist(bright, 40));
  ctx.strokeStyle = rim;
  ctx.lineWidth = Math.max(1.5, h / 640);
  ctx.shadowColor = bright;
  ctx.shadowBlur = h * 0.03;
  ctx.stroke();
  return canvas;
}

// Buzlanma için küçük, bulanık kopya.
export function blurCopy(source, dpr, theme, isPhoto) {
  const copy = document.createElement('canvas');
  copy.width = Math.ceil(source.width / 6);
  copy.height = Math.ceil(source.height / 6);
  const ctx = copy.getContext('2d', { alpha: false });
  ctx.filter = `blur(${5 * dpr}px) saturate(1.35)`;
  ctx.drawImage(source, -8, -8, copy.width + 16, copy.height + 16);
  if (isPhoto) calm(ctx, theme.light);
  return copy;
}

// Fotoğraf çok parlak ya da (açık temada) çok karanlıksa camın altı yumuşatılır ki yazı okunsun.
function calm(ctx, light) {
  const { canvas } = ctx;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let edge = light ? 255 : 0;
  for (let i = 0; i < data.length; i += 4) {
    const luma = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
    edge = light ? Math.min(edge, luma) : Math.max(edge, luma);
  }
  const mix = light ? (190 - edge) / (255 - edge) : 1 - 105 / edge;
  if (!(mix > 0)) return;
  ctx.filter = 'none';
  ctx.globalAlpha = mix;
  ctx.fillStyle = light ? '#fff' : '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}
