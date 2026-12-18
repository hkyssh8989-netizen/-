// ========================================
// 💬 도란도란 서버 (server.js)
// ----------------------------------------
// 하는 일
//   1. 채팅 화면(index.html)을 브라우저에 보내 준다
//   2. POST /api/chat 으로 대화를 받아 Claude 에게 대신 물어보고,
//      답장을 { reply: '...' } 모양으로 돌려준다
//   비밀 키는 서버에만 있고, 브라우저로는 절대 보내지 않는다.
//
// 처음 한 번:  npm install
// 켜는 법:     node server.js   →  http://localhost:3000
// ========================================

// ── 1. 모듈 ─────────────────────────────────
const express = require('express');
const path = require('node:path');
const Anthropic = require('@anthropic-ai/sdk').default;

// ── 2. 앱 & 설정 ────────────────────────────
const app = express();
const PORT = process.env.PORT || 3000;

// 비밀 키는 .env 파일에서 읽는다 (이 폴더 → 프로젝트 맨 위 폴더 순서로 찾는다)
//   ANTHROPIC_API_KEY=sk-ant-...
// Vercel 에서는 .env 대신 프로젝트 설정의 Environment Variables 에 넣는다.
for (const file of [path.join(__dirname, '.env'), path.join(__dirname, '..', '.env')]) {
  try { process.loadEnvFile(file); } catch {}
}
// 복사하다 붙은 공백·줄바꿈 때문에 키가 틀리는 일을 막는다
if (process.env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY.trim();

const MODEL = 'claude-opus-5-5';
const SYSTEM_PROMPT = `너는 "도란도란"이라는 이름의 다정한 대화 친구야.
- 사용자가 쓴 언어로 답해. 기본은 한국어 존댓말이고, 친근하고 따뜻한 말투를 써.
- 채팅 화면이라 답은 짧고 읽기 쉽게 써. 꼭 필요할 때만 길게 써.
- 화면은 마크다운(굵게, 목록, 표, 코드 블록, 인용)을 그릴 수 있어.
- 모르는 것은 모른다고 말하고, 지어내지 마.`;

// ANTHROPIC_API_KEY 를 저절로 읽는다
const claude = new Anthropic();

// ── 3. 인메모리 저장소 ───────────────────────
// 서버가 켜진 동안만 기억한다 (다시 켜면 0부터)
const stats = { startedAt: new Date().toISOString(), chats: 0, errors: 0 };

// ── 4. 미들웨어 ─────────────────────────────
// 들어온 요청을 터미널에 한 줄씩 남긴다
app.use((req, _res, next) => {
  console.log(`${new Date().toLocaleTimeString('ko-KR')}  ${req.method} ${req.path}`);
  next();
});
// POST 로 온 JSON 을 req.body 로 읽는다 (100KB 까지만)
app.use(express.json({ limit: '100kb' }));
// ⚠️ express.static(__dirname) 은 쓰지 않는다:
//    그러면 server.js·package.json·node_modules 까지 브라우저로 열려 버린다.
//    이 앱의 화면 파일은 index.html 하나라서 맨 아래에서 그것만 보내 준다.

// ── 도우미 ──────────────────────────────────
// 브라우저가 보낸 대화가 올바른 모양인지 검사한다
//   { messages: [{ role: 'user' | 'assistant', content: '...' }, ...] }  (마지막은 user)
function checkMessages(body) {
  const list = body && body.messages;
  if (!Array.isArray(list) || list.length === 0 || list.length > 100) return null;
  const clean = [];
  for (const m of list) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string' || !m.content.trim()) return null;
    clean.push({ role: m.role, content: m.content.slice(0, 4000) });
  }
  if (clean[clean.length - 1].role !== 'user') return null;
  return clean;
}

