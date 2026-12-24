// ============================================================
// 오늘의 날씨 — OpenWeatherMap 날씨 서버
// 브라우저 대신 이 서버가 OpenWeatherMap을 호출한다.
// (API 키를 브라우저에 노출하지 않기 위해서)
// ============================================================

// ── Module imports ───────────────────────────────────────────
const express = require('express');
const path = require('path');
const fs = require('fs/promises');

// ── App init & config ────────────────────────────────────────
// 로컬: 같은 폴더의 .env에서 API 키를 읽는다 (Node 20.12+ 내장 기능)
// Vercel: .env가 없으므로 건너뛰고, 대시보드에 설정한 환경변수를 쓴다
try {
  process.loadEnvFile(path.join(__dirname, '.env'));
} catch {
  /* .env 파일 없음 */
}

const app = express();
const PORT = process.env.PORT || 3000;
const OWM_BASE = 'https://api.openweathermap.org/data/2.5';
const CACHE_TTL_MS = 10 * 60 * 1000; // 같은 도시는 10분 동안 다시 묻지 않는다 (무료 호출 한도 절약)
const getApiKey = () => (process.env.OPENWEATHER_API_KEY || '').trim();

// ── In-memory data stores ────────────────────────────────────
// 경기도 남부 21개 시·군 (index.html의 도시 id와 같아야 한다)
const CITIES = {
  gwacheon: { id: 'gwacheon', name: '과천시', region: '경기도', lat: 37.4292, lon: 126.9877 },
  gwangmyeong: { id: 'gwangmyeong', name: '광명시', region: '경기도', lat: 37.4786, lon: 126.8646 },
  gwangju: { id: 'gwangju', name: '광주시', region: '경기도', lat: 37.4294, lon: 127.2550 },
  gunpo: { id: 'gunpo', name: '군포시', region: '경기도', lat: 37.3617, lon: 126.9352 },
  gimpo: { id: 'gimpo', name: '김포시', region: '경기도', lat: 37.6153, lon: 126.7156 },
  bucheon: { id: 'bucheon', name: '부천시', region: '경기도', lat: 37.5034, lon: 126.7660 },
  seongnam: { id: 'seongnam', name: '성남시', region: '경기도', lat: 37.4200, lon: 127.1267 },
  suwon: { id: 'suwon', name: '수원시', region: '경기도', lat: 37.2636, lon: 127.0286 },
  siheung: { id: 'siheung', name: '시흥시', region: '경기도', lat: 37.3800, lon: 126.8029 },
  ansan: { id: 'ansan', name: '안산시', region: '경기도', lat: 37.3219, lon: 126.8309 },
  anseong: { id: 'anseong', name: '안성시', region: '경기도', lat: 37.0080, lon: 127.2797 },
  anyang: { id: 'anyang', name: '안양시', region: '경기도', lat: 37.3943, lon: 126.9568 },
  yangpyeong: { id: 'yangpyeong', name: '양평군', region: '경기도', lat: 37.4917, lon: 127.4876 },
  yeoju: { id: 'yeoju', name: '여주시', region: '경기도', lat: 37.2983, lon: 127.6370 },
  osan: { id: 'osan', name: '오산시', region: '경기도', lat: 37.1499, lon: 127.0772 },
  yongin: { id: 'yongin', name: '용인시', region: '경기도', lat: 37.2411, lon: 127.1776 },
  uiwang: { id: 'uiwang', name: '의왕시', region: '경기도', lat: 37.3449, lon: 126.9683 },
  icheon: { id: 'icheon', name: '이천시', region: '경기도', lat: 37.2720, lon: 127.4350 },
  pyeongtaek: { id: 'pyeongtaek', name: '평택시', region: '경기도', lat: 36.9921, lon: 127.1127 },
  hanam: { id: 'hanam', name: '하남시', region: '경기도', lat: 37.5393, lon: 127.2149 },
  hwaseong: { id: 'hwaseong', name: '화성시', region: '경기도', lat: 37.1995, lon: 126.8310 },
};

const cache = new Map(); // cityId -> { at, data }

// ── Helpers ──────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, '0');
const round1 = (n) => Math.round(n * 10) / 10;
const avg = (arr, fallback) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : fallback);

