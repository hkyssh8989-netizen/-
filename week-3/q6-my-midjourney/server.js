// ========================================
// 🌙 꿈결 서버 (server.js)
// ----------------------------------------
// 하는 일
//   1. 꿈결 화면(index.html)을 브라우저에 보내 준다
//   2. POST /api/imagine  — 프롬프트를 받아 그림 AI에게 대신 그려 달라고 하고,
//                           받아 온 그림을 갤러리에 저장한 뒤 돌려준다
//        · GEMINI_API_KEY 가 있으면 → Google Gemini(Nano Banana)가 그린다
//        · 없고 OPENAI_API_KEY 만 있으면 → OpenAI(gpt-image-2)가 그린다
//   3. GET  /api/gallery  — 지금까지 만든 그림 목록을 최신순으로 준다
//   4. GET  /api/images/:id — 그림 파일 자체를 준다 (목록에는 주소만 담아 가볍게)
//   5. DELETE /api/images/:id — 갤러리에서 그림 하나를 지운다
//
// 🔑 키는 서버만 안다
//   API 키는 오직 이 파일(server.js)에서만 읽는다. index.html 에는 키가 없고,
//   브라우저는 /api/imagine 만 부를 뿐 키를 볼 수도, 받을 수도 없다.
//
// 처음 한 번:  npm install
// 켜는 법:     node server.js   →  http://localhost:3000
// ========================================

// ── 1. 모듈 ─────────────────────────────────
const express = require('express');
const path = require('node:path');
const crypto = require('node:crypto');
const OpenAI = require('openai').default;

// ── 2. 앱 & 설정 ────────────────────────────
const app = express();
const PORT = process.env.PORT || 3000;

// 비밀 키는 .env 파일에서 읽는다 (이 폴더부터 위쪽 폴더로 올라가며 찾는다)
//   GEMINI_API_KEY=AIza...
//   OPENAI_API_KEY=sk-proj-...   (Gemini 키가 없을 때만 쓴다)
// Vercel 에서는 .env 대신 프로젝트 설정의 Environment Variables 에 넣는다.
for (let dir = __dirname; ; dir = path.dirname(dir)) {
  try { process.loadEnvFile(path.join(dir, '.env')); } catch {}
  if (path.dirname(dir) === dir) break; // 맨 꼭대기 폴더까지 왔으면 그만
}
// 복사하다 붙은 공백·줄바꿈 때문에 키가 틀리는 일을 막는다
const GEMINI_KEY = (process.env.GEMINI_API_KEY || '').trim();
const OPENAI_KEY = (process.env.OPENAI_API_KEY || '').trim();

