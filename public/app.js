import { h, api, toast, oops, modal, ask, mb, mmss } from './ui.js';
import * as S from './slides.js';
import { readPhoto, rotated, decode } from './import.js';
import * as L from './local.js';

const root = document.getElementById('app');
const KIND = { place: '장소', time: '시간', theme: '테마' };
const HINT = { place: '예: 제주 성산일출봉', time: '예: 첫째 날 아침', theme: '예: 맛있었던 음식' };
let A = null, sel = new Set(), tab = 'sort', poll = null, audio = null, uploading = 0, hideUsed = false, last = null, rendering = false;
const thumb = (p) => `/api/photos/${p.id}/thumb?v=${p.v}`;
const used = (p) => A.photos.some((q) => q.src === p.key);
const inCh = (c) => A.photos.filter((p) => p.chapter_id === c);
window.addEventListener('beforeunload', (e) => { if (uploading || rendering) e.preventDefault(); });
window.addEventListener('popstate', () => route());

function go(url) { if (uploading || rendering) return toast('지금 하는 일이 끝난 뒤에 옮겨 주세요.'); history.pushState(null, '', url); route(); }
async function route() {
  clearInterval(poll); stopMusic(); sel.clear();
  try {
    const m = location.pathname.match(/^\/a\/([\w-]+)/);
    if (m) { A = await api('GET', `/albums/${m[1]}`); A.settings = { ...S.DEFAULTS, ...A.settings }; tab = 'sort'; at = 0; draw(); }
    else { A = null; await home(); }
    scrollTo(0, 0);
  } catch (e) { root.replaceChildren(h('main.home', {}, h('p.empty', {}, e.message), h('button.btn.main', { onclick: () => location.assign('/') }, '처음으로'))); }
}

// ───────── 앨범 목록 ─────────
async function home() {
  document.title = '여행 사진첩';
  const { albums, deleted } = await api('GET', '/albums');
  root.replaceChildren(h('main.home', {},
    h('header.hometop', {}, h('h1', {}, '여행 사진첩')),
    h('div.albums', {},
      h('button.newalbum', { onclick: newAlbum }, h('span.plus', { 'aria-hidden': 'true' }, '+'), '새 여행 앨범 만들기'),
      albums.map((a) => h('div.album', {},
        h('button.open', { onclick: () => go(`/a/${a.id}`) },
          h('div.stack', {}, a.covers.length ? a.covers.map((p) => h('img', { src: thumb(p), alt: '' })).reverse() : h('span', {}, '아직 사진이 없어요')),
          h('strong', {}, a.title), h('small', {}, `사진 ${a.count}장${a.video ? ' · 영상 있음' : ''}`)),
        h('button.link', { onclick: async () => {
          if (!await ask('앨범을 지울까요?', `'${a.title}' 앨범을 지웁니다. 30일 안에는 되살릴 수 있어요.`, '지우기', 'danger')) return;
          await api('DELETE', `/albums/${a.id}`).catch(oops); home();
        } }, '앨범 지우기')))),
    deleted.length ? h('details.trash', {}, h('summary', {}, `지운 앨범 (${deleted.length})`), deleted.map((a) => h('div.row', {}, h('span', {}, a.title),
      h('button.btn', { onclick: async () => { await api('POST', `/albums-restore/${a.id}`).catch(oops); home(); } }, '되살리기')))) : null));
}
async function newAlbum() {
  const t = h('input', { maxLength: 40, placeholder: '예: 가을 제주도 여행', required: true }), s = h('input', { maxLength: 60, placeholder: '예: 2026년 10월, 우리 부부 (안 적어도 돼요)' });
  const r = await modal('새 여행 앨범', h('div', {}, h('label', {}, '여행 이름', t), h('label', {}, '작은 글씨', s)), [['그만두기', null], ['만들기', () => ({ title: t.value, subtitle: s.value })]]);
  if (r) try { go(`/a/${(await api('POST', '/albums', r)).id}`); } catch (e) { oops(e); }
}

// ───────── 앨범 안 ─────────
function draw() {
  const y = scrollY, ty = document.querySelector('.tray')?.scrollTop || 0;
  document.title = `${A.title} - 여행 사진첩`;
  const T = (id, label) => h('button.tab', { 'aria-current': tab === id ? 'page' : null, onclick: () => { if (rendering) return toast('장면을 만드는 중이에요.'); tab = id; clearInterval(poll); stopMusic(); sel.clear(); draw(); scrollTo(0, 0); } }, label);
  root.replaceChildren(
    h('header.top', {}, h('button.btn', { onclick: () => go('/') }, '← 앨범 목록'),
      h('button.title', { onclick: renameAlbum, title: '이름 고치기' }, h('strong', {}, A.title), h('span', {}, '이름 고치기')),
      h('nav', {}, T('sort', '1. 사진 정리하기'), T('video', '2. 영상 만들기'))),
    tab === 'sort' ? sortView() : videoView());
  scrollTo(0, y); const g = document.querySelector('.tray'); if (g) g.scrollTop = ty;
  bar();
}
async function renameAlbum() {
  const t = h('input', { maxLength: 40, value: A.title, required: true }), s = h('input', { maxLength: 60, value: A.subtitle });
  const r = await modal('앨범 이름 고치기', h('div', {}, h('label', {}, '여행 이름', t), h('label', {}, '작은 글씨 (영상 첫 화면에 나와요)', s)), [['그만두기', null], ['저장하기', () => ({ title: t.value, subtitle: s.value })]]);
  if (r) try { await api('PATCH', `/albums/${A.id}`, r); A.title = r.title.trim() || A.title; A.subtitle = r.subtitle.trim(); draw(); } catch (e) { oops(e); }
}

