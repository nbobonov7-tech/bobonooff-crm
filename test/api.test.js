'use strict';
// Ishga tushirish: npm test (node --test test/*.test.js)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server.js');

let server, base, dir;
const ADMIN_PW = 'admin-parol-123';
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcrm-'));
  server = http.createServer(createApp({ dataDir: dir, adminPassword: ADMIN_PW }).handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const text = await res.text(); let data = text; try { data = JSON.parse(text); } catch { /* csv */ }
    return { status: res.status, data, type: res.headers.get('content-type') };
  };
}
// Haqiqiy IMEI tuzilishidagi sinov raqamlari (Luhn bo'yicha to'g'ri)
const IMEI1 = '490154203237518', IMEI2 = '356938035643809';
const phone = (x = {}) => ({ brand: 'Apple', model: 'iPhone 13', memory: '128 GB', color: 'qora', imei: IMEI1, condition: 'ishlatilgan', battery: 87, buy_price: 5000000, sell_price: 6200000, ...x });

test("to'liq jarayon: xarid, sotuv, nasiya, to'lov, hisobot", async () => {
  const admin = client(), seller = client(), guest = client();
  assert.equal((await guest('GET', '/api/customers')).status, 401);
  assert.equal((await admin('POST', '/api/login', { login: 'admin', password: 'xato' })).status, 401);
  assert.equal((await admin('POST', '/api/login', { login: 'admin', password: ADMIN_PW })).status, 200);

  // Xodim
  assert.equal((await admin('POST', '/api/users', { name: 'Sardor', login: 'sardor', password: 'qisqa', role: 'seller' })).status, 400);
  assert.equal((await admin('POST', '/api/users', { name: 'Sardor', login: 'sardor', password: 'sotuvchi-123', role: 'seller' })).status, 200);
  assert.equal((await seller('POST', '/api/login', { login: 'Sardor', password: 'sotuvchi-123' })).status, 200);
  assert.equal((await seller('POST', '/api/users', { name: 'X', login: 'xx', password: 'aaaaaaaaaaaa', role: 'admin' })).status, 403);

  // Mijoz va telefon xaridi
  const sup = await admin('POST', '/api/customers', { name: 'Jasur', phone: '+998 90 111 22 33', source: 'Telegram' });
  assert.equal(sup.status, 200);
  assert.equal((await admin('POST', '/api/customers', { name: 'Boshqa', phone: '901112233' })).status, 409, 'takror raqam');
  assert.equal((await admin('POST', '/api/phones', phone({ imei: '490154203237519' }))).status, 400, 'IMEI nazorat raqami');
  assert.equal((await seller('POST', '/api/phones', phone())).status, 403, 'sotuvchi xarid qila olmaydi');
  const ph = await admin('POST', '/api/phones', phone({ supplier_id: sup.data.id }));
  assert.equal(ph.status, 200);
  assert.equal((await admin('POST', '/api/phones', phone())).status, 409, 'takror IMEI');
  const ph2 = await admin('POST', '/api/phones', phone({ imei: IMEI2, brand: 'Samsung', model: 'Galaxy A54', buy_price: 2500000, sell_price: 3100000 }));

  // Sotuvchi xarid narxini ko'rmaydi
  const sl = await seller('GET', '/api/phones?status=available');
  assert.equal(sl.data.items.length, 2);
  assert.equal(sl.data.items[0].buy_price, undefined);
  assert.equal((await admin('GET', '/api/phones')).data.items[0].buy_price !== undefined, true);
  assert.equal((await seller('GET', '/api/phones?q=4901542')).data.items.length, 1, 'IMEI bo\'yicha qidiruv');

  // Sotuv: yangi mijoz bilan, nasiyaga
  assert.equal((await seller('POST', '/api/sales', { phone_id: ph.data.id, new_customer: { name: 'Dilnoza', phone: '+998 93 555 66 77' }, price: 6000000, paid: 7000000 })).status, 400, 'ortiqcha to\'lov');
  const sale = await seller('POST', '/api/sales', { phone_id: ph.data.id, new_customer: { name: 'Dilnoza', phone: '+998 93 555 66 77', source: 'Instagram' }, price: 6000000, paid: 4000000, method: 'karta', warranty_days: 30 });
  assert.equal(sale.status, 200);
  assert.equal((await seller('POST', '/api/sales', { phone_id: ph.data.id, customer_id: sup.data.id, price: 6000000 })).status, 400, 'sotilgan telefon');
  const s1 = await seller('GET', `/api/sales/${sale.data.id}`);
  assert.equal(s1.data.debt, 2000000);
  assert.equal(s1.data.profit, undefined, 'sotuvchi foydani ko\'rmaydi');
  assert.equal((await admin('GET', `/api/sales/${sale.data.id}`)).data.profit, 1000000);

  // Qarzdorlar va to'lov
  assert.equal((await seller('GET', '/api/sales?debt=1')).data.items.length, 1);
  assert.equal((await seller('POST', '/api/payments', { sale_id: sale.data.id, amount: 3000000 })).status, 400, 'qarzdan ortiq');
  assert.equal((await seller('POST', '/api/payments', { sale_id: sale.data.id, amount: 2000000, method: 'naqd' })).status, 200);
  assert.equal((await seller('GET', '/api/sales?debt=1')).data.items.length, 0);

  // Bosh sahifa va hisobot
  const d = await admin('GET', '/api/dashboard');
  assert.equal(d.data.today.rev, 6000000);
  assert.equal(d.data.today.profit, 1000000);
  assert.equal(d.data.stock.n, 1);
  assert.equal((await seller('GET', '/api/dashboard')).data.today.profit, undefined);
  assert.equal((await seller('GET', '/api/report')).status, 403);
  const rep = await admin('GET', '/api/report');
  assert.equal(rep.data.total.profit, 1000000);
  assert.equal(rep.data.by_source[0].k, 'Instagram');
  const csv = await admin('GET', '/api/export/sales.csv');
  assert.match(csv.type, /text\/csv/);
  assert.match(csv.data, /Dilnoza/);

  // Mijoz kartasi
  const cust = await seller('GET', `/api/customers/${s1.data.customer_id}`);
  assert.equal(cust.data.purchases, 1);
  assert.equal((await admin('GET', `/api/customers/${sup.data.id}`)).data.sold_to_us.length, 1);
  assert.equal((await admin('DELETE', `/api/customers/${sup.data.id}`)).status, 400, 'tarixi bor mijoz');

  // Bekor qilish: faqat admin, telefon omborga qaytadi
  assert.equal((await seller('POST', `/api/sales/${sale.data.id}/cancel`)).status, 403);
  const c = await admin('POST', `/api/sales/${sale.data.id}/cancel`);
  assert.equal(c.data.refund, 6000000);
  assert.equal((await admin('GET', '/api/phones?status=stock')).data.items.length, 2);
  assert.equal((await admin('GET', '/api/dashboard')).data.today.rev, 0);

  // Eslatmalar: sotuvchi faqat o'zinikini ko'radi
  await admin('POST', '/api/tasks', { text: 'Admin vazifasi', due: '2026-01-01' });
  await seller('POST', '/api/tasks', { text: "Jasurga qo'ng'iroq", due: '2026-01-01', customer_id: sup.data.id });
  assert.equal((await seller('GET', '/api/tasks')).data.items.length, 1);
  assert.equal((await admin('GET', '/api/tasks')).data.items.length, 2);

  // Bron
  assert.equal((await seller('POST', `/api/phones/${ph2.data.id}/status`, { status: 'reserved' })).status, 200);
  assert.equal((await seller('POST', `/api/phones/${ph2.data.id}/status`, { status: 'repair' })).status, 403);

  // Xodimni o'chirish sessiyani ham yopadi
  const users = (await admin('GET', '/api/users')).data.items;
  const sid = users.find((u) => u.login === 'sardor').id;
  assert.equal((await admin('PUT', `/api/users/${sid}`, { name: 'Sardor', role: 'seller', active: false })).status, 200);
  assert.equal((await seller('GET', '/api/customers')).status, 401);
  assert.equal((await admin('PUT', `/api/users/${users[0].id}`, { name: 'Administrator', role: 'seller', active: true })).status, 400, "o'zini admin'dan chiqara olmaydi");
  assert.ok((await admin('GET', '/api/log')).data.items.length > 5);
});