// Claude 오류를 알아보기 쉬운 말과 상태 코드로 바꾼다 (구체적인 것부터 차례로 확인)
//   ※ 404·405·501 은 쓰지 않는다: 화면이 그 코드를 '서버 없음 → 연습 모드'로 읽기 때문
function friendlyError(err) {
  const detail = err?.error?.error?.message || err?.message || '';
  if (err instanceof Anthropic.CredentialsError) {
    return { status: 503, message: '서버에 Claude 키가 없어요. .env 에 ANTHROPIC_API_KEY=sk-ant-... 를 넣고 서버를 다시 켜 주세요.' };
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return { status: 503, message: 'Claude 가 키를 받아 주지 않았어요. .env 의 ANTHROPIC_API_KEY 가 sk-ant- 로 시작하는 Claude 키인지 확인해 주세요.' };
  }
  if (err instanceof Anthropic.PermissionDeniedError) return { status: 503, message: '이 키로는 이 모델을 쓸 권한이 없어요.' };
  if (err instanceof Anthropic.RateLimitError) return { status: 429, message: '요청이 너무 많아요. 잠시 뒤 다시 보내 주세요.' };
  if (err instanceof Anthropic.BadRequestError) return { status: 502, message: `Claude 가 요청을 받지 않았어요: ${detail}` };
  if (err instanceof Anthropic.APIConnectionError) return { status: 502, message: 'Claude 에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.' };
  if (err instanceof Anthropic.APIError) return { status: 502, message: `Claude 쪽에서 오류가 났어요 (${err.status}). 잠시 뒤 다시 시도해 주세요.` };
  return { status: 500, message: '서버에서 문제가 생겼어요.' };
}

// ── 5. API 라우트 ───────────────────────────
// GET /api/health  서버가 살아 있는지 확인 (키 자체는 절대 보내지 않는다)
app.get('/api/health', (_req, res) => {
  res.json({
    success: true,
    data: { name: '도란도란 서버', model: MODEL, hasKey: Boolean(process.env.ANTHROPIC_API_KEY), ...stats },
  });
});

// POST /api/chat  대화를 받아 Claude 에게 대신 물어본다
//   보내는 것: { messages: [{ role, content }] }
//   돌려주는 것: { success: true, reply: '답장' }  /  { success: false, error: '설명' }
app.post('/api/chat', async (req, res) => {
  const messages = checkMessages(req.body);
  if (!messages) {
    return res.status(400).json({ success: false, error: '대화 내용이 올바르지 않아요.' });
  }

  // 화면에서 '멈추기'를 누르면 Claude 에게 보낸 요청도 같이 멈춘다
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });

  try {
    const response = await claude.beta.messages.create(
      {
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM_PROMPT,
        output_config: { effort: 'low' }, // 채팅은 빠른 답이 중요해서 low (Opus 5.5 기본값은 medium)
        // Claude 가 안전 문제로 답을 거절하면, 알맞은 다른 모델이 이어서 답하게 한다
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        messages,
      },
      { signal: controller.signal },
    );

    if (response.stop_reason === 'refusal') {
      stats.errors++;
      return res.status(422).json({ success: false, error: '이 질문에는 답할 수 없어요. 다른 질문을 해 주세요.' });
    }

    let reply = response.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('')
      .trim();
    if (response.stop_reason === 'max_tokens') reply += '\n\n_(답장이 너무 길어서 여기서 끊겼어요.)_';

    stats.chats++;
    console.log(`   ↳ ${response.model} · 입력 ${response.usage.input_tokens} / 출력 ${response.usage.output_tokens} 토큰`);
    res.json({ success: true, reply });
  } catch (err) {
    if (controller.signal.aborted || err instanceof Anthropic.APIUserAbortError) {
      console.log('   ↳ 사용자가 답장을 멈췄어요');
      return;
    }
    stats.errors++;
    const { status, message } = friendlyError(err);
    console.error(`   ↳ 오류 ${status}: ${err.message}`);
    res.status(status).json({ success: false, error: message });
  }
});

// 없는 API 주소
app.all('/api/{*splat}', (_req, res) => {
  res.status(404).json({ success: false, error: '없는 주소예요.' });
});

// ── 6. 화면 (SPA fallback, Express 5 문법) ───
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── 7. 에러 처리 ────────────────────────────
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ success: false, error: 'JSON 형식이 아니에요.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ success: false, error: '너무 긴 요청이에요.' });
  console.error(err);
  res.status(500).json({ success: false, error: '서버에서 문제가 생겼어요.' });
});

// ── 8. 시작 & 내보내기 ───────────────────────
// 내 컴퓨터: node server.js 로 켠다 / Vercel: 아래 module.exports 를 가져다 쓴다
if (require.main === module) {
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`💬 도란도란 서버가 켜졌어요 → http://localhost:${PORT}`);
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) {
      console.log('   ⚠️  .env 에 ANTHROPIC_API_KEY 가 없어요. 화면은 열리지만, 답장 대신 "키가 없어요" 안내가 나와요.');
    } else if (!key.startsWith('sk-ant-')) {
      console.log('   ⚠️  ANTHROPIC_API_KEY 가 sk-ant- 로 시작하지 않아요. Claude 키가 맞는지 확인해 주세요.');
    } else {
      console.log(`   🧠 Claude(${MODEL}) 와 이야기할 준비가 됐어요`);
    }
  });
}
module.exports = app;
