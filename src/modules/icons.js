// Satır içi SVG ikon ve animasyonlu hava ikonu üreticisi (innerHTML kullanmaz).

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  for (const child of children) {
    el.append(child);
  }
  return el;
}

function strokeSvg(viewBox, children) {
  return svgEl(
    'svg',
    {
      viewBox,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    children,
  );
}

const UI_ICON_BUILDERS = {
  palette: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4.5A4.5 4.5 0 0 0 12 3Z' }),
      svgEl('circle', { cx: '7.5', cy: '10.5', r: '1', fill: 'currentColor', stroke: 'none' }),
      svgEl('circle', { cx: '10.5', cy: '7.5', r: '1', fill: 'currentColor', stroke: 'none' }),
      svgEl('circle', { cx: '14.5', cy: '7.5', r: '1', fill: 'currentColor', stroke: 'none' }),
    ]),
  settings: () =>
    strokeSvg('0 0 24 24', [
      svgEl('circle', { cx: '12', cy: '12', r: '3' }),
      svgEl('path', {
        d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z',
      }),
    ]),
  minimize: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M5 12h14' }),
    ]),
  close: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M18 6 6 18' }),
      svgEl('path', { d: 'm6 6 12 12' }),
    ]),
  pin: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z' }),
      svgEl('circle', { cx: '12', cy: '10', r: '3' }),
    ]),
  back: () => strokeSvg('0 0 24 24', [svgEl('path', { d: 'm15 6-6 6 6 6' })]),
  forward: () => strokeSvg('0 0 24 24', [svgEl('path', { d: 'm9 6 6 6-6 6' })]),
  arrowDown: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M12 5v14' }),
      svgEl('path', { d: 'm18 13-6 6-6-6' }),
    ]),
  arrowUp: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M12 19V5' }),
      svgEl('path', { d: 'm6 11 6-6 6 6' }),
    ]),
  prev: () =>
    strokeSvg('0 0 24 24', [
      svgEl('polygon', { points: '19 20 9 12 19 4 19 20', fill: 'currentColor' }),
      svgEl('line', { x1: '5', y1: '19', x2: '5', y2: '5' }),
    ]),
  next: () =>
    strokeSvg('0 0 24 24', [
      svgEl('polygon', { points: '5 4 15 12 5 20 5 4', fill: 'currentColor' }),
      svgEl('line', { x1: '19', y1: '5', x2: '19', y2: '19' }),
    ]),
  play: () =>
    strokeSvg('0 0 24 24', [
      svgEl('polygon', { points: '7 4 20 12 7 20 7 4', fill: 'currentColor' }),
    ]),
  pause: () =>
    strokeSvg('0 0 24 24', [
      svgEl('rect', { x: '6', y: '4', width: '4', height: '16', rx: '1', fill: 'currentColor' }),
      svgEl('rect', { x: '14', y: '4', width: '4', height: '16', rx: '1', fill: 'currentColor' }),
    ]),
  plus: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M12 5v14' }),
      svgEl('path', { d: 'M5 12h14' }),
    ]),
  trash: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M3 6h18' }),
      svgEl('path', { d: 'M8 6V4h8v2' }),
      svgEl('path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' }),
    ]),
  search: () =>
    strokeSvg('0 0 24 24', [
      svgEl('circle', { cx: '11', cy: '11', r: '7' }),
      svgEl('path', { d: 'm20 20-4-4' }),
    ]),
  equals: () => strokeSvg('0 0 24 24', [svgEl('path', { d: 'M5 9h14M5 15h14' })]),
  window: () =>
    strokeSvg('0 0 24 24', [
      svgEl('rect', { x: '3', y: '5', width: '18', height: '14', rx: '3' }),
      svgEl('path', { d: 'M3 9.5h18' }),
    ]),
  lyrics: () =>
    strokeSvg('0 0 24 24', [
      svgEl('line', { x1: '4', y1: '6', x2: '20', y2: '6' }),
      svgEl('line', { x1: '4', y1: '12', x2: '15', y2: '12' }),
      svgEl('line', { x1: '4', y1: '18', x2: '10', y2: '18' }),
    ]),
  moon: () => strokeSvg('0 0 24 24', [svgEl('path', { d: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z' })]),
  mic: () =>
    strokeSvg('0 0 24 24', [
      svgEl('rect', { x: '9', y: '3', width: '6', height: '11', rx: '3' }),
      svgEl('path', { d: 'M5 11a7 7 0 0 0 14 0M12 18v3' }),
    ]),
  micOff: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M9 9v2a3 3 0 0 0 5 2.2M15 11V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.6 2.8M12 18v3M4 4l16 16' }),
    ]),
  volume: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4Z', fill: 'currentColor' }),
      svgEl('path', { d: 'M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.5a8 8 0 0 1 0 11' }),
    ]),
  mixer: () =>
    strokeSvg('0 0 24 24', [svgEl('path', { d: 'M6 4v7M6 15v5M12 4v2M12 10v10M18 4v10M18 18v2M3.5 13h5M9.5 8h5M15.5 16h5' })]),
  volumeOff: () =>
    strokeSvg('0 0 24 24', [
      svgEl('path', { d: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4Z', fill: 'currentColor' }),
      svgEl('path', { d: 'm16 9.5 5 5M21 9.5l-5 5' }),
    ]),
  discord: () =>
    svgEl(
      'svg',
      { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
      [
        svgEl('path', {
          d: 'M19.54 5.33A16.5 16.5 0 0 0 15.42 4a11.3 11.3 0 0 0-.52 1.07 15.2 15.2 0 0 0-5.8 0A11.3 11.3 0 0 0 8.58 4a16.5 16.5 0 0 0-4.12 1.33C1.85 9.25 1.14 13.08 1.5 16.86a16.7 16.7 0 0 0 5.05 2.57c.41-.56.77-1.15 1.08-1.78-.6-.23-1.17-.5-1.71-.82l.42-.33a11.8 11.8 0 0 0 11.32 0l.42.33c-.54.32-1.11.59-1.71.82.31.63.67 1.22 1.08 1.78a16.7 16.7 0 0 0 5.05-2.57c.42-4.38-.72-8.18-2.96-11.53ZM8.68 14.54c-.98 0-1.79-.91-1.79-2.02s.79-2.02 1.79-2.02 1.81.91 1.79 2.02c0 1.11-.79 2.02-1.79 2.02Zm6.64 0c-.98 0-1.79-.91-1.79-2.02s.79-2.02 1.79-2.02 1.81.91 1.79 2.02c0 1.11-.79 2.02-1.79 2.02Z',
        }),
      ],
    ),
};

export function createIcon(name) {
  const builder = UI_ICON_BUILDERS[name];
  return builder ? builder() : document.createTextNode('');
}

export function hydrateStaticIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    const name = el.dataset.icon;
    el.replaceChildren(createIcon(name));
  }
}

