export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}
export async function api(method, url, body, isRaw) {
  let r;
  try {
    r = await fetch(`/api${url}`, { method, headers: body ? { 'Content-Type': isRaw ? 'application/octet-stream' : 'application/json' } : {}, body: isRaw ? body : body && JSON.stringify(body) });
  } catch { throw new Error('인터넷이나 서버 연결이 끊겼어요. 잠시 뒤 다시 해 주세요.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/login') && !url.startsWith('/admin')) { location.href = '/'; throw new Error('다시 들어와 주세요.'); }
  if (!r.ok) throw Object.assign(new Error(j.error || '잘 안 됐어요. 다시 해 주세요.'), { status: r.status });
  return j;
}
let timer;
export function toast(msg, undo) {
  document.querySelector('.toast')?.remove(); clearTimeout(timer);
  const t = h('div.toast', { role: 'status' }, h('span', {}, msg), undo && h('button', { onclick: () => { t.remove(); undo(); } }, '되돌리기'));
  document.body.append(t); timer = setTimeout(() => t.remove(), undo ? 9000 : 4500);
}
export const oops = (e) => toast(e.message || '잘 안 됐어요.');
export function modal(title, body, buttons) { // buttons: [글자, 결과값, 종류]
  return new Promise((ok) => {
    const d = h('dialog.modal', { onclose: () => { d.remove(); ok(d.result ?? null); }, 'aria-label': title });
    d.append(h('form', { onsubmit: (e) => { e.preventDefault(); const b = buttons.at(-1); d.result = typeof b[1] === 'function' ? b[1]() : b[1]; if (d.result !== undefined) d.close(); } },
      h('h2', {}, title), body, h('div.row.end', {}, buttons.map(([t, v, k], i) => i === buttons.length - 1
        ? h('button.btn', { type: 'submit', class: k || 'main' }, t) : h('button.btn', { type: 'button', class: k || '', onclick: () => { d.result = v; d.close(); } }, t)))));
    document.body.append(d); d.showModal();
  });
}
export const ask = (title, text, yes, kind = 'main') => modal(title, h('p', {}, text), [['그만두기', false], [yes, true, kind]]);
export const mb = (b) => b > 1e9 ? `${(b / 1e9).toFixed(1)}GB` : `${Math.max(1, Math.round(b / 1e6))}MB`;
export const mmss = (s) => s >= 60 ? `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초` : `${Math.round(s)}초`;
