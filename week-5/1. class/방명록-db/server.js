// ============================================================
// 연말 방명록 DB 서버
// 인사와 회원을 Supabase(PostgreSQL)에 저장한다.
// 로그인하면 JWT를 HttpOnly 쿠키로 주고, 인사는 로그인한 사람만 쓸 수 있다.
// ============================================================

// ── Module imports ───────────────────────────────────────────
const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const path = require('path');
const { promisify } = require('util');
const { Pool } = require('pg');

// ── App init & config ────────────────────────────────────────
// 로컬: .env에서 읽는다 / Vercel: 대시보드에 저장한 환경변수를 쓴다
try {
  process.loadEnvFile(path.join(__dirname, '.env'));
} catch {
  /* .env 파일 없음 */
}

const app = express();
const PORT = process.env.PORT || 3000;
const KINDS = ['thanks', 'cheer', 'wish', 'hello'];
const DECOS = ['tree', 'candle', 'cat', 'snowman'];
const ROOM_COUNT = 180; // 30층 x 6호
const MESSAGE_MAX = 120;
const NICKNAME_MAX = 12;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 72;
const COOKIE = 'guestbook_token';
const TOKEN_DAYS = 7;
const MAX_FAILED_LOGINS = 10; // 연속으로 틀리면 10분 동안 그 아이디의 로그인을 막는다
const SIGNUPS_PER_MINUTE = 20;
const getJwtSecret = () => (process.env.JWT_SECRET || '').trim();
const POSTS_PER_MINUTE = 20; // 도배 방지: 전체 방문자가 1분에 남길 수 있는 인사 수

const pool = new Pool({
  connectionString: (process.env.DATABASE_URL || '').trim(),
  ssl: { rejectUnauthorized: false },
  max: 3,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 10000,
});
pool.on('error', (err) => console.error('DB 연결 끊김:', err.message));

// ── 데모 데이터 (이름과 내용은 모두 지어낸 것) ───────────────
// [창문 번호, 이름, 인사, 종류, 장식, 몇 시간 전, 온기]. 표를 처음 만들 때 한 번만 넣는다
const DEMO_ROWS = [
  [14, "귤한박스 안줄거야", "올해 제일 잘한 일은 이 모임에 나온 거예요. 귤 한 박스 들고 갈 테니 내년에도 불러 주세요.", "thanks", "tree", 2, 12],
  [3, "정하늘", "퇴사하고 막막했는데 다들 밥 사 줘서 버텼습니다. 새해엔 제가 살게요!", "thanks", "candle", 5, 21],
  [22, "모카집사", "모카가 키보드를 밟고 지나가며 남긴 인사: ㅁㄴㅇㄹ. 번역하면 새해 복 많이 받으래요.", "hello", "cat", 9, 34],
  [8, "윤서아", "내년엔 진짜로 운동 등록 말고 운동을 하겠습니다.", "wish", "snowman", 16, 18],
  [25, "새벽두시", "시험 준비하는 모든 분들, 오늘 푼 한 문제가 어디 안 가요. 끝까지 같이 가요.", "cheer", "candle", 23, 27],
  [11, "오도윤", "엄마, 이 글 보면 전화 줘. 아니다, 내가 먼저 할게.", "hello", "tree", 24, 41],
  [18, "붕어빵지도", "회사 앞 붕어빵은 팥, 우리 동네는 슈크림. 추운 날 하나씩 드시고 따뜻하게 보내세요.", "hello", "snowman", 24, 15],
  [5, "한지우", "첫 가게를 연 지 딱 1년. 문 열고 들어와 주신 손님 한 분 한 분 다 기억합니다.", "thanks", "tree", 48, 23],
  [28, "느린걸음", "남들보다 늦어도 괜찮더라고요. 올해 마흔에 자전거를 배웠어요.", "cheer", "cat", 48, 38],
  [13, "강이든", "새해 소망: 가족 모두 병원 갈 일 없는 한 해.", "wish", "candle", 72, 30],
  [0, "1층화분", "지나갈 때마다 인사해 주는 이웃 덕분에 이사 온 첫 해가 안 외로웠어요.", "thanks", "cat", 96, 19],
  [21, "배로운", "밴드 다시 시작합니다. 내년 연말엔 공연 포스터를 들고 올게요.", "wish", "tree", 120, 16],
];

// ── DB 준비 (cold start마다 불려도 한 번만 실행) ─────────────
let dbReady = null;

