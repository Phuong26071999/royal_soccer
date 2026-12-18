'use strict';

/**
 * Weather and air quality from Open-Meteo (free, no key; https://open-meteo.com — free for non-commercial use,
 * data CC BY 4.0). Places are found with the Open-Meteo Geocoding API; the default place is Ho Chi Minh City.
 * Every number is validated before it is shown; when the provider is down the answer says so, nothing is guessed.
 */

const { fetchData, cached, vnNow, isNum, cleanText, ProviderError } = require('./infoCore');
const { askGemini, WEATHER_PROMPT } = require('./zaloAi');

const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const AIR = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const TZ = 'Asia/Ho_Chi_Minh';

const HCM = { name: 'TP. Hồ Chí Minh', latitude: 10.8231, longitude: 106.6297, timezone: TZ };
// big cities and short names people type; anything else goes to the geocoder
const KNOWN = {
  'sai gon': HCM, sg: HCM, hcm: HCM, tphcm: HCM, 'tp hcm': HCM, 'ho chi minh': HCM, 'tp ho chi minh': HCM, 'thanh pho ho chi minh': HCM,
  'ha noi': { name: 'Hà Nội', latitude: 21.0285, longitude: 105.8542, timezone: TZ }, hn: { name: 'Hà Nội', latitude: 21.0285, longitude: 105.8542, timezone: TZ },
  'da nang': { name: 'Đà Nẵng', latitude: 16.0544, longitude: 108.2022, timezone: TZ }, dn: { name: 'Đà Nẵng', latitude: 16.0544, longitude: 108.2022, timezone: TZ },
};

const CODES = {
  0: ['Trời quang', '☀️'], 1: ['Ít mây', '🌤️'], 2: ['Mây rải rác', '⛅'], 3: ['Nhiều mây', '☁️'],
  45: ['Sương mù', '🌫️'], 48: ['Sương mù đóng băng', '🌫️'],
  51: ['Mưa phùn nhẹ', '🌦️'], 53: ['Mưa phùn', '🌦️'], 55: ['Mưa phùn dày', '🌦️'], 56: ['Mưa phùn lạnh', '🌦️'], 57: ['Mưa phùn lạnh dày', '🌦️'],
  61: ['Mưa nhỏ', '🌧️'], 63: ['Mưa vừa', '🌧️'], 65: ['Mưa to', '🌧️'], 66: ['Mưa lạnh', '🌧️'], 67: ['Mưa lạnh to', '🌧️'],
  71: ['Tuyết nhẹ', '❄️'], 73: ['Tuyết', '❄️'], 75: ['Tuyết dày', '❄️'], 77: ['Hạt tuyết', '❄️'],
  80: ['Mưa rào nhẹ', '🌦️'], 81: ['Mưa rào', '🌧️'], 82: ['Mưa rào rất to', '⛈️'], 85: ['Mưa tuyết nhẹ', '🌨️'], 86: ['Mưa tuyết to', '🌨️'],
  95: ['Dông', '⛈️'], 96: ['Dông kèm mưa đá nhẹ', '⛈️'], 99: ['Dông kèm mưa đá', '⛈️'],
};
const describe = (code) => CODES[code] || ['Không rõ', '🌡️'];

const plainOf = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** { name, latitude, longitude, timezone } for the place typed, '' = the default city, or null when not found. */
async function findPlace(query, deps = {}) {
  const key = plainOf(query);
  if (!key) return HCM;
  if (KNOWN[key]) return KNOWN[key];
  return cached(`geo:${key}`, 30 * 24 * 3600, async () => {
    const data = await fetchData('geocoding', `${GEO}?name=${encodeURIComponent(key)}&count=5&language=vi&format=json`, deps);
    const list = (data && Array.isArray(data.results) ? data.results : []).filter((r) => r && isNum(r.latitude) && isNum(r.longitude) && typeof r.name === 'string');
    if (!list.length) return null;
    const pick = list.find((r) => r.country_code === 'VN') || list[0];
    const area = [pick.admin1, pick.country].filter(Boolean).join(', ');
    return { name: cleanText(pick.name, 60), area: cleanText(area, 80), latitude: pick.latitude, longitude: pick.longitude, timezone: typeof pick.timezone === 'string' ? pick.timezone : TZ };
  }, deps);
}

