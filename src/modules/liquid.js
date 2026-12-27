// Kart yerleşimi, yay fiziği ve sürükleme. Cam (glass.js) ile sayfa öğeleri aynı gövdelerden beslenir.
// Döngü yalnız hareket sürerken çalışır; her şey durunca durur.
import { createGlass } from './glass.js';

const WEIGHTS = { clock: 5, system: 4, claude: 3, media: 4, tasks: 5, discord: 3 };
const TALL = { clock: 1.18, system: 0.92, claude: 1, media: 0.92, tasks: 1.12, discord: 1.04 };
const HOLD_MS = 200;
const DRAG_START_PX = 7;
const SWAP_INSET_PX = 24;
const MAX_WOBBLE = 30;
const MAX_TILT = 34;
const STAGE_MIN = 960; // Discord'un en küçük genişliği 940
const SIDE_MIN = 380;
const BUSY = 'button, input, textarea, select, a, li, [role="slider"]';
// Kareler arası en kısa süre. Pencerenin ekrana basılması cam çiziminden pahalıdır, yük kare sayısıyla artar.
const FRAME_GAP = 11; // 300 Hz'de 75, 240 Hz'de 80, 180 Hz'de 90, 144 Hz'de 72 kare
const CALM_GAP = 13.5; // Oyun sırasında: 300, 240 ve 180 Hz'de 60 kare

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function swap(list, a, b) {
  return list.map((id) => (id === a ? b : id === b ? a : id));
}

const STRIP_RATIO = 3.2; // Şerit ekran (1920x480 gibi): tek sıra
const TALL_RATIO = 0.8; // Dik ekran: üç sıra

// Kartlar sütunlara bölünür, sıra sayısını alanın biçimi belirler: i. kartın altına i + sütun sayısı gelir. Genişlik ve yükseklik ağırlıkla paylaşılır. Dönüş: id -> { x, y, w, h } (merkez).
export function layoutCards(ids, area, gap) {
  const ratio = area.width / area.height;
  const strip = ratio > STRIP_RATIO;
  const rows = strip ? 1 : ratio < TALL_RATIO ? 3 : ids.length <= 3 ? 1 : 2;
  const count = Math.ceil(ids.length / rows);
  const columns = Array.from({ length: count }, (_, i) => ids.filter((_id, k) => k % count === i));
  const sum = (list, of) => list.reduce((total, x) => total + of(x), 0);
  // Tek sırada dar kartlar ezilmesin diye genişlikler birbirine yaklaşır.
  const weight = (column) => sum(column, (id) => WEIGHTS[id]) / column.length + (strip ? 3 : 0);
  const all = sum(columns, weight);
  const out = {};
  let left = area.left;
  for (const column of columns) {
    const w = ((area.width - gap * (count - 1)) * weight(column)) / all;
    let top = area.top;
    for (const id of column) {
      const h = ((area.height - gap * (column.length - 1)) * TALL[id]) / sum(column, (x) => TALL[x]);
      out[id] = { x: left + w / 2, y: top + h / 2, w, h };
      top += h + gap;
    }
    left += w + gap;
  }
  return out;
}

// Sahne açıkken pencere sağda, sıradaki ilk iki kart solda alt alta durur; yer yoksa sahne tek kalır.
export function layoutStage(ids, area, gap) {
  const wide = Math.max(STAGE_MIN, area.width * 0.62);
  const side = area.width - wide - gap;
  const seen = side < SIDE_MIN ? [] : ids.slice(0, 2);
  const w = seen.length ? wide : area.width;
  const h = (area.height - gap * (seen.length - 1)) / seen.length;
  return {
    stage: { x: area.right - w / 2, y: area.top + area.height / 2, w, h: area.height },
    ...Object.fromEntries(seen.map((id, i) => [id, { x: area.left + side / 2, y: area.top + i * (h + gap) + h / 2, w: side, h }])),
  };
}

function createBody(el, extra) {
  return {
    el, rest: null, on: true, delay: 0,
    x: 0, y: 0, w: 0, h: 0, lift: 0, wx: 0, wy: 0, r: 0,
    to: { x: 0, y: 0, w: 0, h: 0, lift: 0 },
    v: { x: 0, y: 0, w: 0, h: 0, lift: 0, wx: 0, wy: 0 },
    ...extra,
  };
}

