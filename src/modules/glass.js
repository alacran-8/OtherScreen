// Akışkan cam: duvar kâğıdı ve bütün camlar tek WebGL geçişinde çizilir.
// Kendi döngüsü yoktur; liquid.js yalnız bir şey hareket ederken draw() çağırır.
import { drawWallpaper, blurCopy } from './wallpaper.js';

export const MAX_BOXES = 8;

// Camın gölgesi ve yapışması kutusunun dışına en çok bu kadar taşar (CSS pikseli); shader'daki sınırlarla aynı olmalı.
const REACH = 74;
const TOP_REACH = 120;

const VERT = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';

const FRAG = `
precision highp float;
uniform vec2 R;
uniform float S;
uniform sampler2D sharpNew, softNew, sharpOld, softOld;
uniform vec4 box[${MAX_BOXES}];   // merkez, yarım boyut
uniform vec4 par[${MAX_BOXES}];   // köşe yarıçapı, kalkma, esneme
uniform vec4 topBox, topPar;
uniform float merge, dim, shade;
uniform vec4 tintNew, tintOld, topTint;
uniform vec4 touch;               // x, y, ışık, basınç
uniform vec4 ripple;              // x, y, dalga yarıçapı, güç
uniform vec4 reveal;              // x, y, yarıçap, açık mı
uniform vec4 waterBox, waterPar;  // odak suyu hangi camın içinde
uniform vec4 water;               // doluluk, eğim, dalga evresi, dalga boyu
uniform vec4 waterTint;           // renk, en üstteki camda mı
uniform vec2 wet;                 // yağmur ve buz (0-1)

float old = 0.0;
float shine = 0.0;
vec4 home;                        // çizilen cam: damlalar ve buz camla birlikte taşınır

vec3 sharp(vec2 p) {
  vec3 c = texture2D(sharpNew, p / R).rgb;
  return old > 0.0 ? mix(c, texture2D(sharpOld, p / R).rgb, old) : c;
}
vec3 soft(vec2 p) {
  vec3 c = texture2D(softNew, p / R).rgb;
  return old > 0.0 ? mix(c, texture2D(softOld, p / R).rgb, old) : c;
}

// Yuvarlak köşeli kutunun uzaklığı ve dışa bakan yönü. Kenarlar harekete geç uyar.
vec3 dist(vec2 p, vec4 b, vec4 a) {
  p -= b.xy;
  vec2 n = p / b.zw;
  p += a.zw * min(dot(n, n), 2.0) * 0.5;
  vec2 w = abs(p) - b.zw + a.x;
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  float g = max(w.x, w.y);
  vec2 q = max(w, 0.0);
  float d = (g > 0.0 ? length(q) : g) - a.x;
  // Kırılma yönü köşeden daha geniş bir yayla döner, yoksa köşegende keskin kırık görünür.
  q = max(w + min(46.0 * S, min(b.z, b.w) - a.x), 0.0);
  return vec3(d, s * q / max(length(q), 1e-4));
}

// dist() ile aynı uzaklık, yönü olmadan.
float far(vec2 p, vec4 b, vec4 a) {
  p -= b.xy;
  vec2 n = p / b.zw;
  p += a.zw * min(dot(n, n), 2.0) * 0.5;
  vec2 w = abs(p) - b.zw + a.x;
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - a.x;
}

vec4 field(vec2 p) {
  float m = 1e5;
  vec4 b = vec4(0.0), a = vec4(0.0);
  for (int i = 0; i < ${MAX_BOXES}; i++) {
    if (box[i].z < 1.0) break; // Kutular baştan sıralı gelir.
    float d = far(p, box[i], par[i]);
    if (d < m) { m = d; b = box[i]; a = par[i]; }
  }
  home = b;
  return m < 1e4 ? vec4(dist(p, b, a), a.y) : vec4(m, 0.0, 0.0, 0.0);
}

float closest(vec2 p) {
  float m = 1e5;
  for (int i = 0; i < ${MAX_BOXES}; i++) {
    if (box[i].z < 1.0) break;
    m = min(m, far(p, box[i], par[i]));
  }
  return m;
}

// Gölge üç boyda tam sıfırlanır, yoksa yalnız değişen yer çizilirken arkasında iz kalır.
float fall(float d, float size) {
  return max(exp(-max(d, 0.0) / size) - 0.05, 0.0) / 0.95;
}

float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}

// Cama yapışmış damlalar: xy eğim, z damlanın içinde mi. Yazı alanında küçülürler.
vec3 drops(vec2 v, float size, float amount, float depth) {
  vec2 id = floor(v / size);
  float seed = hash(id + size);
  float big = hash(id + size + 7.7);
  float r = size * mix(0.1, 0.36, big * big) * mix(1.0, 0.42, smoothstep(10.0, 60.0, depth)) * smoothstep(seed - 0.02, seed + 0.12, amount);
  vec2 at = (id + 0.5) * size + (vec2(hash(id + 3.1), hash(id + 5.3)) - 0.5) * size * 0.28;
  vec2 n = (v - at) / max(r, 0.01);
  n.y *= n.y < 0.0 ? 0.78 : 1.0;
  float d = length(n);
  return r < 0.7 ? vec3(0.0) : vec3(n * d, clamp((1.0 - d) * r + 0.5, 0.0, 1.0));
}

vec3 weather(vec3 c, vec2 p, float depth) {
  vec2 v = (p - home.xy) / S + 4096.0;
  if (wet.x > 0.0) {
    vec3 a = drops(v, 41.0, wet.x * 0.5, depth);
    vec3 b = drops(v + 17.0, 15.0, wet.x * 0.55, depth);
    vec3 n = a.z > 0.0 ? a : b;
    if (n.z > 0.0) {
      // Damla arkasını ters gösterir, üstü koyu, altı aydınlık kalır.
      // Yazıların durduğu orta bölümde parlaklığı kısılır, yoksa küçük yazı okunmaz.
      float quiet = smoothstep(8.0, 30.0, depth);
      vec3 bead = mix(sharp(p - n.xy * 58.0 * S), c, mix(0.35, 0.96, quiet));
      bead *= 1.0 + n.y * 0.28;
      float gleam = 0.05 + 0.2 * max(n.y, 0.0) + 0.6 * smoothstep(0.32, 0.0, length(n.xy + vec2(0.24, 0.3)));
      bead += (1.0 - bead) * gleam * mix(1.0, 0.12, quiet);
      c = mix(c, bead, n.z * 0.85);
    }
  }
  if (wet.y > 0.0) {
    // Buz kenardan içeri bulut gibi yayılır, içinde ince kristaller ve pırıltılar vardır.
    float cloud = noise(v / 38.0) * 0.6 + noise(v / 15.0) * 0.4;
    float crystal = noise(vec2(v.x + v.y, v.x - v.y) / vec2(17.0, 4.2)) * noise(vec2(v.x - v.y, v.x + v.y * 0.4) / vec2(13.0, 3.6));
    float edge = clamp(1.0 - depth / (mix(8.0, 58.0, cloud) * wet.y * min(1.0, home.w / S / 90.0)), 0.0, 1.0);
    float ice = edge * edge * (0.42 + 1.1 * crystal) + edge * step(0.985, hash(floor(v / 1.4))) * 0.5;
    c = mix(c, vec3(0.86, 0.93, 1.0), min(ice, 1.0) * 0.62);
  }
  return c;
}

vec3 glass(vec2 p, vec3 s, float lift, vec4 tint) {
  float depth = -s.x / S;
  float t = clamp(1.0 - depth / mix(15.0, 30.0, lift), 0.0, 1.0);
  float lens = 1.0 - sqrt(max(0.0, 1.0 - t * t));
  vec2 off = -s.yz * lens * mix(30.0, 64.0, lift) * S;

  vec3 body = soft(p);
  body = mix(body, tint.rgb, tint.a * (1.0 - 0.2 * lift));
  vec3 c = body;
  // Camın ortasında kırılma yoktur; dört doku okuması yalnız kenarda yapılır.
  if (t > 0.0) {
    vec3 edge = vec3(sharp(p + off * 0.84).r, sharp(p + off).g, sharp(p + off * 1.16).b);
    // Duran camda kırılma yumuşaktır; keskin görüntü yalnız kalkan camda belirir.
    edge = mix(soft(p + off * 1.4), edge, 0.25 + 0.75 * lift);
    c = mix(body, edge, t * t * mix(0.5, 0.72, lift));
  }

  if (wet.x + wet.y > 0.0 && tint.a < 0.85) c = weather(c, p, depth); // Ayar panelinin yazısı sade zeminde kalır.

  vec2 toTouch = (p - touch.xy) / S;
  float near = touch.z * exp(-dot(toTouch, toTouch) / 52000.0);
  float facing = -dot(s.yz, vec2(0.6, 0.8));
  float line = clamp(1.0 - depth / 1.3, 0.0, 1.0);
  float glow = line * (facing > 0.0 ? 0.13 + facing * 0.34 : 0.1 - facing * 0.12) + t * t * 0.03;
  glow += near * (line * 0.75 + t * t * 0.16 + 0.05) + lift * t * t * 0.1 + shine;
  return c + (1.0 - c) * clamp(glow, 0.0, 1.0);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, R.y - gl_FragCoord.y);
  vec2 q = p;

  if (reveal.w > 0.0) {
    vec2 v = p - reveal.xy;
    float e = (length(v) - reveal.z) / S;
    old = smoothstep(-70.0, 70.0, e);
    float ring = exp(-e * e / 9000.0);
    q -= normalize(v + 1e-3) * ring * 46.0 * S;
    shine += ring * 0.1;
  }
  if (ripple.w > 0.0) {
    vec2 v = p - ripple.xy;
    float e = (length(v) - ripple.z) / S;
    float ring = exp(-e * e / 5200.0) * ripple.w;
    q += normalize(v + 1e-3) * sin(e / 24.0) * ring * S;
    shine += ring * 0.0045 * (0.5 + 0.5 * cos(e / 24.0));
  }
  if (touch.w > 0.0) {
    vec2 v = p - touch.xy;
    q -= v * exp(-dot(v, v) / (15000.0 * S * S)) * 0.35 * touch.w;
  }

  vec4 tint = mix(tintNew, tintOld, old);
  vec4 st = field(p);
  vec3 under = st.xyz;
  bool hasTop = topBox.z > 1.0;
  vec3 tp = hasTop ? dist(p, topBox, topPar) : vec3(1e5, 0.0, 0.0);
  float topLift = clamp(topPar.y, 0.0, 1.0);

  // Taşınan cam, yaklaştığı camlara damla gibi yapışır.
  vec3 s = under;
  float lift = max(st.w, 0.0);
  float k = merge * S;
  if (hasTop && k > 0.5) {
    float h = max(k - abs(under.x - tp.x), 0.0) / k;
    float w = clamp(0.5 + 0.5 * (under.x - tp.x) / k, 0.0, 1.0);
    s = vec3(min(under.x, tp.x) - h * h * k * 0.25, normalize(mix(under.yz, tp.yz, w) + 1e-4));
    lift = mix(lift, topLift, w);
    if (w > 0.5) home = topBox;
  }

  float cover = clamp(0.5 - s.x, 0.0, 1.0);
  vec3 c = vec3(0.0);
  if (cover < 1.0) {
    c = sharp(q);
    float dark = under.x > 74.0 * S ? 0.0 : fall(closest(p - vec2(0.0, 12.0) * S) / S, 20.0) * shade;
    if (hasTop) {
      float b = dist(p - vec2(0.0, 12.0 + 16.0 * topLift) * S, topBox, topPar).x / S;
      dark = max(dark, fall(b, 18.0 + 12.0 * topLift) * shade * (1.0 + 0.3 * topLift));
    }
    c = c * (1.0 - dark) + c * shine;
  }
  if (cover > 0.0) c = mix(c, glass(q, s, lift, tint), cover);
  c *= 1.0 - dim;

  if (hasTop) {
    // Alttaki camın üzerinde kalan bölümde kendi kenarını ve gölgesini gösterir.
    float own = k > 0.5 ? smoothstep(0.0, -22.0 * S, under.x) : 1.0;
    float b = dist(p - vec2(0.0, 14.0) * S, topBox, topPar).x / S;
    c *= 1.0 - own * fall(b, 26.0) * shade * 0.9 * step(0.0, tp.x);
    home = topBox;
    c = mix(c, glass(q, tp, topLift, topTint), clamp(0.5 - tp.x, 0.0, 1.0) * own);
  }

  if (water.x > 0.0 && (tp.x > 0.0 || waterTint.a > 0.5)) {
    float x = (p.x - waterBox.x) / waterBox.z;
    float wave = (sin(x * 5.0 + water.z) + 0.45 * sin(x * 11.0 - water.z * 1.4)) * water.w + x * water.y;
    float y = (p.y - waterBox.y - waterBox.w * (1.0 - 2.0 * water.x)) / S - wave;
    float inside = clamp(0.5 - dist(p, waterBox, waterPar).x, 0.0, 1.0);
    float under = clamp(y + 0.5, 0.0, 1.0);
    vec3 deep = waterTint.rgb * (1.0 - dim);
    c = mix(c, deep, inside * under * 0.5);
    c += inside * (exp(-y * y / 2.5) * 0.4 + under * exp(-y / 26.0) * 0.13) * (1.0 - dim);
  }

  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(c + grain / 160.0, 1.0);
}`;

