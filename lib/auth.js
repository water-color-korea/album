'use strict';
const crypto = require('crypto');
const cfg = require('./config');

const sign = (s) => crypto.createHmac('sha256', cfg.SESSION_SECRET).update(s).digest('base64url');
const same = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
// 비밀번호를 바꾸면 기존 로그인도 풀리도록 서명에 비밀번호 버전을 섞는다
const ver = () => sign('a' + cfg.ADMIN_PASSWORD).slice(0, 8);

function cookies(req) {
  const out = {};
  for (const p of (req.headers.cookie || '').split(';')) {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  }
  return out;
}
const secure = (req) => req.headers['x-forwarded-proto'] === 'https' || /"scheme":"https"/.test(req.headers['cf-visitor'] || '');
function setCookie(req, res, name, value, seconds) {
  res.append('Set-Cookie', `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Lax${secure(req) ? '; Secure' : ''}`);
}
const DAYS = { admin: 7 };
function login(req, res, role) {
  const body = `${role}.${ver(role)}.${Date.now() + DAYS[role] * 864e5}`;
  setCookie(req, res, `al_${role}`, `${body}.${sign(body)}`, DAYS[role] * 86400);
}
function has(req, role) {
  const v = cookies(req)[`al_${role}`];
  if (!v) return false;
  const i = v.lastIndexOf('.'), body = v.slice(0, i);
  if (!same(v.slice(i + 1), sign(body))) return false;
  const [r, vv, exp] = body.split('.');
  return r === role && vv === ver(role) && Number(exp) > Date.now();
}

// 5번 틀리면 10분 잠금 (메모리에만 보관, IP는 저장하지 않음)
const fails = new Map();
const ipOf = (req) => req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?';
function lockedFor(req, role) {
  const f = fails.get(role + ipOf(req));
  return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 60000) : 0;
}
function fail(req, role) {
  const k = role + ipOf(req), f = fails.get(k) || { n: 0, until: 0, at: 0 };
  f.n++; f.at = Date.now();
  if (f.n >= 5) { f.until = Date.now() + 600e3; f.n = 0; }
  fails.set(k, f);
  return f.until > Date.now() ? 0 : 5 - f.n;
}
const clear = (req, role) => fails.delete(role + ipOf(req));
setInterval(() => { for (const [k, f] of fails) if (Date.now() - f.at > 36e5) fails.delete(k); }, 6e5).unref();

module.exports = { same, login, has, cookies, setCookie, lockedFor, fail, clear };
