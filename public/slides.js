// 영상 장면(1920×1080)을 그리는 곳. 미리보기와 실제 영상이 똑같은 그림을 쓴다.
export const W = 1920, H = 1080;
export const THEMES = [
  { id: 'paper', name: '종이 사진첩', desc: '종이에 사진을 붙인 느낌' },
  { id: 'cinema', name: '영화처럼', desc: '화면 가득, 큰 사진' },
  { id: 'night', name: '밤하늘', desc: '별빛과 금빛 테두리' },
  { id: 'flower', name: '꽃길', desc: '꽃잎이 흩날리는 분홍빛' },
];
const PEN = '"Nanum Pen Script"', BATANG = '"Gowun Batang"', PLEX = '"IBM Plex Sans KR"';
const ST = {
  paper: { ink: '#3b3129', sub: '#7a6a58', font: PEN, k: 1.42, weight: 400 },
  cinema: { ink: '#ffffff', sub: '#e6e6e6', font: BATANG, k: 1, weight: 700 },
  night: { ink: '#fff6dc', sub: '#e3c98a', font: BATANG, k: 1, weight: 700 },
  flower: { ink: '#5a2f3d', sub: '#96586c', font: BATANG, k: 1, weight: 700 },
};
const rand = (seed) => { let a = seed * 2654435761 >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

// ── 날짜 글자 ──
const day = (t) => { const [y, m, d] = t.slice(0, 10).split('-').map(Number); return { y, m, d }; };
export function rangeText(photos) {
  const ts = photos.map((p) => p.taken_at).filter(Boolean).sort();
  if (!ts.length) return '';
  const a = day(ts[0]), b = day(ts.at(-1)), s = `${a.y}년 ${a.m}월 ${a.d}일`;
  if (a.y !== b.y) return `${s} ~ ${b.y}년 ${b.m}월 ${b.d}일`;
  if (a.m !== b.m) return `${s} ~ ${b.m}월 ${b.d}일`;
  return a.d === b.d ? s : `${s} ~ ${b.d}일`;
}
export const shortDay = (t) => { if (!t) return ''; const { m, d } = day(t); return `${m}월 ${d}일`; };

export const DEFAULTS = { theme: 'paper', sec: 6, transition: 'cut', tags: true, pair: true, music: 'piano', ending: '함께해서 행복한 여행이었습니다' };
export function buildSlides(album, s) {
  const out = [], used = [];
  for (const c of album.chapters) {
    const ps = album.photos.filter((p) => p.chapter_id === c.id);
    if (!ps.length) continue;
    used.push(...ps);
    const date = c.date_text || (c.kind === 'theme' ? '' : rangeText(ps));
    out.push({ type: 'chapter', dur: 4, title: c.title, sub: date, kind: c.kind, photos: [ps[0]] });
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i], b = ps[i + 1], two = s.pair && b && a.h > a.w * 1.1 && b.h > b.w * 1.1;
      const list = two ? (i++, [a, b]) : [a];
      const when = c.date_text || shortDay(a.taken_at);
      out.push({ type: 'photo', dur: s.sec + (two ? 1 : 0), photos: list, tag: s.tags ? [c.title, when].filter(Boolean).join('  ·  ') : '' });
    }
  }
  if (!out.length) return out;
  out.unshift({ type: 'open', dur: 5, title: album.title, sub: album.subtitle || rangeText(used), photos: [used[0]] });
  if (s.ending) out.push({ type: 'end', dur: 6, title: s.ending, sub: album.title, photos: [used.at(-1)] });
  return out.map((x, i) => ({ ...x, seed: i + 1 }));
}
export async function loadFonts(slides) {
  const text = [...new Set(slides.flatMap((s) => [s.title, s.sub, s.tag, ...s.photos.map((p) => p.note)]).filter(Boolean).join(''))].join('') || '가';
  await Promise.all([`400 40px ${PEN}`, `400 40px ${BATANG}`, `700 40px ${BATANG}`, `600 40px ${PLEX}`].map((f) => document.fonts.load(f, text)));
}

