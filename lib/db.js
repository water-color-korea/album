'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const { DATA } = require('./config');
for (const d of ['photos', 'jobs', 'videos', 'music']) fs.mkdirSync(path.join(DATA, d), { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'album.db'));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS albums(
  id TEXT PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT NOT NULL DEFAULT '',
  settings TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, deleted_at INTEGER);
CREATE TABLE IF NOT EXISTS chapters(
  id TEXT PRIMARY KEY, album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'place', title TEXT NOT NULL, date_text TEXT NOT NULL DEFAULT '', pos INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS photos(
  id TEXT PRIMARY KEY, album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL,
  pos INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', taken_at TEXT, name TEXT NOT NULL DEFAULT '',
  w INTEGER NOT NULL, h INTEGER NOT NULL, v INTEGER NOT NULL DEFAULT 1, bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, deleted_at INTEGER);
CREATE INDEX IF NOT EXISTS photos_album ON photos(album_id, chapter_id, pos);
CREATE TABLE IF NOT EXISTS jobs(
  id TEXT PRIMARY KEY, album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  status TEXT NOT NULL, spec TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0, error TEXT,
  title TEXT NOT NULL, seconds REAL NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, finished_at INTEGER);
CREATE TABLE IF NOT EXISTS music(id TEXT PRIMARY KEY, name TEXT NOT NULL, file TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS visits(day TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pageviews(day TEXT NOT NULL, page TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day,page));
`);
// 나중에 더한 칸 (이미 쓰던 데이터베이스도 그대로 이어서 쓰기)
if (!db.prepare('PRAGMA table_info(photos)').all().some((c) => c.name === 'src')) db.exec("ALTER TABLE photos ADD COLUMN src TEXT NOT NULL DEFAULT ''");
const cache = new Map();
const q = (sql) => { if (!cache.has(sql)) cache.set(sql, db.prepare(sql)); return cache.get(sql); };
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
module.exports = { db, q, tx };
