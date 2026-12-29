'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('./lib/config');
const { q, tx } = require('./lib/db');
const auth = require('./lib/auth');
const render = require('./lib/render');

const app = express();
app.disable('x-powered-by');
const id = () => crypto.randomBytes(9).toString('base64url');
const PUB = path.join(__dirname, 'public');
const kst = (t = Date.now()) => new Date(t + 9 * 36e5).toISOString().slice(0, 10);
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim().slice(0, n);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
  });
  if (!['GET', 'HEAD'].includes(req.method)) { // 다른 사이트에서 보낸 요청 막기
    const o = req.headers.origin;
    let host = null;
    try { host = o && new URL(o).host; } catch { host = '!'; }
    if (host && host !== req.headers.host) return bad(res, '허용되지 않은 요청입니다.', 403);
  }
  next();
});
app.get('/healthz', (req, res) => res.json({ ok: true, ffmpeg: render.status() }));
app.get('/robots.txt', (req, res) => res.type('text').send('User-agent: *\nDisallow: /\n'));

// ── 접속자 통계 (IP 저장 안 함, 관리자·봇 제외) ──
function count(req, res, page) {
  if (auth.has(req, 'admin') || /bot|crawl|spider|slurp|preview|curl|monitor/i.test(req.headers['user-agent'] || 'bot')) return;
  const day = kst();
  if (auth.cookies(req).al_day !== day) {
    auth.setCookie(req, res, 'al_day', day, 86400);
    q('INSERT INTO visits VALUES(?,1) ON CONFLICT(day) DO UPDATE SET n=n+1').run(day);
  }
  q('INSERT INTO pageviews VALUES(?,?,1) ON CONFLICT(day,page) DO UPDATE SET n=n+1').run(day, page);
}
const page = (file, name) => (req, res) => { if (name) count(req, res, name); res.set('Cache-Control', 'no-cache').sendFile(path.join(PUB, file)); };
app.get('/', (req, res) => auth.has(req, 'user') ? page('index.html', '앨범 목록')(req, res) : page('login.html', '들어가기')(req, res));
app.get('/a/:id', (req, res) => auth.has(req, 'user') ? page('index.html', '앨범 정리')(req, res) : res.redirect('/'));
app.get('/admin', page('admin.html'));

const statics = { maxAge: '30d' };
app.use('/fonts/batang', express.static(path.join(__dirname, 'node_modules/@fontsource/gowun-batang'), statics));
app.use('/fonts/pen', express.static(path.join(__dirname, 'node_modules/@fontsource/nanum-pen-script'), statics));
app.use('/fonts/plex', express.static(path.join(__dirname, 'node_modules/@fontsource/ibm-plex-sans-kr'), statics));
app.use('/vendor/heic', express.static(path.join(__dirname, 'node_modules/heic-to/dist/csp'), statics));
app.use('/s', express.static(PUB, { index: false, setHeaders: (r) => r.set('Cache-Control', 'no-cache') }));