const UNIFORMS = ['R', 'S', 'sharpNew', 'softNew', 'sharpOld', 'softOld', 'box', 'par', 'topBox', 'topPar', 'merge', 'dim',
  'shade', 'tintNew', 'tintOld', 'topTint', 'touch', 'ripple', 'reveal',
  'waterBox', 'waterPar', 'water', 'waterTint', 'wet'];

function rgba(css) {
  const [r, g, b, a = 1] = css.match(/[\d.]+/g).map(Number);
  return [r / 255, g / 255, b / 255, a];
}

function hexRgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function bounds(b, reach) {
  const x = b.w / 2 + Math.abs(b.wx) + reach;
  const y = b.h / 2 + Math.abs(b.wy) + reach;
  return [b.x - x, b.y - y, b.x + x, b.y + y];
}

const meets = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// Bir karenin özeti: camların yeri (parts) ve ekranın tümünü etkileyen her şey (whole; canlıysa null).
export function snapshot({ boxes, top, dim, topTint, touch, ripple, water, wet }, revealing) {
  const parts = new Map();
  for (const b of top ? [...boxes, top] : boxes) {
    const wet = water.body?.el === b.el ? [water.level, water.tilt, water.phase, water.wave, water.onTop] : '';
    parts.set(b.el, { key: [b.x, b.y, b.w, b.h, b.lift, b.wx, b.wy, b.r, b === top, wet].join(), area: bounds(b, b === top ? TOP_REACH : REACH) });
  }
  const live = revealing || touch.light > 0 || touch.press > 0 || ripple.power > 0;
  return { parts, whole: live ? null : `${dim} ${topTint} ${wet}` };
}

