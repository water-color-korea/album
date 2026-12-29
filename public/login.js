import { api } from './ui.js';
const pw = document.getElementById('pw'), err = document.getElementById('err');
let busy = false;
async function enter() {
  if (busy) return; busy = true;
  try { await api('POST', '/login', { pw: pw.value }); location.reload(); } catch (e) { err.textContent = e.message; pw.value = ''; pw.focus(); }
  busy = false;
}
document.getElementById('f').onsubmit = (e) => { e.preventDefault(); enter(); };
pw.oninput = () => { if (pw.value.length === 6) enter(); };
