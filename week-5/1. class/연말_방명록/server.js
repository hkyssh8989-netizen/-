// ============================================================
// 연말 방명록 서버
// 같은 폴더의 데모데이터.txt를 읽고, 새 인사를 그 파일에 저장한다.
// ============================================================

// ── Module imports ───────────────────────────────────────────
const express = require('express');
const fs = require('fs/promises');
const path = require('path');

// ── App init & config ────────────────────────────────────────
const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, '데모데이터.txt');

// txt에 적는 한글 이름 → 화면(index.html)이 쓰는 값
const KINDS = { 고마움: 'thanks', 응원: 'cheer', '새해 소망': 'wish', 안부: 'hello' };
const DECOS = { 트리: 'tree', 촛불: 'candle', 고양이: 'cat', 눈사람: 'snowman' };
const ROOMS_PER_FLOOR = 6;
const MAX_FLOOR = 30;
const NAME_MAX = 12;
const MESSAGE_MAX = 120;
const UNIT_MS = { 분: 60000, 시간: 3600000, 일: 86400000 };

// ── txt 해석 ─────────────────────────────────────────────────
// "303호" → 창문 번호 14 (1층 1호가 0번)
function parseRoom(text = '') {
  const match = text.match(/^(\d{1,2})0([1-6])호$/);
  if (!match) return null;
  const floor = Number(match[1]);
  if (floor < 1 || floor > MAX_FLOOR) return null;
  return (floor - 1) * ROOMS_PER_FLOOR + Number(match[2]) - 1;
}

// "2시간 전" 또는 "2026-12-26 15:10:00" → 시각
function parseTime(text = '') {
  if (text === '방금') return Date.now();
  const date = text.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (date) {
    const [, y, mo, d, h, mi, s = 0] = date.map((v) => (v === undefined ? undefined : Number(v)));
    return new Date(y, mo - 1, d, h, mi, s).getTime();
  }
  const match = text.match(/^(\d+)\s*(분|시간|일)\s*전$/);
  return match ? Date.now() - Number(match[1]) * UNIT_MS[match[2]] : null;
}

function parseBlock(block) {
  const [firstLine, ...lines] = block.trim().split('\n');
  const fields = {};
  // "인사:"는 마지막 항목이라 그 뒤의 줄은 모두 인사 내용이다
  const messageAt = lines.findIndex((line) => line.startsWith('인사:'));
  const head = messageAt < 0 ? lines : lines.slice(0, messageAt);
  head.forEach((line) => {
    const colon = line.indexOf(':');
    if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  });

  const name = firstLine.replace(/^\[\d+\]/, '').trim();
  const message = messageAt < 0 ? '' : lines.slice(messageAt).join('\n').slice('인사:'.length).trim();
  const room = parseRoom(fields['창문']);
  const createdAt = parseTime(fields['남긴 때']);
  const kind = KINDS[fields['종류']];
  const deco = DECOS[fields['장식']];
  const warmth = /^\d+$/.test(fields['온기'] || '') ? Number(fields['온기']) : null;

  const wrong = [
    [!name, '이름'], [room === null, '창문'], [!kind, '종류'], [!deco, '장식'],
    [createdAt === null, '남긴 때'], [warmth === null, '온기'], [!message, '인사'],
  ].filter(([bad]) => bad).map(([, label]) => label);

  return { label: firstLine.trim(), wrong, entry: { id: `txt-${room}-${name}`, room, name, message, kind, deco, warmth, createdAt } };
}

const splitBlocks = (text) => text.split(/^(?=\[\d+\])/m);
const isBlock = (part) => /^\[\d+\]/.test(part);
const cleanText = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

function parseEntries(text) {
  const blocks = splitBlocks(cleanText(text)).filter(isBlock);
  const entries = [];
  const skipped = []; // 형식이 틀린 인사는 건너뛰고 이유를 알려 준다
  const rooms = new Set();
  blocks.map(parseBlock).forEach(({ label, wrong, entry }) => {
    if (wrong.length) skipped.push(`${label}: ${wrong.join(', ')} 확인 필요`);
    else if (rooms.has(entry.room)) skipped.push(`${label}: 다른 인사와 창문이 겹침`);
    else { rooms.add(entry.room); entries.push(entry); }
  });
  return { entries, skipped };
}

// ── txt 쓰기 ─────────────────────────────────────────────────
const nameOf = (table, value) => Object.keys(table).find((key) => table[key] === value);
const pad = (n) => String(n).padStart(2, '0');