// İki kare arasında değişen alanlar: [sol, üst, sağ, alt] listesi, ya da null (ekranın tümü).
export function changedArea(before, after) {
  if (!before || after.whole === null || before.whole !== after.whole) return null;
  const areas = [];
  for (const el of new Set([...before.parts.keys(), ...after.parts.keys()])) {
    const a = before.parts.get(el);
    const b = after.parts.get(el);
    if (a?.key === b?.key) continue;
    if (a) areas.push(a.area);
    if (b) areas.push(b.area);
  }
  return areas;
}

// Üst üste binen alanları, hiçbir piksel iki kez çizilmeyecek dikdörtgenlere böler.
export function union(areas) {
  const cuts = [...new Set(areas.flatMap((a) => [a[1], a[3]]))].sort((a, b) => a - b);
  const out = [];
  for (let i = 1; i < cuts.length; i += 1) {
    const [top, bottom] = [cuts[i - 1], cuts[i]];
    let run = null;
    for (const [l, , r] of areas.filter((a) => a[1] <= top && a[3] >= bottom).sort((a, b) => a[0] - b[0])) {
      if (run && l <= run[2]) run[2] = Math.max(run[2], r);
      else out.push(run = [l, top, r, bottom]);
    }
  }
  return out;
}

export function createGlass(canvas) {
  let gl = null;
  let u = {};
  let now = null; // { theme, sharp, soft }
  let before = null;
  let dpr = 1;
  let photo = null;
  let drawn = null; // Ekrandaki karenin özeti; null ise sıradaki çizim tam ekrandır.

  function init() {
    gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: true });
    if (!gl) return false;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.error('Cam çizici derlenemedi:', gl.getProgramInfoLog(program));
      return false;
    }
    gl.useProgram(program);
    u = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(program, n)]));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const corner = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    ['sharpNew', 'softNew', 'sharpOld', 'softOld'].forEach((n, i) => gl.uniform1i(u[n], i));
    return true;
  }

  function texture(source) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
    for (const [name, value] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) {
      gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${name}`], gl[value]);
    }
    return tex;
  }

  function free(set) {
    if (!set) return;
    gl.deleteTexture(set.sharp);
    gl.deleteTexture(set.soft);
  }

  function bake(theme) {
    const wall = drawWallpaper(canvas.width, canvas.height, theme, photo);
    const small = blurCopy(wall, dpr, theme, Boolean(photo));
    gl.activeTexture(gl.TEXTURE0);
    const set = { theme, sharp: texture(wall), soft: texture(small) };
    // Tuval belleği çöp toplayıcıyı beklemeden bırakılsın.
    wall.width = 0;
    small.width = 0;
    return set;
  }

  const ready = init();

  return {
    ready,

    // keepOld: eski tema geçiş bitene kadar (dropOld) bellekte kalır.
    setTheme(theme, keepOld) {
      if (!ready || gl.isContextLost()) return;
      drawn = null;
      free(before);
      before = null;
      if (keepOld) before = now;
      else free(now);
      now = bake(theme);
    },

    // null: temanın kendi duvar kâğıdı.
    setPhoto(bitmap) {
      photo?.close();
      photo = bitmap;
    },

    dropOld() {
      drawn = null;
      free(before);
      before = null;
    },

    resize(theme) {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      this.setTheme(theme, false);
    },

    onRestore(callback) {
      canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
      canvas.addEventListener('webglcontextrestored', () => {
        now = null;
        before = null;
        if (init()) callback();
      });
    },

    // Ölçüler CSS pikseli gelir, burada ekran pikseline çevrilir.
    draw(scene) {
      if (!ready || !now || gl.isContextLost()) return;
      const { top, merge, dim, topTint, touch, ripple, reveal, water, wet } = scene;
      let { boxes } = scene;
      const next = snapshot(scene, Boolean(before));
      const areas = changedArea(drawn, next);
      drawn = next;
      if (areas?.length === 0) return;
      const { width, height } = canvas;
      let parts = [[0, 0, width, height]];
      if (areas) {
        // Çizilen yere erişemeyen camlar piksel döngüsüne girmez.
        boxes = boxes.filter((b) => areas.some((a) => meets(next.parts.get(b.el).area, a)));
        parts = union(areas.map(([l, t, r, b]) => [
          Math.max(0, Math.floor(l * dpr)), Math.max(0, Math.floor(t * dpr)),
          Math.min(width, Math.ceil(r * dpr)), Math.min(height, Math.ceil(b * dpr)),
        ]).filter(([l, t, r, b]) => l < r && t < b));
      }
      const corners = new Float32Array(parts.flatMap((p) => {
        const [l, r] = [p[0], p[2]].map((x) => (x / width) * 2 - 1);
        const [t, b] = [p[1], p[3]].map((y) => 1 - (y / height) * 2);
        return [l, t, r, t, l, b, l, b, r, t, r, b];
      }));
      gl.bufferData(gl.ARRAY_BUFFER, corners, gl.DYNAMIC_DRAW);

      const prev = before || now;
      const flat = (b) => [b.x * dpr, b.y * dpr, (b.w / 2) * dpr, (b.h / 2) * dpr];
      const extra = (b) => [Math.min(b.r, b.w / 2, b.h / 2) * dpr, b.lift, b.wx * dpr, b.wy * dpr];
      const boxData = new Float32Array(MAX_BOXES * 4);
      const parData = new Float32Array(MAX_BOXES * 4);
      boxes.slice(0, MAX_BOXES).forEach((b, i) => {
        boxData.set(flat(b), i * 4);
        parData.set(extra(b), i * 4);
      });

      gl.viewport(0, 0, canvas.width, canvas.height);
      [now.sharp, now.soft, prev.sharp, prev.soft].forEach((tex, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, tex);
      });
      gl.uniform2f(u.R, canvas.width, canvas.height);
      gl.uniform1f(u.S, dpr);
      gl.uniform4fv(u.box, boxData);
      gl.uniform4fv(u.par, parData);
      gl.uniform4fv(u.topBox, top ? flat(top) : [0, 0, 0, 0]);
      gl.uniform4fv(u.topPar, top ? extra(top) : [0, 0, 0, 0]);
      gl.uniform1f(u.merge, merge);
      gl.uniform2fv(u.wet, wet);
      gl.uniform1f(u.dim, dim);
      gl.uniform1f(u.shade, now.theme.light ? 0.16 : 0.36);
      gl.uniform4fv(u.tintNew, rgba(now.theme.tint));
      gl.uniform4fv(u.tintOld, rgba(prev.theme.tint));
      const tint = rgba(now.theme.tint);
      gl.uniform4fv(u.topTint, topTint ? [...tint.slice(0, 3), topTint] : tint);
      gl.uniform4f(u.touch, touch.x * dpr, touch.y * dpr, touch.light, touch.press);
      gl.uniform4f(u.ripple, ripple.x * dpr, ripple.y * dpr, ripple.radius * dpr, ripple.power);
      gl.uniform4f(u.reveal, reveal.x * dpr, reveal.y * dpr, reveal.radius * dpr, before ? 1 : 0);
      gl.uniform4f(u.water, water.body ? water.level : 0, water.tilt, water.phase, water.wave);
      if (water.body) {
        gl.uniform4fv(u.waterBox, flat(water.body));
        gl.uniform4fv(u.waterPar, extra(water.body));
        const deep = now.theme.light ? 1 : 0.68; // Koyu temada beyaz yazı suyun içinde de okunsun.
        gl.uniform4f(u.waterTint, ...hexRgb(now.theme.swatches[1]).map((c) => c * deep), water.onTop ? 1 : 0);
      }
      gl.drawArrays(gl.TRIANGLES, 0, corners.length / 2);
    },
  };
}