async function loadForecast(place, deps) {
  const lat = place.latitude.toFixed(2); const lon = place.longitude.toFixed(2);
  const tz = encodeURIComponent(place.timezone || TZ);
  return cached(`wx:${lat},${lon}`, 10 * 60, async () => {
    const url = `${FORECAST}?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m`
      + '&hourly=precipitation_probability,temperature_2m'
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,sunrise,sunset'
      + `&timezone=${tz}&forecast_days=7`;
    const d = await fetchData('open-meteo', url, deps);
    const c = d && d.current; const day = d && d.daily; const hr = d && d.hourly;
    const okArr = (a, n) => Array.isArray(a) && a.length >= n;
    if (!c || !isNum(c.temperature_2m) || !day || !okArr(day.time, 3) || !okArr(day.temperature_2m_max, 3) || !okArr(day.temperature_2m_min, 3) || !hr || !okArr(hr.time, 24)) {
      throw new ProviderError('open-meteo', 'unexpected payload');
    }
    return { current: c, daily: day, hourly: hr, fetchedAt: Date.now() };
  }, deps);
}

const num = (v, digits = 0) => (isNum(v) ? Number(v).toFixed(digits).replace(/\.0+$/, '') : '–');
const hhmm = (iso) => (typeof iso === 'string' && /T(\d\d:\d\d)/.test(iso) ? /T(\d\d:\d\d)/.exec(iso)[1] : '–');
const dm = (iso) => { const m = /^\d{4}-(\d\d)-(\d\d)/.exec(String(iso)); return m ? `${m[2]}/${m[1]}` : ''; };
const weekdayShort = (iso) => ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(`${String(iso).slice(0, 10)}T12:00:00Z`).getUTCDay()];

function rainVerdict(pct) {
  if (!isNum(pct)) return 'Chưa rõ khả năng mưa';
  if (pct >= 70) return 'Khả năng mưa cao, nên mang ô/áo mưa ☔';
  if (pct >= 40) return 'Có thể có mưa, nên mang theo ô ☂️';
  if (pct >= 15) return 'Ít khả năng mưa 🌤️';
  return 'Gần như không mưa 😎';
}

/** Peak rain-chance hours of a day: "chiều 15-17h ~70%" style short note. */
function rainHours(hourly, dateIso, fromHour = 0) {
  const rows = [];
  hourly.time.forEach((t, i) => {
    if (String(t).startsWith(dateIso)) {
      const h = Number(String(t).slice(11, 13));
      const p = hourly.precipitation_probability && hourly.precipitation_probability[i];
      if (h >= fromHour && isNum(p)) rows.push({ h, p });
    }
  });
  const high = rows.filter((r) => r.p >= 50);
  if (!high.length) return '';
  return `Giờ dễ mưa: ${high.slice(0, 6).map((r) => `${r.h}h (${r.p}%)`).join(', ')}`;
}

/**
 * Weather answer. `when`: 'now' (today) | 'tomorrow' | 'dayafter' | 'week' | N (days ahead 0-6).
 * `rainQuestion` makes the first line a plain yes/no style verdict.
 */
