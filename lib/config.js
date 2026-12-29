'use strict';
// .env 읽기 + 처음 실행 때 자동 생성
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, '.env');

function parse(text) {
  const out = {};
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}
function setLine(text, key, value) {
  const re = new RegExp(`^${key}=.*$`, 'm');
  return re.test(text) ? text.replace(re, () => `${key}=${value}`) : `${text.trimEnd()}\n${key}=${value}\n`;
}
let text = fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
let env = parse(text);
let changed = !fs.existsSync(FILE);
const need = {
  ADMIN_PASSWORD: () => crypto.randomBytes(6).toString('base64url'),
  ALBUM_PIN: () => String(crypto.randomInt(100000, 1000000)),
  SESSION_SECRET: () => crypto.randomBytes(32).toString('hex'),
};
for (const [k, make] of Object.entries(need)) if (!env[k]) { text = setLine(text, k, make()); changed = true; }
if (changed) { fs.writeFileSync(FILE, text); env = parse(text); }

const get = (k, d) => process.env[k] || env[k] || d;
module.exports = {
  ROOT,
  PORT: Number(get('PORT', 4870)),
  PUBLIC_URL: get('PUBLIC_URL', ''),
  ADMIN_PASSWORD: get('ADMIN_PASSWORD'),
  ALBUM_PIN: get('ALBUM_PIN'),
  SESSION_SECRET: get('SESSION_SECRET'),
  DATA: path.resolve(ROOT, get('DATA_DIR', 'data')),
  FFMPEG: get('FFMPEG_PATH', ''),
};