// Gemini 그림 모델 (Nano Banana 3). 다른 모델을 쓰고 싶으면 .env 에 GEMINI_IMAGE_MODEL=... 을 적는다
const GEMINI_MODEL = (process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-3').trim();
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1/models';

const OPENAI_MODEL = 'gpt-image-2';
const OPENAI_QUALITY = (process.env.IMAGE_QUALITY || 'low').trim(); // low(빠르고 저렴) · medium · high
const openai = !GEMINI_KEY && OPENAI_KEY ? new OpenAI({ apiKey: OPENAI_KEY, timeout: 120_000, maxRetries: 1 }) : null;

// 지금 그림을 그려 줄 AI (gemini → openai → 없음)
const PROVIDER = GEMINI_KEY ? 'gemini' : OPENAI_KEY ? 'openai' : null;
const MODEL_NAME = PROVIDER === 'gemini' ? GEMINI_MODEL : PROVIDER === 'openai' ? OPENAI_MODEL : null;

// 화면의 비율. Gemini 는 비율을 그대로 받고, OpenAI 는 크기로 바꿔 준다
const OPENAI_SIZES = {
  '1:1': '1024x1024',
  '3:4': '1024x1536',
  '9:16': '1024x1536',
  '16:9': '1536x1024',
};
const ASPECTS = Object.keys(OPENAI_SIZES);

const MAX_PROMPT = 1000;    // 프롬프트 최대 글자 수
const MAX_COUNT = 4;        // 한 번에 그릴 수 있는 최대 장수
const MAX_IN_FLIGHT = 2;    // 동시에 그리는 요청 수 (돈이 새지 않게)
const MAX_GALLERY = 100;    // 메모리에 남겨 둘 최대 그림 수 (넘치면 오래된 것부터 지운다)

// ── 3. 인메모리 저장소 ───────────────────────
// 서버가 켜진 동안만 기억한다 (다시 켜면 비어 있음)
//   gallery: 그림 정보 목록 (최신이 맨 앞)
//   images : id → { buf: 그림 파일, mime: 'image/png' 같은 파일 종류 }
let gallery = [];
const images = new Map();
let inFlight = 0;

// ── 4. 미들웨어 ─────────────────────────────
// 들어온 요청을 터미널에 한 줄씩 남긴다
app.use((req, _res, next) => {
  console.log(`${new Date().toLocaleTimeString('ko-KR')}  ${req.method} ${req.path}`);
  next();
});
// POST 로 온 JSON 을 req.body 로 읽는다 (프롬프트만 오니 20KB면 충분)
app.use(express.json({ limit: '20kb' }));
// ⚠️ express.static(__dirname) 은 쓰지 않는다:
//    그러면 server.js·package.json·node_modules 까지 브라우저로 열려 버린다.
//    이 앱의 화면 파일은 index.html 하나라서 맨 아래에서 그것만 보내 준다.

// ── 도우미 ──────────────────────────────────
// 그림 AI 쪽에서 난 문제: 화면에 보여 줄 상태 코드 + 한국어 안내를 담는다
class ImageAIError extends Error {
  constructor(status, message, detail) {
    super(message);
    this.status = status;
    this.detail = detail; // 터미널에만 남기는 원래 오류 내용
  }
}

const BLOCKED_MSG = '이 프롬프트로는 그림을 그릴 수 없어요. 표현을 바꿔서 다시 시도해 주세요.';

// 화면에 보낼 그림 정보 (파일 자체는 빼고 주소만)
const toPublic = (it) => ({
  id: it.id,
  jobId: it.jobId,
  prompt: it.prompt,
  aspect: it.aspect,
  model: it.model,
  createdAt: it.createdAt,
  url: `/api/images/${it.id}`,
});

// 브라우저가 보낸 값 검사 → 문제가 있으면 한국어 안내 문장, 없으면 null
function validateImagine(body) {
  if (!body || typeof body !== 'object') return '요청 내용이 비어 있어요.';
  const { prompt, aspect = '1:1', count = 1 } = body;
  if (typeof prompt !== 'string' || !prompt.trim()) return '어떤 그림을 원하는지 prompt 를 적어 주세요.';
  if (prompt.trim().length > MAX_PROMPT) return `프롬프트는 ${MAX_PROMPT}자까지만 쓸 수 있어요.`;
  if (!ASPECTS.includes(aspect)) return `aspect 는 ${ASPECTS.join(', ')} 중 하나여야 해요.`;
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) return `count 는 1~${MAX_COUNT} 사이 정수여야 해요.`;
  return null;
}