async function weatherAnswer({ place = '', when = 0, rainQuestion = false } = {}, deps = {}) {
  const now = deps.now || Date.now();
  let where;
  try { where = await findPlace(place, deps); } catch (err) { return `Mình chưa tra được địa điểm lúc này (dịch vụ bản đồ phản hồi chậm), bạn thử lại sau nha 🙏`; }
  if (!where) return `Mình không tìm thấy địa điểm “${cleanText(place, 40)}”. Bạn thử ghi rõ tên thành phố/tỉnh giúp mình nha.`;

  let f;
  try { f = await loadForecast(where, deps); } catch (err) {
    return 'Mình chưa lấy được dữ liệu thời tiết lúc này (dịch vụ Open-Meteo đang bận), bạn thử lại sau ít phút nha 🙏';
  }
  const { current: c, daily: d, hourly: h } = f;
  const title = where.area ? `${where.name} (${where.area})` : where.name;
  const stamp = `🕒 Cập nhật ${vnNow(f.fetchedAt).label} (giờ VN) · Nguồn: Open-Meteo`;

  if (when === 'week') {
    const lines = d.time.slice(0, 5).map((t, i) => {
      const [text, icon] = describe(d.weather_code && d.weather_code[i]);
      const p = d.precipitation_probability_max && d.precipitation_probability_max[i];
      return `• ${weekdayShort(t)} ${dm(t)}: ${icon} ${text}, ${num(d.temperature_2m_min[i])}–${num(d.temperature_2m_max[i])}°C, mưa ${isNum(p) ? `${p}%` : '–'}`;
    });
    return [`📅 Thời tiết 5 ngày tới · ${title}`, ...lines, stamp].join('\n');
  }

  const offset = when === 'tomorrow' ? 1 : when === 'dayafter' ? 2 : Number.isInteger(when) ? when : 0;
  if (offset < 0 || offset > 6) return 'Mình chỉ xem được dự báo trong 7 ngày tới thôi nha.';
  const i = offset;
  const [text, icon] = describe(d.weather_code && d.weather_code[i]);
  const pMax = d.precipitation_probability_max && d.precipitation_probability_max[i];
  const dayLabel = offset === 0 ? 'Hôm nay' : offset === 1 ? 'Ngày mai' : offset === 2 ? 'Ngày kia' : `${weekdayShort(d.time[i])} ${dm(d.time[i])}`;
  const lines = [];

  if (offset === 0) {
    const [cText, cIcon] = describe(c.weather_code);
    // rain left today: the chance over the hours still to come
    const nowHour = Number(String(c.time || '').slice(11, 13)) || vnNow(now).hour;
    const rest = h.time.map((t, k) => ({ t, p: h.precipitation_probability && h.precipitation_probability[k] }))
      .filter((r) => String(r.t).startsWith(d.time[0]) && Number(String(r.t).slice(11, 13)) >= nowHour && isNum(r.p));
    const restMax = rest.length ? Math.max(...rest.map((r) => r.p)) : pMax;
    if (rainQuestion) lines.push(`${rainVerdict(restMax)} (cao nhất ${isNum(restMax) ? restMax : '–'}% trong phần còn lại của ngày)`);
    lines.push(`${cIcon} Bây giờ: ${cText}, ${num(c.temperature_2m, 1)}°C (cảm giác ${num(c.apparent_temperature, 1)}°C)`);
    lines.push(`💧 Độ ẩm ${num(c.relative_humidity_2m)}% · 💨 Gió ${num(c.wind_speed_10m, 1)} km/h${isNum(c.precipitation) && c.precipitation > 0 ? ` · 🌧️ Đang mưa ${num(c.precipitation, 1)} mm` : ''}`);
    lines.push(`🌡️ Cả ngày: ${num(d.temperature_2m_min[0])}–${num(d.temperature_2m_max[0])}°C · ☔ Khả năng mưa tối đa ${isNum(pMax) ? `${pMax}%` : '–'}`);
    const peaks = rainHours(h, d.time[0], nowHour);
    if (peaks) lines.push(`⏰ ${peaks}`);
  } else {
    if (rainQuestion) lines.push(rainVerdict(pMax));
    lines.push(`${icon} ${text}, ${num(d.temperature_2m_min[i])}–${num(d.temperature_2m_max[i])}°C`);
    lines.push(`☔ Khả năng mưa tối đa ${isNum(pMax) ? `${pMax}%` : '–'}${isNum(d.precipitation_sum && d.precipitation_sum[i]) ? ` · lượng mưa ~${num(d.precipitation_sum[i], 1)} mm` : ''}`);
    const peaks = rainHours(h, d.time[i]);
    if (peaks) lines.push(`⏰ ${peaks}`);
  }
  lines.push(`🌅 Mặt trời mọc ${hhmm(d.sunrise && d.sunrise[i])} · 🌇 lặn ${hhmm(d.sunset && d.sunset[i])}`);
  return humanizeWeather([`${icon} ${dayLabel} · ${title}`, ...lines, stamp].join('\n'), deps);
}

