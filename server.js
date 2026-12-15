/* ============================================================
   Bobonooff CRM — telefon do'koni uchun CRM (server)
   - Node.js 24+, tashqi kutubxonasiz: node:http + node:sqlite
   - Rollar: admin (hammasi) va sotuvchi (sotuv, mijoz, to'lov)
   - Xavfsizlik: scrypt parol xeshi, HttpOnly sessiya, Origin
     tekshiruvi, rol ruxsatlari HAR BIR so'rovda serverda
   ============================================================ */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const BRANDS = ['Apple', 'Samsung', 'Xiaomi', 'Redmi', 'Poco', 'Honor', 'Huawei', 'Google Pixel', 'OnePlus',
  'Realme', 'Vivo', 'Oppo', 'Tecno', 'Infinix', 'Nokia', 'Motorola', 'Boshqa'];
const MEMORY = ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'];
const SOURCES = ["Do'konga keldi", 'Instagram', 'Telegram', 'OLX', 'Tavsiya', 'Boshqa'];
const METHODS = ['naqd', 'karta', "o'tkazma"];
const PHONE_STATUS = ['stock', 'reserved', 'repair', 'sold'];
const SESSION_HOURS = 12;
const PHOTO_MAX = 3 * 1024 * 1024;

function createApp(opts = {}) {
  const dataDir = opts.dataDir || process.env.DATA_DIR || path.join(__dirname, 'data');
  const publicDir = path.join(__dirname, 'public');
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'crm.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, login TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin','seller')), active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '', created_by INTEGER REFERENCES users(id), created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS phones (
      id INTEGER PRIMARY KEY, brand TEXT NOT NULL, model TEXT NOT NULL, memory TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '', imei TEXT NOT NULL UNIQUE, condition TEXT NOT NULL, battery INTEGER,
      buy_price INTEGER NOT NULL, sell_price INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'stock',
      supplier_id INTEGER REFERENCES customers(id), supplier_name TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id), created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY, phone_id INTEGER NOT NULL REFERENCES phones(id), customer_id INTEGER NOT NULL REFERENCES customers(id),
      price INTEGER NOT NULL, warranty_days INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'done', created_by INTEGER REFERENCES users(id), created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), amount INTEGER NOT NULL,
      method TEXT NOT NULL, created_by INTEGER REFERENCES users(id), created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE, text TEXT NOT NULL,
      due TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, assigned_to INTEGER REFERENCES users(id),
      created_by INTEGER REFERENCES users(id), created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS log (
      id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sales_time ON sales(created_at);
    CREATE INDEX IF NOT EXISTS pay_sale ON payments(sale_id);
  `);
  const q = (sql) => db.prepare(sql);
  // Migratsiya: telefon rasmi (eski bazalarda ustun yo'q bo'lishi mumkin)
  if (!q('PRAGMA table_info(phones)').all().some((c) => c.name === 'photo')) db.exec("ALTER TABLE phones ADD COLUMN photo TEXT NOT NULL DEFAULT ''");
  const photoDir = path.join(dataDir, 'photos');
  fs.mkdirSync(photoDir, { recursive: true });
  const PHOTO_RE = /^\d+-[a-f0-9]{16}\.(jpg|png|webp)$/;
  const PHOTO_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  const removePhoto = (name) => { if (name && PHOTO_RE.test(name)) fs.rm(path.join(photoDir, name), { force: true }, () => {}); };
  const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

  // ---------- Parollar va sessiyalar ----------
  function hashPassword(pw) {
    const salt = crypto.randomBytes(16);
    return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
  }
  function checkPassword(pw, stored) {
    const [alg, s, h] = String(stored).split('$');
    if (alg !== 'scrypt' || !s || !h) return false;
    const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 32), b = Buffer.from(h, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  // Birinchi ishga tushishda admin yaratiladi (parol muhit o'zgaruvchisidan)
  if (!q('SELECT 1 FROM users').get()) {
    const pw = opts.adminPassword || process.env.ADMIN_PASSWORD;
    if (!pw || pw.length < 10) throw new Error('Birinchi ishga tushirish: ADMIN_PASSWORD (kamida 10 belgi) kerak');
    q("INSERT INTO users (name, login, pass_hash, role, created_at) VALUES ('Administrator', 'admin', ?, 'admin', ?)").run(hashPassword(pw), Date.now());
  }
  const fails = new Map();
  const recentFails = (ip) => (fails.get(ip) || []).filter((t) => t > Date.now() - 15 * 60e3);
  function setCookie(res, req, value, maxAge) {
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `crm_sid=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`);
  }
  function currentUser(req) {
    const m = /(?:^|;\s*)crm_sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
    if (!m) return null;
    const r = q(`SELECT u.id, u.name, u.login, u.role, u.active, s.expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(m[1]);
    if (!r || !r.active || r.expires < Date.now()) { q('DELETE FROM sessions WHERE token = ?').run(m[1]); return null; }
    q('UPDATE sessions SET expires = ? WHERE token = ?').run(Date.now() + SESSION_HOURS * 3600e3, m[1]); // faol bo'lsa uzayadi
    r.token = m[1];
    return r;
  }
  setInterval(() => q('DELETE FROM sessions WHERE expires < ?').run(Date.now()), 3600e3).unref();

  // ---------- Yordamchilar ----------
  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const bad = (m) => new HttpError(400, m);
  const str = (v, max, field, min = 0) => {
    const s = String(v ?? '').trim();
    if (s.length < min) throw bad(`${field} kiritilmagan`);
    if (s.length > max) throw bad(`${field} juda uzun (ko'pi bilan ${max} belgi)`);
    return s;
  };
  const money = (v, field, min = 0) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > 2e9) throw bad(`${field} noto'g'ri`);
    return n;
  };
  const oneOf = (v, list, field) => { if (!list.includes(v)) throw bad(`${field} ro'yxatdan tanlansin`); return v; };
  function normPhone(v) {
    let d = String(v || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.length === 9) d = '998' + d;
    if (!/^998\d{9}$/.test(d)) throw bad("Telefon raqam +998 XX XXX XX XX ko'rinishida bo'lsin");
    return d;
  }
  function checkImei(v) {
    const d = String(v || '').replace(/\D/g, '');
    if (!/^\d{15}$/.test(d)) throw bad("IMEI 15 ta raqamdan iborat bo'lishi kerak");
    let sum = 0; // Luhn tekshiruvi
    for (let i = 0; i < 15; i++) { let n = +d[i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
    if (sum % 10) throw bad("IMEI noto'g'ri (nazorat raqami mos kelmadi)");
    return d;
  }
  const dayStart = (s) => { const d = /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(s + 'T00:00:00+05:00') : null; return d && !isNaN(d) ? d.getTime() : null; };
  const audit = (me, action, detail = '') => q('INSERT INTO log (user_id, action, detail, created_at) VALUES (?, ?, ?, ?)').run(me ? me.id : null, action, String(detail).slice(0, 300), Date.now());
  const paidOf = (saleId) => q('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE sale_id = ?').get(saleId).s;
  const isAdmin = (me) => me.role === 'admin';
  const adminOnly = (me) => { if (!isAdmin(me)) throw new HttpError(403, 'Bu amal faqat admin uchun'); };

  function phoneOut(p, me) {
    const o = { id: p.id, brand: p.brand, model: p.model, memory: p.memory, color: p.color, imei: p.imei, condition: p.condition,
      battery: p.battery, sell_price: p.sell_price, status: p.status, supplier_id: p.supplier_id, supplier_name: p.supplier_name,
      note: p.note, photo: p.photo ? `/api/photos/${p.photo}` : '', created_at: p.created_at };
    if (isAdmin(me)) o.buy_price = p.buy_price; // sotuvchi xarid narxini ko'rmaydi
    if (p.supplier_id) { const c = q('SELECT name FROM customers WHERE id = ?').get(p.supplier_id); o.supplier_name = c ? c.name : o.supplier_name; }
    return o;
  }
  function saleOut(s, me) {
    const p = q('SELECT brand, model, memory, imei, buy_price FROM phones WHERE id = ?').get(s.phone_id);
    const c = q('SELECT name, phone FROM customers WHERE id = ?').get(s.customer_id);
    const u = q('SELECT name FROM users WHERE id = ?').get(s.created_by);
    const paid = paidOf(s.id);
    const o = { id: s.id, phone_id: s.phone_id, phone: `${p.brand} ${p.model}${p.memory ? ' ' + p.memory : ''}`, imei: p.imei,
      customer_id: s.customer_id, customer: c.name, customer_phone: c.phone, price: s.price, paid,
      debt: s.status === 'done' ? Math.max(0, s.price - paid) : 0, warranty_days: s.warranty_days, note: s.note, status: s.status,
      seller: u ? u.name : '', created_at: s.created_at };
    if (isAdmin(me)) o.profit = s.status === 'done' ? s.price - p.buy_price : 0;
    return o;
  }
  function customerOut(c) {
    const st = q(`SELECT COUNT(*) n, COALESCE(SUM(price),0) total FROM sales WHERE customer_id = ? AND status = 'done'`).get(c.id);
    const debt = q(`SELECT COALESCE(SUM(s.price - (SELECT COALESCE(SUM(amount),0) FROM payments WHERE sale_id = s.id)),0) d
                    FROM sales s WHERE s.customer_id = ? AND s.status = 'done'`).get(c.id).d;
    return { id: c.id, name: c.name, phone: c.phone, source: c.source, note: c.note, created_at: c.created_at,
      purchases: st.n, total: st.total, debt: Math.max(0, debt) };
  }

  // ---------- Marshrutlar ----------
  const routes = [];
  const route = (method, pattern, fn, open = false) => routes.push({ method, re: new RegExp('^' + pattern + '$'), fn, open });

  route('POST', '/api/login', ({ req, res, body, ip }) => {
    if (recentFails(ip).length >= 10) throw new HttpError(429, "Juda ko'p urinish. 15 daqiqadan keyin qayta urining");
    const u = q('SELECT * FROM users WHERE login = ?').get(String(body.login || '').trim().toLowerCase());
    if (!u || !u.active || !checkPassword(String(body.password || ''), u.pass_hash)) {
      fails.set(ip, [...recentFails(ip), Date.now()]);
      throw new HttpError(401, "Login yoki parol noto'g'ri");
    }
    fails.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    q('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(token, u.id, Date.now() + SESSION_HOURS * 3600e3);
    setCookie(res, req, token, SESSION_HOURS * 3600);
    audit(u, 'login');
    return { ok: true };
  }, true);
  route('GET', '/api/me', ({ me }) => ({ user: me ? { id: me.id, name: me.name, login: me.login, role: me.role } : null }), true);
  route('POST', '/api/logout', ({ req, res, me }) => { q('DELETE FROM sessions WHERE token = ?').run(me.token); setCookie(res, req, '', 0); return { ok: true }; });
  route('POST', '/api/password', ({ me, body }) => {
    const u = q('SELECT pass_hash FROM users WHERE id = ?').get(me.id);
    if (!checkPassword(String(body.old || ''), u.pass_hash)) throw bad("Joriy parol noto'g'ri");
    const np = String(body.new || '');
    if (np.length < 10) throw bad("Yangi parol kamida 10 belgi bo'lsin");
    q('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(np), me.id);
    q('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(me.id, me.token);
    audit(me, 'parol o\'zgartirildi');
    return { ok: true };
  });
  route('GET', '/api/meta', () => ({ brands: BRANDS, memory: MEMORY, sources: SOURCES, methods: METHODS }));

  // ----- Mijozlar -----
  route('GET', '/api/customers', ({ url }) => {
    const t = (url.searchParams.get('q') || '').trim();
    const like = '%' + t.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    const rows = t ? q("SELECT * FROM customers WHERE name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 300").all(like, '%' + t.replace(/\D/g, '') + '%')
      : q('SELECT * FROM customers ORDER BY id DESC LIMIT 300').all();
    return { items: rows.map(customerOut) };
  });
  function customerFields(b) {
    const source = str(b.source, 30, 'Manba');
    if (source && !SOURCES.includes(source)) throw bad("Manba ro'yxatdan tanlansin");
    return { name: str(b.name, 60, 'Ism', 2), phone: normPhone(b.phone), source, note: str(b.note, 1000, 'Izoh') };
  }
  function createCustomer(b, me) {
    const v = customerFields(b);
    if (v.phone && q('SELECT 1 FROM customers WHERE phone = ?').get(v.phone)) throw new HttpError(409, 'Bu raqamli mijoz bazada bor');
    const r = q('INSERT INTO customers (name, phone, source, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(v.name, v.phone, v.source, v.note, me.id, Date.now());
    audit(me, 'mijoz qo\'shildi', v.name);
    return Number(r.lastInsertRowid);
  }
  route('POST', '/api/customers', ({ body, me }) => ({ id: createCustomer(body, me) }));
  route('GET', '/api/customers/(\\d+)', ({ m, me }) => {
    const c = q('SELECT * FROM customers WHERE id = ?').get(Number(m[1]));
    if (!c) throw new HttpError(404, 'Mijoz topilmadi');
    return {
      ...customerOut(c),
      sales: q('SELECT * FROM sales WHERE customer_id = ? ORDER BY id DESC').all(c.id).map((s) => saleOut(s, me)),
      sold_to_us: q('SELECT * FROM phones WHERE supplier_id = ? ORDER BY id DESC').all(c.id).map((p) => phoneOut(p, me)),
      tasks: q('SELECT * FROM tasks WHERE customer_id = ? ORDER BY done, due').all(c.id)
    };
  });
  route('PUT', '/api/customers/(\\d+)', ({ m, body, me }) => {
    const id = Number(m[1]);
    if (!q('SELECT 1 FROM customers WHERE id = ?').get(id)) throw new HttpError(404, 'Mijoz topilmadi');
    const v = customerFields(body);
    if (v.phone && q('SELECT 1 FROM customers WHERE phone = ? AND id != ?').get(v.phone, id)) throw new HttpError(409, 'Bu raqamli boshqa mijoz bor');
    q('UPDATE customers SET name=?, phone=?, source=?, note=? WHERE id=?').run(v.name, v.phone, v.source, v.note, id);
    audit(me, 'mijoz tahrirlandi', v.name);
    return { ok: true };
  });
  route('DELETE', '/api/customers/(\\d+)', ({ m, me }) => {
    adminOnly(me);
    const id = Number(m[1]);
    if (q('SELECT 1 FROM sales WHERE customer_id = ?').get(id) || q('SELECT 1 FROM phones WHERE supplier_id = ?').get(id)) {
      throw bad("Mijozning savdo tarixi bor, uni o'chirib bo'lmaydi");
    }
    const c = q('SELECT name FROM customers WHERE id = ?').get(id);
    if (!c) throw new HttpError(404, 'Mijoz topilmadi');
    q('DELETE FROM customers WHERE id = ?').run(id);
    audit(me, 'mijoz o\'chirildi', c.name);
    return { ok: true };
  });

  // ----- Ombor (telefonlar) -----
  route('GET', '/api/phones', ({ url, me }) => {
    const p = url.searchParams, where = ['1=1'], args = [];
    const st = p.get('status');
    if (st === 'available') where.push("status IN ('stock','reserved')");
    else if (PHONE_STATUS.includes(st)) { where.push('status = ?'); args.push(st); }
    if (BRANDS.includes(p.get('brand'))) { where.push('brand = ?'); args.push(p.get('brand')); }
    const t = (p.get('q') || '').trim();
    if (t) { where.push("(brand || ' ' || model || ' ' || imei || ' ' || color) LIKE ? ESCAPE '\\'"); args.push('%' + t.replace(/[\\%_]/g, (c) => '\\' + c) + '%'); }
    return { items: q(`SELECT * FROM phones WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 500`).all(...args).map((x) => phoneOut(x, me)) };
  });
  function phoneFields(b) {
    const battery = b.battery === '' || b.battery == null ? null : Number(b.battery);
    if (battery !== null && (!Number.isInteger(battery) || battery < 1 || battery > 100)) throw bad("Batareya 1–100% oralig'ida");
    const memory = str(b.memory, 10, 'Xotira');
    if (memory && !MEMORY.includes(memory)) throw bad("Xotira ro'yxatdan tanlansin");
    const v = {
      brand: oneOf(b.brand, BRANDS, 'Brend'), model: str(b.model, 60, 'Model', 1), memory, color: str(b.color, 30, 'Rang'),
      imei: checkImei(b.imei), condition: oneOf(b.condition, ['yangi', 'ishlatilgan'], 'Holati'), battery,
      buy_price: money(b.buy_price, 'Xarid narxi', 1000), sell_price: money(b.sell_price, 'Sotuv narxi', 1000),
      note: str(b.note, 1000, 'Izoh'), supplier_name: str(b.supplier_name, 60, 'Ta\'minotchi'),
      supplier_id: b.supplier_id ? Number(b.supplier_id) : null
    };
    if (v.supplier_id && !q('SELECT 1 FROM customers WHERE id = ?').get(v.supplier_id)) throw bad('Sotuvchi mijoz topilmadi');
    return v;
  }
  route('POST', '/api/phones', ({ body, me }) => {
    adminOnly(me);
    const v = phoneFields(body);
    if (q('SELECT 1 FROM phones WHERE imei = ?').get(v.imei)) throw new HttpError(409, 'Bu IMEI bazada bor');
    const r = q(`INSERT INTO phones (brand, model, memory, color, imei, condition, battery, buy_price, sell_price, supplier_id, supplier_name, note, created_by, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(v.brand, v.model, v.memory, v.color, v.imei, v.condition, v.battery, v.buy_price, v.sell_price, v.supplier_id, v.supplier_name, v.note, me.id, Date.now());
    audit(me, 'omborga telefon qo\'shildi', `${v.brand} ${v.model}, IMEI ${v.imei}, ${v.buy_price} so'm`);
    return { id: Number(r.lastInsertRowid) };
  });
  route('PUT', '/api/phones/(\\d+)', ({ m, body, me }) => {
    adminOnly(me);
    const id = Number(m[1]);
    const old = q('SELECT * FROM phones WHERE id = ?').get(id);
    if (!old) throw new HttpError(404, 'Telefon topilmadi');
    const v = phoneFields(body);
    if (q('SELECT 1 FROM phones WHERE imei = ? AND id != ?').get(v.imei, id)) throw new HttpError(409, 'Bu IMEI boshqa telefonda bor');
    let status = old.status;
    if (old.status !== 'sold' && body.status) status = oneOf(body.status, ['stock', 'reserved', 'repair'], 'Holat');
    q(`UPDATE phones SET brand=?, model=?, memory=?, color=?, imei=?, condition=?, battery=?, buy_price=?, sell_price=?, supplier_id=?, supplier_name=?, note=?, status=? WHERE id=?`)
      .run(v.brand, v.model, v.memory, v.color, v.imei, v.condition, v.battery, v.buy_price, v.sell_price, v.supplier_id, v.supplier_name, v.note, status, id);
    audit(me, 'telefon tahrirlandi', `${v.brand} ${v.model}, IMEI ${v.imei}`);
    return { ok: true };
  });
  route('POST', '/api/phones/(\\d+)/status', ({ m, body, me }) => {
    const p = q('SELECT * FROM phones WHERE id = ?').get(Number(m[1]));
    if (!p) throw new HttpError(404, 'Telefon topilmadi');
    if (p.status === 'sold') throw bad('Sotilgan telefon holatini bu yerda o\'zgartirib bo\'lmaydi');
    const st = oneOf(body.status, ['stock', 'reserved', 'repair'], 'Holat');
    if (!isAdmin(me) && st === 'repair') adminOnly(me);
    q('UPDATE phones SET status = ? WHERE id = ?').run(st, p.id);
    audit(me, 'telefon holati', `${p.brand} ${p.model}: ${st}`);
    return { ok: true };
  });
  route('DELETE', '/api/phones/(\\d+)', ({ m, me }) => {
    adminOnly(me);
    const p = q('SELECT * FROM phones WHERE id = ?').get(Number(m[1]));
    if (!p) throw new HttpError(404, 'Telefon topilmadi');
    if (q('SELECT 1 FROM sales WHERE phone_id = ?').get(p.id)) throw bad("Bu telefon sotuvlarda bor, o'chirib bo'lmaydi");
    q('DELETE FROM phones WHERE id = ?').run(p.id);
    removePhoto(p.photo);
    audit(me, 'telefon o\'chirildi', `${p.brand} ${p.model}, IMEI ${p.imei}`);
    return { ok: true };
  });

  // ----- Telefon rasmi -----
  // Brauzer rasmni kichraytirib, data URL ko'rinishida yuboradi; server faylning haqiqiy turini baytlaridan tekshiradi
  function imageType(buf) {
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
    return null;
  }
  route('POST', '/api/phones/(\\d+)/photo', ({ m, body, me }) => {
    adminOnly(me);
    const p = q('SELECT * FROM phones WHERE id = ?').get(Number(m[1]));
    if (!p) throw new HttpError(404, 'Telefon topilmadi');
    const mm = /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ''));
    if (!mm) throw bad('Rasm yuborilmadi');
    const buf = Buffer.from(mm[1], 'base64');
    if (buf.length > PHOTO_MAX) throw new HttpError(413, 'Rasm juda katta (ko\'pi bilan 3 MB)');
    const ext = imageType(buf);
    if (!ext) throw bad('Faqat JPG, PNG yoki WEBP rasm');
    const name = `${p.id}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(photoDir, name), buf, { mode: 0o600 });
    q('UPDATE phones SET photo = ? WHERE id = ?').run(name, p.id);
    removePhoto(p.photo);
    audit(me, 'telefon rasmi', `${p.brand} ${p.model}`);
    return { photo: `/api/photos/${name}` };
  });
  route('DELETE', '/api/phones/(\\d+)/photo', ({ m, me }) => {
    adminOnly(me);
    const p = q('SELECT * FROM phones WHERE id = ?').get(Number(m[1]));
    if (!p) throw new HttpError(404, 'Telefon topilmadi');
    q("UPDATE phones SET photo = '' WHERE id = ?").run(p.id);
    removePhoto(p.photo);
    audit(me, 'telefon rasmi o\'chirildi', `${p.brand} ${p.model}`);
    return { ok: true };
  });
  // Rasmlar faqat tizimga kirganlarga ko'rinadi
  route('GET', '/api/photos/([^/]+)', ({ m, res }) => {
    const name = m[1];
    if (!PHOTO_RE.test(name)) throw new HttpError(404, 'Rasm topilmadi');
    let buf;
    try { buf = fs.readFileSync(path.join(photoDir, name)); } catch { throw new HttpError(404, 'Rasm topilmadi'); }
    res.writeHead(200, { 'Content-Type': PHOTO_TYPES[name.split('.').pop()], 'Cache-Control': 'private, max-age=604800, immutable', 'Content-Length': buf.length });
    res.end(buf);
  });

  // ----- Sotuvlar -----
  route('GET', '/api/sales', ({ url, me }) => {
    const p = url.searchParams, where = ['1=1'], args = [];
    const from = dayStart(p.get('from')), to = dayStart(p.get('to'));
    if (from) { where.push('created_at >= ?'); args.push(from); }
    if (to) { where.push('created_at < ?'); args.push(to + 864e5); }
    if (!isAdmin(me) && p.get('mine') === '1') { where.push('created_by = ?'); args.push(me.id); }
    let items = q(`SELECT * FROM sales WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 1000`).all(...args).map((s) => saleOut(s, me));
    const t = (p.get('q') || '').toLowerCase().trim();
    if (t) items = items.filter((s) => `${s.phone} ${s.imei} ${s.customer} ${s.customer_phone}`.toLowerCase().includes(t));
    if (p.get('debt') === '1') items = items.filter((s) => s.debt > 0);
    return { items };
  });
  route('POST', '/api/sales', ({ body, me }) => tx(() => {
    const p = q('SELECT * FROM phones WHERE id = ?').get(Number(body.phone_id));
    if (!p) throw new HttpError(404, 'Telefon topilmadi');
    if (!['stock', 'reserved'].includes(p.status)) throw bad('Bu telefon sotuvda emas');
    const customerId = body.customer_id ? Number(body.customer_id) : createCustomer(body.new_customer || {}, me);
    if (!q('SELECT 1 FROM customers WHERE id = ?').get(customerId)) throw bad('Mijoz topilmadi');
    const price = money(body.price, 'Sotuv narxi', 1000);
    const paid = money(body.paid || 0, "To'langan summa");
    if (paid > price) throw bad("To'langan summa narxdan oshmasin");
    const warranty = Number(body.warranty_days || 0);
    if (![0, 7, 14, 30, 90, 180, 365].includes(warranty)) throw bad("Kafolat muddati noto'g'ri");
    const r = q('INSERT INTO sales (phone_id, customer_id, price, warranty_days, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, customerId, price, warranty, str(body.note, 500, 'Izoh'), me.id, Date.now());
    const saleId = Number(r.lastInsertRowid);
    if (paid > 0) q('INSERT INTO payments (sale_id, amount, method, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(saleId, paid, oneOf(body.method || 'naqd', METHODS, "To'lov turi"), me.id, Date.now());
    q("UPDATE phones SET status = 'sold' WHERE id = ?").run(p.id);
    audit(me, 'sotuv', `${p.brand} ${p.model} — ${price} so'm, to'landi ${paid}`);
    return { id: saleId };
  }));
  route('GET', '/api/sales/(\\d+)', ({ m, me }) => {
    const s = q('SELECT * FROM sales WHERE id = ?').get(Number(m[1]));
    if (!s) throw new HttpError(404, 'Sotuv topilmadi');
    return { ...saleOut(s, me), payments: q('SELECT p.*, u.name AS by_name FROM payments p LEFT JOIN users u ON u.id = p.created_by WHERE sale_id = ? ORDER BY p.id').all(s.id) };
  });
  route('POST', '/api/sales/(\\d+)/cancel', ({ m, me }) => {
    adminOnly(me);
    return tx(() => {
      const s = q('SELECT * FROM sales WHERE id = ?').get(Number(m[1]));
      if (!s) throw new HttpError(404, 'Sotuv topilmadi');
      if (s.status !== 'done') throw bad('Sotuv allaqachon bekor qilingan');
      const refund = paidOf(s.id);
      q("UPDATE sales SET status = 'cancelled' WHERE id = ?").run(s.id);
      q("UPDATE phones SET status = 'stock' WHERE id = ?").run(s.phone_id);
      audit(me, 'sotuv bekor qilindi', `Sotuv №${s.id}, qaytariladigan pul ${refund} so'm`);
      return { ok: true, refund };
    });
  });
  route('POST', '/api/payments', ({ body, me }) => {
    const s = q('SELECT * FROM sales WHERE id = ?').get(Number(body.sale_id));
    if (!s || s.status !== 'done') throw bad('Sotuv topilmadi');
    const amount = money(body.amount, "To'lov summasi", 1);
    const debt = s.price - paidOf(s.id);
    if (amount > debt) throw bad(`Qarz ${debt} so'm, undan ortiq to'lov kiritib bo'lmaydi`);
    q('INSERT INTO payments (sale_id, amount, method, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(s.id, amount, oneOf(body.method || 'naqd', METHODS, "To'lov turi"), me.id, Date.now());
    audit(me, "to'lov", `Sotuv №${s.id}: ${amount} so'm`);
    return { ok: true };
  });
  route('DELETE', '/api/payments/(\\d+)', ({ m, me }) => {
    adminOnly(me);
    const p = q('SELECT * FROM payments WHERE id = ?').get(Number(m[1]));
    if (!p) throw new HttpError(404, "To'lov topilmadi");
    q('DELETE FROM payments WHERE id = ?').run(p.id);
    audit(me, "to'lov o'chirildi", `Sotuv №${p.sale_id}: ${p.amount} so'm`);
    return { ok: true };
  });

  // ----- Eslatmalar -----
  route('GET', '/api/tasks', ({ url, me }) => {
    const scope = url.searchParams.get('scope') || 'open';
    const where = scope === 'done' ? 't.done = 1' : 't.done = 0';
    const mine = isAdmin(me) ? '' : ' AND (t.assigned_to = :me OR t.created_by = :me)';
    return { items: q(`SELECT t.*, c.name AS customer, c.phone AS customer_phone, u.name AS assignee FROM tasks t
                       LEFT JOIN customers c ON c.id = t.customer_id LEFT JOIN users u ON u.id = t.assigned_to
                       WHERE ${where}${mine} ORDER BY t.due, t.id LIMIT 500`).all(isAdmin(me) ? {} : { me: me.id }) };
  });
  route('POST', '/api/tasks', ({ body, me }) => {
    const due = String(body.due || '');
    if (!dayStart(due)) throw bad('Sana noto\'g\'ri');
    const cid = body.customer_id ? Number(body.customer_id) : null;
    if (cid && !q('SELECT 1 FROM customers WHERE id = ?').get(cid)) throw bad('Mijoz topilmadi');
    let to = body.assigned_to ? Number(body.assigned_to) : me.id;
    if (!q('SELECT 1 FROM users WHERE id = ? AND active = 1').get(to)) throw bad('Xodim topilmadi');
    if (!isAdmin(me)) to = me.id;
    q('INSERT INTO tasks (customer_id, text, due, assigned_to, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(cid, str(body.text, 300, 'Eslatma matni', 2), due, to, me.id, Date.now());
    return { ok: true };
  });
  route('POST', '/api/tasks/(\\d+)/done', ({ m, me }) => {
    const t = q('SELECT * FROM tasks WHERE id = ?').get(Number(m[1]));
    if (!t) throw new HttpError(404, 'Eslatma topilmadi');
    if (!isAdmin(me) && t.assigned_to !== me.id && t.created_by !== me.id) throw new HttpError(403, 'Bu eslatma sizniki emas');
    q('UPDATE tasks SET done = 1 - done WHERE id = ?').run(t.id);
    return { ok: true };
  });
  route('DELETE', '/api/tasks/(\\d+)', ({ m, me }) => {
    const t = q('SELECT * FROM tasks WHERE id = ?').get(Number(m[1]));
    if (!t) throw new HttpError(404, 'Eslatma topilmadi');
    if (!isAdmin(me) && t.created_by !== me.id) throw new HttpError(403, 'Bu eslatma sizniki emas');
    q('DELETE FROM tasks WHERE id = ?').run(t.id);
    return { ok: true };
  });

  // ----- Bosh sahifa va hisobot -----
  route('GET', '/api/dashboard', ({ url, me }) => {
    const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Tashkent' }));
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const t0 = dayStart(ymd), m0 = dayStart(ymd.slice(0, 8) + '01'), DAY = 864e5, end = t0 + DAY;
    // Davr bo'yicha yig'indilar: [from, to)
    const range = (from, to) => {
      const r = q(`SELECT COUNT(*) n, COALESCE(SUM(s.price),0) rev, COALESCE(SUM(s.price - p.buy_price),0) profit
                   FROM sales s JOIN phones p ON p.id = s.phone_id WHERE s.status = 'done' AND s.created_at >= ? AND s.created_at < ?`).get(from, to);
      const paidIn = q(`SELECT COALESCE(SUM(py.amount),0) v FROM payments py JOIN sales s ON s.id = py.sale_id
                        WHERE s.status = 'done' AND py.created_at >= ? AND py.created_at < ?`).get(from, to).v;
      const o = { n: r.n, rev: r.rev, paid_in: paidIn, avg: r.n ? Math.round(r.rev / r.n) : 0 };
      if (isAdmin(me)) o.profit = r.profit;
      return o;
    };
    const stats = { today: range(t0, end), week: range(t0 - 6 * DAY, end), days30: range(t0 - 29 * DAY, end), month: range(m0, end) };
    // Grafik: bugun — soatbay (24), 7 kun va 30 kun — kunbay
    const period = ['today', 'week', 'days30'].includes(url.searchParams.get('period')) ? url.searchParams.get('period') : 'week';
    const bucket = q(`SELECT COUNT(*) n, COALESCE(SUM(price),0) rev FROM sales WHERE status = 'done' AND created_at >= ? AND created_at < ?`);
    const chart = [];
    if (period === 'today') for (let h = 0; h < 24; h++) { const a = t0 + h * 3600e3; chart.push({ t: a, ...bucket.get(a, a + 3600e3) }); }
    else for (let i = (period === 'week' ? 6 : 29); i >= 0; i--) { const a = t0 - i * DAY; chart.push({ t: a, ...bucket.get(a, a + DAY) }); }
    const stock = q(`SELECT COUNT(*) n, COALESCE(SUM(sell_price),0) v, COALESCE(SUM(buy_price),0) cost FROM phones WHERE status IN ('stock','reserved','repair')`).get();
    const debts = q(`SELECT COUNT(*) n, COALESCE(SUM(d),0) total FROM (SELECT s.price - (SELECT COALESCE(SUM(amount),0) FROM payments WHERE sale_id = s.id) d
                     FROM sales s WHERE s.status = 'done') WHERE d > 0`).get();
    const out = {
      date: ymd, period, stats, chart,
      today: stats.today, month: stats.month, // eski maydonlar (moslik uchun)
      stock: { n: stock.n, value: stock.v }, debts,
      tasks_today: q(`SELECT COUNT(*) n FROM tasks WHERE done = 0 AND due <= ?${isAdmin(me) ? '' : ' AND (assigned_to = ? OR created_by = ?)'}`).get(...(isAdmin(me) ? [ymd] : [ymd, me.id, me.id])).n,
      recent: q('SELECT * FROM sales ORDER BY id DESC LIMIT 6').all().map((s) => saleOut(s, me))
    };
    if (isAdmin(me)) out.stock.cost = stock.cost;
    return out;
  });
  route('GET', '/api/report', ({ url, me }) => {
    adminOnly(me);
    const from = dayStart(url.searchParams.get('from')) || 0, to = (dayStart(url.searchParams.get('to')) || Date.now()) + 864e5;
    const base = `FROM sales s JOIN phones p ON p.id = s.phone_id WHERE s.status = 'done' AND s.created_at >= ? AND s.created_at < ?`;
    const agg = 'COUNT(*) n, COALESCE(SUM(s.price),0) rev, COALESCE(SUM(s.price - p.buy_price),0) profit';
    return {
      total: q(`SELECT ${agg} ${base}`).get(from, to),
      bought: q('SELECT COUNT(*) n, COALESCE(SUM(buy_price),0) sum FROM phones WHERE created_at >= ? AND created_at < ?').get(from, to),
      payments: q('SELECT method, COALESCE(SUM(amount),0) sum FROM payments WHERE created_at >= ? AND created_at < ? GROUP BY method').all(from, to),
      by_brand: q(`SELECT p.brand AS k, ${agg} ${base} GROUP BY p.brand ORDER BY rev DESC`).all(from, to),
      by_seller: q(`SELECT u.name AS k, ${agg} ${base.replace('WHERE', 'LEFT JOIN users u ON u.id = s.created_by WHERE')} GROUP BY s.created_by ORDER BY rev DESC`).all(from, to),
      by_source: q(`SELECT CASE c.source WHEN '' THEN 'Noma''lum' ELSE c.source END AS k, ${agg} ${base.replace('WHERE', 'JOIN customers c ON c.id = s.customer_id WHERE')} GROUP BY k ORDER BY rev DESC`).all(from, to)
    };
  });
  route('GET', '/api/export/sales.csv', ({ url, me, res }) => {
    adminOnly(me);
    const from = dayStart(url.searchParams.get('from')) || 0, to = (dayStart(url.searchParams.get('to')) || Date.now()) + 864e5;
    const rows = q('SELECT * FROM sales WHERE created_at >= ? AND created_at < ? ORDER BY id').all(from, to).map((s) => saleOut(s, me));
    const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const head = ['№', 'Sana', 'Telefon', 'IMEI', 'Mijoz', 'Mijoz telefoni', 'Narx', "To'langan", 'Qarz', 'Foyda', 'Sotuvchi', 'Holat'];
    const lines = rows.map((s) => [s.id, new Date(s.created_at).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' }), s.phone, s.imei, s.customer,
      s.customer_phone, s.price, s.paid, s.debt, s.profit, s.seller, s.status === 'done' ? 'Sotilgan' : 'Bekor qilingan'].map(cell).join(';'));
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sotuvlar.csv"', 'Cache-Control': 'no-store' });
    res.end('﻿' + [head.map(cell).join(';'), ...lines].join('\r\n'));
    return undefined;
  });

  // ----- Xodimlar va jurnal (admin) -----
  route('GET', '/api/users', ({ me }) => ({
    items: q('SELECT id, name, login, role, active, created_at FROM users ORDER BY id').all()
      .map((u) => (isAdmin(me) ? u : { id: u.id, name: u.name, role: u.role, active: u.active }))
  }));
  route('POST', '/api/users', ({ body, me }) => {
    adminOnly(me);
    const login = str(body.login, 30, 'Login', 3).toLowerCase();
    if (!/^[a-z0-9._-]+$/.test(login)) throw bad("Login faqat lotin harf, raqam, . _ - dan iborat bo'lsin");
    if (q('SELECT 1 FROM users WHERE login = ?').get(login)) throw new HttpError(409, 'Bu login band');
    const pw = String(body.password || '');
    if (pw.length < 10) throw bad("Parol kamida 10 belgi bo'lsin");
    q('INSERT INTO users (name, login, pass_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(str(body.name, 60, 'Ism', 2), login, hashPassword(pw), oneOf(body.role, ['admin', 'seller'], 'Rol'), Date.now());
    audit(me, 'xodim qo\'shildi', login);
    return { ok: true };
  });
  route('PUT', '/api/users/(\\d+)', ({ m, body, me }) => {
    adminOnly(me);
    const u = q('SELECT * FROM users WHERE id = ?').get(Number(m[1]));
    if (!u) throw new HttpError(404, 'Xodim topilmadi');
    const role = oneOf(body.role, ['admin', 'seller'], 'Rol'), active = body.active ? 1 : 0;
    if (u.id === me.id && (role !== 'admin' || !active)) throw bad("O'zingizni admin rolidan chiqarib yoki o'chirib bo'lmaydi");
    q('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?').run(str(body.name, 60, 'Ism', 2), role, active, u.id);
    if (!active) q('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    if (body.password) {
      if (String(body.password).length < 10) throw bad("Parol kamida 10 belgi bo'lsin");
      q('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(String(body.password)), u.id);
      q('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    }
    audit(me, 'xodim tahrirlandi', u.login);
    return { ok: true };
  });
  route('GET', '/api/log', ({ me }) => {
    adminOnly(me);
    return { items: q('SELECT l.*, u.name FROM log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 300').all() };
  });
  route('GET', '/api/health', () => ({ ok: true, db: q('SELECT 1 ok').get().ok === 1 }), true);

  // ---------- Statik fayllar ----------
  const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
  function serveStatic(res, rel) {
    if (!/^[a-z0-9._-]+$/i.test(rel) || rel.startsWith('.')) rel = 'index.html';
    const file = path.join(publicDir, rel);
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Topilmadi'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
    });
  }
  function send(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }
  function readBody(req, limit = 256 * 1024) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > limit) { reject(new HttpError(413, "Ma'lumot juda katta")); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { if (!size) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(bad("Noto'g'ri JSON")); } });
      req.on('error', reject);
    });
  }

  return {
    db,
    handler: async (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith('/api/')) return serveStatic(res, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
      const ip = req.socket.remoteAddress === '127.0.0.1' && req.headers['x-real-ip'] ? req.headers['x-real-ip'] : req.socket.remoteAddress;
      try {
        if (req.method !== 'GET') {
          const origin = req.headers.origin, host = req.headers.host;
          if (origin && origin !== `https://${host}` && origin !== `http://${host}`) throw new HttpError(403, 'Ruxsat etilmagan manba');
          const hasBody = Number(req.headers['content-length'] || 0) > 0 || !!req.headers['transfer-encoding'];
          if (hasBody && !String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'Faqat JSON qabul qilinadi');
        }
        const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
        if (!r) throw new HttpError(404, "Bunday manzil yo'q");
        const me = currentUser(req);
        if (!r.open && !me) throw new HttpError(401, 'Avval tizimga kiring');
        const body = ['POST', 'PUT'].includes(req.method) ? await readBody(req, url.pathname.endsWith('/photo') ? 5 * 1024 * 1024 : undefined) : {};
        const out = await r.fn({ req, res, url, me, body, ip, m: r.re.exec(url.pathname) });
        if (out !== undefined) send(res, 200, out);
      } catch (e) {
        if (!(e instanceof HttpError)) console.error(req.method, url.pathname, e);
        if (!res.headersSent) send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'Serverda xatolik' });
      }
    }
  };
}

if (require.main === module) {
  const app = createApp();
  const port = Number(process.env.PORT) || 3200;
  http.createServer(app.handler).listen(port, '127.0.0.1', () => console.log(`Bobonooff CRM: http://127.0.0.1:${port}`));
}
module.exports = { createApp };