async function createTable() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // 서버가 동시에 여러 개 켜져도 표와 데모가 두 번 만들어지지 않게 잠근다
    await client.query('SELECT pg_advisory_xact_lock(20261226)');
    const { rows } = await client.query("SELECT to_regclass('public.guestbook_entries') IS NOT NULL AS exists");
    if (!rows[0].exists) {
      await client.query(`
        CREATE TABLE public.guestbook_entries (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          room integer NOT NULL UNIQUE CHECK (room >= 0 AND room < ${ROOM_COUNT}),
          name text NOT NULL,
          message text NOT NULL,
          kind text NOT NULL,
          deco text NOT NULL,
          warmth integer NOT NULL DEFAULT 0 CHECK (warmth >= 0),
          owner_hash text,
          created_at timestamptz NOT NULL DEFAULT now()
        )`);
      await client.query('ALTER TABLE public.guestbook_entries ENABLE ROW LEVEL SECURITY');
      for (const [room, name, message, kind, deco, hoursAgo, warmth] of DEMO_ROWS) {
        await client.query(
          `INSERT INTO public.guestbook_entries (room, name, message, kind, deco, warmth, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, now() - $7 * interval '1 hour')`,
          [room, name, message, kind, deco, warmth, hoursAgo]
        );
      }
    }
    // 회원 표. 처음 한 번만 만든다
    const users = await client.query("SELECT to_regclass('public.guestbook_users') IS NOT NULL AS exists");
    if (!users.rows[0].exists) {
      await client.query(`
        CREATE TABLE public.guestbook_users (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          username text NOT NULL UNIQUE,
          nickname text NOT NULL,
          password_hash text NOT NULL,
          failed_logins integer NOT NULL DEFAULT 0,
          locked_until timestamptz,
          created_at timestamptz NOT NULL DEFAULT now()
        )`);
      await client.query('ALTER TABLE public.guestbook_users ENABLE ROW LEVEL SECURITY');
      await client.query('ALTER TABLE public.guestbook_entries ADD COLUMN user_id bigint REFERENCES public.guestbook_users(id) ON DELETE CASCADE');
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function initDB() {
  if (!dbReady) {
    dbReady = createTable().catch((err) => {
      dbReady = null; // 실패하면 다음 요청에서 다시 시도
      throw err;
    });
  }
  return dbReady;
}

// ── Helpers ──────────────────────────────────────────────────
const hash = (key) => crypto.createHash('sha256').update(key).digest('hex');
const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// 비밀번호 원본은 저장하지 않는다. 회원마다 다른 salt로 계산한 값만 남긴다
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, 32, SCRYPT);
  return `${salt.toString('base64')}.${key.toString('base64')}`;
}

async function checkPassword(password, stored) {
  const [salt, key] = stored.split('.').map((part) => Buffer.from(part, 'base64'));
  return crypto.timingSafeEqual(await scrypt(password.normalize('NFKC'), salt, 32, SCRYPT), key);
}

// 없는 아이디도 같은 시간이 걸리게 해서, 응답 속도로 아이디가 있는지 알 수 없게 한다
const dummyHash = hashPassword(crypto.randomBytes(16).toString('hex'));

const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: Boolean(process.env.VERCEL), path: '/' };

function logIn(res, user) {
  const token = jwt.sign({ nickname: user.nickname }, getJwtSecret(), {
    algorithm: 'HS256', subject: String(user.id), expiresIn: `${TOKEN_DAYS}d`,
  });
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: TOKEN_DAYS * 86400000 });
}

// 쿠키의 JWT를 확인한다. 없거나, 만료됐거나, 위조됐으면 null
function readUser(req) {
  const pair = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  if (!pair || getJwtSecret().length < 32) return null;
  try {
    const claims = jwt.verify(pair.slice(COOKIE.length + 1), getJwtSecret(), { algorithms: ['HS256'] });
    return { id: claims.sub, nickname: claims.nickname };
  } catch {
    return null;
  }
}

const isId = (id) => /^\d{1,18}$/.test(id);

const toEntry = (row, user) => ({
  id: String(row.id),
  room: row.room,
  name: row.name,
  message: row.message,
  kind: row.kind,
  deco: row.deco,
  warmth: row.warmth,
  createdAt: row.created_at.getTime(),
  mine: Boolean(user && row.user_id && String(row.user_id) === user.id),
});