function formatTime(time) {
  const d = new Date(time);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// 화면에서 온 값을 검사한다. 틀리면 message, 맞으면 entry를 돌려준다
function readInput(body) {
  const { name, message, kind, deco, room, createdAt } = body || {};
  if (typeof name !== 'string' || typeof message !== 'string') return { message: '이름과 인사를 적어 주세요.' };
  const entry = {
    name: name.replace(/\s+/g, ' ').trim(),
    message: message.replace(/\r\n?/g, '\n').trim(),
    kind, deco, room, warmth: 0,
    // 브라우저에만 있던 예전 인사를 옮길 때는 원래 쓴 시각을 지킨다
    createdAt: Number.isInteger(createdAt) && createdAt > 0 && createdAt <= Date.now() ? createdAt : Date.now(),
  };
  if (!entry.name || entry.name.length > NAME_MAX) return { message: `이름은 1~${NAME_MAX}자로 적어 주세요.` };
  if (!entry.message || entry.message.length > MESSAGE_MAX) return { message: `인사는 1~${MESSAGE_MAX}자로 적어 주세요.` };
  if (!nameOf(KINDS, kind) || !nameOf(DECOS, deco)) return { message: '인사 종류와 장식을 골라 주세요.' };
  if (!Number.isInteger(room) || room < 0 || room >= MAX_FLOOR * ROOMS_PER_FLOOR) return { message: '없는 창문이에요.' };
  return { entry: { id: `txt-${room}-${entry.name}`, ...entry } };
}

function formatBlock(number, entry, eol) {
  return [
    `[${number}] ${entry.name}`,
    `창문: ${Math.floor(entry.room / ROOMS_PER_FLOOR) + 1}0${(entry.room % ROOMS_PER_FLOOR) + 1}호`,
    `종류: ${nameOf(KINDS, entry.kind)}`,
    `장식: ${nameOf(DECOS, entry.deco)}`,
    `남긴 때: ${formatTime(entry.createdAt)}`,
    `온기: ${entry.warmth}`,
    // 내용의 줄이 "[3]"처럼 시작하면 새 인사로 읽히므로 앞에 빈칸을 둔다
    `인사: ${entry.message.replace(/^\[/gm, ' [').trim().split('\n').join(eol)}`,
    '',
  ].join(eol);
}

// 동시에 들어온 저장 요청이 서로 덮어쓰지 않도록 한 번에 하나씩 처리한다
let queue = Promise.resolve();
const oneAtATime = (task) => {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
};

function sendFileError(res, err, action) {
  console.error(err);
  const missing = err.code === 'ENOENT';
  res.status(missing ? 404 : 500).json({
    success: false,
    message: missing ? '데모데이터.txt 파일을 찾을 수 없어요.' : `데모데이터.txt${action} 못했어요.`,
  });
}

// ── Middleware ───────────────────────────────────────────────
app.use(express.json());
app.use(express.static(__dirname));

// ── API routes ───────────────────────────────────────────────
// 요청마다 파일을 새로 읽으므로, txt를 고치고 새로고침하면 바로 보인다
app.get('/api/entries', async (_req, res) => {
  try {
    const data = parseEntries(await fs.readFile(DATA_FILE, 'utf8'));
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (err) {
    sendFileError(res, err, '를 읽지');
  }
});

// 새 인사를 txt 맨 끝에 덧붙인다
app.post('/api/entries', async (req, res) => {
  const { entry, message } = readInput(req.body);
  if (!entry) return res.status(400).json({ success: false, message });
  try {
    const saved = await oneAtATime(async () => {
      const text = await fs.readFile(DATA_FILE, 'utf8');
      if (parseEntries(text).entries.some((e) => e.room === entry.room)) return false;
      const eol = text.includes('\r\n') || !text.includes('\n') ? '\r\n' : '\n';
      const numbers = splitBlocks(cleanText(text)).filter(isBlock).map((b) => Number(b.match(/\d+/)[0]));
      const gap = text.endsWith(eol + eol) ? '' : text.endsWith(eol) ? eol : eol + eol;
      await fs.appendFile(DATA_FILE, gap + formatBlock(Math.max(0, ...numbers) + 1, entry, eol));
      return true;
    });
    if (!saved) return res.status(409).json({ success: false, message: '그 사이 다른 인사가 들어온 창문이에요. 다른 창문을 골라 주세요.' });
    res.status(201).json({ success: true, data: entry });
  } catch (err) {
    sendFileError(res, err, '에 저장하지');
  }
});

// txt에서 해당 인사만 빼고 나머지는 그대로 둔다
app.delete('/api/entries/:id', async (req, res) => {
  try {
    const removed = await oneAtATime(async () => {
      const text = await fs.readFile(DATA_FILE, 'utf8');
      const parts = splitBlocks(text);
      const index = parts.findIndex((part) => {
        if (!isBlock(part)) return false;
        const { wrong, entry } = parseBlock(cleanText(part));
        return !wrong.length && entry.id === req.params.id;
      });
      if (index < 0) return false;
      parts.splice(index, 1);
      await fs.writeFile(DATA_FILE, parts.join(''));
      return true;
    });
    if (!removed) return res.status(404).json({ success: false, message: '이미 지워진 인사예요.' });
    res.json({ success: true, data: { id: req.params.id } });
  } catch (err) {
    sendFileError(res, err, '에서 지우지');
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, message: '없는 API 주소예요.' });
});

// ── SPA fallback (Express 5 문법) ────────────────────────────
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Error handler ────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ success: false, message: '잘못된 요청이에요.' });
  }
  console.error(err);
  res.status(500).json({ success: false, message: '서버에서 문제가 생겼어요.' });
});

// ── Startup & export ─────────────────────────────────────────
if (require.main === module) {
  app.listen(PORT, '127.0.0.1', (err) => {
    if (err) throw err;
    console.log(`방명록 서버: http://localhost:${PORT}`);
  });
}
module.exports = app;
