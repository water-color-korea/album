// 내 컴퓨터 폴더의 사진을 서버에 올리지 않고 화면에만 보여 주는 곳
import { thumbOf } from './import.js';
export const isPhoto = (f) => /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(f.name) || (f.type || '').startsWith('image/');
export const srcKey = (f) => `${f.name}|${f.size}|${f.lastModified}`.slice(0, 200);
export let photos = [], folder = '';
const LIMIT = 5000;
let serial = 0;
const order = new Intl.Collator('ko', { numeric: true });

function add(files, name) {
  const have = new Set(photos.map((p) => p.key)), before = photos.length;
  for (const { file, dir } of files) {
    const key = srcKey(file);
    if (photos.length >= LIMIT || have.has(key)) continue;
    have.add(key); photos.push({ id: `L${++serial}`, local: true, file, key, dir: dir || '', name: file.name, note: '' });
  }
  photos.sort((a, b) => order.compare(a.dir, b.dir) || order.compare(a.name, b.name));
  if (name) folder = name;
  return photos.length - before;
}
export const addFiles = (files) => add(files.filter(isPhoto).map((file) => ({ file, dir: (file.webkitRelativePath || '').split('/').slice(0, -1).join('/') })));
export function clear() { photos.forEach((p) => p.url && URL.revokeObjectURL(p.url)); photos = []; folder = ''; waiting.length = 0; }

// ── 폴더 열기 (크롬·엣지는 폴더를 기억해 두었다가 다시 열 수 있음) ──
const store = (mode, fn) => new Promise((ok, no) => {
  const o = indexedDB.open('album-folder', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('h');
  o.onerror = () => no(o.error);
  o.onsuccess = () => { const r = fn(o.result.transaction('h', mode).objectStore('h')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); };
});
export const lastFolder = () => 'showDirectoryPicker' in window ? store('readonly', (s) => s.get('last')).catch(() => null) : Promise.resolve(null);
async function walk(dir, path, out, tick) {
  for await (const h of dir.values()) {
    if (out.length >= LIMIT) return;
    if (h.kind === 'directory') { if (!/^[.$]/.test(h.name)) await walk(h, `${path}/${h.name}`, out, tick).catch(() => {}); }
    else if (isPhoto(h)) try { out.push({ file: await h.getFile(), dir: path }); if (out.length % 50 === 0) tick(out.length); } catch { /* 열 수 없는 파일은 넘어감 */ }
  }
}
// 돌려주는 값: 새로 보이는 장수, 취소하면 null
export async function openFolder(again, tick) {
  if ('showDirectoryPicker' in window) {
    let h = again;
    try {
      if (h) { if (await h.requestPermission({ mode: 'read' }) !== 'granted') return null; }
      else h = await window.showDirectoryPicker({ id: 'photos', mode: 'read', startIn: 'pictures' });
    } catch (e) { if (e.name === 'AbortError') return null; throw e; }
    store('readwrite', (s) => s.put(h, 'last')).catch(() => {});
    const out = []; tick(0); await walk(h, h.name, out, tick);
    clear(); return add(out, h.name);
  }
  return new Promise((ok) => {
    const f = document.createElement('input'); f.type = 'file'; f.multiple = true;
    if ('webkitdirectory' in f) f.webkitdirectory = true; else f.accept = 'image/*,.heic,.heif';
    f.onchange = () => { const l = [...f.files]; clear(); const n = addFiles(l); folder = l[0]?.webkitRelativePath?.split('/')[0] || ''; ok(n); };
    f.oncancel = () => ok(null); f.click();
  });
}

// ── 작은 그림: 화면에 보이는 것만 차례로 만든다 ──
const waiting = [];
let running = 0;
function pump() {
  while (running < 3 && waiting.length) {
    const { p, img } = waiting.pop(); // 방금 보인 것부터
    if (p.url || !img.isConnected) { if (p.url) img.src = p.url; continue; }
    running++;
    thumbOf(p.file).then((b) => { p.url = URL.createObjectURL(b); img.src = p.url; document.querySelectorAll(`img[data-local="${p.id}"]`).forEach((x) => { x.src = p.url; }); },
      () => { p.broken = true; img.closest('.cell')?.classList.add('broken'); }).finally(() => { running--; pump(); });
  }
}
const seen = new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); const p = photos.find((x) => x.id === e.target.dataset.local); if (p) waiting.push({ p, img: e.target }); }
  pump();
}, { rootMargin: '300px' });
export function paint(img, p) { img.dataset.local = p.id; if (p.url) img.src = p.url; else if (!p.broken) seen.observe(img); }