function readInput(body) {
  const { message, kind, deco, room } = body || {};
  if (typeof message !== 'string') return { error: '인사를 적어 주세요.' };
  const entry = {
    // 데이터베이스가 받지 못하는 NUL 문자는 뺀다
    message: message.replace(/\0/g, '').replace(/\r\n?/g, '\n').trim(),
    kind, deco, room,
  };
  if (!entry.message || entry.message.length > MESSAGE_MAX) return { error: `인사는 1~${MESSAGE_MAX}자로 적어 주세요.` };
  if (!KINDS.includes(kind) || !DECOS.includes(deco)) return { error: '인사 종류와 장식을 골라 주세요.' };
  if (!Number.isInteger(room) || room < 0 || room >= ROOM_COUNT) return { error: '남은 창문이 없거나 없는 창문이에요.' };
  return { entry };
}

function readAccount(body) {
  const { username, password, nickname } = body || {};
  if (typeof username !== 'string' || typeof password !== 'string') return { error: '아이디와 비밀번호를 적어 주세요.' };
  const account = {
    username: username.trim().toLowerCase(),
    password,
    nickname: typeof nickname === 'string' ? nickname.replace(/\0/g, '').replace(/\s+/g, ' ').trim() : '',
  };
  return { account };
}

const fail = (res, status, message) => res.status(status).json({ success: false, message });

// ── Middleware ───────────────────────────────────────────────
app.use(express.json({ limit: '10kb' }));