// ── 그리기 도구 ──
function lines(c, text, max) {
  const out = [];
  let cur = '';
  for (const w of text.split(/\s+/)) {
    const t = cur ? `${cur} ${w}` : w;
    if (c.measureText(t).width <= max) { cur = t; continue; }
    if (cur) out.push(cur);
    cur = '';
    for (const ch of w) { if (c.measureText(cur + ch).width > max) { out.push(cur); cur = ''; } cur += ch; }
  }
  if (cur) out.push(cur);
  return out;
}
function text(c, str, x, y, o) { // y = 글자 묶음의 세로 가운데
  let size = o.size, ls;
  do { c.font = `${o.weight || 400} ${size}px ${o.font}, ${PLEX}, sans-serif`; ls = lines(c, str, o.max); if (ls.length <= (o.rows || 2)) break; size -= 3; } while (size > 20);
  c.textAlign = o.align || 'center'; c.textBaseline = 'middle'; c.fillStyle = o.color;
  if (o.shadow) { c.shadowColor = 'rgba(0,0,0,.65)'; c.shadowBlur = 16; c.shadowOffsetY = 2; }
  const lh = size * 1.3;
  ls.forEach((l, i) => c.fillText(l, x, y + (i - (ls.length - 1) / 2) * lh));
  c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
  return { h: ls.length * lh, w: Math.max(...ls.map((l) => c.measureText(l).width)) };
}
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
function cover(c, im, x, y, w, h) {
  const k = Math.max(w / im.width, h / im.height), sw = w / k, sh = h / k;
  c.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, x, y, w, h);
}
function blurBg(c, im, dark) {
  let a = canvas(24, 14); cover(a.getContext('2d'), im, 0, 0, 24, 14);
  for (const w of [48, 96, 192, 384, 768]) { const b = canvas(w, w * 9 / 16), x = b.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, b.width, b.height); a = b; }
  c.imageSmoothingQuality = 'high';
  if ('filter' in c) { // 크롬·엣지는 진짜 흐림 효과로 더 곱게
    a = canvas(480, 270); const x = a.getContext('2d'); x.filter = 'blur(16px)'; cover(x, im, -40, -23, 560, 316);
  }
  c.drawImage(a, 0, 0, W, H);
  c.fillStyle = `rgba(0,0,0,${dark})`; c.fillRect(0, 0, W, H);
}
const bgCache = new Map();
function background(c, theme) { // 테마 바탕은 한 번만 그려 두고 재사용
  if (!bgCache.has(theme)) { const b = canvas(W, H); paintBg(b.getContext('2d'), theme); bgCache.set(theme, b); }
  c.drawImage(bgCache.get(theme), 0, 0);
}
function petal(c, x, y, r, rot, color) {
  c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = color; c.beginPath();
  c.moveTo(0, r); c.bezierCurveTo(-r, r * .3, -r * .75, -r, -r * .12, -r * .82); c.lineTo(0, -r * .62); c.lineTo(r * .12, -r * .82); c.bezierCurveTo(r * .75, -r, r, r * .3, 0, r); c.fill(); c.restore();
}
function blossom(c, x, y, r, rot) {
  for (let i = 0; i < 5; i++) { const a = rot + i * Math.PI * .4; petal(c, x + Math.sin(a) * r * .62, y - Math.cos(a) * r * .62, r * .6, a, i % 2 ? '#f6b9c6' : '#f9cad4'); }
  c.fillStyle = '#d9708a'; c.beginPath(); c.arc(x, y, r * .13, 0, 7); c.fill();
  for (let i = 0; i < 10; i++) { const a = i * .628 + rot; c.beginPath(); c.arc(x + Math.cos(a) * r * .32, y + Math.sin(a) * r * .32, r * .04, 0, 7); c.fill(); }
}
function branch(c, r) {
  c.strokeStyle = '#8a5f57'; c.lineCap = 'round';
  for (const [w, p] of [[13, [-20, 150, 160, 130, 250, 60, 420, 74]], [8, [120, 128, 170, 200, 150, 260, 200, 330]], [6, [300, 66, 380, 130, 420, 140, 500, 150]]]) { c.lineWidth = w; c.beginPath(); c.moveTo(p[0], p[1]); c.bezierCurveTo(...p.slice(2)); c.stroke(); }
  for (const [x, y, s] of [[60, 118, 50], [165, 140, 58], [262, 62, 46], [205, 318, 44], [158, 232, 38], [352, 66, 54], [430, 84, 36], [492, 150, 40], [100, 40, 36], [30, 210, 34]]) blossom(c, x, y, s, r() * 6);
}
function paintBg(c, theme) {
  const r = rand(77);
  if (theme === 'paper') {
    c.fillStyle = '#e9dfcc'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 9000; i++) { c.fillStyle = r() > .5 ? 'rgba(120,95,60,.07)' : 'rgba(255,255,255,.16)'; c.fillRect(r() * W, r() * H, 1 + r() * 5, 1 + r() * 1.6); }
    c.strokeStyle = 'rgba(110,85,55,.12)'; c.lineWidth = 1;
    for (let i = 0; i < 260; i++) { const x = r() * W, y = r() * H; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + r() * 30 - 15, y + r() * 30 - 15, x + r() * 50 - 25, y + r() * 50 - 25); c.stroke(); }
    const g = c.createRadialGradient(W / 2, H / 2, 500, W / 2, H / 2, 1150); g.addColorStop(0, 'rgba(90,65,35,0)'); g.addColorStop(1, 'rgba(90,65,35,.2)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(110,85,55,.45)'; c.lineWidth = 3; c.setLineDash([16, 12]); c.strokeRect(38, 38, W - 76, H - 76); c.setLineDash([]);
  } else if (theme === 'night') {
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0a1330'); g.addColorStop(.65, '#1a2750'); g.addColorStop(1, '#33345f'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 420; i++) { c.fillStyle = `rgba(255,${240 + r() * 15 | 0},${205 + r() * 50 | 0},${.2 + r() * .7})`; c.beginPath(); c.arc(r() * W, r() ** 1.3 * H, .7 + r() ** 5 * 3.6, 0, 7); c.fill(); }
  } else if (theme === 'flower') {
    const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#fdf3f1'); g.addColorStop(1, '#f7dfe2'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 46; i++) petal(c, r() * W, r() * H, 9 + r() * 17, r() * 6, `rgba(240,160,178,${.25 + r() * .4})`);
    c.save(); branch(c, r); c.restore();
    c.save(); c.translate(W, H); c.rotate(Math.PI); branch(c, r); c.restore();
  } else { c.fillStyle = '#101214'; c.fillRect(0, 0, W, H); }
}
function tape(c, x, y, rot, tone) {
  c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = tone; c.beginPath(); c.moveTo(-75, -21);
  c.lineTo(75, -21); for (let i = 0; i < 4; i++) c.lineTo(i % 2 ? 75 : 69, -10 + i * 10.5); c.lineTo(-75, 21); for (let i = 0; i < 4; i++) c.lineTo(i % 2 ? -75 : -69, 10 - i * 10.5); c.fill();
  c.restore();
}
// 사진 한 장을 테마에 맞는 틀로. 상자(cx,cy,mw,mh) 안에 비율을 지켜 넣는다
function framed(c, im, cx, cy, mw, mh, theme, r) {
  const pad = theme === 'paper' ? 20 : theme === 'night' ? 12 : theme === 'flower' ? 14 : 0;
  const k = Math.min((mw - pad * 2) / im.width, (mh - pad * 2) / im.height), w = im.width * k, h = im.height * k;
  c.save(); c.translate(cx, cy);
  if (theme === 'paper') c.rotate((r() - .5) * .034);
  c.shadowColor = theme === 'night' ? 'rgba(0,0,0,.6)' : theme === 'cinema' ? 'rgba(0,0,0,.55)' : 'rgba(70,40,20,.32)'; c.shadowBlur = 34; c.shadowOffsetY = 12;
  c.fillStyle = theme === 'night' ? '#0a1330' : '#fffdf8'; c.fillRect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2);
  c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
  c.imageSmoothingQuality = 'high'; c.drawImage(im, -w / 2, -h / 2, w, h);
  if (theme === 'night') { c.strokeStyle = '#d9b866'; c.lineWidth = 3; c.strokeRect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2); }
  if (theme === 'paper') { const t = ['rgba(214,178,94,.72)', 'rgba(143,176,160,.72)', 'rgba(210,140,118,.7)'][r() * 3 | 0]; tape(c, -w / 2 + 12, -h / 2 - 4, -.72, t); tape(c, w / 2 - 12, -h / 2 - 4, .72, t); }
  c.restore();
}
function tag(c, str, theme) {
  const s = ST[theme]; c.font = `600 34px ${PLEX}, sans-serif`;
  const w = Math.min(c.measureText(str).width, 900) + 56, x = 84, y = 64;
  c.fillStyle = theme === 'paper' ? '#3b3129' : theme === 'flower' ? '#a9506a' : theme === 'night' ? 'rgba(217,184,102,.95)' : 'rgba(0,0,0,.55)';
  c.beginPath(); c.roundRect(x, y, w, 62, 8); c.fill();
  c.fillStyle = theme === 'night' ? '#16203f' : '#fff'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(str, x + 28, y + 33, 900);
}