// ── 🍌 Gemini 로 그림 1장 그리기 ─────────────
// Gemini 는 한 번 부를 때 그림을 1장 준다 → 여러 장이면 여러 번 부른다
async function geminiImage(prompt, aspect) {
  let res;
  try {
    res = await fetch(`${GEMINI_URL}/${encodeURIComponent(GEMINI_MODEL)}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': GEMINI_KEY, // 키는 주소(URL)가 아니라 헤더에 담아 보낸다
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ['IMAGE'],
          imageConfig: { aspectRatio: aspect, imageSize: '1K' },
        },
      }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') throw new ImageAIError(504, '그림을 그리는 데 너무 오래 걸렸어요. 다시 시도해 주세요.');
    throw new ImageAIError(502, 'Gemini와 연결하지 못했어요. 인터넷 연결을 확인해 주세요.', err.message);
  }

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = body?.error?.message || '';
    const detail = `${res.status} ${body?.error?.status || ''} ${msg}`;
    if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(msg))) {
      throw new ImageAIError(502, 'Gemini 키가 올바르지 않거나 권한이 없어요. .env 의 GEMINI_API_KEY 를 확인해 주세요.', detail);
    }
    if (res.status === 404) {
      throw new ImageAIError(502, `Gemini 그림 모델(${GEMINI_MODEL})을 찾지 못했어요. .env 에 GEMINI_IMAGE_MODEL 로 다른 모델을 적어 보세요.`, detail);
    }
    if (res.status === 429) throw new ImageAIError(429, 'Gemini 사용 한도에 걸렸어요. 잠시 뒤에 다시 시도하거나 결제 한도를 확인해 주세요.', detail);
    if (res.status === 400) throw new ImageAIError(400, '그림 AI가 요청을 받지 않았어요. 프롬프트를 조금 바꿔 보세요.', detail);
    throw new ImageAIError(502, 'Gemini 쪽에서 문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.', detail);
  }

  if (body?.promptFeedback?.blockReason) throw new ImageAIError(422, BLOCKED_MSG, body.promptFeedback.blockReason);
  const cand = body?.candidates?.[0];
  // 생각하는 중에 만든 임시 그림(thought: true)은 건너뛰고 완성 그림만 고른다
  const part = (cand?.content?.parts || []).find((p) => p.inlineData?.data && !p.thought);
  if (!part) {
    const reason = cand?.finishReason;
    if (reason && reason !== 'STOP') throw new ImageAIError(422, BLOCKED_MSG, reason);
    throw new ImageAIError(502, '그림 AI가 그림 없이 답했어요. 프롬프트를 조금 더 자세히 적어 보세요.');
  }
  return { buf: Buffer.from(part.inlineData.data, 'base64'), mime: part.inlineData.mimeType || 'image/png' };
}

// ── 🤖 OpenAI 로 그림 여러 장 그리기 (Gemini 키가 없을 때) ──
async function openaiImages(prompt, aspect, count) {
  try {
    const result = await openai.images.generate({
      model: OPENAI_MODEL,
      prompt,
      size: OPENAI_SIZES[aspect],
      quality: OPENAI_QUALITY,
      n: count,
      output_format: 'jpeg',
      output_compression: 85,
    });
    return (result.data || []).filter((d) => d.b64_json).map((d) => ({ buf: Buffer.from(d.b64_json, 'base64'), mime: 'image/jpeg' }));
  } catch (err) {
    const status = err?.status;
    const code = err?.code || err?.error?.code || '';
    if (status === 401) throw new ImageAIError(502, 'OpenAI 키가 올바르지 않아요. .env 의 OPENAI_API_KEY 를 확인해 주세요.', err.message);
    if (code === 'moderation_blocked' || code === 'content_policy_violation') throw new ImageAIError(422, BLOCKED_MSG, code);
    if (status === 429) throw new ImageAIError(429, 'OpenAI 사용 한도에 걸렸어요. 잠시 뒤에 다시 시도하거나 결제 한도를 확인해 주세요.', err.message);
    if (status === 400) throw new ImageAIError(400, '그림 AI가 요청을 받지 않았어요. 프롬프트를 조금 바꿔 보세요.', err.message);
    if (err?.name === 'APIConnectionTimeoutError') throw new ImageAIError(504, '그림을 그리는 데 너무 오래 걸렸어요. 다시 시도해 주세요.');
    throw new ImageAIError(502, '그림 AI와 연결하지 못했어요. 잠시 뒤에 다시 시도해 주세요.', err?.message);
  }
}

// 지금 쓰는 AI 로 count 장을 그려 [{ buf, mime }, ...] 를 돌려준다
async function drawImages(prompt, aspect, count) {
  if (PROVIDER === 'openai') return openaiImages(prompt, aspect, count);

  // Gemini: count 번 동시에 부르고, 성공한 그림만 모은다
  const results = await Promise.allSettled(Array.from({ length: count }, () => geminiImage(prompt, aspect)));
  const made = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failed = results.filter((r) => r.status === 'rejected');
  failed.forEach((r) => console.error(`  ⚠️ Gemini 1장 실패: ${r.reason?.detail || r.reason?.message}`));
  if (made.length === 0) throw failed[0].reason; // 모두 실패했으면 첫 번째 이유를 알려 준다
  return made;
}

// ── 5. API 라우트 ───────────────────────────

// [GET] 지금까지 만든 그림 목록 (최신순)
//   ?limit=20 처럼 개수를 줄일 수 있다
app.get('/api/gallery', (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || MAX_GALLERY, 1), MAX_GALLERY);
  res.json({ success: true, data: gallery.slice(0, limit).map(toPublic), total: gallery.length });
});

// [GET] 그림 파일 하나
app.get('/api/images/:id', (req, res) => {
  const img = images.get(req.params.id);
  if (!img) return res.status(404).json({ success: false, message: '그림을 찾을 수 없어요. 서버가 다시 켜졌다면 사라졌을 수 있어요.' });
  res.set('Content-Type', img.mime);
  res.set('Cache-Control', 'public, max-age=31536000, immutable'); // 같은 id 그림은 절대 바뀌지 않는다
  res.send(img.buf);
});

// [POST] 프롬프트로 그림 그리기
//   보내는 값: { prompt: '별이 쏟아지는 겨울 바다', aspect: '1:1', count: 1 }
//   받는 값:   { success: true, data: [ { id, prompt, aspect, model, url, ... } ] }
app.post('/api/imagine', async (req, res) => {
  const problem = validateImagine(req.body);
  if (problem) return res.status(400).json({ success: false, message: problem });

  if (!PROVIDER) {
    return res.status(503).json({ success: false, message: '서버에 그림 AI 키가 없어요. .env 파일에 GEMINI_API_KEY 를 넣고 서버를 다시 켜 주세요.' });
  }
  if (inFlight >= MAX_IN_FLIGHT) {
    return res.status(429).json({ success: false, message: `지금 ${MAX_IN_FLIGHT}개를 그리는 중이에요. 하나가 끝나면 다시 눌러 주세요.` });
  }

  const prompt = req.body.prompt.trim();
  const aspect = req.body.aspect || '1:1';
  const count = req.body.count || 1;

  inFlight++;
  const started = Date.now();
  try {
    const drawn = await drawImages(prompt, aspect, count);
    if (drawn.length === 0) {
      return res.status(502).json({ success: false, message: '그림 AI가 빈 결과를 보냈어요. 다시 시도해 주세요.' });
    }

    const jobId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const made = drawn.map((img) => {
      const id = crypto.randomUUID();
      images.set(id, img);
      return { id, jobId, prompt, aspect, model: MODEL_NAME, createdAt };
    });

    // 새 그림을 맨 앞에 쌓고, 너무 많으면 오래된 그림부터 지운다
    gallery = [...made, ...gallery];
    for (const old of gallery.splice(MAX_GALLERY)) images.delete(old.id);

    console.log(`  🎨 ${made.length}장 완성 (${MODEL_NAME}, ${((Date.now() - started) / 1000).toFixed(1)}초) "${prompt.slice(0, 40)}"`);
    res.status(201).json({ success: true, data: made.map(toPublic) });
  } catch (err) {
    if (err instanceof ImageAIError) {
      console.error(`  ⚠️ 그림 생성 실패: ${err.detail || err.message}`);
      return res.status(err.status).json({ success: false, message: err.message });
    }
    console.error('  ⚠️ 그림 생성 중 알 수 없는 오류:', err);
    res.status(500).json({ success: false, message: '서버에서 문제가 생겼어요.' });
  } finally {
    inFlight--;
  }
});

// [DELETE] 갤러리에서 그림 하나 지우기
app.delete('/api/images/:id', (req, res) => {
  const idx = gallery.findIndex((it) => it.id === req.params.id);
  if (idx < 0) return res.status(404).json({ success: false, message: '지울 그림을 찾을 수 없어요.' });
  const [removed] = gallery.splice(idx, 1);
  images.delete(removed.id);
  res.json({ success: true, data: toPublic(removed) });
});

// 없는 API 주소는 화면 대신 JSON 404 로 알려 준다
app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, message: '없는 API 주소예요.' });
});

// ── 6. 화면 보내기 (SPA fallback, Express 5 문법) ──
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── 7. 에러 처리 ────────────────────────────
app.use((err, _req, res, _next) => {
  // 깨진 JSON 을 보냈을 때
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'JSON 모양이 올바르지 않아요.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: '보낸 내용이 너무 커요.' });
  }
  console.error(err);
  res.status(500).json({ success: false, message: '서버에서 문제가 생겼어요.' });
});

// ── 8. 시작 & 내보내기 ──────────────────────
// 로컬: node server.js 로 켠다 / Vercel: app 을 그대로 가져다 쓴다
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`🌙 꿈결 서버가 켜졌어요 → http://localhost:${PORT}`);
    if (PROVIDER === 'gemini') console.log(`   그림 AI: Gemini ${GEMINI_MODEL} (GEMINI_API_KEY 사용)`);
    else if (PROVIDER === 'openai') console.log(`   그림 AI: OpenAI ${OPENAI_MODEL} — .env 에 GEMINI_API_KEY 를 넣으면 Gemini 로 바뀌어요`);
    else console.log('   ⚠️ 그림 AI 키가 없어요. .env 파일에 GEMINI_API_KEY 를 넣어 주세요.');
  });
}
module.exports = app;