const json = express.json({ limit: '200kb' });
// ── 로그인 ──
app.post('/api/login', json, (req, res) => {
  const role = req.body?.admin ? 'admin' : 'user';
  const lock = auth.lockedFor(req, role);
  if (lock) return bad(res, `여러 번 틀려서 잠시 잠겼어요. ${lock}분 뒤에 다시 해 주세요.`, 429);
  const pw = String(req.body?.pw ?? '').slice(0, 100);
  const ok = role === 'admin' ? auth.same(pw, cfg.ADMIN_PASSWORD) : auth.checkPin(pw);
  if (!ok) {
    const left = auth.fail(req, role);
    return bad(res, left ? `번호가 맞지 않아요. ${left}번 더 해 볼 수 있어요.` : '여러 번 틀려서 10분 동안 잠겼어요.', 401);
  }
  auth.clear(req, role); auth.login(req, res, role);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => { auth.setCookie(req, res, 'al_user', '', 0); auth.setCookie(req, res, 'al_admin', '', 0); res.json({ ok: true }); });

// ── 관리자 ──
const admin = express.Router();
admin.use((req, res, next) => auth.has(req, 'admin') ? next() : bad(res, '로그인이 필요합니다.', 401));
admin.get('/stats', (req, res) => {
  const rows = Object.fromEntries(q('SELECT day,n FROM visits').all().map((r) => [r.day, r.n]));
  const days = Array.from({ length: 30 }, (_, i) => kst(Date.now() - (29 - i) * 864e5));
  const month = kst().slice(0, 7);
  const sum = (f) => Object.entries(rows).filter(([d]) => f(d)).reduce((a, [, n]) => a + n, 0);
  const albums = q(`SELECT a.id,a.title,a.created_at,a.deleted_at,
    (SELECT COUNT(*) FROM photos p WHERE p.album_id=a.id AND p.deleted_at IS NULL) photos,
    (SELECT COALESCE(SUM(bytes),0) FROM photos p WHERE p.album_id=a.id)+(SELECT COALESCE(SUM(bytes),0) FROM jobs j WHERE j.album_id=a.id) bytes
    FROM albums a ORDER BY a.created_at DESC`).all();
  let free = null; try { const s = fs.statfsSync(cfg.DATA); free = s.bavail * s.bsize; } catch {}
  res.json({
    today: rows[kst()] || 0, yesterday: rows[kst(Date.now() - 864e5)] || 0, month: sum((d) => d.startsWith(month)), total: sum(() => true),
    days: days.map((d) => ({ d, n: rows[d] || 0 })),
    pages: q('SELECT page, SUM(n) n FROM pageviews GROUP BY page ORDER BY n DESC').all(),
    albums, free, ffmpeg: render.status(),
    jobs: q('SELECT j.id,j.title,j.status,j.progress,j.error,j.seconds,j.bytes,j.created_at FROM jobs j ORDER BY created_at DESC LIMIT 20').all(),
  });
});
admin.post('/pin', json, (req, res) => {
  const pin = String(req.body?.pin ?? '');
  if (!/^\d{6}$/.test(pin)) return bad(res, '숫자 6자리로 정해 주세요.');
  auth.setPin(pin); res.json({ ok: true });
});
app.use('/api/admin', admin);

// ── 여기부터 로그인한 사람만 ──
const api = express.Router();
api.use((req, res, next) => auth.has(req, 'user') ? next() : bad(res, '다시 들어와 주세요.', 401));

const album = (i) => q('SELECT * FROM albums WHERE id=? AND deleted_at IS NULL').get(i);
api.param('album', (req, res, next, v) => (req.album = album(v)) ? next() : bad(res, '앨범을 찾을 수 없어요.', 404));
api.param('chapter', (req, res, next, v) => (req.chapter = q('SELECT * FROM chapters WHERE id=?').get(v)) ? next() : bad(res, '묶음을 찾을 수 없어요.', 404));
api.param('photo', (req, res, next, v) => (req.photo = q('SELECT * FROM photos WHERE id=?').get(v)) ? next() : bad(res, '사진을 찾을 수 없어요.', 404));
api.param('job', (req, res, next, v) => (req.job = q('SELECT * FROM jobs WHERE id=?').get(v)) ? next() : bad(res, '영상을 찾을 수 없어요.', 404));
const photoFile = (p, thumb) => path.join(cfg.DATA, 'photos', `${p.id}${thumb ? '.t' : ''}.jpg`);

api.get('/albums', (req, res) => {
  const list = q('SELECT id,title,subtitle,created_at,deleted_at FROM albums ORDER BY created_at DESC').all().map((a) => ({
    ...a,
    count: q('SELECT COUNT(*) n FROM photos WHERE album_id=? AND deleted_at IS NULL').get(a.id).n,
    covers: q('SELECT id,v FROM photos WHERE album_id=? AND deleted_at IS NULL ORDER BY chapter_id IS NULL, pos LIMIT 3').all(a.id),
    video: q("SELECT id FROM jobs WHERE album_id=? AND status='done' ORDER BY created_at DESC LIMIT 1").get(a.id)?.id,
  }));
  res.json({ albums: list.filter((a) => !a.deleted_at), deleted: list.filter((a) => a.deleted_at) });
});
api.post('/albums', json, (req, res) => {
  const title = str(req.body?.title, 40);
  if (!title) return bad(res, '여행 이름을 적어 주세요.');
  const a = id();
  q('INSERT INTO albums(id,title,subtitle,created_at) VALUES(?,?,?,?)').run(a, title, str(req.body?.subtitle, 60), Date.now());
  res.json({ id: a });
});
api.get('/albums/:album', (req, res) => {
  const a = req.album;
  res.json({
    ...a, settings: JSON.parse(a.settings),
    chapters: q('SELECT id,kind,title,date_text FROM chapters WHERE album_id=? ORDER BY pos').all(a.id),
    photos: q('SELECT id,chapter_id,note,taken_at,name,w,h,v FROM photos WHERE album_id=? AND deleted_at IS NULL ORDER BY pos,created_at').all(a.id),
    trash: q('SELECT id,v FROM photos WHERE album_id=? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC').all(a.id),
    jobs: jobs(a.id),
  });
});
api.patch('/albums/:album', json, (req, res) => {
  const b = req.body || {}, a = req.album;
  const title = b.title === undefined ? a.title : str(b.title, 40) || a.title;
  const settings = b.settings && typeof b.settings === 'object' ? JSON.stringify(b.settings) : a.settings;
  if (settings.length > 5000) return bad(res, '설정이 너무 길어요.');
  q('UPDATE albums SET title=?,subtitle=?,settings=? WHERE id=?').run(title, b.subtitle === undefined ? a.subtitle : str(b.subtitle, 60), settings, a.id);
  res.json({ ok: true });
});
api.delete('/albums/:album', (req, res) => { q('UPDATE albums SET deleted_at=? WHERE id=?').run(Date.now(), req.album.id); res.json({ ok: true }); });
api.post('/albums-restore/:id', (req, res) => { q('UPDATE albums SET deleted_at=NULL WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// 묶음
const KINDS = ['place', 'time', 'theme'];
api.post('/albums/:album/chapters', json, (req, res) => {
  const title = str(req.body?.title, 30);
  if (!title) return bad(res, '묶음 이름을 적어 주세요.');
  const c = { id: id(), kind: KINDS.includes(req.body.kind) ? req.body.kind : 'place', title, date_text: str(req.body.date_text, 30) };
  const pos = q('SELECT COALESCE(MAX(pos),0)+1 n FROM chapters WHERE album_id=?').get(req.album.id).n;
  q('INSERT INTO chapters(id,album_id,kind,title,date_text,pos) VALUES(?,?,?,?,?,?)').run(c.id, req.album.id, c.kind, c.title, c.date_text, pos);
  res.json(c);
});
api.patch('/chapters/:chapter', json, (req, res) => {
  const b = req.body || {}, c = req.chapter;
  q('UPDATE chapters SET title=?,date_text=?,kind=? WHERE id=?').run(
    b.title === undefined ? c.title : str(b.title, 30) || c.title, b.date_text === undefined ? c.date_text : str(b.date_text, 30),
    KINDS.includes(b.kind) ? b.kind : c.kind, c.id);
  res.json({ ok: true });
});
api.delete('/chapters/:chapter', (req, res) => { q('DELETE FROM chapters WHERE id=?').run(req.chapter.id); res.json({ ok: true }); });
api.post('/albums/:album/chapter-order', json, (req, res) => {
  tx(() => (Array.isArray(req.body?.ids) ? req.body.ids : []).slice(0, 500).forEach((c, i) => q('UPDATE chapters SET pos=? WHERE id=? AND album_id=?').run(i, String(c), req.album.id)));
  res.json({ ok: true });
});
// 한 묶음(또는 안 넣은 사진)의 사진 순서를 통째로 정한다 = 옮기기 + 순서 바꾸기
api.post('/albums/:album/arrange', json, (req, res) => {
  const ch = req.body?.chapter_id || null;
  if (ch && !q('SELECT 1 FROM chapters WHERE id=? AND album_id=?').get(String(ch), req.album.id)) return bad(res, '묶음을 찾을 수 없어요.', 404);
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 5000) : [];
  tx(() => ids.forEach((p, i) => q('UPDATE photos SET chapter_id=?,pos=? WHERE id=? AND album_id=?').run(ch, i, String(p), req.album.id)));
  res.json({ ok: true });
});

// 사진: 본문 = [작은 그림 길이 4바이트][작은 그림][큰 그림]
const raw = express.raw({ type: 'application/octet-stream', limit: '30mb' });
const isJpg = (b) => b.length > 100 && b[0] === 0xff && b[1] === 0xd8;
function savePhoto(req, res, pid) {
  const b = req.body;
  if (!Buffer.isBuffer(b) || b.length < 200) { bad(res, '사진이 비어 있어요.'); return null; }
  const n = b.readUInt32BE(0), t = b.subarray(4, 4 + n), f = b.subarray(4 + n);
  const w = Number(req.query.w), h = Number(req.query.h);
  if (!isJpg(t) || !isJpg(f) || !(w > 0 && w < 9000 && h > 0 && h < 9000)) { bad(res, '사진 파일이 아니에요.'); return null; }
  fs.writeFileSync(photoFile({ id: pid }, true), t);
  fs.writeFileSync(photoFile({ id: pid }), f);
  return { w: Math.round(w), h: Math.round(h), bytes: b.length };
}
api.post('/albums/:album/photos', raw, (req, res) => {
  const pid = id();
  const s = savePhoto(req, res, pid); if (!s) return;
  const ch = q('SELECT id FROM chapters WHERE id=? AND album_id=?').get(String(req.query.chapter || ''), req.album.id)?.id || null;
  const taken = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(req.query.taken || '') ? req.query.taken : null;
  const pos = q('SELECT COALESCE(MAX(pos),0)+1 n FROM photos WHERE album_id=? AND chapter_id IS ?').get(req.album.id, ch).n;
  q('INSERT INTO photos(id,album_id,chapter_id,pos,taken_at,name,w,h,bytes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(pid, req.album.id, ch, pos, taken, str(req.query.name, 120), s.w, s.h, s.bytes, Date.now());
  res.json({ id: pid, chapter_id: ch, note: '', taken_at: taken, name: str(req.query.name, 120), w: s.w, h: s.h, v: 1 });
});
api.put('/photos/:photo', raw, (req, res) => { // 돌린 사진으로 바꾸기
  const s = savePhoto(req, res, req.photo.id); if (!s) return;
  q('UPDATE photos SET w=?,h=?,bytes=?,v=v+1 WHERE id=?').run(s.w, s.h, s.bytes, req.photo.id);
  res.json({ w: s.w, h: s.h, v: req.photo.v + 1 });
});
api.patch('/photos/:photo', json, (req, res) => { q('UPDATE photos SET note=? WHERE id=?').run(str(req.body?.note, 80), req.photo.id); res.json({ ok: true }); });
api.post('/albums/:album/photos-delete', json, (req, res) => {
  const at = req.body?.restore ? null : Date.now();
  tx(() => (req.body?.ids || []).slice(0, 5000).forEach((p) => q('UPDATE photos SET deleted_at=? WHERE id=? AND album_id=?').run(at, String(p), req.album.id)));
  res.json({ ok: true });
});
const cached = { headers: { 'Cache-Control': 'private, max-age=31536000, immutable' } };
api.get('/photos/:photo/thumb', (req, res) => res.sendFile(photoFile(req.photo, true), cached));
api.get('/photos/:photo/full', (req, res) => res.sendFile(photoFile(req.photo), cached));

// 음악
const BUILTIN = JSON.parse(fs.readFileSync(path.join(__dirname, 'music/list.json'), 'utf8'));
const musicPath = (m) => {
  const b = BUILTIN.find((x) => x.id === m);
  if (b) return path.join(__dirname, 'music', b.file);
  const r = q('SELECT file FROM music WHERE id=?').get(String(m));
  return r ? path.join(cfg.DATA, 'music', r.file) : null;
};
api.get('/music', (req, res) => res.json([...BUILTIN.map(({ id, name }) => ({ id, name })), ...q('SELECT id,name FROM music ORDER BY created_at DESC').all().map((m) => ({ ...m, mine: true }))]));
api.get('/music/:id/file', (req, res) => { const f = musicPath(req.params.id); f ? res.sendFile(f) : bad(res, '음악이 없어요.', 404); });
api.post('/music', express.raw({ type: 'application/octet-stream', limit: '90mb' }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.length < 1000) return bad(res, '음악 파일이 비어 있어요.');
  const m = id(), tmp = path.join(cfg.DATA, 'music', `${m}.tmp`), out = `${m}.mp3`;
  fs.writeFileSync(tmp, req.body);
  try { await render.toMp3(tmp, path.join(cfg.DATA, 'music', out)); } catch {
    fs.rmSync(path.join(cfg.DATA, 'music', out), { force: true });
    return bad(res, '이 파일은 음악으로 읽을 수 없어요. MP3 파일을 골라 주세요.');
  } finally { fs.rmSync(tmp, { force: true }); }
  const name = str(req.query.name, 60).replace(/\.[a-z0-9]{2,4}$/i, '') || '내 음악';
  q('INSERT INTO music VALUES(?,?,?,?)').run(m, name, out, Date.now());
  res.json({ id: m, name, mine: true });
});
api.delete('/music/:id', (req, res) => {
  const r = q('SELECT file FROM music WHERE id=?').get(req.params.id);
  if (r) {
    const f = path.join(cfg.DATA, 'music', r.file);
    if (q("SELECT spec FROM jobs WHERE status IN ('uploading','queued','encoding')").all().some((j) => JSON.parse(j.spec).music === f)) return bad(res, '지금 이 음악으로 영상을 만들고 있어요. 끝난 뒤에 지워 주세요.', 409);
    q('DELETE FROM music WHERE id=?').run(req.params.id); fs.rmSync(f, { force: true });
  }
  res.json({ ok: true });
});

// 영상
const jobs = (a) => q("SELECT id,status,progress,error,title,seconds,bytes,created_at FROM jobs WHERE album_id=? AND status<>'uploading' ORDER BY created_at DESC").all(a);
api.get('/albums/:album/jobs', (req, res) => res.json(jobs(req.album.id)));
api.post('/albums/:album/jobs', json, (req, res) => {
  const b = req.body || {}, d = b.durations;
  if (render.status() === false) return bad(res, '서버에 영상 변환기가 설치되지 않았어요. 관리자에게 알려 주세요.', 503);
  if (!Array.isArray(d) || !d.length || d.length > 3000 || !d.every((x) => typeof x === 'number' && x >= 2 && x <= 20)) return bad(res, '영상으로 만들 사진이 없어요.');
  const music = b.music ? musicPath(b.music) : null;
  if (b.music && !music) return bad(res, '고른 음악을 찾을 수 없어요. 다시 골라 주세요.');
  for (const j of q("SELECT id FROM jobs WHERE album_id=? AND status='uploading'").all(req.album.id)) render.removeJob(j.id);
  const j = id();
  fs.mkdirSync(render.jobDir(j), { recursive: true });
  q("INSERT INTO jobs(id,album_id,status,spec,title,created_at) VALUES(?,?,'uploading',?,?,?)")
    .run(j, req.album.id, JSON.stringify({ durations: d, transition: b.transition === 'fade' ? 'fade' : 'cut', music }), req.album.title, Date.now());
  res.json({ id: j });
});
api.put('/jobs/:job/slides/:n', raw, (req, res) => {
  const n = Number(req.params.n);
  if (req.job.status !== 'uploading' || !Number.isInteger(n) || n < 0 || n >= JSON.parse(req.job.spec).durations.length || !isJpg(req.body)) return bad(res, '장면을 받을 수 없어요.');
  fs.writeFileSync(render.slideFile(req.job.id, n), req.body);
  res.json({ ok: true });
});
api.post('/jobs/:job/start', (req, res) => {
  if (req.job.status !== 'uploading') return bad(res, '이미 시작했어요.');
  const N = JSON.parse(req.job.spec).durations.length;
  for (let i = 0; i < N; i++) if (!fs.existsSync(render.slideFile(req.job.id, i))) return bad(res, '장면이 덜 올라왔어요. 다시 만들어 주세요.');
  q("UPDATE jobs SET status='queued' WHERE id=?").run(req.job.id);
  render.tick(); res.json({ ok: true });
});
api.delete('/jobs/:job', (req, res) => { render.removeJob(req.job.id); res.json({ ok: true }); });
const fileName = (t) => (t.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().replace(/[. ]+$/, '') || '여행 영상') + '.mp4';
api.get('/jobs/:job/video', (req, res) => {
  if (req.job.status !== 'done') return bad(res, '아직 만드는 중이에요.', 404);
  req.query.download ? res.download(render.videoFile(req.job.id), fileName(req.job.title)) : res.sendFile(render.videoFile(req.job.id));
});
app.use('/api', api);

app.use((req, res) => req.path.startsWith('/api') ? bad(res, '없는 주소예요.', 404) : res.status(404).type('text').send('없는 페이지예요.'));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.too.large') return bad(res, '파일이 너무 커요.', 413);
  const code = err.status || 500;
  if (code >= 500) console.error('[오류]', req.method, req.path, err);
  bad(res, code >= 500 ? '서버에 문제가 생겼어요. 잠시 뒤 다시 해 주세요.' : '요청을 처리할 수 없어요.', code);
});

// 지운 지 30일 지난 것은 완전히 정리
function cleanup() {
  const old = Date.now() - 30 * 864e5;
  const rm = (p) => { fs.rmSync(photoFile(p), { force: true }); fs.rmSync(photoFile(p, true), { force: true }); };
  for (const a of q('SELECT id FROM albums WHERE deleted_at<?').all(old)) {
    q('SELECT id FROM photos WHERE album_id=?').all(a.id).forEach(rm);
    q('SELECT id FROM jobs WHERE album_id=?').all(a.id).forEach((j) => render.removeJob(j.id));
    q('DELETE FROM albums WHERE id=?').run(a.id);
  }
  for (const p of q('SELECT id FROM photos WHERE deleted_at<?').all(old)) { rm(p); q('DELETE FROM photos WHERE id=?').run(p.id); }
  render.sweep();
}
cleanup(); setInterval(cleanup, 6 * 36e5).unref();
render.tick(); // 재시작 전에 만들던 영상 이어서 만들기

app.listen(cfg.PORT, () => console.log(`[여행 사진첩] http://localhost:${cfg.PORT}  (관리자: /admin, 번호와 비밀번호는 .env 파일)`));
