// Open-Meteo hava durumu bileşeni (15 dakikada bir yenilenir).
import { createWeatherIcon } from './icons.js';
import { t, percent, LANG, LOCALE } from './i18n.js';
import { loadJson, saveJson } from './state.js';

const SKY_LABELS = {
  0: 'Açık',
  1: 'Az bulutlu',
  2: 'Parçalı bulutlu',
  3: 'Kapalı',
  45: 'Sisli',
  48: 'Kırağı sis',
  51: 'Hafif çisenti',
  53: 'Çisenti',
  55: 'Yoğun çisenti',
  56: 'Dondurucu çisenti',
  57: 'Dondurucu çisenti',
  61: 'Hafif yağmur',
  63: 'Yağmurlu',
  65: 'Kuvvetli yağmur',
  66: 'Dondurucu yağmur',
  67: 'Dondurucu yağmur',
  71: 'Hafif kar',
  73: 'Kar yağışlı',
  75: 'Yoğun kar',
  77: 'Kar taneli',
  80: 'Hafif sağanak',
  81: 'Sağanak',
  82: 'Kuvvetli sağanak',
  85: 'Kar sağanağı',
  86: 'Yoğun kar sağanağı',
  95: 'Gök gürültülü fırtına',
  96: 'Dolu fırtınası',
  99: 'Şiddetli fırtına',
};

const REFRESH_MS = 15 * 60 * 1000;
const RAIN_WORTH_SHOWING = 20; // yüzde

const dayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', timeZone: 'UTC' });

const isSnow = (code) => (code >= 71 && code <= 77) || code === 85 || code === 86;

// Şu an kuruysa önümüzdeki saatlerde ilk yağış; yoksa null.
export function nextRain(hourly) {
  const codes = (hourly?.weather_code || []).map(Number);
  if (!codes.length || codes[0] >= 51) return null;
  const at = codes.findIndex((code) => code >= 51);
  return at < 0 ? null : { time: String(hourly.time[at]).slice(11, 16), snow: isSnow(codes[at]) };
}

// Havanın camdaki izi: [yağmur, buz], 0-1.
export function glassWeather(code, temp) {
  const amount = [65, 67, 75, 82, 86, 95, 96, 99].includes(code) ? 1 : [51, 53, 56, 61, 66, 71, 80].includes(code) ? 0.55 : 0.8;
  if (isSnow(code)) return [0, amount];
  return [code >= 51 ? amount : 0, temp <= 0 ? 0.55 : 0];
}

// "2026-12-27T08:24" -> 8.4
const hourOf = (iso) => Number(String(iso).slice(11, 13)) + Number(String(iso).slice(14, 16)) / 60;