// Dolgulu iki tonlu hava simgeleri; renkler styles.css'teki wx-* sınıflarından gelir.
export function createWeatherIcon(code, isDay = true) {
  const icon = (...children) => svgEl('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true' }, children);
  const sun = (cx, cy, r) => svgEl('circle', { class: 'wx-sun', cx, cy, r });
  const moon = (at) => svgEl('path', { class: 'wx-moon', transform: at, d: 'M32.5 29.8A12 12 0 0 1 18.2 15.5a12 12 0 1 0 14.3 14.3Z' });
  const cloud = (y = 0, dark = false) => svgEl('path', {
    class: dark ? 'wx-cloud wx-dark' : 'wx-cloud',
    transform: `translate(0 ${y})`,
    d: 'M14.5 37h20.2a8.3 8.3 0 0 0 1.5-16.5A12 12 0 0 0 13.3 19 9.1 9.1 0 0 0 14.5 37Z',
  });
  const lines = (name, d) => svgEl('path', { class: name, d });

  if (code === 0) {
    if (!isDay) return icon(moon('translate(-3 -2) scale(1.12)'));
    return icon(
      lines('wx-rays', 'M24 5v4M24 39v4M5 24h4M39 24h4M10.6 10.6l2.8 2.8M34.6 34.6l2.8 2.8M10.6 37.4l2.8-2.8M34.6 13.4l2.8-2.8'),
      sun(24, 24, 10),
    );
  }
  if (code === 1 || code === 2) return icon(isDay ? sun(33, 15, 8.5) : moon('translate(50 -7) scale(-0.8 0.8)'), cloud(2));
  if (code === 3) return icon(svgEl('g', { transform: 'translate(13 -1) scale(0.72)' }, [cloud(0, true)]), cloud(3));
  if (code === 45 || code === 48) return icon(cloud(-6), lines('wx-fog', 'M11 37h26M16 43h18'));
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return icon(cloud(-6), ...[[16, 37], [24, 41], [32, 37]].map(([cx, cy]) => svgEl('circle', { class: 'wx-flake', cx, cy, r: 2.2 })));
  }
  if (code >= 95) return icon(cloud(-6, true), svgEl('path', { class: 'wx-bolt', d: 'M26 27 18 38h6l-2 8 9-12h-6.5l3-7Z' }));
  return icon(cloud(-6), lines('wx-drops', 'M17 35l-2 6M25 35l-2 6M33 35l-2 6'));
}
