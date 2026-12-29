// 사진 파일 읽기: 아이폰 HEIC 변환, 찍은 날짜 읽기, 알맞은 크기로 줄이기
let heic;
const scale = (src, max, q) => new Promise((ok, no) => {
  const k = Math.min(1, max / Math.max(src.width, src.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  c.toBlob((b) => b ? ok({ b, w: c.width, h: c.height }) : no(new Error('그림 변환 실패')), 'image/jpeg', q);
});
export async function pack(src) {
  const f = await scale(src, 2560, .9), t = await scale(src, 520, .82), n = new DataView(new ArrayBuffer(4));
  n.setUint32(0, t.b.size);
  return { body: new Blob([n.buffer, t.b, f.b], { type: 'application/octet-stream' }), w: f.w, h: f.h };
}
export function takenAt(buf, name) {
  const b = new Uint8Array(buf), d = new DataView(buf);
  const okDate = (s) => { const m = /^((?:19|20)\d\d):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(s); return m && +m[2] && +m[2] < 13 && +m[3] ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : null; };
  for (let i = 0; i < b.length - 20; i++) {
    if (b[i] !== 69 || b[i + 1] !== 120 || b[i + 2] !== 105 || b[i + 3] !== 102 || b[i + 4] || b[i + 5]) continue; // "Exif\0\0"
    const t = i + 6, le = b[t] === 0x49 && b[t + 1] === 0x49;
    if (!le && !(b[t] === 0x4d && b[t + 1] === 0x4d)) continue;
    try {
      const dir = (off) => { const m = {}; const n = d.getUint16(t + off, le); for (let k = 0; k < n; k++) { const e = t + off + 2 + k * 12; m[d.getUint16(e, le)] = { n: d.getUint32(e + 4, le), v: d.getUint32(e + 8, le) }; } return m; };
      const s = (e) => e && okDate(String.fromCharCode(...b.subarray(t + e.v, t + e.v + 19)));
      const a = dir(d.getUint32(t + 4, le)), x = a[0x8769] ? dir(a[0x8769].v) : {};
      const r = s(x[0x9003]) || s(x[0x9004]) || s(a[0x132]);
      if (r) return r;
    } catch { /* 깨진 정보는 무시 */ }
    break;
  }
  const m = /((?:19|20)\d\d)[-_.]?([01]\d)[-_.]?([0-3]\d)[-_ T]?([0-2]\d)[-_.]?([0-5]\d)[-_.]?([0-5]\d)/.exec(name); // 20261003_101530.jpg
  return m && !/^kakaotalk/i.test(name) ? okDate(`${m[1]}:${m[2]}:${m[3]} ${m[4]}:${m[5]}:${m[6]}`) : null; // 카톡 이름의 날짜는 받은 날이라 쓰지 않음
}
export async function decode(file, opt) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image', ...opt }); } catch {
    heic ||= import('/vendor/heic/heic-to.js');
    return (await heic).heicTo({ blob: file, type: 'bitmap' });
  }
}
export async function thumbOf(file) { // 화면에만 쓰는 작은 그림
  const bmp = await decode(file, { resizeWidth: 360, resizeQuality: 'medium' });
  const r = await scale(bmp, 480, .8); bmp.close?.(); return r.b;
}
export async function readPhoto(file) {
  const bmp = await decode(file);
  const taken = takenAt(await file.arrayBuffer(), file.name), out = await pack(bmp);
  bmp.close?.();
  return { ...out, taken };
}
export async function rotated(bmp) {
  const c = document.createElement('canvas'); c.width = bmp.height; c.height = bmp.width;
  const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(bmp, 0, 0);
  return pack(c);
}