export function createLiquid({ grid, canvas, dockbar, notice, stageEl, drawer, getTheme, isReduced, onOrder }) {
  const glass = createGlass(canvas);
  document.documentElement.classList.toggle('no-glass', !glass.ready);

  const cards = new Map([...grid.querySelectorAll('[data-widget]')].map((el) => [el.dataset.widget, createBody(el, { id: el.dataset.widget })]));
  const bar = createBody(dockbar);
  const empty = createBody(notice, { on: false });
  const stage = createBody(stageEl, { on: false });
  const panel = createBody(drawer, { on: false });
  const all = [bar, ...cards.values(), empty, stage, panel];

  const touch = { x: 0, y: 0, light: 0, press: 0, toLight: 0, toPress: 0 };
  const ripple = { x: 0, y: 0, radius: 0, power: 0 };
  const reveal = { x: 0, y: 0, radius: 0, full: 0 };
  const water = { level: 0, to: 0, tilt: 0, vTilt: 0, phase: 0, wave: 0 };

  const wet = [0, 0]; // Camdaki yağmur ve buz
  let wetTo = [0, 0];

  let order = [];
  let chosen = new Set(); // Ayarlarda açık olan kartlar
  let front = null; // En üstte çizilen kart
  let drag = null;
  let frame = 0;
  let timer = 0;
  let fast = false; // Ekran kare sınırından hızlı: atlanacak kare hiç istenmez, çünkü istenen her kare ekrana basılıyor.
  let last = 0;
  let shown = false;
  let gap = FRAME_GAP;

  /* Yerleşim */

  function place(body, rest) {
    body.rest = rest;
    const { style } = body.el;
    const area = grid.getBoundingClientRect();
    style.left = `${rest.x - rest.w / 2 - area.left}px`;
    style.top = `${rest.y - rest.h / 2 - area.top}px`;
    style.width = `${rest.w}px`;
    style.height = `${rest.h}px`;
  }

  function aim(body) {
    if (drag?.body !== body) {
      body.to.x = body.rest.x;
      body.to.y = body.rest.y;
    }
    body.to.w = body.on ? body.rest.w : 0;
    body.to.h = body.on ? body.rest.h : 0;
  }

  function relayout() {
    const area = grid.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    const ids = order.filter((id) => chosen.has(id));
    const rects = stage.on ? layoutStage(ids, area, gap) : layoutCards(ids, area, gap);
    empty.on = !stage.on && ids.length === 0;
    if (empty.on) notice.hidden = false;
    for (const [id, body] of [...cards, ['stage', stage]]) {
      body.on = Boolean(rects[id]);
      if (body.on) {
        body.el.hidden = false;
        place(body, rects[id]);
      } else if (!body.rest) body.el.hidden = true; // Açılışta kapalı olan kart hiç yerleşmez.
      if (body.rest) aim(body);
      // Yeni açılan kart kendi yerinde büyür.
      if (body.on && body.w < 2) Object.assign(body, { x: body.to.x, y: body.to.y });
    }
    place(empty, { x: area.left + area.width / 2, y: area.top + area.height / 2, w: area.width, h: area.height });
    aim(empty);
    if (empty.on && empty.w < 2) Object.assign(empty, { x: empty.to.x, y: empty.to.y });

    bar.rest = { x: dockbar.offsetLeft + dockbar.offsetWidth / 2, y: dockbar.offsetTop + dockbar.offsetHeight / 2, w: dockbar.offsetWidth, h: dockbar.offsetHeight };
    aim(bar);
    panel.rest = { x: drawer.offsetLeft + drawer.offsetWidth / 2, y: drawer.offsetTop + drawer.offsetHeight / 2, w: drawer.offsetWidth, h: drawer.offsetHeight };
    aimPanel();
    for (const body of all) body.r = parseFloat(getComputedStyle(body.el).borderTopLeftRadius) || 0;
  }

  function aimPanel() {
    const { rest, to } = panel;
    to.x = panel.on ? rest.x : window.innerWidth + rest.w / 2 + 70;
    to.y = rest.y;
    to.w = rest.w;
    to.h = rest.h;
  }

  function snap(body) {
    Object.assign(body, body.to, { wx: 0, wy: 0, delay: 0 });
    for (const key in body.v) body.v[key] = 0;
  }

  /* Fizik */

  function pull(body, key, target, stiffness, damping, dt) {
    body.v[key] += ((target - body[key]) * stiffness - body.v[key] * damping) * dt;
    body[key] += body.v[key] * dt;
  }

  function step(body, dt) {
    if (body.delay > 0) {
      body.delay -= dt;
      return true;
    }
    const held = drag?.body === body && drag.active;
    const [k, c] = held ? [900, 44] : [165, 19];
    pull(body, 'x', body.to.x, k, c, dt);
    pull(body, 'y', body.to.y, k, c, dt);
    pull(body, 'w', body.to.w, 190, 21, dt);
    pull(body, 'h', body.to.h, 190, 21, dt);
    pull(body, 'lift', body.to.lift, 300, 21, dt);
    pull(body, 'wx', clamp(body.v.x * 0.018, -MAX_WOBBLE, MAX_WOBBLE), 240, 13, dt);
    pull(body, 'wy', clamp(body.v.y * 0.018, -MAX_WOBBLE, MAX_WOBBLE), 240, 13, dt);

    const { to, v } = body;
    const still = Math.abs(to.x - body.x) + Math.abs(to.y - body.y) + Math.abs(to.w - body.w) + Math.abs(to.h - body.h) < 0.3
      && Math.abs(to.lift - body.lift) < 0.004 && Math.abs(body.wx) + Math.abs(body.wy) < 0.2
      && Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.w) + Math.abs(v.h) + Math.abs(v.wx) + Math.abs(v.wy) < 6;
    if (still) snap(body);
    return !still;
  }

  // Dalga ortasına ulaşan kart yeni temanın yazı renklerine geçer.
  function clearOldTheme(radius) {
    for (const { el, x, y } of all) {
      if (el.dataset.theme && Math.hypot(x - reveal.x, y - reveal.y) < radius) delete el.dataset.theme;
    }
  }

  // Odak suyu saat kartının içinde durur; kart taşınınca eğilir ve çalkalanır.
  function pour(dt) {
    if (isReduced()) {
      Object.assign(water, { level: water.to, tilt: 0, vTilt: 0, wave: 0 });
      return false;
    }
    if (water.level === 0 && water.to === 0) return false;
    const { v } = cards.get('clock');
    water.level += (water.to - water.level) * (1 - Math.exp(-dt * 3.2));
    if (Math.abs(water.to - water.level) < 0.0008) water.level = water.to;
    water.vTilt += ((clamp(-v.x * 0.03, -MAX_TILT, MAX_TILT) - water.tilt) * 70 - water.vTilt * 4) * dt;
    water.tilt += water.vTilt * dt;
    water.wave = Math.max(water.wave * Math.exp(-dt * 0.9), Math.min(9, Math.hypot(v.x, v.y) * 0.008));
    water.phase += dt * 3.4;
    if (water.wave < 0.12) water.wave = 0;
    const still = water.wave === 0 && water.level === water.to && Math.abs(water.tilt) + Math.abs(water.vTilt) < 0.2;
    if (still) water.tilt = water.vTilt = 0;
    return !still;
  }

  // Dönüş: hareket sürüyor mu?
  function advance(dt) {
    let moving = false;
    const parts = Math.ceil(dt / 0.004);
    for (const body of all) {
      if (isReduced()) {
        snap(body);
        continue;
      }
      let busy = true;
      for (let i = 0; i < parts && busy; i += 1) busy = step(body, dt / parts);
      moving ||= busy;
    }
    const ease = 1 - Math.exp(-dt * 9);
    touch.light += (touch.toLight - touch.light) * ease;
    touch.press += (touch.toPress - touch.press) * ease;
    for (const [key, to] of [['light', touch.toLight], ['press', touch.toPress]]) {
      if (Math.abs(touch[key] - to) < 0.004) touch[key] = to;
      else moving = true;
    }
    if (pour(dt)) moving = true;
    wetTo.forEach((to, i) => {
      wet[i] += (to - wet[i]) * (1 - Math.exp(-dt * 1.6));
      if (isReduced() || Math.abs(to - wet[i]) < 0.005) wet[i] = to;
      else moving = true;
    });
    if (ripple.power > 0) {
      ripple.radius += dt * 950;
      ripple.power *= Math.exp(-dt * 2.6);
      if (ripple.power < 0.25) ripple.power = 0;
      moving = true;
    }
    if (reveal.full > 0) {
      reveal.radius += (dt * reveal.full) / 0.85;
      clearOldTheme(reveal.radius);
      if (reveal.radius >= reveal.full) {
        reveal.full = 0;
        clearOldTheme(Infinity);
        glass.dropOld();
      }
      moving = true;
    }
    return moving;
  }

  /* Sayfaya yazma */

  // Taşınan kartın altında kalan kart söner, yoksa iki kartın metni üst üste biner.
  // Kesmek yerine söndürülür: her karede değişen kesim bütün kartları yeniden çizdirip belleği 1 GB'a çıkarıyordu.
  function cover(body, over) {
    if (!over || over === panel || body === over) return 0;
    const inX = (over.w + body.w) / 2 - Math.abs(over.x - body.x);
    const inY = (over.h + body.h) / 2 - Math.abs(over.y - body.y);
    return clamp((Math.min(inX, inY) - 6) / 34, 0, 1);
  }

  // Ayarlar panelinin altında kalan yazılar kesilir.
  function cutout(body, scale, over) {
    if (over !== panel || body === over) return '';
    const ox = over.x - over.wx * 0.5;
    const oy = over.y - over.wy * 0.5;
    const bx = body.x - body.wx * 0.5;
    const by = body.y - body.wy * 0.5;
    const w = over.w * (1 + over.lift * 0.03) + Math.abs(over.wx) * 0.4;
    const h = over.h * (1 + over.lift * 0.03) + Math.abs(over.wy) * 0.4;
    if (Math.abs(ox - bx) > (w + body.rest.w) / 2 || Math.abs(oy - by) > (h + body.rest.h) / 2) return '';
    const at = (v, mid, half) => ((v - mid) / scale + half).toFixed(1);
    const l = at(ox - w / 2, bx, body.rest.w / 2);
    const r = at(ox + w / 2, bx, body.rest.w / 2);
    const t = at(oy - h / 2, by, body.rest.h / 2);
    const b = at(oy + h / 2, by, body.rest.h / 2);
    const q = over.r;
    return `path(evenodd, "M-999 -999H9999V9999H-999Z M${+l + q} ${t}H${r - q}Q${r} ${t} ${r} ${+t + q}V${b - q}Q${r} ${b} ${r - q} ${b}H${+l + q}Q${l} ${b} ${l} ${b - q}V${+t + q}Q${l} ${t} ${+l + q} ${t}Z")`;
  }

  function setStyle(el, key, value) {
    if (el.style[key] !== value) el.style[key] = value;
  }

  function write(body, over) {
    const { el, rest } = body;
    if (!rest) return;
    // Çubuk genişlerken yalnız camı uzar, simgeler küçülmez.
    const size = Math.min(body === bar ? 1 : body.w / rest.w, body.h / rest.h, 1);
    const scale = Math.max(0.01, size * (1 + body.lift * 0.03));
    // Cam kenarları harekete geç uyar; yazı da aynı yöne kayar ki camdan taşmasın.
    const dx = body.x - rest.x - body.wx * 0.5;
    const dy = body.y - rest.y - body.wy * 0.5;
    const idle = Math.abs(dx) + Math.abs(dy) < 0.05 && Math.abs(scale - 1) < 0.0005;
    setStyle(el, 'transform', idle ? '' : `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${scale.toFixed(4)})`);
    const seen = (size > 0.98 ? 1 : clamp((size - 0.7) / 0.25, 0, 1)) * (1 - cover(body, over));
    setStyle(el, 'opacity', seen === 1 ? '' : seen.toFixed(3));
    // Hareket eden kartın yazısı her karede yeniden çizilmez, hazır katmanı kaydırılır.
    setStyle(el, 'willChange', idle && seen === 1 ? '' : 'transform, opacity');
    setStyle(el, 'clipPath', cutout(body, scale, over));
    setStyle(el, 'zIndex', body === front ? '3' : '');
    if (body !== bar && body !== panel) {
      const gone = !body.on && body.w < 2;
      if (el.hidden !== gone) el.hidden = gone;
    }
  }

  function render() {
    const panelSeen = panel.rest && panel.x - panel.w / 2 < window.innerWidth + 40;
    if (front && drag?.body !== front && front.lift < 0.01 && front.to.lift === 0) front = null;
    const top = panelSeen ? panel : front;
    for (const body of all) write(body, top);
    setStyle(drawer, 'visibility', panelSeen || panel.on ? 'visible' : 'hidden');

    const away = panelSeen ? clamp((window.innerWidth - panel.x + panel.w / 2) / (panel.w * 1.05), 0, 1) : 0;
    const open = panel.on || panelSeen ? away : 0;
    setStyle(grid, 'opacity', open > 0.01 ? (1 - open * 0.6).toFixed(3) : '');

    const scaled = (b) => ({ ...b, w: b.w * (1 + b.lift * 0.03), h: b.h * (1 + b.lift * 0.03) });
    const clock = cards.get('clock');
    glass.draw({
      boxes: [bar, ...cards.values(), empty, stage].filter((b) => b !== top && b.w > 2).map(scaled),
      top: top ? scaled(top) : null,
      merge: top && !panelSeen ? clamp(top.lift, 0, 1) * 74 : 0,
      dim: open * (getTheme().light ? 0.12 : 0.4),
      topTint: panelSeen ? 0.88 : 0,
      touch, ripple, reveal, wet,
      water: { ...water, body: clock.w > 2 && water.level > 0 ? scaled(clock) : null, onTop: top === clock },
    });
  }

  function ask() {
    timer = 0;
    frame = requestAnimationFrame(loop);
  }

  function loop(time) {
    if (time - last < gap) {
      fast = true;
      frame = requestAnimationFrame(loop);
      return;
    }
    const dt = clamp((time - last) / 1000, 0.001, 0.034);
    last = time;
    const moving = advance(dt);
    render();
    frame = 0;
    if (!moving) return;
    if (fast) timer = setTimeout(ask, gap - 1);
    else ask();
  }

  function wake() {
    if (frame || timer || !shown) return;
    fast = false;
    last = performance.now() - 16;
    frame = requestAnimationFrame(loop);
  }

  /* Dalgalar */

  function pulse(el, power = 9) {
    if (isReduced() || !shown || !el.offsetParent) return;
    const b = el.getBoundingClientRect();
    Object.assign(ripple, { x: b.left + b.width / 2, y: b.top + b.height / 2, radius: 0, power });
    wake();
  }

  /* Sürükleme */

  function lift() {
    clearTimeout(drag.timer);
    drag.active = true;
    front = drag.body;
    front.to.lift = 1;
    touch.toPress = 0;
    touch.toLight = 0; // Işık sönünce yalnız taşınan kartın çevresi çizilir.
    grid.setPointerCapture(drag.pointer);
    document.documentElement.classList.add('is-dragging');
    wake();
  }

  function retarget() {
    const { px, py, body, base } = drag;
    const over = [...cards.values()].find((b) => b !== body && b.on
      && Math.abs(px - b.rest.x) < b.rest.w / 2 - SWAP_INSET_PX && Math.abs(py - b.rest.y) < b.rest.h / 2 - SWAP_INSET_PX);
    if (!over) return;
    // Yerine geçtiği kartın üstüne dönmek, ilk düzene dönmektir.
    order = over.id === drag.displaced ? base : swap(base, body.id, over.id);
    drag.displaced = over.id === drag.displaced ? null : over.id;
    relayout();
  }

  function release(cancelled) {
    if (!drag) return;
    clearTimeout(drag.timer);
    const { body, active, base } = drag;
    drag = null;
    touch.toPress = 0;
    touch.toLight = 0;
    body.to.lift = 0;
    document.documentElement.classList.remove('is-dragging');
    if (active) {
      if (cancelled) order = base;
      relayout();
      if (!isReduced()) Object.assign(ripple, { x: body.to.x, y: body.to.y, radius: 0, power: 15 });
      if (!cancelled) onOrder(order);
    }
    wake();
  }

  grid.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-widget]');
    if (e.button !== 0 || drag || !el || e.target.closest(BUSY)) return;
    const body = cards.get(el.dataset.widget);
    drag = { body, pointer: e.pointerId, base: order, displaced: null, active: false,
      sx: e.clientX, sy: e.clientY, px: e.clientX, py: e.clientY, gx: e.clientX - body.x, gy: e.clientY - body.y };
    drag.timer = setTimeout(lift, HOLD_MS);
    body.to.lift = -0.5;
    touch.toPress = 1;
    Object.assign(touch, { x: e.clientX, y: e.clientY, toLight: 1 });
    wake();
  });

  // Yalnız gezinen fare hiçbir şey çizdirmez; kartın kenar ışığını CSS yakar.
  window.addEventListener('pointermove', (e) => {
    const speed = Math.hypot(e.clientX - touch.x, e.clientY - touch.y);
    Object.assign(touch, { x: e.clientX, y: e.clientY });
    const pool = cards.get('clock');
    if (water.level > 0 && Math.abs(e.clientX - pool.x) < pool.w / 2
      && e.clientY < pool.y + pool.h / 2 && e.clientY > pool.y + pool.h * (0.5 - water.level) - 24) {
      water.wave = Math.max(water.wave, Math.min(4.5, water.wave + speed * 0.03));
      wake();
    }
    if (drag && e.pointerId === drag.pointer) {
      drag.px = e.clientX;
      drag.py = e.clientY;
      if (!drag.active && Math.hypot(drag.px - drag.sx, drag.py - drag.sy) > DRAG_START_PX) lift();
      if (drag.active) {
        drag.body.to.x = drag.px - drag.gx;
        drag.body.to.y = drag.py - drag.gy;
        retarget();
      }
      wake();
    }
  });
  window.addEventListener('pointerup', (e) => { if (e.pointerId === drag?.pointer) release(false); });
  window.addEventListener('pointercancel', (e) => { if (e.pointerId === drag?.pointer) release(true); });
  window.addEventListener('blur', () => release(true));

  // Klavye: odaktaki kart Alt + sol/sağ ile taşınır, Esc sürüklemeyi iptal eder.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) {
      release(true);
      return;
    }
    const id = document.activeElement?.dataset?.widget;
    const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!e.altKey || !side || !id || drag) return;
    e.preventDefault();
    const seen = order.filter((x) => cards.get(x).on);
    const other = seen[seen.indexOf(id) + side];
    if (!other) return;
    order = swap(order, id, other);
    relayout();
    onOrder(order);
    wake();
  });

  window.addEventListener('resize', () => {
    release(true);
    glass.resize(getTheme());
    reveal.full = 0;
    clearOldTheme(Infinity);
    relayout();
    all.forEach(snap);
    wake();
  });
  new ResizeObserver(() => {
    relayout();
    wake();
  }).observe(dockbar);
  glass.onRestore(() => {
    glass.setTheme(getTheme(), false);
    wake();
  });
  glass.resize(getTheme());

  return {
    pulse,

    setOrder(next) {
      order = next;
      relayout();
      wake();
    },

    // Oyun sırasında daha az kare çizilir.
    setCalm(on) {
      gap = on ? CALM_GAP : FRAME_GAP;
    },

    // Odak suyu (0-1). Küçük artışlar tek kare, büyük değişim çalkalanarak gelir.
    setWater(level) {
      if (water.to === level) return;
      const big = Math.abs(level - water.to) > 0.02 || (water.to === 0) !== (level === 0);
      water.to = level;
      if (big) {
        water.wave = 9;
        wake();
      } else if (!frame && !timer) {
        water.level = level;
        if (shown) render();
      }
    },

    // Hava camda görünür: [yağmur, buz], 0-1.
    setWet(next) {
      if (`${wetTo}` === `${next}`) return;
      wetTo = next;
      wake();
    },

    setPhoto(bitmap, from) {
      glass.setPhoto(bitmap);
      this.setTheme(getTheme(), from, getTheme().id);
    },

    // Kapanan kart damla gibi küçülür, açılan kart yerinde büyür.
    setVisible(ids) {
      chosen = ids;
      relayout();
      wake();
    },

    setStage(on) {
      release(true);
      stage.on = on;
      relayout();
      wake();
    },

    setTheme(theme, from, oldId) {
      clearOldTheme(Infinity);
      const animate = Boolean(from) && shown && !isReduced();
      glass.setTheme(theme, animate);
      reveal.full = 0;
      if (animate) {
        const b = from.getBoundingClientRect();
        const x = b.left + b.width / 2;
        const y = b.top + b.height / 2;
        const full = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 220;
        Object.assign(reveal, { x, y, radius: 0, full });
        for (const body of all) body.el.dataset.theme = oldId;
      }
      wake();
    },

    setDrawer(open) {
      panel.on = open;
      if (open) drawer.style.visibility = 'visible';
      relayout();
      wake();
    },

    // Pencere göründüğünde kartlar sırayla yükselir.
    show() {
      if (shown) return;
      shown = true;
      relayout();
      all.forEach(snap);
      if (!isReduced()) {
        [bar, ...order.map((id) => cards.get(id)), stage].filter((b) => b.on).forEach((body, i) => {
          body.w *= 0.72;
          body.h *= 0.72;
          body.y += 70;
          body.delay = i * 0.055;
        });
      }
      wake();
    },

    hide() {
      release(true);
      shown = false;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      timer = 0;
      frame = 0;
    },
  };
}