function sortView() {
  const loose = inCh(null);
  return h('main.sort', {},
    h('section.tray', dropTo(null),
      h('div.trayhead', {}, h('h2', {}, '내 컴퓨터 사진'), h('button.btn.main', { onclick: () => openFolder() }, L.photos.length ? '다른 폴더 열기' : '내 사진 폴더 열기')),
      L.photos.length ? localList() : h('div.start', {},
        h('p', {}, '사진이 들어 있는 폴더를 열면 여기에 펼쳐져요. 보기만 하는 것이고, 묶음에 넣은 사진만 올라가요.'),
        last ? h('button.btn', { onclick: () => openFolder(last) }, `지난번 폴더 다시 열기 (${last.name})`) : null,
        h('button.link', { onclick: pickLocal }, '폴더 말고 사진을 골라서 펼치기')),
      loose.length ? h('div.loose', {}, h('h2', {}, `묶음에서 뺀 사진 ${loose.length}장`), h('div.grid', {}, loose.map(cell))) : null,
      A.trash.length ? h('details.trash', {}, h('summary', {}, `지운 사진 (${A.trash.length})`), h('p.help', {}, '누르면 되살아나요. 30일이 지나면 완전히 없어져요.'),
        h('div.grid.mini', {}, A.trash.map((p) => h('button', { 'aria-label': '이 사진 되살리기', onclick: () => restore([p.id]) }, h('img', { src: thumb(p), alt: '', loading: 'lazy' }))))) : null),
    h('section.chapters', {},
      A.chapters.map(chapterView),
      h('button.newchapter', { onclick: () => editChapter(), ...dropNew() }, '+ 새 묶음 만들기', h('small', {}, '장소, 시간, 테마 중 마음에 드는 것으로 나누세요'))));
}
function localList() {
  const n = L.photos.filter(used).length, list = hideUsed ? L.photos.filter((p) => !used(p)) : L.photos;
  return [h('p.help', {}, `${L.folder ? `${L.folder} · ` : ''}${L.photos.length}장 중 ${n}장 넣음. 사진을 오른쪽 묶음으로 끌어다 놓거나, 눌러서 고르세요.`),
    h('label.check', {}, h('input', { type: 'checkbox', checked: hideUsed, onchange: (e) => { hideUsed = e.target.checked; draw(); } }), h('span', {}, '아직 안 넣은 사진만 보기')),
    list.length ? h('div.grid', {}, list.map(localCell)) : h('p.empty', {}, '모두 넣었어요.')];
}
function localCell(p) {
  const img = h('img', { alt: '', draggable: false }), on = used(p); L.paint(img, p);
  return h('div.cell.mine', { class: [sel.has(p.id) && 'on', on && 'used', p.broken && 'broken'].filter(Boolean).join(' '), dataset: { id: p.id }, draggable: !on, ondragstart: (e) => dragStart(e, p) },
    h('button.pic', { 'aria-pressed': String(sel.has(p.id)), 'aria-label': `${on ? '이미 넣은 사진' : '사진 고르기'} ${p.name}`, onclick: () => { if (on) return toast('이미 묶음에 넣은 사진이에요.'); sel.has(p.id) ? sel.delete(p.id) : sel.add(p.id); mark(); } }, img,
      on ? h('span.done', {}, '넣음') : h('span.check', { 'aria-hidden': 'true' }, '✓')),
    h('button.big', { onclick: () => localViewer(p) }, '크게 보기'));
}
function dragStart(e, p) {
  if (!sel.has(p.id)) { sel.clear(); sel.add(p.id); }
  e.dataTransfer.setData('text/x-photo', '1'); e.dataTransfer.effectAllowed = 'move';
  setTimeout(mark);
}
async function openFolder(again) {
  const label = h('strong', {}, '폴더를 살펴보는 중'), box = h('div.working', { role: 'status' }, h('div', {}, label, h('p', {}, '서버에 올리는 것이 아니에요.')));
  try {
    const n = await L.openFolder(again, (k) => { if (!box.isConnected) document.body.append(box); label.textContent = `사진 ${k}장 찾음`; });
    box.remove(); if (n === null) return;
    L.lastFolder().then((x) => { last = x; });
    sel.clear(); draw(); toast(n ? `사진 ${n}장을 펼쳤어요. 아직 올리지는 않았어요.` : '이 폴더에는 사진이 없어요. 다른 폴더를 열어 보세요.');
  } catch (e) { box.remove(); console.error(e); toast('폴더를 열지 못했어요. 다시 골라 주세요.'); }
}
function pickLocal() { const f = h('input', { type: 'file', multiple: true, accept: 'image/*,.heic,.heif', onchange: () => { L.addFiles([...f.files]); draw(); } }); f.click(); }
// 컴퓨터 사진 크게 보면서 바로 묶음에 넣기
function localViewer(p) {
  const list = hideUsed ? L.photos.filter((x) => !used(x)) : L.photos; let i = list.indexOf(p), url = null, turn = 0, busy = false;
  const img = h('img', { alt: '' }), info = h('p.help'), tags = h('div.targets');
  const show = async () => {
    const q = list[i], my = ++turn; prev.disabled = i === 0; next.disabled = i === list.length - 1; img.src = q.url || '';
    info.textContent = `${i + 1} / ${list.length} · ${q.name}`;
    tags.replaceChildren(...(used(q) ? [h('p.warn', {}, '이미 묶음에 넣은 사진이에요.')] : [...A.chapters.map((c) => h(`button.tag.${c.kind}`, { onclick: () => put(c.id) }, h('small', {}, KIND[c.kind]), h('strong', {}, c.title))), h('button.btn', { onclick: async () => { const c = await editChapter(); if (c) put(c.id); } }, '+ 새 묶음에 넣기')]));
    try {
      let b = q.file;
      if (/\.hei[cf]$/i.test(q.name)) { const m = await decode(q.file), c = document.createElement('canvas'); c.width = m.width; c.height = m.height; c.getContext('2d').drawImage(m, 0, 0); m.close?.(); b = await new Promise((r) => c.toBlob(r, 'image/jpeg', .9)); }
      if (my !== turn) return; if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(b); img.src = url;
    } catch { if (my === turn) info.textContent += ' · 이 사진은 열 수 없어요.'; }
  };
  const step = (d) => { if (list[i + d]) { i += d; show(); } };
  const put = async (ch) => { if (busy) return; busy = true; const q = list[i]; tags.replaceChildren(h('p', {}, '넣는 중이에요.')); const got = await upload([q.file], ch); busy = false; if (got.length && list[i] === q && i < list.length - 1) i++; show(); };
  const prev = h('button.btn', { onclick: () => step(-1) }, '← 앞 사진'), next = h('button.btn', { onclick: () => step(1) }, '다음 사진 →');
  const d = h('dialog.viewer', { 'aria-label': '내 컴퓨터 사진 크게 보기', onclose: () => { turn++; if (url) URL.revokeObjectURL(url); d.remove(); draw(); } },
    h('div.stage', {}, img), h('aside', {}, h('button.btn.main', { onclick: () => d.close() }, '다 됐어요 (닫기)'), info, h('div.row', {}, prev, next), h('h2', {}, '어디에 넣을까요?'), tags));
  d.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });
  document.body.append(d); show(); d.showModal();
}
function chapterView(c, i) {
  const ps = inCh(c.id), auto = c.kind !== 'theme' && !c.date_text && S.rangeText(ps);
  return h('section.chapter', { ...dropTo(c.id), id: `c-${c.id}` },
    h('div.chead', {},
      h(`button.tag.${c.kind}`, { onclick: () => editChapter(c), title: '이름 고치기' }, h('small', {}, KIND[c.kind]), h('strong', {}, c.title)),
      h('span.cinfo', {}, [c.date_text || auto, `${ps.length}장`].filter(Boolean).join(' · ')),
      h('div.row', {},
        h('button.btn', { onclick: () => pick(c.id) }, '여기에 사진 가져오기'),
        ps.length > 1 && ps.some((p) => p.taken_at) ? h('button.btn', { onclick: () => byTime(c) }, '찍은 순서로') : null,
        h('button.btn', { onclick: () => editChapter(c) }, '이름 고치기'),
        i > 0 ? h('button.btn', { 'aria-label': `${c.title} 묶음 위로`, onclick: () => shift(i, -1) }, '↑ 위로') : null,
        i < A.chapters.length - 1 ? h('button.btn', { 'aria-label': `${c.title} 묶음 아래로`, onclick: () => shift(i, 1) }, '↓ 아래로') : null)),
    ps.length ? h('div.grid', {}, ps.map(cell)) : h('p.empty', {}, '비어 있어요. 사진을 골라 이 묶음에 넣어 주세요.'));
}
function cell(p) {
  const el = h('div.cell', { class: sel.has(p.id) ? 'on' : '', dataset: { id: p.id }, draggable: true,
    ondragstart: (e) => dragStart(e, p),
    ondragover: (e) => { if (e.dataTransfer.types.includes('text/x-photo')) { e.preventDefault(); el.classList.add('before'); } },
    ondragleave: () => el.classList.remove('before'),
    ondrop: (e) => { if (!e.dataTransfer.types.includes('text/x-photo')) return; e.preventDefault(); e.stopPropagation(); move(p.chapter_id, p.id); } },
    h('button.pic', { 'aria-pressed': String(sel.has(p.id)), 'aria-label': `사진 고르기 ${p.note || p.name}`, onclick: () => { sel.has(p.id) ? sel.delete(p.id) : sel.add(p.id); mark(); } },
      h('img', { src: thumb(p), alt: '', loading: 'lazy', draggable: false }), h('span.check', { 'aria-hidden': 'true' }, '✓')),
    h('button.big', { onclick: () => viewer(p) }, p.note ? `“${p.note}”` : '크게 보기 · 글쓰기'));
  return el;
}
function mark() {
  document.querySelectorAll('.cell').forEach((e) => { const on = sel.has(e.dataset.id); e.classList.toggle('on', on); e.querySelector('.pic').setAttribute('aria-pressed', on); });
  bar();
}
function dropTo(ch) {
  return {
    ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('over'); },
    ondragleave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('over'); },
    ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); if (e.dataTransfer.types.includes('text/x-photo')) { if (sel.size) move(ch); }
      else if (e.dataTransfer.files.length) { const fs = [...e.dataTransfer.files]; if (ch) upload(fs, ch); else { L.addFiles(fs); draw(); } } },
  };
}
// 빈 '새 묶음 만들기' 위에 놓으면 이름을 정하고 바로 넣기
function dropNew() {
  const d = dropTo(null);
  return { ...d, ondrop: async (e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); const fs = [...e.dataTransfer.files], ours = e.dataTransfer.types.includes('text/x-photo'), c = await editChapter(); if (!c) return; if (ours) move(c.id); else if (fs.length) upload(fs, c.id); } };
}
// 고른 사진이 있을 때 아래에 나오는 큰 막대
function bar() {
  document.querySelector('.bar')?.remove();
  document.body.classList.toggle('hasbar', !!sel.size && tab === 'sort');
  if (!sel.size || tab !== 'sort' || !A) return;
  const all = [...sel].map((i) => A.photos.find((p) => p.id === i)).filter(Boolean), mine = all.length < sel.size; // mine: 컴퓨터 사진이 섞임
  const from = !mine && all.every((p) => p.chapter_id === all[0].chapter_id) ? all[0].chapter_id : undefined;
  document.body.append(h('div.bar', {}, h('strong', {}, `${sel.size}장 골랐어요. 어디에 넣을까요?`),
    h('div.targets', {}, A.chapters.filter((c) => c.id !== from).map((c) => h(`button.tag.${c.kind}`, { ...dropTo(c.id), onclick: () => move(c.id) }, h('small', {}, KIND[c.kind]), h('strong', {}, c.title))),
      h('button.btn.main', { onclick: async () => { const c = await editChapter(); if (c) move(c.id); } }, '+ 새 묶음에 넣기')),
    h('div.row', {},
      from !== null && !mine ? h('button.btn', { onclick: () => move(null) }, '묶음에서 빼기') : null,
      h('button.btn', { onclick: () => { sel.clear(); mark(); } }, '고르기 취소'),
      mine ? null : h('button.btn.danger', { onclick: () => remove([...sel]) }, '지우기'))));
}
async function move(ch, before) {
  const mine = L.photos.filter((p) => sel.has(p.id));
  if (mine.length) {
    if (ch) { mine.forEach((p) => sel.delete(p.id)); if (!sel.size) { sel.clear(); mark(); } await upload(mine.map((p) => p.file), ch, before); }
    else { sel.clear(); mark(); }
    if (!sel.size) return;
  }
  const ids = A.photos.filter((p) => sel.has(p.id)).map((p) => p.id);
  if (!ids.length || ids.includes(before)) { document.querySelectorAll('.before').forEach((e) => e.classList.remove('before')); return; }
  const old = A.photos.map((p) => ({ ...p }));
  const list = inCh(ch).map((p) => p.id).filter((i) => !ids.includes(i));
  list.splice(before ? list.indexOf(before) : list.length, 0, ...ids);
  await arrange(ch, list);
  sel.clear(); draw();
  toast(ch ? `${A.chapters.find((c) => c.id === ch).title}에 ${ids.length}장 넣었어요.` : `${ids.length}장을 묶음에서 뺐어요.`, async () => {
    try { for (const c of [null, ...A.chapters.map((x) => x.id)]) { const l = old.filter((p) => p.chapter_id === c && A.photos.some((q) => q.id === p.id)).map((p) => p.id); if (l.length) await arrange(c, l); } } catch (e) { oops(e); } draw();
  });
}
async function arrange(ch, ids) {
  try {
    await api('POST', `/albums/${A.id}/arrange`, { chapter_id: ch, ids });
    const m = new Map(A.photos.map((p) => [p.id, p]));
    A.photos = [...A.photos.filter((p) => !ids.includes(p.id)), ...ids.map((i) => Object.assign(m.get(i), { chapter_id: ch }))];
  } catch (e) { oops(e); throw e; }
}
const byTime = async (c) => { const ps = inCh(c.id); await arrange(c.id, [...ps].sort((a, b) => (a.taken_at || '9').localeCompare(b.taken_at || '9')).map((p) => p.id)); draw(); toast('찍은 순서대로 줄 세웠어요.', async () => { await arrange(c.id, ps.map((p) => p.id)); draw(); }); };
async function shift(i, d) {
  const l = A.chapters; [l[i], l[i + d]] = [l[i + d], l[i]];
  await api('POST', `/albums/${A.id}/chapter-order`, { ids: l.map((c) => c.id) }).catch(oops); const id = l[i + d].id; draw(); document.getElementById(`c-${id}`)?.scrollIntoView({ block: 'center' });
}
async function remove(ids) {
  try { await api('POST', `/albums/${A.id}/photos-delete`, { ids }); } catch (e) { return oops(e); }
  A.trash.unshift(...A.photos.filter((p) => ids.includes(p.id))); A.photos = A.photos.filter((p) => !ids.includes(p.id));
  sel.clear(); draw(); toast(`${ids.length}장 지웠어요.`, () => restore(ids));
}
async function restore(ids) {
  try { await api('POST', `/albums/${A.id}/photos-delete`, { ids, restore: true }); const n = await api('GET', `/albums/${A.id}`); A.photos = n.photos; A.trash = n.trash; draw(); toast('되살렸어요.'); } catch (e) { oops(e); }
}
async function editChapter(c) {
  let kind = c?.kind || 'place', wipe = false;
  const t = h('input', { maxLength: 30, value: c?.title || '', required: true, placeholder: HINT[kind] }), d = h('input', { maxLength: 30, value: c?.date_text || '', placeholder: '안 적으면 사진 찍은 날짜가 나와요' });
  const ks = h('div.kinds', { role: 'radiogroup', 'aria-label': '나누는 방법' }, Object.entries(KIND).map(([k, n]) => h(`button.tag.${k}`, { type: 'button', role: 'radio', 'aria-checked': String(k === kind), onclick: (e) => { kind = k; t.placeholder = HINT[k]; ks.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', b === e.currentTarget)); t.focus(); } }, h('strong', {}, n))));
  const body = h('div', {}, h('p.help', {}, '무엇으로 나눌까요?'), ks, h('label', {}, '묶음 이름', t), h('label', {}, '날짜 글씨', d),
    c ? h('button.link', { type: 'button', onclick: () => { wipe = true; body.closest('dialog').close(); } }, '이 묶음 없애기 (사진은 남아요)') : null);
  const r = await modal(c ? '묶음 고치기' : '새 묶음 만들기', body, [['그만두기', null], [c ? '저장하기' : '만들기', () => ({ title: t.value, date_text: d.value, kind })]]);
  try {
    if (wipe) { await api('DELETE', `/chapters/${c.id}`); A.chapters = A.chapters.filter((x) => x !== c); A.photos.forEach((p) => { if (p.chapter_id === c.id) p.chapter_id = null; }); draw(); return null; }
    if (!r || !r.title.trim()) return null;
    if (c) { await api('PATCH', `/chapters/${c.id}`, r); Object.assign(c, r, { title: r.title.trim(), date_text: r.date_text.trim() }); draw(); return c; }
    const n = await api('POST', `/albums/${A.id}/chapters`, r); A.chapters.push(n); draw(); return n;
  } catch (e) { oops(e); return null; }
}

// 크게 보기 + 한마디 글
function viewer(p) {
  const list = inCh(p.chapter_id); let i = list.indexOf(p), busy = false;
  const img = h('img', { alt: '' }), note = h('textarea', { maxLength: 80, rows: 2, placeholder: '예: 바람이 많이 불었지만 참 좋았던 곳' }), info = h('p.help'), where = h('select', { 'aria-label': '묶음 옮기기' });
  const save = async () => { const q = list[i], v = note.value.replace(/\s+/g, ' ').trim(); if (v !== q.note) { await api('PATCH', `/photos/${q.id}`, { note: v }); q.note = v; } };
  const show = () => {
    const q = list[i]; img.src = `/api/photos/${q.id}/full?v=${q.v}`; note.value = q.note;
    info.textContent = [`${i + 1} / ${list.length}`, q.taken_at && `${q.taken_at.slice(0, 10).replace(/-/g, '.')} ${q.taken_at.slice(11, 16)}에 찍음`].filter(Boolean).join(' · ');
    where.replaceChildren(h('option', { value: '' }, '아직 안 넣음'), ...A.chapters.map((c) => h('option', { value: c.id }, `${KIND[c.kind]}: ${c.title}`))); where.value = q.chapter_id || '';
    prev.disabled = i === 0; next.disabled = i === list.length - 1;
  };
  const step = async (d) => { if (busy) return; busy = true; try { await save(); if (list[i + d]) i += d; show(); } catch (e) { oops(e); } busy = false; };
  const act = async (f) => { if (busy) return; busy = true; try { await save(); await f(list[i]); } catch (e) { oops(e); } busy = false; };
  const prev = h('button.btn', { onclick: () => step(-1) }, '← 앞 사진'), next = h('button.btn', { onclick: () => step(1) }, '다음 사진 →');
  where.onchange = () => { const to = where.value || null; act(async (q) => { await arrange(to, [...inCh(to).map((x) => x.id), q.id]); d.close(); toast('옮겼어요.'); }); };
  const d = h('dialog.viewer', { 'aria-label': '사진 크게 보기', onclose: () => { save().catch(oops).finally(() => { d.remove(); draw(); }); } },
    h('div.stage', {}, img),
    h('aside', {}, h('button.btn.main', { onclick: () => d.close() }, '다 됐어요 (닫기)'), info,
      h('label', {}, '사진에 넣을 한마디', note), h('p.help', {}, '적은 글은 영상에서 사진 아래에 나와요.'),
      h('div.row', {}, prev, next), h('label', {}, '들어 있는 묶음', where),
      h('div.row', {}, h('button.btn', { onclick: () => act(async (q) => { const b = await S.loadImage(q), r = await rotated(b); b.close(); Object.assign(q, await api('PUT', `/photos/${q.id}?w=${r.w}&h=${r.h}`, r.body, true)); show(); }) }, '오른쪽으로 돌리기'),
        i >= 0 ? h('button.btn', { onclick: () => act(async (q) => { if (!i) return; list.splice(i, 1); list.splice(--i, 0, q); await arrange(q.chapter_id, list.map((x) => x.id)); show(); }) }, '순서 앞으로') : null,
        h('button.btn', { onclick: () => act(async (q) => { if (i === list.length - 1) return; list.splice(i, 1); list.splice(++i, 0, q); await arrange(q.chapter_id, list.map((x) => x.id)); show(); }) }, '순서 뒤로')),
      h('button.link', { onclick: () => act(async (q) => { d.close(); await remove([q.id]); }) }, '이 사진 지우기')));
  d.addEventListener('keydown', (e) => { if (e.target === note) return; if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });
  document.body.append(d); show(); d.showModal();
}

// 사진 가져오기
function pick(ch) { const f = h('input', { type: 'file', multiple: true, accept: 'image/*,.heic,.heif', onchange: () => upload([...f.files], ch) }); f.click(); }
let chain = Promise.resolve();
function upload(files, ch, before) { // 연달아 끌어다 놓아도 차례로 올린다. 새로 올라간 사진들을 돌려줌
  const album = A; uploading++;
  const job = chain.then(() => send(files, ch, before, album)).catch((e) => { oops(e); return []; }).finally(() => { uploading--; });
  chain = job; return job;
}
async function send(files, ch, before, album) {
  files = files.filter(L.isPhoto);
  if (!files.length) { toast('사진 파일이 없어요. 사진을 골라 주세요.'); return []; }
  const old = new Set(album.photos.flatMap((p) => [p.src || '-', [p.name, p.taken_at, p.w, p.h].join('|')])), failed = [];
  let n = 0, dup = 0, next = 0, stop = false;
  const label = h('strong'), m = h('progress', { max: files.length, value: 0 });
  const box = h('div.working', { role: 'status' }, h('div', {}, label, m, h('p', {}, '이 창을 닫지 마세요.'), h('button.btn', { onclick: () => { stop = true; } }, '그만 넣기')));
  const tickUi = () => { label.textContent = `사진 넣는 중  ${n} / ${files.length}장`; m.value = n; };
  tickUi(); if (files.length > 3) document.body.append(box); else toast('사진을 넣는 중이에요.');
  const got = [];
  const worker = async () => {
    while (next < files.length && !stop) {
      const k = next++, f = files[k], src = L.srcKey(f);
      try {
        if (old.has(src)) dup++;
        else {
          old.add(src);
          const r = await readPhoto(f), key = [f.name.trim().slice(0, 120), r.taken, r.w, r.h].join('|');
          if (old.has(key)) dup++;
          else { old.add(key); got[k] = await api('POST', `/albums/${album.id}/photos?${new URLSearchParams({ w: r.w, h: r.h, taken: r.taken || '', name: f.name, chapter: ch || '', src })}`, r.body, true); }
        }
      } catch (e) { console.error(f.name, e); failed.push(f.name); }
      n++; tickUi();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const added = got.filter(Boolean), ids = added.map((p) => p.id); // 고른 순서대로
  album.photos.push(...added); box.remove();
  if (A !== album) return added;
  if (added.length) {
    const list = inCh(ch).map((p) => p.id).filter((x) => !ids.includes(x)), at = list.indexOf(before);
    list.splice(at < 0 ? list.length : at, 0, ...ids); await arrange(ch, list).catch(() => {});
  }
  if (tab === 'sort' && !document.querySelector('dialog[open]')) draw();
  const name = A.chapters.find((c) => c.id === ch)?.title;
  const parts = [added.length ? `${name ? `${name}에 ` : ''}${added.length}장 넣었어요.` : '', dup && `이미 있는 ${dup}장은 건너뛰었어요.`].filter(Boolean).join(' ');
  if (failed.length) modal('못 넣은 사진이 있어요', h('div', {}, h('p', {}, `${parts} 아래 ${failed.length}장은 넣지 못했어요.`), h('ul', {}, failed.slice(0, 20).map((x) => h('li', {}, x)))), [['알겠어요', true]]);
  else toast(parts || '그만뒀어요.', added.length && !document.querySelector('dialog[open]') ? () => remove(ids) : null);
  return added;
}

// ───────── 영상 만들기 ─────────
let saveT, at = 0, music = [];
function setting(k, v) { A.settings[k] = v; clearTimeout(saveT); const a = A; saveT = setTimeout(() => api('PATCH', `/albums/${a.id}`, { settings: a.settings }).catch(oops), 400); refresh?.(); }
let refresh = null;
function videoView() {
  const s = A.settings, loose = inCh(null).length;
  if (!A.photos.some((p) => p.chapter_id)) return h('main.video', {}, h('p.empty', {}, '묶음에 넣은 사진이 아직 없어요. 먼저 사진을 묶음에 넣어 주세요.'), h('button.btn.main', { onclick: () => { tab = 'sort'; draw(); } }, '사진 정리하러 가기'));
  const cv = h('canvas', { width: S.W, height: S.H, 'aria-label': '영상 장면 미리보기' }), count = h('span'), len = h('p.len');
  let slides = [], token = 0;
  refresh = async () => {
    slides = S.buildSlides(A, A.settings); at = Math.min(at, slides.length - 1);
    count.textContent = `${at + 1} / ${slides.length} 장면`; len.textContent = `영상 길이 약 ${mmss(slides.reduce((a, x) => a + x.dur, 0))}`;
    const my = ++token, x = slides[at];
    try { await S.loadFonts([x]); const ims = await Promise.all(x.photos.map(S.loadImage)); if (my === token) S.drawSlide(cv.getContext('2d'), x, A.settings.theme, ims); ims.forEach((i) => i.close()); } catch (e) { oops(e); }
  };
  const step = (d) => { at = (at + d + slides.length) % slides.length; refresh(); };
  const radio = (k, opts, cls) => { const g = h('div', { class: cls, role: 'radiogroup' }, opts.map((o) => h('button.opt', { role: 'radio', 'aria-checked': String(s[k] === o.v), onclick: (e) => { setting(k, o.v); g.querySelectorAll('.opt').forEach((b) => b.setAttribute('aria-checked', b === e.currentTarget)); } }, h('strong', {}, o.t), o.d && h('small', {}, o.d)))); return g; };
  const check = (k, t, d) => h('label.check', {}, h('input', { type: 'checkbox', checked: s[k], onchange: (e) => setting(k, e.target.checked) }), h('span', {}, h('strong', {}, t), h('small', {}, d)));
  const mbox = h('div.musics'), jbox = h('div.jobs');
  const drawMusic = async () => {
    try { music = await api('GET', '/music'); } catch (e) { return oops(e); }
    if (A.settings.music && !music.some((m) => m.id === A.settings.music)) setting('music', 'piano');
    const row = (m) => h('div.music', {}, h('button.opt', { role: 'radio', 'aria-checked': String((A.settings.music || '') === m.id), onclick: () => { setting('music', m.id); drawMusic(); } }, h('strong', {}, m.name)),
      m.id ? h('button.btn', { onclick: (e) => play(m.id, e.currentTarget) }, '들어보기') : null,
      m.mine ? h('button.link', { onclick: async () => { if (await ask('음악을 지울까요?', m.name, '지우기', 'danger')) { await api('DELETE', `/music/${m.id}`).catch(oops); drawMusic(); } } }, '지우기') : null);
    mbox.replaceChildren(...music.map(row), row({ id: '', name: '음악 없이' }), h('button.btn', { onclick: addMusic }, '내 음악(MP3) 넣기'));
  };
  const addMusic = () => { const f = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.wav', onchange: async () => {
    if (!f.files[0]) return; if (f.files[0].size > 85e6) return toast('음악 파일이 너무 커요. 85MB보다 작은 것을 골라 주세요.');
    toast('음악을 넣는 중이에요.'); try { const m = await api('POST', `/music?${new URLSearchParams({ name: f.files[0].name })}`, f.files[0], true); setting('music', m.id); await drawMusic(); toast('음악을 넣었어요.'); } catch (e) { oops(e); } } }); f.click(); };
  const drawJobs = (list) => {
    A.jobs = list; const live = list.some((j) => ['queued', 'encoding'].includes(j.status));
    if (!live) clearInterval(poll);
    const key = JSON.stringify(list.map((j) => [j.id, j.status])); // 재생 중인 영상이 끊기지 않게, 상태가 바뀔 때만 새로 그린다
    if (jbox.dataset.key === key) { list.forEach((j) => { const p = jbox.querySelector(`[data-j="${j.id}"]`); if (p) { p.value = j.progress; p.previousSibling.textContent = `영상으로 바꾸는 중 ${Math.round(j.progress * 100)}%`; } }); return; }
    jbox.dataset.key = key;
    const del = (j, t) => h('button.link', { onclick: async () => { if (!await ask('영상을 지울까요?', '앨범과 사진은 그대로 남아요.', '지우기', 'danger')) return; await api('DELETE', `/jobs/${j.id}`).catch(oops); drawJobs(A.jobs.filter((x) => x.id !== j.id)); } }, t);
    jbox.replaceChildren(...list.map((j) => h('div.job', {},
      j.status === 'done' ? [h('video', { src: `/api/jobs/${j.id}/video#t=3`, controls: true, preload: 'metadata' }),
        h('div', {}, h('strong', {}, j.title), h('p', {}, `${mmss(j.seconds)} · ${mb(j.bytes)} · ${new Date(j.created_at).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`),
          h('a.btn.main', { href: `/api/jobs/${j.id}/video?download=1` }, '컴퓨터로 내려받기'), del(j, '영상 지우기'))]
        : j.status === 'error' ? [h('div', {}, h('strong', {}, '영상을 만들지 못했어요'), h('p', {}, '다시 만들기를 눌러 보세요. 또 안 되면 관리자에게 알려 주세요.'), del(j, '이 기록 지우기'))]
          : [h('div', {}, h('strong', {}, j.status === 'queued' ? '차례를 기다리는 중' : `영상으로 바꾸는 중 ${Math.round(j.progress * 100)}%`), h('progress', { max: 1, value: j.progress, dataset: { j: j.id } }), h('p', {}, '이제 창을 닫아도 돼요. 나중에 다시 들어오면 여기에 있어요.'), del(j, '그만 만들기'))])));
  };
  const watch = () => { clearInterval(poll); const a = A.id; poll = setInterval(async () => { try { const l = await api('GET', `/albums/${a}/jobs`); if (A?.id === a) drawJobs(l); } catch { /* 다음에 다시 */ } }, 2000); };
  const end = h('input', { maxLength: 60, value: s.ending, onchange: () => setting('ending', end.value.trim()) });
  const make = h('button.btn.main.huge', { onclick: () => makeVideo(make, (l) => { drawJobs(l); watch(); jbox.scrollIntoView({ block: 'center' }); }) }, '영상 만들기');
  const view = h('main', {}, h('div.video', {},
    h('section.preview', {}, cv, h('div.row.mid', {}, h('button.btn', { onclick: () => step(-1) }, '← 앞 장면'), count, h('button.btn', { onclick: () => step(1) }, '다음 장면 →'), h('button.btn', { onclick: () => show(slides) }, '여기서 바로 틀어보기')),
      len, loose ? h('p.warn', {}, `묶음에서 뺀 사진 ${loose}장은 영상에 나오지 않아요.`) : null, make),
    h('section.options', {},
      h('h2', {}, '디자인'), radio('theme', S.THEMES.map((t) => ({ v: t.id, t: t.name, d: t.desc })), 'themes'),
      h('h2', {}, '배경음악'), mbox,
      h('h2', {}, '사진 한 장을 보여 주는 시간'), radio('sec', [{ v: 4, t: '4초' }, { v: 6, t: '6초' }, { v: 8, t: '8초' }, { v: 10, t: '10초' }], 'line'),
      h('h2', {}, '사진 넘기기'), radio('transition', [{ v: 'cut', t: '바로 넘기기' }, { v: 'fade', t: '부드럽게 겹치기' }], 'line'),
      h('h2', {}, '그 밖에'), check('tags', '장소와 날짜 글씨', '사진 왼쪽 위에 보여 줘요'), check('pair', '세로 사진은 두 장씩', '세로로 찍은 사진을 나란히 보여 줘요'),
      h('label', {}, '마지막 인사말 (지우면 안 나와요)', end))),
    h('section.results', {}, h('h2', {}, '만든 영상'), h('p.help', {}, '최근 3개까지 남아요. 내려받은 영상은 계속 갖고 계실 수 있어요.'), jbox,
      h('div.tv', {}, h('h2', {}, 'TV로 보는 방법'), h('ol', {}, h('li', {}, '[컴퓨터로 내려받기]를 누르세요. 보통 다운로드 폴더에 저장돼요.'), h('li', {}, 'USB를 컴퓨터에 꽂고, 영상 파일을 USB로 복사하세요.'), h('li', {}, 'USB를 안전하게 뺀 다음 TV에 꽂으세요.'), h('li', {}, 'TV 리모컨으로 USB를 고르고 영상을 누르세요.')))));
  drawMusic(); drawJobs(A.jobs); if (A.jobs.some((j) => ['queued', 'encoding'].includes(j.status))) watch();
  refresh();
  return view;
}
async function makeVideo(btn, done) {
  if (rendering) return;
  rendering = true; btn.disabled = true; stopMusic();
  const slides = S.buildSlides(A, A.settings), theme = A.settings.theme, a = A;
  let stop = false, job = null;
  const label = h('strong', {}, '장면을 만드는 중'), m = h('progress', { max: slides.length, value: 0 });
  const box = h('div.working', { role: 'status' }, h('div', {}, label, m, h('p', {}, '이 단계가 끝날 때까지 창을 닫지 마세요.'), h('button.btn', { onclick: () => { stop = true; } }, '그만두기')));
  document.body.append(box);
  try {
    await S.loadFonts(slides);
    job = (await api('POST', `/albums/${a.id}/jobs`, { durations: slides.map((x) => x.dur), transition: a.settings.transition, music: a.settings.music || null })).id;
    const cv = document.createElement('canvas'); cv.width = S.W; cv.height = S.H; const c = cv.getContext('2d');
    for (let i = 0; i < slides.length; i++) {
      if (stop) throw new Error('영상 만들기를 그만뒀어요.');
      label.textContent = `장면을 만드는 중  ${i + 1} / ${slides.length}`; m.value = i;
      const ims = await Promise.all(slides[i].photos.map(S.loadImage));
      S.drawSlide(c, slides[i], theme, ims); ims.forEach((x) => x.close());
      const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', .94));
      for (let t = 0; ; t++) try { await api('PUT', `/jobs/${job}/slides/${i}`, b, true); break; } catch (e) { if (t >= 3 || e.status) throw e; await new Promise((r) => setTimeout(r, 1500 * (t + 1))); }
    }
    await api('POST', `/jobs/${job}/start`);
    done(await api('GET', `/albums/${a.id}/jobs`));
  } catch (e) { oops(e); if (job) api('DELETE', `/jobs/${job}`).catch(() => {}); }
  rendering = false; btn.disabled = false; box.remove();
}
function stopMusic() { audio?.pause(); audio = null; document.querySelectorAll('.music .playing').forEach((b) => { b.textContent = '들어보기'; b.classList.remove('playing'); }); }
function play(id, btn) { const was = btn.classList.contains('playing'); stopMusic(); if (was) return; audio = new Audio(`/api/music/${id}/file`); audio.play().catch(() => {}); audio.onended = stopMusic; btn.textContent = '멈추기'; btn.classList.add('playing'); }

// 영상으로 만들기 전에 화면에서 바로 보기
async function show(slides) {
  stopMusic(); let i = at, over = false, t; const s = { ...A.settings };
  const cs = [0, 1].map(() => h('canvas', { width: S.W, height: S.H }));
  const d = h('dialog.show', { 'aria-label': '바로 틀어보기', onclose: () => { over = true; clearTimeout(t); stopMusic(); if (document.fullscreenElement) document.exitFullscreen(); d.remove(); } }, cs, h('button.btn', { onclick: () => d.close() }, '닫기'));
  document.body.append(d); d.showModal(); d.requestFullscreen?.().catch(() => {});
  if (s.music) { audio = new Audio(`/api/music/${s.music}/file`); audio.loop = true; audio.play().catch(() => {}); }
  if (s.transition === 'cut') cs.forEach((c) => { c.style.transition = 'none'; });
  try { await S.loadFonts(slides); } catch { /* 기본 글꼴로 */ }
  let k = 0;
  const step = async () => {
    if (over) return; if (i >= slides.length) return d.close();
    const x = slides[i++], c = cs[k ^= 1];
    try { const ims = await Promise.all(x.photos.map(S.loadImage)); if (over) return; S.drawSlide(c.getContext('2d'), x, s.theme, ims); ims.forEach((q) => q.close()); } catch (e) { d.close(); return oops(e); }
    c.style.opacity = 1; cs[k ^ 1].style.opacity = 0; t = setTimeout(step, x.dur * 1000);
  };
  step();
}
L.lastFolder().then((x) => { last = x; }).finally(route);