export function drawSlide(c, s, theme, ims) {
  const st = ST[theme], r = rand(s.seed * 31);
  c.setTransform(1, 0, 0, 1, 0, 0); c.shadowColor = 'transparent'; c.globalAlpha = 1;
  const T = (str, x, y, size, o = {}) => text(c, str, x, y, { size: size * (o.font ? 1 : st.k), font: st.font, weight: st.weight, color: st.ink, max: 1500, shadow: theme === 'cinema', ...o });

  if (s.type === 'photo') {
    if (theme === 'cinema') blurBg(c, ims[0], .38); else background(c, theme);
    const noted = s.photos.some((p) => p.note), n = ims.length;
    const top = s.tag ? 146 : 70, bottom = noted ? H - 190 : H - 66;
    if (theme === 'cinema' && n === 1) { // 화면 가득 + 아래 글
      const im = ims[0], k = Math.min(W / im.width, H / im.height); c.imageSmoothingQuality = 'high';
      if (im.width / im.height > 1.45 && im.width / im.height < 2.1) cover(c, im, 0, 0, W, H);
      else c.drawImage(im, (W - im.width * k) / 2, (H - im.height * k) / 2, im.width * k, im.height * k);
      if (noted) { const g = c.createLinearGradient(0, H - 380, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.78)'); c.fillStyle = g; c.fillRect(0, H - 380, W, 380); }
    } else {
      const each = n === 2 ? 820 : W - 200;
      ims.forEach((im, i) => framed(c, im, n === 2 ? W / 2 + (i ? 1 : -1) * 400 : W / 2, (top + bottom) / 2, each, bottom - top, theme, r));
    }
    s.photos.forEach((p, i) => p.note && T(p.note, n === 2 ? W / 2 + (i ? 1 : -1) * 400 : W / 2, H - 112, n === 2 ? 46 : 54, { max: n === 2 ? 740 : 1560 }));
    if (s.tag) tag(c, s.tag, theme);
    return;
  }
  // 제목·묶음·마지막 장면
  if (theme === 'cinema' && ims[0]) blurBg(c, ims[0], .5); else background(c, theme);
  if (s.type === 'open') {
    framed(c, ims[0], W / 2, 400, 1000, 560, theme, r);
    T(s.title, W / 2, 800, 104, { rows: 1, max: 1600 });
    if (s.sub) T(s.sub, W / 2, 915, 46, { color: st.sub, rows: 1 });
  } else {
    const big = s.type === 'end' ? 80 : 128;
    const y = s.sub ? 490 : 520, m = T(s.title, W / 2, y, big, { max: 1400 });
    c.fillStyle = st.sub; c.fillRect(W / 2 - 60, y + m.h / 2 + 18, 120, 4);
    if (s.sub) T(s.sub, W / 2, y + m.h / 2 + 92, 50, { color: st.sub, rows: 1 });
  }
}
export async function loadImage(p) {
  const res = await fetch(`/api/photos/${p.id}/full?v=${p.v}`);
  if (!res.ok) throw new Error('사진을 불러오지 못했어요.');
  return createImageBitmap(await res.blob());
}