/** Extract { latitude, longitude } from a Google Maps URL (@lat,lon or !3dlat!4dlon). */
function coordsFromUrl(mapUrl) {
  const s = String(mapUrl || '');
  const m = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(s) || /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(s);
  if (!m) return null;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

/** Resolve { name, latitude, longitude, timezone } for a match venue. */
async function placeForMatch(match, deps = {}) {
  const label = cleanText(match.location || match.address || '', 80) || HCM.name;
  const coords = coordsFromUrl(match.mapUrl);
  if (coords) return { name: label, ...coords, timezone: TZ };

  // Try address segments from broadest (city/province) to narrower, skipping street numbers
  const parts = String(match.address || '').split(',').map((p) => p.trim()).filter(Boolean);
  for (let idx = parts.length - 1; idx >= 0; idx -= 1) {
    if (/^\d/.test(parts[idx])) continue;
    try {
      const found = await findPlace(parts[idx], deps);
      if (found) return { ...found, name: label };
    } catch (err) { /* try next part or default */ }
  }
  return { ...HCM, name: label };
}

/** Weather forecast at the upcoming match's venue and kick-off time. */
async function matchWeatherAnswer(match, { rainQuestion = false } = {}, deps = {}) {
  if (!match || !match.date) {
    return 'Hiện chưa có lịch trận sắp tới nào trên web để xem thời tiết nha.';
  }
  const now = deps.now || Date.now();
  const todayIso = vnNow(now).iso;
  const dateStr = String(match.date);
  const matchDate = dateStr.slice(0, 10);
  const dmMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(matchDate);
  if (!dmMatch) return 'Lịch trận sắp tới chưa có ngày hợp lệ để xem thời tiết nha.';

  const offset = Math.round((Date.parse(`${matchDate}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86400000);
  const venueLabel = cleanText(match.location || '', 60);
  if (offset > 6) {
    return `📅 Trận tới (${dmMatch[3]}/${dmMatch[2]}/${dmMatch[1]}${venueLabel ? ` · ${venueLabel}` : ''}) còn ${offset} ngày nữa, Open-Meteo chỉ dự báo tối đa 7 ngày tới nên chưa có dữ liệu nha.`;
  }

  const where = await placeForMatch(match, deps);
  let f;
  try {
    f = await loadForecast(where, deps);
  } catch (err) {
    return 'Mình chưa lấy được dữ liệu thời tiết lúc này (dịch vụ Open-Meteo đang bận), bạn thử lại sau ít phút nha 🙏';
  }

  const { daily: d, hourly: h } = f;
  const i = Math.max(0, Math.min(d.time.length - 1, d.time.indexOf(matchDate) !== -1 ? d.time.indexOf(matchDate) : offset));
  const [text, icon] = describe(d.weather_code && d.weather_code[i]);
  const pMax = d.precipitation_probability_max && d.precipitation_probability_max[i];

  const timeMatch = /T(\d{2}):(\d{2})/.exec(dateStr);
  const matchHour = timeMatch ? Number(timeMatch[1]) : null;
  const kickTime = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : '';

  let kickProb = null;
  let kickTemp = null;
  if (matchHour !== null && h && Array.isArray(h.time)) {
    const slot = `${matchDate}T${String(matchHour).padStart(2, '0')}:00`;
    const hi = h.time.indexOf(slot);
    if (hi !== -1) {
      if (h.precipitation_probability && isNum(h.precipitation_probability[hi])) kickProb = h.precipitation_probability[hi];
      if (h.temperature_2m && isNum(h.temperature_2m[hi])) kickTemp = h.temperature_2m[hi];
    }
  }

  const lines = [];
  if (rainQuestion) {
    lines.push(rainVerdict(kickProb !== null ? kickProb : pMax));
  }
  lines.push(`📅 ${weekdayShort(matchDate)} ${dmMatch[3]}/${dmMatch[2]}/${dmMatch[1]}${kickTime ? ` lúc ${kickTime}` : ''}${match.address ? ` · 📍 ${cleanText(match.address, 80)}` : ''}`);
  if (matchHour !== null && (kickTemp !== null || kickProb !== null)) {
    const parts = [];
    if (kickTemp !== null) parts.push(`${num(kickTemp, 1)}°C`);
    if (kickProb !== null) parts.push(`☔ khả năng mưa ${kickProb}%`);
    lines.push(`🕘 Lúc đá (${kickTime}): ${parts.join(' · ')}`);
  }
  lines.push(`${icon} Cả ngày: ${text}, ${num(d.temperature_2m_min[i])}–${num(d.temperature_2m_max[i])}°C · ☔ Mưa tối đa ${isNum(pMax) ? `${pMax}%` : '–'}${isNum(d.precipitation_sum && d.precipitation_sum[i]) ? ` (~${num(d.precipitation_sum[i], 1)} mm)` : ''}`);
  const peaks = rainHours(h, d.time[i]);
  if (peaks) lines.push(`⏰ ${peaks}`);
  lines.push(`🌅 Mặt trời mọc ${hhmm(d.sunrise && d.sunrise[i])} · 🌇 lặn ${hhmm(d.sunset && d.sunset[i])}`);

  const stamp = `🕒 Cập nhật ${vnNow(f.fetchedAt).label} (giờ VN) · Nguồn: Open-Meteo`;
  return humanizeWeather([`${icon} Thời tiết trận tới · ${where.name}`, ...lines, stamp].join('\n'), deps);
}

/** Rewrite verified Open-Meteo facts naturally with Gemini when configured; falls back to `factText`. */
async function humanizeWeather(factText, deps = {}) {
  const question = cleanText(deps.question || '', 300);
  const env = deps.env || process.env;
  if (!question || !String(env.GEMINI_API_KEY || '').trim() || !factText.includes('Nguồn: Open-Meteo')) {
    return factText;
  }
  const prompt = `Câu hỏi của người dùng: ${question}\n\nDữ liệu thời tiết thật:\n${factText}`;
  const res = await askGemini({ text: prompt, history: [], grounded: false, system: WEATHER_PROMPT, fetchImpl: deps.fetchImpl, env, now: deps.now });
  return res.ok && res.text ? res.text : factText;
}

const AQI_LEVELS = [
  [50, '🟢 Tốt', 'Không khí trong lành, thoải mái hoạt động ngoài trời.'],
  [100, '🟡 Trung bình', 'Chấp nhận được; người rất nhạy cảm nên hạn chế ở ngoài quá lâu.'],
  [150, '🟠 Kém (nhóm nhạy cảm)', 'Trẻ em, người già, người có bệnh hô hấp nên giảm hoạt động ngoài trời, nên đeo khẩu trang.'],
  [200, '🔴 Xấu', 'Mọi người nên hạn chế ở ngoài trời, đeo khẩu trang lọc bụi mịn.'],
  [300, '🟣 Rất xấu', 'Nên ở trong nhà, tránh tập thể dục ngoài trời.'],
  [Infinity, '🟤 Nguy hại', 'Hạn chế tối đa ra ngoài, đóng cửa sổ.'],
];

async function airAnswer({ place = '' } = {}, deps = {}) {
  let where;
  try { where = await findPlace(place, deps); } catch (err) { return 'Mình chưa tra được địa điểm lúc này, bạn thử lại sau nha 🙏'; }
  if (!where) return `Mình không tìm thấy địa điểm “${cleanText(place, 40)}”. Bạn thử ghi rõ tên thành phố/tỉnh giúp mình nha.`;
  let a;
  try {
    const lat = where.latitude.toFixed(2); const lon = where.longitude.toFixed(2);
    a = await cached(`air:${lat},${lon}`, 30 * 60, async () => {
      const d = await fetchData('open-meteo-air', `${AIR}?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5,pm10&timezone=${encodeURIComponent(where.timezone || TZ)}`, deps);
      const c = d && d.current;
      if (!c || !isNum(c.us_aqi)) throw new ProviderError('open-meteo-air', 'unexpected payload');
      return { aqi: c.us_aqi, pm25: c.pm2_5, pm10: c.pm10, time: String(c.time || ''), fetchedAt: Date.now() };
    }, deps);
  } catch (err) {
    return 'Mình chưa lấy được dữ liệu chất lượng không khí lúc này, bạn thử lại sau ít phút nha 🙏';
  }
  const [, label, advice] = AQI_LEVELS.find(([max]) => a.aqi <= max);
  const title = where.area ? `${where.name} (${where.area})` : where.name;
  return [
    `😷 Chất lượng không khí · ${title}`,
    `${label} · US AQI ${Math.round(a.aqi)}`,
    `🌫️ Bụi mịn PM2.5: ${num(a.pm25, 1)} µg/m³ · PM10: ${num(a.pm10, 1)} µg/m³`,
    `💡 ${advice}`,
    `🕒 Cập nhật ${vnNow(a.fetchedAt).label} (giờ VN, dữ liệu giờ ${hhmm(a.time)}) · Nguồn: Open-Meteo (mô hình CAMS, không phải trạm đo tại chỗ)`,
  ].join('\n');
}

module.exports = { weatherAnswer, matchWeatherAnswer, airAnswer, findPlace, placeForMatch, coordsFromUrl, describe, rainVerdict, plainOf };
