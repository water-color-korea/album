'use strict';
// 장면 그림(JPG) 여러 장 → TV용 MP4. 한 번에 하나씩 차례로 만든다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const cfg = require('./config');
const { q } = require('./db');

const FPS = 30, FADE = 0.8;
let FFMPEG = cfg.FFMPEG;
if (!FFMPEG) { try { const p = require('ffmpeg-static'); if (p && fs.existsSync(p)) FFMPEG = p; } catch {} }
if (!FFMPEG) FFMPEG = 'ffmpeg';

const jobDir = (id) => path.join(cfg.DATA, 'jobs', id);
const videoFile = (id) => path.join(cfg.DATA, 'videos', `${id}.mp4`);
const slideFile = (id, n) => path.join(jobDir(id), `s${String(n).padStart(5, '0')}.jpg`);
let current = null; // { id, procs:Set, cancelled }

function run(args, ctx) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { windowsHide: true });
    ctx?.procs.add(p);
    let err = '';
    p.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
    // 다른 사이트들이 느려지지 않게 낮은 우선순위로
    try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    p.on('error', (e) => { ctx?.procs.delete(p); reject(e); });
    p.on('close', (c) => {
      ctx?.procs.delete(p);
      if (ctx?.cancelled) return reject(new Error('cancelled'));
      c === 0 ? resolve() : reject(new Error(err || `ffmpeg 종료 코드 ${c}`));
    });
  });
}

const still = (i, sec) =>
  `[${i}:v]scale=1920:1080:in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,setsar=1,format=yuv420p,` +
  `loop=loop=-1:size=1:start=0,setpts=N/${FPS}/TB,trim=duration=${sec},fps=${FPS}`;

function segmentArgs(id, n, spec) {
  const sec = spec.durations[n], last = n === spec.durations.length - 1;
  const fade = spec.transition === 'fade' && n > 0;
  const pic = (i) => ['-framerate', String(FPS), '-i', slideFile(id, i)];
  const inputs = fade ? [...pic(n - 1), ...pic(n)] : pic(n);
  let f = fade
    ? `${still(0, FADE)}[a];${still(1, sec)}[b];[a][b]xfade=transition=fade:duration=${FADE}:offset=0`
    : still(0, sec);
  if (n === 0) f += ',fade=t=in:st=0:d=1';
  if (last) f += `,fade=t=out:st=${(sec - 1.5).toFixed(2)}:d=1.5`;
  return [...inputs, '-filter_complex', `${f},format=yuv420p[v]`, '-map', '[v]', '-r', String(FPS), '-frames:v', String(Math.round(sec * FPS)),
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '19', '-maxrate', '12M', '-bufsize', '18M',
    '-profile:v', 'high', '-level', '4.0', '-bf', '0', '-g', '60', '-threads', '3',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-video_track_timescale', '30000', path.join(jobDir(id), `v${n}.mp4`)];
}

async function encode(job) {
  const ctx = current = { id: job.id, procs: new Set(), cancelled: false };
  const spec = JSON.parse(job.spec), dir = jobDir(job.id), N = spec.durations.length;
  q("UPDATE jobs SET status='encoding', progress=0, error=NULL WHERE id=?").run(job.id);
  try {
    let next = 0, done = 0;
    const worker = async () => {
      while (next < N && !ctx.cancelled) {
        const n = next++;
        await run(segmentArgs(job.id, n, spec), ctx);
        q('UPDATE jobs SET progress=? WHERE id=?').run(++done / N * 0.93, job.id);
      }
    };
    await Promise.all([worker(), worker()]);
    if (ctx.cancelled) throw new Error('cancelled');
    fs.writeFileSync(path.join(dir, 'list.txt'), spec.durations.map((_, i) => `file 'v${i}.mp4'`).join('\n'));
    const total = spec.durations.reduce((a, b) => a + b, 0);
    const args = ['-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt')];
    // 음악이 없어도 소리 트랙은 넣는다 (소리 없는 파일을 거부하는 TV가 있음)
    if (spec.music) args.push('-stream_loop', '-1', '-i', spec.music);
    else args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    const out = path.join(dir, 'out.mp4');
    args.push('-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
    if (spec.music) args.push('-af', `afade=t=in:st=0:d=1.5,afade=t=out:st=${Math.max(0, total - 5).toFixed(2)}:d=5`);
    args.push('-t', total.toFixed(3), '-map_metadata', '-1', '-movflags', '+faststart', out);
    await run(args, ctx);
    fs.renameSync(out, videoFile(job.id));
    q("UPDATE jobs SET status='done', progress=1, seconds=?, bytes=?, finished_at=? WHERE id=?")
      .run(total, fs.statSync(videoFile(job.id)).size, Date.now(), job.id);
    // 앨범마다 최근 영상 3개만 남긴다
    for (const old of q("SELECT id FROM jobs WHERE album_id=? AND status='done' ORDER BY created_at DESC LIMIT -1 OFFSET 3").all(job.album_id)) removeJob(old.id);
  } catch (e) {
    for (const p of ctx.procs) p.kill();
    if (!ctx.cancelled) {
      console.error('[영상 오류]', job.id, e.message);
      q("UPDATE jobs SET status='error', error=? WHERE id=?").run(String(e.message).slice(0, 1000), job.id);
    }
  } finally {
    await Promise.all([...ctx.procs].map((p) => new Promise((r) => p.once('close', r))));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    current = null;
    setImmediate(tick);
  }
}
function tick() {
  if (current) return;
  const job = q("SELECT * FROM jobs WHERE status IN ('queued','encoding') ORDER BY created_at LIMIT 1").get();
  if (job) encode(job);
}
function removeJob(id) {
  if (current?.id === id) { current.cancelled = true; for (const p of current.procs) p.kill(); }
  else fs.rmSync(jobDir(id), { recursive: true, force: true });
  fs.rmSync(videoFile(id), { force: true });
  q('DELETE FROM jobs WHERE id=?').run(id);
}
// 올리다 만 작업 정리
function sweep() {
  for (const j of q("SELECT id FROM jobs WHERE status='uploading' AND created_at<?").all(Date.now() - 6 * 36e5)) removeJob(j.id);
}
const checkAudio = (file) => run(['-t', '5', '-i', file, '-map', '0:a:0', '-f', 'null', '-']);
const toMp3 = (src, out) => run(['-i', src, '-map', '0:a:0', '-vn', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-f', 'mp3', out]);
let ffmpegOk = null;
run(['-version']).then(() => { ffmpegOk = true; }, () => { ffmpegOk = false; console.error('[주의] 영상 변환기(ffmpeg)를 찾지 못했습니다. npm install 을 다시 실행해 주세요.'); });
module.exports = { jobDir, slideFile, videoFile, tick, removeJob, sweep, toMp3, checkAudio, status: () => ffmpegOk };