app.use('/api', async (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try {
    await initDB();
    next();
  } catch (err) {
    console.error('DB 준비 실패:', err.message);
    fail(res, 500, '데이터베이스에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

app.use('/api', (req, _res, next) => {
  req.user = readUser(req);
  next();
});

const requireLogin = (req, res, next) => (req.user ? next() : fail(res, 401, '로그인한 사람만 인사를 남길 수 있어요. 다시 로그인해 주세요.'));

// ── API routes: 회원 ─────────────────────────────────────────
// 서명 키가 없으면 토큰을 만들 수 없으므로 가입과 로그인을 받지 않는다
app.use(['/api/auth/signup', '/api/auth/login'], (_req, res, next) => {
  if (getJwtSecret().length >= 32) return next();
  console.error('JWT_SECRET이 없거나 너무 짧음');
  fail(res, 500, '로그인 설정이 아직 끝나지 않았어요.');
});

app.get('/api/auth/me', (req, res) => {
  res.json({ success: true, data: { user: req.user && { nickname: req.user.nickname } } });
});

app.post('/api/auth/signup', async (req, res, next) => {
  const { account, error } = readAccount(req.body);
  if (error) return fail(res, 400, error);
  const { username, password, nickname } = account;
  if (!/^[a-z0-9_]{4,20}$/.test(username)) return fail(res, 400, '아이디는 영문, 숫자, 밑줄(_)로 4~20자를 적어 주세요.');
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return fail(res, 400, `비밀번호는 ${PASSWORD_MIN}~${PASSWORD_MAX}자로 적어 주세요.`);
  if (!nickname || nickname.length > NICKNAME_MAX) return fail(res, 400, `별명은 1~${NICKNAME_MAX}자로 적어 주세요.`);
  try {
    const recent = await pool.query("SELECT count(*)::int AS n FROM public.guestbook_users WHERE created_at > now() - interval '1 minute'");
    if (recent.rows[0].n >= SIGNUPS_PER_MINUTE) return fail(res, 429, '지금 가입이 몰리고 있어요. 1분 뒤에 다시 시도해 주세요.');
    const { rows } = await pool.query(
      `INSERT INTO public.guestbook_users (username, nickname, password_hash)
       VALUES ($1, $2, $3) ON CONFLICT (username) DO NOTHING RETURNING id, nickname`,
      [username, nickname, await hashPassword(password)]
    );
    if (!rows.length) return fail(res, 409, '이미 쓰고 있는 아이디예요.');
    logIn(res, rows[0]);
    res.status(201).json({ success: true, data: { user: { nickname: rows[0].nickname } } });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  const { account, error } = readAccount(req.body);
  if (error) return fail(res, 400, error);
  if (account.password.length > PASSWORD_MAX) return fail(res, 401, '아이디 또는 비밀번호가 맞지 않아요.');
  try {
    const { rows } = await pool.query(
      'SELECT id, nickname, password_hash, locked_until > now() AS locked FROM public.guestbook_users WHERE username = $1',
      [account.username.replace(/\0/g, '')]
    );
    const user = rows[0];
    if (user && user.locked) return fail(res, 429, '비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요.');
    const correct = await checkPassword(account.password, user ? user.password_hash : await dummyHash);
    if (!user || !correct) {
      if (user) {
        await pool.query(
          `UPDATE public.guestbook_users SET
             locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + interval '10 minutes' ELSE locked_until END,
             failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END
           WHERE id = $1`,
          [user.id, MAX_FAILED_LOGINS]
        );
      }
      return fail(res, 401, '아이디 또는 비밀번호가 맞지 않아요.');
    }
    await pool.query('UPDATE public.guestbook_users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [user.id]);
    logIn(res, user);
    res.json({ success: true, data: { user: { nickname: user.nickname } } });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE, cookieOptions);
  res.json({ success: true, data: { user: null } });
});

// ── API routes: 인사 ─────────────────────────────────────────
app.get('/api/entries', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM public.guestbook_entries ORDER BY created_at DESC, id DESC');
    res.json({ success: true, data: { entries: rows.map((row) => toEntry(row, req.user)) } });
  } catch (err) {
    next(err);
  }
});

app.post('/api/entries', requireLogin, async (req, res, next) => {
  const { entry, error } = readInput(req.body);
  if (error) return fail(res, 400, error);
  try {
    const recent = await pool.query(
      "SELECT count(*)::int AS n FROM public.guestbook_entries WHERE user_id IS NOT NULL AND created_at > now() - interval '1 minute'"
    );
    if (recent.rows[0].n >= POSTS_PER_MINUTE) return fail(res, 429, '지금 인사가 몰리고 있어요. 1분 뒤에 다시 남겨 주세요.');

    // 이름은 화면에서 받지 않고 회원 정보에서 가져온다 (남의 이름으로 쓰지 못하게)
    const member = await pool.query('SELECT nickname FROM public.guestbook_users WHERE id = $1', [req.user.id]);
    if (!member.rows.length) return fail(res, 401, '회원 정보를 찾을 수 없어요. 다시 로그인해 주세요.');
    const { rows } = await pool.query(
      `INSERT INTO public.guestbook_entries (room, name, message, kind, deco, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (room) DO NOTHING RETURNING *`,
      [entry.room, member.rows[0].nickname, entry.message, entry.kind, entry.deco, req.user.id]
    );
    if (!rows.length) return fail(res, 409, '그 사이 다른 인사가 들어온 창문이에요. 창을 닫고 다른 창문을 골라 주세요.');
    res.status(201).json({ success: true, data: { entry: toEntry(rows[0], req.user) } });
  } catch (err) {
    next(err);
  }
});

app.post('/api/entries/:id/warmth', async (req, res, next) => {
  const on = req.body && req.body.on;
  if (!isId(req.params.id) || typeof on !== 'boolean') return fail(res, 400, '잘못된 요청이에요.');
  try {
    const { rows } = await pool.query(
      'UPDATE public.guestbook_entries SET warmth = GREATEST(warmth + $2, 0) WHERE id = $1 RETURNING warmth',
      [req.params.id, on ? 1 : -1]
    );
    if (!rows.length) return fail(res, 404, '이미 지워진 인사예요.');
    res.json({ success: true, data: { warmth: rows[0].warmth } });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/entries/:id', async (req, res, next) => {
  // 로그인 기능이 생기기 전에 쓴 인사는 그때 브라우저에 남긴 열쇠(ownerKey)로 지운다
  const key = req.body && req.body.ownerKey;
  const keyHash = typeof key === 'string' ? hash(key) : null;
  if (!isId(req.params.id) || (!req.user && !keyHash)) return fail(res, 403, '내가 쓴 인사만 지울 수 있어요.');
  try {
    const { rowCount } = await pool.query(
      'DELETE FROM public.guestbook_entries WHERE id = $1 AND (user_id = $2 OR owner_hash = $3)',
      [req.params.id, req.user && req.user.id, keyHash]
    );
    if (!rowCount) return fail(res, 403, '이미 지워졌거나 내가 쓴 인사가 아니에요.');
    res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    next(err);
  }
});

app.use('/api', (_req, res) => fail(res, 404, '없는 API 주소예요.'));

// ── 화면 (Express 5 문법) ────────────────────────────────────
// 폴더 전체를 공개하지 않고 index.html만 보낸다
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Error handler ────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  if (err.status >= 400 && err.status < 500) return fail(res, err.status, '잘못된 요청이에요.');
  console.error(err.message);
  fail(res, 500, '서버에서 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.');
});

// ── Startup & export ─────────────────────────────────────────
if (require.main === module) {
  app.listen(PORT, '127.0.0.1', (err) => {
    if (err) throw err;
    console.log(`방명록 서버: http://localhost:${PORT}`);
  });
}
module.exports = app;