export function createWeatherWidget({ getCity, getUnits, onOpenCitySettings, onSky, onSun }) {
  const iconEl = document.getElementById('weatherIcon');
  const tempEl = document.getElementById('weatherTemp');
  const skyEl = document.getElementById('weatherSky');
  const detailsEl = document.getElementById('weatherDetails');
  const cityNameEl = document.getElementById('cityName');
  const hoursEl = document.getElementById('weatherHours');
  const cityBtn = document.getElementById('cityQuickBtn');

  const weatherBtn = document.getElementById('weatherBtn');
  const dateBtn = document.getElementById('dateBtn');

  cityBtn.addEventListener('click', onOpenCitySettings);

  // Tahmin ve şehir yalnız istenince görünür.
  function setOpen(on) {
    weatherBtn.setAttribute('aria-expanded', String(on));
    weatherBtn.title = t(on ? 'Tahmini gizle' : 'Tahmini göster');
    hoursEl.hidden = !on;
    cityBtn.hidden = !on;
    saveJson('weatherOpen', on);
  }
  setOpen(loadJson('weatherOpen', false) === true);
  weatherBtn.addEventListener('click', () => {
    const calendarOpen = dateBtn.getAttribute('aria-expanded') === 'true';
    if (calendarOpen) dateBtn.click();
    setOpen(calendarOpen || hoursEl.hidden);
  });

  let cachedGeo = null;
  let lastIconKey = '';
  let lastFetchedAt = 0;
  let timerId = null;
  let active = false;
  let inFlight = false;
  let again = false; // İstek sürerken şehir ya da birim değişti.

  function setText(el, val) {
    if (el.textContent !== val) el.textContent = val;
  }

  function renderIcon(code, isDay) {
    const key = `${code}:${isDay ? 1 : 0}`;
    if (lastIconKey === key) return;
    lastIconKey = key;
    iconEl.replaceChildren(createWeatherIcon(code, isDay));
  }

  let forecast = null;
  let showDays = loadJson('weatherDays', false) === true;

  function node(tag, text, className = '') {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
  }

  function column(label, code, isDay, temp, low, rain) {
    const el = node('span', '', 'weather-col');
    const temps = node('strong', `${Math.round(temp)}°`);
    if (low != null) temps.append(node('small', ` ${Math.round(low)}°`));
    el.append(node('span', label), createWeatherIcon(Number(code), isDay), temps);
    if (rain >= RAIN_WORTH_SHOWING) el.append(node('span', percent(Math.round(rain)), 'weather-rain'));
    return el;
  }

  function renderForecast() {
    hoursEl.title = t(showDays ? 'Saatlik tahmin' : 'Günlük tahmin');
    if (!forecast) return;
    const { hourly: h, daily: d } = forecast;
    const items = showDays
      ? (d?.time || []).map((day, i) => column(i ? dayFmt.format(new Date(`${day}T00:00Z`)) : t('Bugün'), d.weather_code[i], true,
        d.temperature_2m_max[i], d.temperature_2m_min[i], d.precipitation_probability_max[i]))
      : (h?.time || []).slice(1).map((time, i) => column(String(time).slice(11, 13), h.weather_code[i + 1], h.is_day[i + 1] === 1,
        h.temperature_2m[i + 1], null, h.precipitation_probability[i + 1]));
    hoursEl.replaceChildren(...items);
  }

  hoursEl.addEventListener('click', () => {
    showDays = !showDays;
    saveJson('weatherDays', showDays);
    renderForecast();
  });

  async function fetchWeather(force = false) {
    if (inFlight) return;
    const city = getCity();
    const imperial = getUnits() === 'imperial';
    setText(cityNameEl, city);

    if (!force && lastFetchedAt && Date.now() - lastFetchedAt < REFRESH_MS - 10_000 && cachedGeo?.query === city) {
      return;
    }

    inFlight = true;
    try {
      let geo = cachedGeo?.query === city ? cachedGeo : null;
      if (!geo) {
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?count=1&language=${LANG}&name=${encodeURIComponent(city)}`,
        );
        if (!geoRes.ok) throw new Error('Geocoding hatası');
        const geoData = await geoRes.json();
        const first = geoData?.results?.[0];
        if (!first) {
          setText(tempEl, '--°');
          setText(skyEl, t('Şehir bulunamadı'));
          setText(detailsEl, t('Ayarlardan şehir adını kontrol et'));
          renderIcon(3, true);
          return;
        }
        geo = {
          query: city,
          name: first.name || city,
          lat: first.latitude,
          lon: first.longitude,
        };
        cachedGeo = geo;
      }

      setText(cityNameEl, geo.name);

      const wxRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day&hourly=temperature_2m,weather_code,is_day,precipitation_probability&forecast_hours=7&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&forecast_days=6&timezone=auto${imperial ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : ''}`,
      );
      if (!wxRes.ok) throw new Error('Hava verisi hatası');
      const wxData = await wxRes.json();
      const cur = wxData?.current;
      if (!cur) throw new Error('Eksik hava verisi');

      const temp = Math.round(cur.temperature_2m);
      const feels = Math.round(cur.apparent_temperature);
      const wind = Math.round(cur.wind_speed_10m);
      const code = Number(cur.weather_code ?? 0);
      const isDay = Number(cur.is_day ?? 1) === 1;

      setText(tempEl, `${temp}°`);
      setText(skyEl, t(SKY_LABELS[code] || 'Değişken'));
      const rain = nextRain(wxData.hourly);
      const usual = t(imperial ? 'Hissedilen {feels}° · Rüzgar {wind} mil/sa' : 'Hissedilen {feels}° · Rüzgar {wind} km/s', { feels, wind });
      setText(detailsEl, rain ? t(rain.snow ? '{time} gibi kar' : '{time} gibi yağmur', rain) : usual);
      detailsEl.title = usual;
      renderIcon(code, isDay);
      onSky(glassWeather(code, imperial ? (temp - 32) / 1.8 : temp));
      onSun([hourOf(wxData.daily?.sunrise?.[0]), hourOf(wxData.daily?.sunset?.[0])]);
      forecast = wxData;
      renderForecast();
      lastFetchedAt = Date.now();
    } catch {
      if (!lastFetchedAt) {
        setText(skyEl, t('Hava alınamadı'));
        setText(detailsEl, t('İnternet bağlantısı bekleniyor'));
        renderIcon(3, true);
      }
    } finally {
      inFlight = false;
      if (again) {
        again = false;
        if (active) fetchWeather(true);
      }
    }
  }

  return {
    start() {
      if (active) return;
      active = true;
      fetchWeather(false);
      timerId = setInterval(() => fetchWeather(true), REFRESH_MS);
    },
    stop() {
      active = false;
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
    },
    refreshNow() {
      cachedGeo = null;
      lastFetchedAt = 0;
      again = inFlight;
      if (active) fetchWeather(true);
    },
  };
}