test('xavfsizlik: CSRF va login cheklovi', async () => {
  const a = client();
  await a('POST', '/api/login', { login: 'admin', password: ADMIN_PW });
  assert.equal((await a('POST', '/api/customers', { name: 'Test' }, { Origin: 'https://yomon.uz' })).status, 403);
  const b = client(); let r;
  for (let i = 0; i < 11; i++) r = await b('POST', '/api/login', { login: 'admin', password: 'xato' });
  assert.equal(r.status, 429);
});

test('telefon rasmi: yuklash, ko\'rish, almashtirish, o\'chirish', async () => {
  const admin = client(), seller = client(), guest = client();
  const ip = { 'X-Real-IP': '10.0.0.7' }; // oldingi testdagi login cheklovidan ajratish
  assert.equal((await admin('POST', '/api/login', { login: 'admin', password: ADMIN_PW }, ip)).status, 200);
  await admin('POST', '/api/users', { name: 'Rasm', login: 'rasm', password: 'sotuvchi-456', role: 'seller' });
  assert.equal((await seller('POST', '/api/login', { login: 'rasm', password: 'sotuvchi-456' }, ip)).status, 200);
  const r = await admin('POST', '/api/phones', phone({ imei: '352099001761481', model: 'Rasmli' }));
  assert.equal(r.status, 200);
  const id = r.data.id;
  // 1x1 PNG
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  assert.equal((await seller('POST', `/api/phones/${id}/photo`, { image: png })).status, 403);
  assert.equal((await admin('POST', `/api/phones/${id}/photo`, { image: 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') })).status, 400);
  assert.equal((await admin('POST', `/api/phones/${id}/photo`, { image: 'salom' })).status, 400);
  const up = await admin('POST', `/api/phones/${id}/photo`, { image: png });
  assert.equal(up.status, 200);
  assert.match(up.data.photo, /^\/api\/photos\/\d+-[a-f0-9]{16}\.png$/);
  const list = await seller('GET', '/api/phones?status=all');
  assert.equal(list.data.items.find((x) => x.id === id).photo, up.data.photo);
  const img = await seller('GET', up.data.photo);
  assert.equal(img.status, 200);
  assert.equal(img.type, 'image/png');
  assert.equal((await guest('GET', up.data.photo)).status, 401);
  assert.equal((await admin('GET', '/api/photos/..%2Fcrm.db')).status, 404);
  // Almashtirilganda eski fayl o'chadi
  const up2 = await admin('POST', `/api/phones/${id}/photo`, { image: png });
  await new Promise((res) => setTimeout(res, 50));
  assert.equal((await admin('GET', up.data.photo)).status, 404);
  assert.equal((await admin('GET', up2.data.photo)).status, 200);
  assert.equal((await admin('DELETE', `/api/phones/${id}/photo`)).status, 200);
  assert.equal((await admin('GET', '/api/phones?status=all')).data.items.find((x) => x.id === id).photo, '');
});

test("bosh sahifa: bugun / 7 kun / 30 kun statistikasi", async () => {
  const admin = client(), seller = client();
  const ip = { 'X-Real-IP': '10.0.0.8' };
  await admin('POST', '/api/login', { login: 'admin', password: ADMIN_PW }, ip);
  await admin('POST', '/api/users', { name: 'Stat', login: 'stat', password: 'sotuvchi-789', role: 'seller' });
  await seller('POST', '/api/login', { login: 'stat', password: 'sotuvchi-789' }, ip);
  const lens = { today: 24, week: 7, days30: 30 };
  for (const [period, len] of Object.entries(lens)) {
    const d = (await admin('GET', `/api/dashboard?period=${period}`)).data;
    assert.equal(d.period, period);
    assert.equal(d.chart.length, len);
    for (const k of ['today', 'week', 'days30', 'month']) assert.ok(d.stats[k].rev >= 0 && 'profit' in d.stats[k] && 'paid_in' in d.stats[k]);
    assert.ok(d.stats.week.rev >= d.stats.today.rev && d.stats.days30.rev >= d.stats.week.rev);
  }
  // Bugungi sotuv bugungi va 7 kunlik ko'rsatkichga tushadi
  const d = (await admin('GET', '/api/dashboard?period=today')).data;
  assert.equal(d.chart.reduce((a, b) => a + b.rev, 0), d.stats.today.rev);
  // Sotuvchi foydani ko'rmaydi
  const sd = (await seller('GET', '/api/dashboard?period=week')).data;
  assert.equal('profit' in sd.stats.week, false);
  assert.equal((await admin('GET', '/api/dashboard?period=xato')).data.period, 'week');
});
