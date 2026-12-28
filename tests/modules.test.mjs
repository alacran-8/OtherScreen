// Çalıştırma: node --test tests/*.test.mjs  (Node 22+, bağımlılık yok)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'tr-TR' }, configurable: true });
globalThis.localStorage = { getItem: () => null, setItem() {} };

const src = new URL('../src/', import.meta.url);
const load = (name) => import(new URL(`modules/${name}.js`, src));
const { daylight, setSun } = await load('wallpaper');
const { nextRain, glassWeather } = await load('weather');
const { runsOutAt } = await load('claude');
const { calculate } = await load('calc');

const at = (h, m = 0) => new Date(2026, 11, 27, h, m);

test('gün ışığı şehrin doğuş ve batışını izler', () => {
  const winter = [8.4, 17.7];
  assert.ok(daylight(at(8, 24), winter).x < 0.09);
  assert.ok(Math.abs(daylight(at(13, 3), winter).x - 0.5) < 0.01);
  assert.ok(daylight(at(17, 42), winter).x > 0.91);
  assert.ok(daylight(at(1), winter).sky < 0.7, 'gece kısılır');
  assert.equal(daylight(at(12), [7, 19]).sky, 1);
});

test('geçersiz doğuş ve batış saati eskisini bozmaz', () => {
  for (const bad of [null, [NaN, NaN], [0, 0], [10, 2]]) assert.equal(setSun(bad), false);
  assert.equal(setSun([7, 19]), false, 'değişmedi');
  assert.equal(setSun([8, 18]), true);
  assert.equal(daylight(at(8)).x, daylight(at(8), [8, 18]).x);
});

test('yağış ve buz doğru okunur', () => {
  const time = ['2026-12-27T10:00', '2026-12-27T11:00'];
  assert.deepEqual(nextRain({ time, weather_code: [3, 61] }), { time: '11:00', snow: false });
  assert.equal(nextRain({ time, weather_code: [61, 61] }), null);
  assert.deepEqual(glassWeather(0, -1), [0, 0.55]);
  assert.deepEqual(glassWeather(0, 5), [0, 0]);
});

test('hak bu hızla biterse bitiş anı bulunur', () => {
  const hour = 3_600_000;
  assert.equal(runsOutAt({ used: 50, resetsAt: 4 * hour }, 5 * hour, 0), hour);
  assert.equal(runsOutAt({ used: 10, resetsAt: hour }, 5 * hour, 0), null);
});

test('calculator respects precedence and parentheses', () => {
  for (const [expression, expected] of [
    ['2+3*4', 14], ['(2+3)*4', 20], ['12/(2*(1+2))', 2],
    ['8/4/2', 1], ['10-3-2', 5], ['2 * -3', -6],
  ]) assert.equal(calculate(expression), expected, expression);
});

test('calculator accepts decimal separators and arithmetic symbols', () => {
  for (const [expression, expected] of [
    ['1.5+2.25', 3.75], ['1,5+2,25', 3.75], ['0,1+0.2', 0.3],
    ['.5*2', 1], ['5 × 3', 15], ['12 ÷ 4', 3],
  ]) assert.equal(calculate(expression), expected, expression);
});

test('calculator handles postfix percentages', () => {
  for (const [expression, expected] of [
    ['200*15%', 30], ['(25+25)%', 0.5], ['10+20%', 10.2], ['0%', 0],
  ]) assert.equal(calculate(expression), expected, expression);
});

test('calculator rejects invalid or non-finite expressions', () => {
  for (const expression of [
    'plain text', '', '42', '5/0', '0/0', '(2+3', '2+3)', '2+', '2**3',
  ]) assert.equal(calculate(expression), null, expression);
});

test('ekrandaki her Türkçe metnin İngilizcesi var', () => {
  const read = (name) => fs.readFileSync(new URL(name, src), 'utf8');
  const EN = new Function(`return ${read('modules/i18n.js').match(/const EN = (\{[\s\S]*?\r?\n\});/)[1]}`)();
  const same = new Set(['OtherScreen', 'İstanbul', 'Disk', 'Discord', 'Türkçe', 'English', '0 KB/s', '-- / -- GB']);
  const missing = new Set();
  const check = (text) => { if (!Object.hasOwn(EN, text) && !same.has(text)) missing.add(text); };
  for (const file of ['app.js', ...fs.readdirSync(new URL('modules/', src)).map((f) => `modules/${f}`)]) {
    for (const m of read(file).matchAll(/\bt\('((?:\\.|[^'\\])*)'/g)) check(m[1].replace(/\\'/g, "'"));
  }
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  for (const m of html.matchAll(/>([^<>]+)</g)) if (/\p{L}{2}/u.test(m[1])) check(m[1].trim());
  for (const m of html.matchAll(/(?:title|aria-label|placeholder)="([^"]+)"/g)) check(m[1]);
  assert.deepEqual([...missing], []);
});
