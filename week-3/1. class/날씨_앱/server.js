// ============================================================
// 오늘의 날씨 — OpenWeatherMap 날씨 서버
// 브라우저 대신 이 서버가 OpenWeatherMap을 호출한다.
// (API 키를 브라우저에 노출하지 않기 위해서)
// ============================================================

// ── Module imports ───────────────────────────────────────────
const express = require('express');
const path = require('path');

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
// index.html의 도시 id(seoul, busan …)와 맞춘 좌표 목록
const CITIES = {
  seoul:     { id: 'seoul',     name: '서울', region: '서울특별시',     lat: 37.5665, lon: 126.9780 },
  busan:     { id: 'busan',     name: '부산', region: '부산광역시',     lat: 35.1796, lon: 129.0756 },
  jeju:      { id: 'jeju',      name: '제주', region: '제주특별자치도', lat: 33.4996, lon: 126.5312 },
  gangneung: { id: 'gangneung', name: '강릉', region: '강원특별자치도', lat: 37.7519, lon: 128.8761 },
  daegu:     { id: 'daegu',     name: '대구', region: '대구광역시',     lat: 35.8714, lon: 128.6014 },
  incheon:   { id: 'incheon',   name: '인천', region: '인천광역시',     lat: 37.4563, lon: 126.7052 },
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

// OpenWeatherMap 응답 3개를 index.html이 쓰는 모양으로 바꾼다
function buildWeather(city, cur, fc, air) {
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

  return {
    city,
    current,
    hourly,
    daily,
    updatedAt: new Date().toISOString(),
    source: 'OpenWeatherMap',
  };
}

// ── Middleware ───────────────────────────────────────────────
app.use(express.json());
// dotfiles: 'deny' → /.env 같은 숨김 파일은 절대 내려주지 않는다
app.use(express.static(path.join(__dirname), { dotfiles: 'deny' }));

// ── API routes ───────────────────────────────────────────────
app.get('/api/cities', (_req, res) => {
  res.json({ success: true, data: Object.values(CITIES) });
});

app.get('/api/weather', async (req, res, next) => {
  try {
    const cityId = String(req.query.city || 'seoul').toLowerCase();
    const city = CITIES[cityId];
    if (!city) {
      return res.status(404).json({ success: false, message: `지원하지 않는 도시예요: ${cityId}` });
    }
    if (!getApiKey()) {
      return res.status(500).json({ success: false, message: '서버에 OPENWEATHER_API_KEY가 설정되지 않았어요.' });
    }

    const hit = cache.get(cityId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return res.json({ success: true, data: hit.data });
    }

    const coords = { lat: city.lat, lon: city.lon };
    const [cur, fc, air] = await Promise.all([
      owm('weather', coords),
      owm('forecast', coords),
      owm('air_pollution', coords).catch(() => null), // 미세먼지는 실패해도 날씨는 보여준다
    ]);

    const data = buildWeather(city, cur, fc, air);
    cache.set(cityId, { at: Date.now(), data });
    res.json({ success: true, data });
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
