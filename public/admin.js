import { h, api, toast, oops, mb, mmss } from './ui.js';
const root = document.getElementById('app');
const ST = { uploading: '장면 받는 중', queued: '대기', encoding: '만드는 중', done: '완료', error: '실패' };
async function main() {
  let d;
  try { d = await api('GET', '/admin/stats'); } catch (e) { return e.status === 401 ? login() : root.replaceChildren(h('main.home', {}, h('p.empty', {}, e.message))); }
  const max = Math.max(1, ...d.days.map((x) => x.n)), pin = h('input', { inputMode: 'numeric', maxLength: 6, placeholder: '새 숫자 6자리' });
  root.replaceChildren(h('main.home.admin', {},
    h('header.hometop', {}, h('h1', {}, '여행 사진첩 관리자'), h('button.btn', { onclick: async () => { await api('POST', '/logout'); location.reload(); } }, '로그아웃')),
    d.ffmpeg === false ? h('p.warn', {}, '영상 변환기(ffmpeg)를 찾지 못했습니다. update.bat 을 실행한 뒤 다시 시작해 주세요.') : null,
    h('div.stats', {}, [['오늘', d.today], ['어제', d.yesterday], ['이번 달', d.month], ['누적', d.total]].map(([t, n]) => h('div', {}, h('small', {}, `${t} 방문자`), h('strong', {}, n.toLocaleString())))),
    h('section', {}, h('h2', {}, '최근 30일 방문자'), h('div.chart', {}, d.days.map((x) => h('div', { title: `${x.d}: ${x.n}명`, tabIndex: 0, 'aria-label': `${x.d} ${x.n}명` }, h('i', { style: `height:${x.n / max * 100}%` })))), h('div.row.between', {}, h('small', {}, d.days[0].d), h('small', {}, `가장 많은 날 ${max === 1 && !d.days.some((x) => x.n) ? 0 : max}명`), h('small', {}, d.days.at(-1).d))),
    h('section', {}, h('h2', {}, '많이 본 페이지'), table(['페이지', '횟수'], d.pages.map((p) => [p.page, p.n]))),
    h('section', {}, h('h2', {}, '어르신이 누르는 번호 바꾸기'), h('p.help', {}, '바꾸면 기존에 들어와 있던 기기도 새 번호를 다시 눌러야 합니다.'), h('div.row', {}, pin, h('button.btn.main', { onclick: async () => { try { await api('POST', '/admin/pin', { pin: pin.value }); pin.value = ''; toast('번호를 바꿨습니다.'); } catch (e) { oops(e); } } }, '바꾸기'))),
    h('section', {}, h('h2', {}, '앨범'), h('p.help', {}, d.free ? `디스크 남은 용량 ${mb(d.free)}` : ''), table(['이름', '사진', '용량', '상태'], d.albums.map((a) => [a.title, `${a.photos}장`, mb(a.bytes), a.deleted_at ? '지움 (30일 뒤 정리)' : '사용 중']))),
    h('section', {}, h('h2', {}, '최근 영상 작업'), table(['앨범', '상태', '길이', '용량', '오류'], d.jobs.map((j) => [j.title, j.status === 'encoding' ? `${Math.round(j.progress * 100)}%` : ST[j.status], j.seconds ? mmss(j.seconds) : '-', j.bytes ? mb(j.bytes) : '-', j.error || ''])))));
}
const table = (head, rows) => rows.length ? h('div.scroll', {}, h('table', {}, h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, String(x)))))))) : h('p.empty', {}, '아직 없습니다.');
function login() {
  const pw = h('input', { type: 'password', autocomplete: 'current-password', autofocus: true, required: true, id: 'pw' }), err = h('p', { id: 'err', role: 'alert' });
  root.replaceChildren(h('main.login', {}, h('form', { onsubmit: async (e) => { e.preventDefault(); try { await api('POST', '/login', { admin: true, pw: pw.value }); main(); } catch (x) { err.textContent = x.message.replaceAll('번호', '비밀번호'); pw.value = ''; } } },
    h('h1', {}, '관리자'), h('label', { htmlFor: 'pw' }, '관리자 비밀번호 (.env 파일의 ADMIN_PASSWORD)'), pw, err, h('button.btn.main.huge', {}, '들어가기'))));
}
main();
