const express = require('express');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? null : 'dev-only-secret');
if (!SECRET) { console.error('JWT_SECRET is required in production'); process.exit(1); }

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'app.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL,
  hash TEXT NOT NULL, salt TEXT NOT NULL, goal INTEGER NOT NULL DEFAULT 2000);
CREATE TABLE IF NOT EXISTS entries(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL, name TEXT NOT NULL, meal TEXT NOT NULL, kcal INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_entries_user_date ON entries(user_id, date);
`);

const MEALS = ['Сніданок', 'Обід', 'Вечеря', 'Перекус'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const sign = (id) => jwt.sign({ sub: id }, SECRET, { expiresIn: '30d' });

// Простий обмежувач спроб входу: 10 спроб на 15 хвилин для пари IP + email
const attempts = new Map();
function tooMany(key) {
  const now = Date.now();
  const a = (attempts.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(key, a);
  return a.length >= 10;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (_req, res) => res.json({ ok: true }));

function creds(req, res) {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 120) {
    res.status(400).json({ error: 'Вкажіть коректний email' }); return null;
  }
  if (password.length < 8 || password.length > 200) {
    res.status(400).json({ error: 'Пароль має містити від 8 символів' }); return null;
  }
  return { email, password };
}

app.post('/api/register', (req, res) => {
  const c = creds(req, res); if (!c) return;
  const salt = crypto.randomBytes(16).toString('hex');
  try {
    const r = db.prepare('INSERT INTO users(email,hash,salt) VALUES(?,?,?)')
      .run(c.email, hashPw(c.password, salt), salt);
    res.status(201).json({ token: sign(r.lastInsertRowid) });
  } catch (e) {
    if (String(e.code).startsWith('SQLITE_CONSTRAINT')) return res.status(409).json({ error: 'Такий акаунт уже існує' });
    console.error(e); res.status(500).json({ error: 'Помилка сервера' });
  }
});

app.post('/api/login', (req, res) => {
  const c = creds(req, res); if (!c) return;
  const key = req.ip + '|' + c.email;
  if (tooMany(key)) return res.status(429).json({ error: 'Забагато спроб. Спробуйте за 15 хвилин' });
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(c.email);
  const ok = u && crypto.timingSafeEqual(Buffer.from(hashPw(c.password, u.salt), 'hex'), Buffer.from(u.hash, 'hex'));
  if (!ok) { attempts.get(key).push(Date.now()); return res.status(401).json({ error: 'Невірний email або пароль' }); }
  res.json({ token: sign(u.id) });
});

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  try {
    req.uid = jwt.verify(h.replace(/^Bearer /, ''), SECRET).sub;
    next();
  } catch { res.status(401).json({ error: 'Потрібно увійти' }); }
}

app.get('/api/me', auth, (req, res) => {
  const u = db.prepare('SELECT email, goal FROM users WHERE id=?').get(req.uid);
  if (!u) return res.status(401).json({ error: 'Потрібно увійти' });
  res.json(u);
});

app.put('/api/goal', auth, (req, res) => {
  const g = Number(req.body.goal);
  if (!Number.isInteger(g) || g < 500 || g > 10000) return res.status(400).json({ error: 'Ціль має бути від 500 до 10000 ккал' });
  db.prepare('UPDATE users SET goal=? WHERE id=?').run(g, req.uid);
  res.json({ goal: g });
});

app.get('/api/entries', auth, (req, res) => {
  const { from, to } = req.query;
  if (!DATE_RE.test(from || '') || !DATE_RE.test(to || '')) return res.status(400).json({ error: 'Невірний діапазон дат' });
  res.json(db.prepare('SELECT id,date,name,meal,kcal FROM entries WHERE user_id=? AND date BETWEEN ? AND ? ORDER BY id')
    .all(req.uid, from, to));
});

app.post('/api/entries', auth, (req, res) => {
  const { date, meal } = req.body;
  const name = String(req.body.name || '').trim();
  const kcal = Number(req.body.kcal);
  if (!DATE_RE.test(date || '') || !name || name.length > 80 || !MEALS.includes(meal) ||
      !Number.isInteger(kcal) || kcal < 1 || kcal > 5000) {
    return res.status(400).json({ error: 'Перевірте назву, калорійність і дату' });
  }
  const r = db.prepare('INSERT INTO entries(user_id,date,name,meal,kcal) VALUES(?,?,?,?,?)')
    .run(req.uid, date, name, meal, kcal);
  res.status(201).json({ id: r.lastInsertRowid, date, name, meal, kcal });
});

app.delete('/api/entries/:id', auth, (req, res) => {
  const r = db.prepare('DELETE FROM entries WHERE id=? AND user_id=?').run(Number(req.params.id), req.uid);
  res.status(r.changes ? 204 : 404).end();
});

app.listen(PORT, () => console.log('Listening on ' + PORT));