// OpenWeatherMap 날씨 코드 → 앱의 5가지 날씨 (https://openweathermap.org/weather-conditions)
function toCondition(code) {
  if (code >= 200 && code < 600) return 'rain';   // 뇌우·이슬비·비
  if (code >= 600 && code < 700) return 'snow';
  if (code >= 700 && code < 800) return 'cloudy'; // 안개·연무·황사
  if (code === 800) return 'clear';
  if (code <= 802) return 'partly';
  return 'cloudy';
}

const WIND_DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
const windDir = (deg) => WIND_DIRS[Math.round(((deg ?? 0) % 360) / 45) % 8];

// 서버가 어느 나라에서 돌든 도시 현지 시각으로 계산한다 (tz = UTC와의 차이, 초)
const localDate = (unix, tz) => new Date((unix + tz) * 1000);
const hhmm = (unix, tz) => {
  const d = localDate(unix, tz);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};
const dateKey = (unix, tz) => localDate(unix, tz).toISOString().slice(0, 10);
const localHour = (unix, tz) => localDate(unix, tz).getUTCHours();

async function owm(endpoint, coords) {
  const url = new URL(`${OWM_BASE}/${endpoint}`);
  const params = { ...coords, appid: getApiKey(), units: 'metric', lang: 'kr' };
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));

  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const err = new Error(`OpenWeatherMap ${endpoint} 요청 실패 (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// 오늘 0시~24시 전체의 최고/최저 기온 (키가 필요 없는 Open-Meteo)
// OpenWeatherMap 무료 예보에는 이미 지나간 시간이 없어서, 오후에는 오늘 최고 기온이 낮게 나오기 때문이다
async function todayRange({ lat, lon }) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  const params = { latitude: lat, longitude: lon, daily: 'temperature_2m_max,temperature_2m_min', timezone: 'Asia/Seoul', forecast_days: 1 };
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`Open-Meteo 요청 실패 (${res.status})`);
  const { daily } = await res.json();
  const range = { date: daily.time[0], high: daily.temperature_2m_max[0], low: daily.temperature_2m_min[0] };
  if (!Number.isFinite(range.high) || !Number.isFinite(range.low)) throw new Error('Open-Meteo 응답에 기온이 없음');
  return range;
}

// ── 오늘 뭐 입지? ─────────────────────────────────────────────
// 내옷장.md의 표에서 "| 옷 | 기온 |" 줄을 읽는다.
// 알아듣는 기온: 영하 / 0~10도 / 23도 이상 / 5도 이하 / 0도 미만 / 영하 5~0도
function parseCloset(markdown) {
  const items = [];
  for (const line of markdown.split(/\r?\n/)) {
    const cells = line.trim().match(/^\|([^|]+)\|([^|]+)\|?$/);
    if (!cells) continue;
    const name = cells[1].trim();
    const text = cells[2].replace(/영하\s*(\d)/g, '-$1');
    const n = '(-?\\d+(?:\\.\\d+)?)\\s*(?:도|℃|°C?)?';
    let m;
    if ((m = text.match(new RegExp(`${n}\\s*[~∼～]\\s*${n}`)))) items.push({ name, min: +m[1], max: +m[2] });
    else if ((m = text.match(new RegExp(`${n}\\s*이상`)))) items.push({ name, min: +m[1], max: Infinity });
    else if ((m = text.match(new RegExp(`${n}\\s*이하`)))) items.push({ name, min: -Infinity, max: +m[1], closed: true });
    else if ((m = text.match(new RegExp(`${n}\\s*미만`)))) items.push({ name, min: -Infinity, max: +m[1] });
    else if (text.includes('영하')) items.push({ name, min: -Infinity, max: 0 });
  }
  return items;
}

// 경계 기온(예: 10도)은 더 따뜻한 날 옷으로 고른다. 이어지는 옷이 없으면 끝 기온까지 입는다.
function pickClothes(items, temp) {
  const exact = items.filter((i) => temp >= i.min && (temp < i.max || (i.closed && temp === i.max)));
  return exact.length ? exact : items.filter((i) => Number.isFinite(i.min) && temp === i.max);
}

// 받침이 있으면 '이', 없으면 '가'
function withSubject(word) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return word + (code >= 0 && code <= 11171 && code % 28 > 0 ? '이' : '가');
}

async function buildOutfit(weather) {
  const temp = Math.round(weather.current.temp) + 0; // 화면에 보이는 기온과 같은 숫자로 고른다
  const label = temp < 0 ? `영하 ${-temp}도` : `${Math.abs(temp)}도`;
  let clothes = [];
  let message;
  try {
    // 요청할 때마다 읽어서, 내옷장.md를 고치면 바로 반영된다
    const items = parseCloset(await fs.readFile(path.join(__dirname, '내옷장.md'), 'utf8'));
    clothes = pickClothes(items, temp).map((i) => i.name);
    message = clothes.length
      ? `지금 ${label}, 오늘은 ${withSubject(clothes.join(', '))} 딱이에요!`
      : `지금 ${label}에 맞는 옷이 내 옷장에 없어요. 내옷장.md에 추가해 주세요.`;
  } catch (err) {
    console.error('내옷장.md 읽기 실패:', err.message);
    message = '내 옷장(내옷장.md)을 읽지 못했어요.';
  }
  return { clothes, message, umbrella: weather.umbrella };
}

const UMBRELLA_POP = 40; // 강수 확률이 이 값(%) 이상이면 우산을 권한다
function buildUmbrella(cur, upcoming, tz) {
  const today = dateKey(cur.dt, tz);
  // 오늘 밤 12시까지의 예보 (0시 예보도 포함해서, 밤늦게 오는 비·눈을 놓치지 않는다)
  const rest = upcoming.filter((item) => dateKey(item.dt - 1, tz) === today);
  const pop = Math.round(Math.max(0, ...rest.map((i) => i.pop ?? 0)) * 100);
  const first = rest.find((i) => Math.round((i.pop ?? 0) * 100) >= UMBRELLA_POP);
  const now = toCondition(cur.weather[0].id);
  if (now === 'rain') return { needed: true, message: '지금 비가 와요. 우산을 꼭 챙기세요.' };
  if (now === 'snow') return { needed: true, message: '지금 눈이 와요. 우산을 챙기세요.' };
  if (first) {
    const hour = localHour(first.dt, tz);
    const when = hour === 0 ? '밤 12시' : `${hour}시`;
    const what = toCondition(first.weather[0].id) === 'snow' ? '눈' : '비';
    return { needed: true, message: `${when}쯤 ${what} 올 확률이 ${Math.round(first.pop * 100)}%예요. 우산을 챙기세요.` };
  }
  return { needed: false, message: `오늘 우산은 없어도 돼요. (비·눈 확률 ${pop}%)` };
}

// OpenWeatherMap 응답 3개를 index.html이 쓰는 모양으로 바꾼다
function buildWeather(city, cur, fc, air, range) {
  const tz = cur.timezone;
  const curCondition = toCondition(cur.weather[0].id);
  const upcoming = fc.list.filter((item) => item.dt > cur.dt);
  const components = air?.list?.[0]?.components;

  const current = {
    temp: cur.main.temp,
    condition: curCondition,
    description: cur.weather[0].description, // 예: "튼구름", "실 비"
    isNight: cur.weather[0].icon.endsWith('n'),
    feels: cur.main.feels_like,
    humidity: cur.main.humidity,
    wind: round1(cur.wind.speed),
    windDir: windDir(cur.wind.deg),
    uv: null, // 무료 2.5 API에는 자외선 지수가 없다
    pm10: components ? Math.round(components.pm10) : null,
    pm25: components ? Math.round(components.pm2_5) : null,
    sunrise: hhmm(cur.sys.sunrise, tz),
    sunset: hhmm(cur.sys.sunset, tz),
  };

  // 시간별: 지금 + 3시간 간격 8개 = 24시간
  const hourly = [
    {
      time: new Date(cur.dt * 1000).toISOString(),
      temp: cur.main.temp,
      condition: curCondition,
      isNight: current.isNight,
      precip: Math.round((upcoming[0]?.pop ?? 0) * 100),
    },
    ...upcoming.slice(0, 8).map((item) => ({
      time: new Date(item.dt * 1000).toISOString(),
      temp: item.main.temp,
      condition: toCondition(item.weather[0].id),
      isNight: item.sys?.pod === 'n',
      precip: Math.round((item.pop ?? 0) * 100),
    })),
  ];

  // 일별: 3시간 예보를 현지 날짜별로 묶어서 최고/최저를 낸다
  const todayKey = dateKey(cur.dt, tz);
  const groups = new Map([[todayKey, []]]);
  for (const item of fc.list) {
    const key = dateKey(item.dt, tz);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const daily = [...groups.keys()]
    .sort()
    .filter((key) => key === todayKey || groups.get(key).length >= 4) // 몇 시간뿐인 마지막 날은 뺀다
    .map((key) => {
      const items = groups.get(key);
      const isToday = key === todayKey;
      const temps = items.flatMap((i) => [i.main.temp_min, i.main.temp_max]);
      if (isToday) temps.push(cur.main.temp);
      // 대표 날씨: 낮 12시에 가장 가까운 예보
      const rep = items.reduce(
        (best, i) => (!best || Math.abs(localHour(i.dt, tz) - 12) < Math.abs(localHour(best.dt, tz) - 12) ? i : best),
        null
      );
      return {
        date: `${key}T00:00:00`,
        condition: rep ? toCondition(rep.weather[0].id) : curCondition,
        description: rep ? rep.weather[0].description : current.description,
        high: Math.max(...temps),
        low: Math.min(...temps),
        precip: Math.round(Math.max(0, ...items.map((i) => i.pop ?? 0)) * 100),
        humidity: Math.round(avg(items.map((i) => i.main.humidity), current.humidity)),
        wind: round1(avg(items.map((i) => i.wind.speed), current.wind)),
        uv: null,
      };
    });

  if (range && range.date === todayKey) {
    daily[0].high = Math.max(range.high, cur.main.temp);
    daily[0].low = Math.min(range.low, cur.main.temp);
  }

  return {
    city,
    umbrella: buildUmbrella(cur, upcoming, tz),
    current,
    hourly,
    daily,
    updatedAt: new Date().toISOString(),
    source: 'OpenWeatherMap',
  };
}

// ── Middleware ───────────────────────────────────────────────
app.use(express.json());
// images 폴더만 공개한다 → .env, server.js 같은 파일은 주소로 열 수 없다
app.use('/images', express.static(path.join(__dirname, 'images'), { fallthrough: false }));

// ── API routes ───────────────────────────────────────────────
app.get('/api/cities', (_req, res) => {
  res.json({ success: true, data: Object.values(CITIES) });
});

app.get('/api/weather', async (req, res, next) => {
  try {
    const cityId = String(req.query.city || 'suwon').toLowerCase();
    const city = Object.hasOwn(CITIES, cityId) ? CITIES[cityId] : null;
    if (!city) {
      return res.status(404).json({ success: false, message: `지원하지 않는 도시예요: ${cityId}` });
    }
    if (!getApiKey()) {
      return res.status(500).json({ success: false, message: '서버에 OPENWEATHER_API_KEY가 설정되지 않았어요.' });
    }

    const hit = cache.get(cityId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return res.json({ success: true, data: { ...hit.data, outfit: await buildOutfit(hit.data) } });
    }

    const coords = { lat: city.lat, lon: city.lon };
    const [cur, fc, air, range] = await Promise.all([
      owm('weather', coords),
      owm('forecast', coords),
      owm('air_pollution', coords).catch(() => null), // 미세먼지는 실패해도 날씨는 보여준다
      todayRange(coords).catch((err) => { console.error(err.message); return null; }), // 실패하면 남은 예보로 계산한다
    ]);

    const data = buildWeather(city, cur, fc, air, range);
    cache.set(cityId, { at: Date.now(), data });
    res.json({ success: true, data: { ...data, outfit: await buildOutfit(data) } });
  } catch (err) {
    next(err);
  }
});

// 없는 API 경로는 index.html 대신 JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, message: '없는 API 경로예요.' });
});

// ── SPA fallback (Express 5 문법) ─────────────────────────────
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Error handler ────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error(err.message);
  if (err.status === 404) return res.status(404).json({ success: false, message: '없는 파일이에요.' });
  if (err.status === 401) {
    return res.status(502).json({
      success: false,
      message: 'OpenWeatherMap API 키가 잘못됐거나 아직 활성화되지 않았어요. (새 키는 활성화까지 최대 2시간 걸려요)',
    });
  }
  if (err.status === 429) {
    return res.status(429).json({ success: false, message: 'OpenWeatherMap 호출 한도를 넘었어요. 잠시 후 다시 시도해 주세요.' });
  }
  if (err.name === 'TimeoutError') {
    return res.status(504).json({ success: false, message: 'OpenWeatherMap 응답이 너무 늦어요. 잠시 후 다시 시도해 주세요.' });
  }
  res.status(500).json({ success: false, message: '날씨 정보를 가져오는 중 문제가 생겼어요.' });
});

// ── Startup & export ─────────────────────────────────────────
// 로컬: node server.js 로 서버 시작 / Vercel: app을 export만 한다
if (require.main === module) {
  app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
}
module.exports = app;
