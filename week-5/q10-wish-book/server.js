// ============================================================
// 우리 가족 소원 풍등 서버
// 덕담을 Supabase(PostgreSQL)의 family_wishes 표에 저장한다.
// 누구나 쓸 수 있고, 지우기는 쓸 때 받은 열쇠(ownerKey)가 있어야 한다.
// ============================================================
const crypto = require('crypto');
const express = require('express');
const path = require('path');
const { Pool } = require('pg');

// 로컬: .env에서 읽는다 / Vercel: 대시보드에 저장한 환경변수를 쓴다
try {
  process.loadEnvFile(path.join(__dirname, '.env'));
} catch {
  /* .env 파일 없음 */
}

const app = express();
const PORT = process.env.PORT || 3000;
const NAME_MAX = 12;
const MESSAGE_MAX = 100;
const RECIPIENTS = ['all', 'elders', 'parents', 'siblings', 'kids']; // 화면의 RECIPIENTS와 같은 값
const POSTS_PER_MINUTE = 20; // 도배 방지: 모두 합쳐 1분에 쓸 수 있는 덕담 수

const pool = new Pool({
  connectionString: (process.env.DATABASE_URL || '').trim(),
  ssl: { rejectUnauthorized: false },
  max: 3,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 10000,
});
pool.on('error', (err) => console.error('DB 연결 끊김:', err.message));

// ── DB 준비 (cold start마다 불려도 한 번만 실행) ─────────────
let dbReady = null;

async function createTable() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // 서버가 동시에 여러 개 켜져도 표를 두 번 만들지 않게 잠근다
    await client.query('SELECT pg_advisory_xact_lock(20270101)');
    const { rows } = await client.query("SELECT to_regclass('public.family_wishes') IS NOT NULL AS exists");
    if (!rows[0].exists) {
      await client.query(`
        CREATE TABLE public.family_wishes (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND ${NAME_MAX}),
          message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND ${MESSAGE_MAX}),
          owner_hash text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        )`);
      await client.query('ALTER TABLE public.family_wishes ENABLE ROW LEVEL SECURITY');
    }
    // 받는 사람 칸은 나중에 생겼다. 전에 쓴 덕담은 '가족 모두'(all)가 된다
    const column = await client.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'family_wishes' AND column_name = 'recipient'"
    );
    if (!column.rows.length) await client.query("ALTER TABLE public.family_wishes ADD COLUMN recipient text NOT NULL DEFAULT 'all'");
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

const toWish = (row) => ({
  id: String(row.id),
  name: row.name,
  message: row.message,
  recipient: row.recipient,
  createdAt: row.created_at.getTime(),
});

function readInput(body) {
  const { name, message, recipient = 'all' } = body || {};
  if (typeof name !== 'string' || typeof message !== 'string') return { error: '이름과 덕담을 적어 주세요.' };
  if (!RECIPIENTS.includes(recipient)) return { error: '받는 사람을 골라 주세요.' };
  // 데이터베이스가 받지 못하는 NUL 문자는 뺀다
  const wish = {
    recipient,
    name: name.replace(/\0/g, '').replace(/\s+/g, ' ').trim(),
    message: message.replace(/\0/g, '').replace(/\r\n?/g, '\n').trim(),
  };
  // [...글]로 세면 이모지도 한 글자가 된다 (화면과 같은 방식)
  if (!wish.name || [...wish.name].length > NAME_MAX) return { error: `이름은 1~${NAME_MAX}자로 적어 주세요.` };
  if (!wish.message || [...wish.message].length > MESSAGE_MAX) return { error: `덕담은 1~${MESSAGE_MAX}자로 적어 주세요.` };
  return { wish };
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
    fail(res, 500, '덕담을 보관하는 곳에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ── API routes ───────────────────────────────────────────────
app.get('/api/wishes', async (_req, res) => {
  const { rows } = await pool.query('SELECT * FROM public.family_wishes ORDER BY created_at DESC, id DESC');
  res.json({ success: true, data: { wishes: rows.map(toWish) } });
});

app.post('/api/wishes', async (req, res) => {
  const { wish, error } = readInput(req.body);
  if (error) return fail(res, 400, error);
  const recent = await pool.query(
    "SELECT count(*)::int AS n FROM public.family_wishes WHERE created_at > now() - interval '1 minute'"
  );
  if (recent.rows[0].n >= POSTS_PER_MINUTE) return fail(res, 429, '지금 덕담이 몰리고 있어요. 1분 뒤에 다시 띄워 주세요.');

  // 열쇠 원본은 쓴 사람에게만 한 번 주고, DB에는 해시만 남긴다
  const ownerKey = crypto.randomBytes(24).toString('base64url');
  const { rows } = await pool.query(
    'INSERT INTO public.family_wishes (name, message, owner_hash, recipient) VALUES ($1, $2, $3, $4) RETURNING *',
    [wish.name, wish.message, hash(ownerKey), wish.recipient]
  );
  res.status(201).json({ success: true, data: { wish: toWish(rows[0]), ownerKey } });
});

app.delete('/api/wishes/:id', async (req, res) => {
  const key = req.body && req.body.ownerKey;
  if (!/^\d{1,18}$/.test(req.params.id) || typeof key !== 'string') return fail(res, 403, '내가 쓴 덕담만 지울 수 있어요.');
  const { rowCount } = await pool.query(
    'DELETE FROM public.family_wishes WHERE id = $1 AND owner_hash = $2',
    [req.params.id, hash(key)]
  );
  if (!rowCount) return fail(res, 403, '이미 지워졌거나 내가 쓴 덕담이 아니에요.');
  res.json({ success: true, data: { id: req.params.id } });
});

app.use('/api', (_req, res) => fail(res, 404, '없는 API 주소예요.'));

// ── 화면: 폴더 전체를 공개하지 않고 index.html만 보낸다 ──────
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Error handler (Express 5는 async 오류도 여기로 보낸다) ───
app.use((err, _req, res, _next) => {
  if (err.status >= 400 && err.status < 500) return fail(res, err.status, '잘못된 요청이에요.');
  console.error(err.message);
  fail(res, 500, '서버에서 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.');
});

if (require.main === module) {
  app.listen(PORT, '127.0.0.1', (err) => {
    if (err) throw err;
    console.log(`소원 풍등 서버: http://localhost:${PORT}`);
  });
}
module.exports = app;
