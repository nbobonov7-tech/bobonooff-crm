/* Bobonooff CRM — brauzer ilovasi (oddiy JavaScript) */
'use strict';
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const S = { me: null, meta: null, users: [] };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
  const sum = (n) => `<span class="money">${num(n)} so'm</span>`;
  const tel = (p) => (p ? `+${p.slice(0, 3)} ${p.slice(3, 5)} ${p.slice(5, 8)} ${p.slice(8, 10)} ${p.slice(10)}` : '—');
  const pad = (n) => String(n).padStart(2, '0');
  const dt = (t) => { const d = new Date(t); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dmy = (s) => s.split('-').reverse().join('.');
  const isAdmin = () => S.me && S.me.role === 'admin';
  const ST = { stock: 'Omborda', reserved: 'Bron', repair: "Ta'mirda", sold: 'Sotilgan' };
  const thumb = (x, cls = '') => (x.photo ? `<img class="thumb ${cls}" src="${esc(x.photo)}" alt="" loading="lazy">` : `<span class="thumb ${cls} none">📱</span>`);
  // Rasmni brauzerda kichraytirish (eng katta tomoni 1000 px, JPEG)
  async function shrinkImage(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Faqat JPG, PNG yoki WEBP rasm tanlang');
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1000 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  }
  const digits = (v) => Number(String(v || '').replace(/\D/g, '') || 0);
  let toastT;
  function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => (t.className = 'toast'), 3000); }
  async function api(method, url, body) {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    let d = {}; try { d = await r.json(); } catch { /* bo'sh */ }
    if (r.status === 401 && url !== '/api/login' && url !== '/api/password') { S.me = null; renderLogin(); throw new Error('Sessiya tugadi, qayta kiring'); }
    if (!r.ok) throw new Error(d.error || 'Xatolik yuz berdi');
    return d;
  }
  // Pul maydonlari: yozilganda 1 000 000 ko'rinishiga keltiriladi
  function moneyInputs(root) {
    $$('input[data-money]', root).forEach((i) => i.addEventListener('input', () => { const d = i.value.replace(/\D/g, '').slice(0, 10); i.value = d ? num(d) : ''; }));
  }
  const opts = (arr, cur, first) => (first !== undefined ? `<option value="">${first}</option>` : '') + arr.map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(l)}</option>`; }).join('');

  // ---------- Oyna (modal) ----------
  function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; moneyInputs($('#modalBody')); const f = $('#modalBody input, #modalBody select'); if (f) f.focus(); }
  function closeModal() { $('#modal').hidden = true; $('#modalBody').innerHTML = ''; }
  $('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
  function formErr(form, msg) { let b = $('.err', form); if (!b) { b = document.createElement('div'); b.className = 'err'; form.prepend(b); } b.textContent = msg; }
  // Formani yuborish: xato bo'lsa forma ichida ko'rsatiladi
  function onSubmit(form, fn) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit], button:not([type])', form); if (btn) btn.disabled = true;
      try { await fn(Object.fromEntries(new FormData(form))); } catch (err) { formErr(form, err.message); } finally { if (btn) btn.disabled = false; }
    });
  }

  // ---------- Kirish ----------
  function renderLogin() {
    closeModal();
    $('#app').innerHTML = `
      <div class="login"><form class="card" id="loginForm">
        <div class="brand">${logo()}<div>Bobonooff <small>TELEFON DO'KONI CRM</small></div></div>
        <label class="f"><span>Login</span><input class="in" name="login" autocomplete="username" required></label>
        <label class="f"><span>Parol</span><input class="in" name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn primary" style="width:100%">Kirish</button>
      </form></div>`;
    onSubmit($('#loginForm'), async (v) => { await api('POST', '/api/login', v); await boot(); });
    $('#loginForm input').focus();
  }
  const logo = () => '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#3b82f6"/><rect x="10" y="4" width="12" height="24" rx="3" fill="#fff"/><path d="M13 14l2.5 2.5L20 12" stroke="#1e40af" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // ---------- Qobiq ----------
  const NAV = [
    ['', [['dashboard', '🏠', 'Bosh sahifa'], ['sell', '💳', 'Sotuv qilish'], ['phones', '📱', 'Ombor'], ['sales', '🧾', 'Sotuvlar'], ['debts', '⏳', 'Qarzdorlar'], ['customers', '👥', 'Mijozlar'], ['tasks', '🔔', 'Eslatmalar']]],
    ['Boshqaruv', [['report', '📊', 'Hisobot'], ['staff', '🧑‍💼', 'Xodimlar'], ['log', '📜', 'Amallar jurnali']], true]
  ];
  function shell(active) {
    $('#app').innerHTML = `<div class="shell">
      <nav class="side" aria-label="Asosiy menyu">
        <div class="brand">${logo()}<div>Bobonooff <small>CRM</small></div></div>
        ${NAV.filter((g) => !g[2] || isAdmin()).map(([t, items]) => `${t ? `<div class="grp">${t}</div>` : ''}${items.map(([k, i, l]) =>
          `<a href="#/${k}" class="${active === k ? 'on' : ''}">${i} ${l}${k === 'tasks' && S.dueTasks ? `<span class="n">${S.dueTasks}</span>` : ''}</a>`).join('')}`).join('')}
        <div class="me"><b>${esc(S.me.name)}</b>${isAdmin() ? 'Administrator' : 'Sotuvchi'}
          <div class="row"><button id="pwBtn">Parol</button><button id="outBtn">Chiqish</button></div></div>
      </nav>
      <main class="main" id="main"></main></div>`;
    $('#outBtn').onclick = async () => { await api('POST', '/api/logout'); S.me = null; location.hash = ''; renderLogin(); };
    $('#pwBtn').onclick = passwordModal;
    return $('#main');
  }
  function passwordModal() {
    openModal(`<h2>Parolni o'zgartirish</h2><form id="pwf">
      <label class="f"><span>Joriy parol</span><input class="in" type="password" name="old" autocomplete="current-password" required></label>
      <label class="f"><span>Yangi parol (kamida 10 belgi)</span><input class="in" type="password" name="new" autocomplete="new-password" minlength="10" required></label>
      <div class="modal-foot"><button type="button" class="btn" data-close>Bekor</button><button class="btn primary">Saqlash</button></div></form>`);
    onSubmit($('#pwf'), async (v) => { await api('POST', '/api/password', v); closeModal(); toast("Parol o'zgartirildi"); });
  }

  async function router() {
    if (!S.me) return renderLogin();
    const [page, id] = (location.hash.slice(2) || 'dashboard').split('/');
    const admin = ['report', 'staff', 'log'];
    if (admin.includes(page) && !isAdmin()) { location.hash = '#/dashboard'; return; }
    const main = shell(page === 'customer' ? 'customers' : page);
    try {
      const fn = { dashboard: pDashboard, sell: pSell, phones: pPhones, sales: pSales, debts: pDebts, customers: pCustomers, customer: pCustomer, tasks: pTasks, report: pReport, staff: pStaff, log: pLog }[page];
      if (!fn) { main.innerHTML = '<div class="card empty">Sahifa topilmadi</div>'; return; }
      await fn(main, id);
    } catch (e) { main.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
  }
  window.addEventListener('hashchange', router);
  const refresh = () => router();

  // ---------- Bosh sahifa ----------
  const PERIODS = [['today', 'Bugun'], ['week', '7 kun'], ['days30', '30 kun']];
  const WD = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];
  async function pDashboard(main) {
    S.dashPeriod = S.dashPeriod || 'week';
    const d = await api('GET', `/api/dashboard?period=${S.dashPeriod}`);
    S.dueTasks = d.tasks_today; shellBadge();
    const st = d.stats;
    const kpi = (label, x) => `<div class="kpi"><span>${label}</span><b>${num(x.rev)} <i>so'm</i></b><small>${x.n} ta telefon${isAdmin() ? ` · foyda ${num(x.profit)}` : ''}</small></div>`;
    main.innerHTML = `
      <div class="head"><div><h1>Salom, ${esc(S.me.name)}!</h1><div class="sub">${dmy(d.date)}</div></div>
        <div class="tools"><a class="btn primary" href="#/sell">💳 Sotuv qilish</a>${isAdmin() ? '<button class="btn" id="addPhone">+ Telefon qabul qilish</button>' : ''}</div></div>
      <div class="kpis">
        ${kpi('Bugungi savdo', st.today)}
        ${kpi('Oxirgi 7 kun', st.week)}
        ${kpi('Shu oy', st.month)}
        <a class="kpi" href="#/phones"><span>Omborda</span><b>${d.stock.n} ta</b><small>sotuv qiymati ${num(d.stock.value)}${isAdmin() ? ` · tannarx ${num(d.stock.cost)}` : ''}</small></a>
        <a class="kpi ${d.debts.n ? 'red' : 'ok'}" href="#/debts"><span>Qarzdorlik</span><b>${num(d.debts.total)} <i>so'm</i></b><small>${d.debts.n} ta sotuv</small></a>
        <a class="kpi" href="#/tasks"><span>Bugungi eslatmalar</span><b>${d.tasks_today}</b><small>muddati kelgan yoki o'tgan</small></a>
      </div>
      <div class="cols">
        <div class="card" id="statCard"></div>
        <div class="card"><h3>Oxirgi sotuvlar</h3>${d.recent.length ? d.recent.map((s) => `
          <div style="display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px solid #f1f5f9">
            <div><b>${esc(s.phone)}</b><div class="muted">${esc(s.customer)} · ${dt(s.created_at)}</div></div>
            <div style="text-align:right">${sum(s.price)}<div>${s.status === 'cancelled' ? '<span class="pill cancelled">bekor</span>' : s.debt ? '<span class="pill debt">qarz</span>' : '<span class="pill paid">to\'langan</span>'}</div></div></div>`).join('') : '<div class="muted">Hali sotuv yo\'q</div>'}</div>
      </div>`;
    drawStats(d);
    const ap = $('#addPhone'); if (ap) ap.onclick = () => phoneModal();
  }
  // Statistika bloki: davr tanlash (bugun / 7 kun / 30 kun), ko'rsatkichlar va grafik
  function drawStats(d) {
    const box = $('#statCard'); if (!box) return;
    const p = d.period, x = d.stats[p], c = d.chart;
    const max = Math.max(1, ...c.map((b) => b.rev));
    const title = { today: 'Bugungi savdo (soatbay)', week: 'Oxirgi 7 kun savdosi', days30: 'Oxirgi 30 kun savdosi' }[p];
    const day = (b) => new Date(b.t + 5 * 3600e3); // Toshkent vaqti
    const dm = (b) => `${pad(day(b).getUTCDate())}.${pad(day(b).getUTCMonth() + 1)}`;
    const label = (b, i) => {
      if (p === 'today') return i % 3 === 0 ? `${pad(i)}:00` : '';
      if (p === 'week') return `${WD[day(b).getUTCDay()]}<br>${dm(b)}`;
      return i % 5 === 0 || i === c.length - 1 ? dm(b) : '';
    };
    const tip = (b, i) => (p === 'today' ? `${pad(i)}:00–${pad(i + 1)}:00` : dm(b)) + `: ${num(b.rev)} so'm, ${b.n} ta`;
    box.innerHTML = `
      <div class="stat-head"><h3>${title}</h3>
        <div class="seg">${PERIODS.map(([k, l]) => `<button type="button" data-per="${k}" class="${k === p ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="stat-nums">
        <div><span>Savdo</span><b>${sum(x.rev)}</b></div>
        <div><span>Sotilgan</span><b>${x.n} ta</b></div>
        ${isAdmin() ? `<div><span>Foyda</span><b class="okc">${sum(x.profit)}</b></div>` : ''}
        <div><span>Kelgan pul</span><b>${sum(x.paid_in)}</b></div>
        <div><span>O'rtacha chek</span><b>${sum(x.avg)}</b></div>
      </div>
      <div class="chart ${p}">${c.map((b, i) => `<div class="${b.n ? 'has' : ''}" style="height:${Math.round((b.rev / max) * 100)}%" title="${tip(b, i)}">${b.n && p !== 'days30' ? `<em>${b.n}</em>` : ''}</div>`).join('')}</div>
      <div class="chart-lbl ${p}">${c.map((b, i) => `<span>${label(b, i)}</span>`).join('')}</div>`;
    $$('[data-per]', box).forEach((b) => (b.onclick = async () => {
      S.dashPeriod = b.dataset.per;
      try { drawStats(await api('GET', `/api/dashboard?period=${S.dashPeriod}`)); } catch (e) { toast(e.message, true); }
    }));
  }
  function shellBadge() { const a = $('.side a[href="#/tasks"]'); if (a) a.innerHTML = `🔔 Eslatmalar${S.dueTasks ? `<span class="n">${S.dueTasks}</span>` : ''}`; }

  // ---------- Ombor ----------
  async function pPhones(main) {
    const p = new URLSearchParams(location.hash.split('?')[1] || '');
    main.innerHTML = `<div class="head"><h1>Ombor</h1><div class="tools">
      <input class="in" id="pq" placeholder="Model yoki IMEI..." value="${esc(p.get('q') || '')}">
      <select class="in" id="pst">${opts([['available', 'Sotuvda (ombor + bron)'], ['stock', 'Omborda'], ['reserved', 'Bron'], ['repair', "Ta'mirda"], ['sold', 'Sotilgan'], ['all', 'Hammasi']], 'available')}</select>
      <select class="in" id="pbr">${opts(S.meta.brands, '', 'Barcha brendlar')}</select>
      ${isAdmin() ? '<button class="btn primary" id="addPhone">+ Telefon qabul qilish</button>' : ''}</div></div><div id="ptable"></div>`;
    const load = async () => {
      const r = await api('GET', `/api/phones?q=${encodeURIComponent($('#pq').value)}&status=${$('#pst').value}&brand=${encodeURIComponent($('#pbr').value)}`);
      $('#ptable').innerHTML = `<div class="tbl-wrap"><table><thead><tr><th>Telefon</th><th>IMEI</th>${isAdmin() ? '<th class="r">Xarid, so\'m</th>' : ''}<th class="r">Sotuv, so'm</th><th>Kimdan olingan</th><th>Status</th><th></th></tr></thead><tbody>
        ${r.items.map((x) => `<tr>
          <td><div class="ph-cell">${thumb(x)}<div><b>${esc(x.brand)} ${esc(x.model)}</b><div class="muted">${esc([x.memory, x.color].filter(Boolean).join(', '))}</div>
            <div class="muted">${x.condition === 'yangi' ? 'Yangi' : 'Ishlatilgan'}${x.battery ? ` · 🔋 ${x.battery}%` : ''}</div></div></div></td>
          <td class="mono">${esc(x.imei)}</td>
          ${isAdmin() ? `<td class="r money">${num(x.buy_price)}</td>` : ''}<td class="r money"><b>${num(x.sell_price)}</b></td>
          <td>${x.supplier_id ? `<a href="#/customer/${x.supplier_id}">${esc(x.supplier_name)}</a>` : esc(x.supplier_name || '—')}</td>
          <td><span class="pill ${x.status}">${ST[x.status]}</span></td>
          <td class="r" style="white-space:nowrap">${x.status !== 'sold' ? `<a class="btn sm primary" href="#/sell/${x.id}">Sotish</a>` : ''}
            ${x.status === 'stock' ? `<button class="btn sm" data-st="${x.id}" data-to="reserved">Bron</button>` : x.status === 'reserved' ? `<button class="btn sm" data-st="${x.id}" data-to="stock" title="Brondan chiqarish">Bronni olish</button>` : ''}
            ${isAdmin() ? `<button class="btn sm" data-edit="${x.id}">✎</button>` : ''}</td></tr>`).join('')}
        </tbody></table>${r.items.length ? '' : '<div class="empty">Telefon topilmadi</div>'}</div>`;
      $$('[data-st]').forEach((b) => (b.onclick = async () => { try { await api('POST', `/api/phones/${b.dataset.st}/status`, { status: b.dataset.to }); load(); } catch (e) { toast(e.message, true); } }));
      $$('[data-edit]').forEach((b) => (b.onclick = () => phoneModal(r.items.find((x) => x.id === Number(b.dataset.edit)), load)));
    };
    let t; $('#pq').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
    $('#pst').onchange = load; $('#pbr').onchange = load;
    const ap = $('#addPhone'); if (ap) ap.onclick = () => phoneModal(null, load);
    await load();
  }
  async function phoneModal(x, after) {
    const customers = (await api('GET', '/api/customers')).items;
    x = x || { condition: 'ishlatilgan' };
    openModal(`<h2>${x.id ? 'Telefonni tahrirlash' : 'Telefon qabul qilish (xarid)'}</h2><form id="phf">
      <div class="photo-edit"><div id="phPrev">${thumb(x, 'big')}</div><div>
        <label class="btn sm"><input type="file" id="phFile" accept="image/jpeg,image/png,image/webp" hidden>📷 ${x.photo ? 'Rasmni almashtirish' : 'Rasm qo\'shish'}</label>
        ${x.photo ? '<button type="button" class="btn sm" id="phNoPhoto">Rasmni olib tashlash</button>' : ''}
        <div class="muted" style="margin-top:6px">JPG, PNG yoki WEBP. Rasm avtomatik kichraytiriladi.</div></div></div>
      <div class="grid2">
      <label class="f"><span>Brend *</span><select class="in" name="brand" required>${opts(S.meta.brands, x.brand, 'Tanlang')}</select></label>
      <label class="f"><span>Model *</span><input class="in" name="model" required value="${esc(x.model || '')}" placeholder="iPhone 13 Pro"></label>
      <label class="f"><span>Xotira</span><select class="in" name="memory">${opts(S.meta.memory, x.memory, '—')}</select></label>
      <label class="f"><span>Rang</span><input class="in" name="color" value="${esc(x.color || '')}"></label>
      <label class="f"><span>IMEI * (15 raqam, *#06# orqali)</span><input class="in mono" name="imei" inputmode="numeric" maxlength="17" required value="${esc(x.imei || '')}"></label>
      <label class="f"><span>Holati *</span><select class="in" name="condition">${opts([['ishlatilgan', 'Ishlatilgan'], ['yangi', 'Yangi']], x.condition)}</select></label>
      <label class="f"><span>Batareya, %</span><input class="in" name="battery" inputmode="numeric" value="${esc(x.battery || '')}"></label>
      ${x.id && x.status !== 'sold' ? `<label class="f"><span>Status</span><select class="in" name="status">${opts([['stock', 'Omborda'], ['reserved', 'Bron'], ['repair', "Ta'mirda"]], x.status)}</select></label>` : '<div></div>'}
      <label class="f"><span>Xarid narxi (biz to'lagan) *</span><input class="in" name="buy_price" data-money required value="${x.buy_price ? num(x.buy_price) : ''}"></label>
      <label class="f"><span>Sotuv narxi *</span><input class="in" name="sell_price" data-money required value="${x.sell_price ? num(x.sell_price) : ''}"></label>
      <label class="f"><span>Kimdan olindi (mijoz)</span><select class="in" name="supplier_id">${opts(customers.map((c) => [c.id, `${c.name} ${c.phone ? '· ' + tel(c.phone) : ''}`]), x.supplier_id, '— mijoz emas —')}</select></label>
      <label class="f"><span>yoki ta'minotchi nomi</span><input class="in" name="supplier_name" value="${esc(x.supplier_id ? '' : x.supplier_name || '')}" placeholder="Masalan: Malika bozori"></label>
      <label class="f full"><span>Izoh</span><textarea class="in" name="note" placeholder="Nuqsonlari, komplekti...">${esc(x.note || '')}</textarea></label>
      </div><div class="modal-foot">${x.id && x.status !== 'sold' ? '<button type="button" class="btn danger" id="phDel" style="margin-right:auto">O\'chirish</button>' : ''}<button type="button" class="btn" data-close>Bekor</button><button class="btn primary" type="submit">Saqlash</button></div></form>`);
    let photoData = null, dropPhoto = false;
    $('#phFile').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try { photoData = await shrinkImage(file); dropPhoto = false; $('#phPrev').innerHTML = `<img class="thumb big" src="${photoData}" alt="">`; } catch (err) { toast(err.message, true); }
    };
    const np = $('#phNoPhoto'); if (np) np.onclick = () => { dropPhoto = true; photoData = null; $('#phPrev').innerHTML = thumb({}, 'big'); };
    onSubmit($('#phf'), async (v) => {
      v.buy_price = digits(v.buy_price); v.sell_price = digits(v.sell_price);
      const r = await api(x.id ? 'PUT' : 'POST', x.id ? `/api/phones/${x.id}` : '/api/phones', v);
      const id = x.id || r.id;
      let photoErr = '';
      try {
        if (photoData) await api('POST', `/api/phones/${id}/photo`, { image: photoData });
        else if (dropPhoto) await api('DELETE', `/api/phones/${id}/photo`);
      } catch (e) { photoErr = e.message; }
      closeModal();
      if (photoErr) toast(`Telefon saqlandi, lekin rasm yuklanmadi: ${photoErr}`, true);
      else toast(x.id ? 'Saqlandi' : "Telefon omborga qo'shildi");
      (after || refresh)();
    });
    const del = $('#phDel');
    if (del) del.onclick = async () => { if (!confirm("Telefonni ombordan o'chirasizmi?")) return; try { await api('DELETE', `/api/phones/${x.id}`); closeModal(); toast("O'chirildi"); (after || refresh)(); } catch (e) { toast(e.message, true); } };
  }

  // ---------- Sotuv qilish ----------
  async function pSell(main, preId) {
    const [phones, customers] = await Promise.all([api('GET', '/api/phones?status=available'), api('GET', '/api/customers')]);
    let phone = phones.items.find((p) => p.id === Number(preId)) || null, cust = null, newCust = false;
    main.innerHTML = `<div class="head"><h1>Sotuv qilish</h1></div>
      <form class="card" id="sellf" style="max-width:760px">
        <h3>1. Telefon</h3><div id="phSel"></div>
        <h3>2. Mijoz</h3><div id="cuSel"></div>
        <h3>3. Narx va to'lov</h3>
        <div class="grid3">
          <label class="f"><span>Sotuv narxi *</span><input class="in" name="price" data-money required></label>
          <label class="f"><span>Hozir to'landi</span><input class="in" name="paid" data-money></label>
          <label class="f"><span>To'lov turi</span><select class="in" name="method">${opts(S.meta.methods.map((m) => [m, m[0].toUpperCase() + m.slice(1)]), 'naqd')}</select></label>
          <label class="f"><span>Kafolat</span><select class="in" name="warranty_days">${opts([[0, "Yo'q"], [7, '7 kun'], [14, '14 kun'], [30, '1 oy'], [90, '3 oy'], [180, '6 oy'], [365, '1 yil']], 0)}</select></label>
          <label class="f" style="grid-column:span 2"><span>Izoh</span><input class="in" name="note" placeholder="Masalan: qopqoq sovg'a"></label>
        </div>
        <p class="muted" id="debtHint"></p>
        <button class="btn ok" type="submit" style="height:44px;padding:0 24px">✓ Sotuvni saqlash</button>
      </form>`;
    moneyInputs(main);
    const f = $('#sellf');
    const hint = () => { const pr = digits(f.price.value), pd = digits(f.paid.value); $('#debtHint').textContent = pr ? (pd >= pr ? "To'liq to'landi" : `Qarz qoladi: ${num(pr - pd)} so'm (nasiya)`) : ''; };
    f.paid.addEventListener('input', hint); f.price.addEventListener('input', hint);
    const drawPhone = () => {
      const box = $('#phSel');
      if (phone) {
        box.innerHTML = `<div class="chosen"><div class="ph-cell">${thumb(phone)}<div><b>${esc(phone.brand)} ${esc(phone.model)}</b> ${esc(phone.memory)} · <span class="mono">${esc(phone.imei)}</span><div class="muted">Narx: ${num(phone.sell_price)} so'm</div></div></div><button type="button" class="btn sm" id="chPh">O'zgartirish</button></div>`;
        $('#chPh').onclick = () => { phone = null; drawPhone(); };
        if (!f.price.value) { f.price.value = num(phone.sell_price); hint(); }
        return;
      }
      box.innerHTML = `<input class="in" id="phq" placeholder="Model yoki IMEI bo'yicha qidirish" style="margin-bottom:8px"><div class="pick" id="phList"></div>`;
      const list = () => {
        const t = $('#phq').value.toLowerCase();
        const items = phones.items.filter((p) => `${p.brand} ${p.model} ${p.imei} ${p.color}`.toLowerCase().includes(t));
        $('#phList').innerHTML = items.map((p) => `<button type="button" data-p="${p.id}"><span class="ph-cell">${thumb(p, 'sm')}<span><b>${esc(p.brand)} ${esc(p.model)}</b> ${esc(p.memory)} <span class="muted mono">${esc(p.imei)}</span>${p.status === 'reserved' ? ' <span class="pill reserved">Bron</span>' : ''}</span></span><span>${num(p.sell_price)}</span></button>`).join('') || '<div class="empty">Sotuvda telefon yo\'q</div>';
        $$('[data-p]', $('#phList')).forEach((b) => (b.onclick = () => { phone = phones.items.find((p) => p.id === Number(b.dataset.p)); f.price.value = ''; drawPhone(); }));
      };
      $('#phq').oninput = list; list();
    };
    const drawCust = () => {
      const box = $('#cuSel');
      if (cust) { box.innerHTML = `<div class="chosen"><div><b>${esc(cust.name)}</b> · ${tel(cust.phone)}${cust.debt ? ` <span class="pill debt">qarzi ${num(cust.debt)}</span>` : ''}</div><button type="button" class="btn sm" id="chCu">O'zgartirish</button></div>`; $('#chCu').onclick = () => { cust = null; drawCust(); }; return; }
      if (newCust) {
        box.innerHTML = `<div class="grid3"><label class="f"><span>Ism *</span><input class="in" id="ncName"></label><label class="f"><span>Telefon</span><input class="in" id="ncPhone" placeholder="+998 90 123 45 67"></label>
          <label class="f"><span>Manba</span><select class="in" id="ncSrc">${opts(S.meta.sources, '', '—')}</select></label></div><button type="button" class="btn sm" id="ncBack" style="margin:-4px 0 14px">← Bazadan tanlash</button>`;
        $('#ncBack').onclick = () => { newCust = false; drawCust(); }; return;
      }
      box.innerHTML = `<div style="display:flex;gap:8px;margin-bottom:8px"><input class="in" id="cuq" placeholder="Ism yoki telefon"><button type="button" class="btn" id="ncBtn">+ Yangi mijoz</button></div><div class="pick" id="cuList"></div>`;
      const list = () => {
        const t = $('#cuq').value.toLowerCase(), tn = t.replace(/\D/g, '');
        const items = customers.items.filter((c) => c.name.toLowerCase().includes(t) || (tn && c.phone.includes(tn))).slice(0, 50);
        $('#cuList').innerHTML = items.map((c) => `<button type="button" data-c="${c.id}"><span><b>${esc(c.name)}</b> <span class="muted">${tel(c.phone)}</span></span><span class="muted">${c.purchases} ta xarid</span></button>`).join('') || '<div class="empty">Topilmadi — «Yangi mijoz» tugmasini bosing</div>';
        $$('[data-c]', $('#cuList')).forEach((b) => (b.onclick = () => { cust = customers.items.find((c) => c.id === Number(b.dataset.c)); drawCust(); }));
      };
      $('#cuq').oninput = list; $('#ncBtn').onclick = () => { newCust = true; drawCust(); }; list();
    };
    drawPhone(); drawCust();
    onSubmit(f, async (v) => {
      if (!phone) throw new Error('Telefonni tanlang');
      const body = { phone_id: phone.id, price: digits(v.price), paid: digits(v.paid), method: v.method, warranty_days: Number(v.warranty_days), note: v.note };
      if (cust) body.customer_id = cust.id;
      else if (newCust) body.new_customer = { name: $('#ncName').value, phone: $('#ncPhone').value, source: $('#ncSrc').value };
      else throw new Error('Mijozni tanlang yoki yangi mijoz qo\'shing');
      const r = await api('POST', '/api/sales', body);
      toast('Sotuv saqlandi ✓'); location.hash = '#/sales'; setTimeout(() => saleModal(r.id), 300);
    });
  }

  // ---------- Sotuvlar va qarzdorlar ----------
  function salesTable(items, debtMode) {
    return `<div class="tbl-wrap"><table><thead><tr><th>№</th><th>Sana</th><th>Telefon</th><th>Mijoz</th><th class="r">Narx</th><th class="r">To'langan</th><th class="r">Qarz</th>${isAdmin() && !debtMode ? '<th class="r">Foyda</th>' : ''}<th>Sotuvchi</th></tr></thead><tbody>
      ${items.map((s) => `<tr class="click" data-sale="${s.id}"><td>${s.id}</td><td>${dt(s.created_at)}</td>
        <td><b>${esc(s.phone)}</b><div class="muted mono">${esc(s.imei)}</div></td>
        <td>${esc(s.customer)}<div class="muted">${tel(s.customer_phone)}</div></td>
        <td class="r">${sum(s.price)}${s.status === 'cancelled' ? '<div><span class="pill cancelled">bekor qilingan</span></div>' : ''}</td><td class="r">${sum(s.paid)}</td>
        <td class="r">${s.debt ? `<span class="pill debt">${num(s.debt)}</span>` : '—'}</td>
        ${isAdmin() && !debtMode ? `<td class="r">${sum(s.profit)}</td>` : ''}<td>${esc(s.seller)}</td></tr>`).join('')}
      </tbody></table>${items.length ? '' : '<div class="empty">Ma\'lumot yo\'q</div>'}</div>`;
  }
  function bindSales(root, reload) { $$('[data-sale]', root).forEach((r) => (r.onclick = () => saleModal(Number(r.dataset.sale), reload))); }
  async function pSales(main) {
    const first = ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    main.innerHTML = `<div class="head"><h1>Sotuvlar</h1><div class="tools">
      <input class="in" id="sq" placeholder="Telefon, IMEI yoki mijoz">
      <input class="in" type="date" id="sf" value="${first}"><input class="in" type="date" id="st" value="${ymd()}">
      ${isAdmin() ? '<button class="btn" id="csv">⬇ CSV (Excel)</button>' : ''}<a class="btn primary" href="#/sell">+ Sotuv</a></div></div><div id="stotal" class="muted" style="margin-bottom:10px"></div><div id="stable"></div>`;
    const load = async () => {
      const r = await api('GET', `/api/sales?from=${$('#sf').value}&to=${$('#st').value}&q=${encodeURIComponent($('#sq').value)}`);
      const done = r.items.filter((s) => s.status === 'done');
      $('#stotal').innerHTML = `${done.length} ta sotuv · jami ${num(done.reduce((a, s) => a + s.price, 0))} so'm${isAdmin() ? ` · foyda ${num(done.reduce((a, s) => a + s.profit, 0))} so'm` : ''}`;
      $('#stable').innerHTML = salesTable(r.items); bindSales(main, load);
    };
    let t; $('#sq').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
    $('#sf').onchange = load; $('#st').onchange = load;
    const c = $('#csv'); if (c) c.onclick = () => { location.href = `/api/export/sales.csv?from=${$('#sf').value}&to=${$('#st').value}`; };
    await load();
  }
  async function pDebts(main) {
    const r = await api('GET', '/api/sales?debt=1');
    main.innerHTML = `<div class="head"><div><h1>Qarzdorlar</h1><div class="sub">Nasiyaga sotilgan va to'liq to'lanmagan telefonlar</div></div>
      <div class="kpi red" style="min-width:220px"><span>Jami qarz</span><b>${sum(r.items.reduce((a, s) => a + s.debt, 0))}</b></div></div>
      ${salesTable(r.items, true)}`;
    bindSales(main, refresh);
  }
  async function saleModal(id, after) {
    const s = await api('GET', `/api/sales/${id}`);
    openModal(`<h2>Sotuv №${s.id} ${s.status === 'cancelled' ? '<span class="pill cancelled">bekor qilingan</span>' : ''}</h2>
      <div class="facts" style="margin-bottom:14px">
        <div><span class="muted">Telefon</span><b>${esc(s.phone)} · <span class="mono">${esc(s.imei)}</span></b></div>
        <div><span class="muted">Mijoz</span><a href="#/customer/${s.customer_id}" data-close>${esc(s.customer)} · ${tel(s.customer_phone)}</a></div>
        <div><span class="muted">Sana / sotuvchi</span><span>${dt(s.created_at)} · ${esc(s.seller)}</span></div>
        <div><span class="muted">Narx</span><b>${sum(s.price)}</b></div>
        ${isAdmin() ? `<div><span class="muted">Foyda</span><span>${sum(s.profit)}</span></div>` : ''}
        <div><span class="muted">Kafolat</span><span>${s.warranty_days ? `${s.warranty_days} kun (${dmy(ymd(new Date(s.created_at + s.warranty_days * 864e5)))} gacha)` : "Yo'q"}</span></div>
        ${s.note ? `<div><span class="muted">Izoh</span><span>${esc(s.note)}</span></div>` : ''}
        <div><span class="muted">To'langan / qarz</span><span>${sum(s.paid)} / ${s.debt ? `<span class="pill debt">${num(s.debt)}</span>` : '<span class="pill paid">qarz yo\'q</span>'}</span></div>
      </div>
      <h3 style="margin:0 0 8px;font-size:14px">To'lovlar</h3>
      ${s.payments.length ? `<div class="tbl-wrap" style="margin-bottom:14px"><table><tbody>${s.payments.map((p) => `<tr><td>${dt(p.created_at)}</td><td>${esc(p.method)}</td><td>${esc(p.by_name || '')}</td><td class="r">${sum(p.amount)}</td>${isAdmin() ? `<td class="r"><button class="btn sm danger" data-delpay="${p.id}">×</button></td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="muted">To\'lov yo\'q</p>'}
      ${s.debt ? `<form id="payf" style="display:flex;gap:8px;align-items:flex-end;margin-bottom:12px">
        <label class="f" style="flex:1;margin:0"><span>Qarzni to'lash</span><input class="in" name="amount" data-money value="${num(s.debt)}"></label>
        <label class="f" style="margin:0"><span>Turi</span><select class="in" name="method">${opts(S.meta.methods, 'naqd')}</select></label>
        <button class="btn ok">Qabul qilish</button></form>` : ''}
      <div class="modal-foot">${isAdmin() && s.status === 'done' ? '<button class="btn danger" id="cancelSale" style="margin-right:auto">Sotuvni bekor qilish</button>' : ''}<button class="btn" data-close>Yopish</button></div>`);
    const reload = () => { (after || refresh)(); saleModal(id, after); };
    const pf = $('#payf');
    if (pf) onSubmit(pf, async (v) => { await api('POST', '/api/payments', { sale_id: s.id, amount: digits(v.amount), method: v.method }); toast("To'lov qabul qilindi"); reload(); });
    $$('[data-delpay]').forEach((b) => (b.onclick = async () => { if (!confirm("To'lovni o'chirasizmi?")) return; try { await api('DELETE', `/api/payments/${b.dataset.delpay}`); reload(); } catch (e) { toast(e.message, true); } }));
    const cs = $('#cancelSale');
    if (cs) cs.onclick = async () => {
      if (!confirm('Sotuvni bekor qilasizmi? Telefon omborga qaytadi.')) return;
      try { const r = await api('POST', `/api/sales/${s.id}/cancel`); toast(r.refund ? `Bekor qilindi. Mijozga ${num(r.refund)} so'm qaytaring` : 'Bekor qilindi'); reload(); } catch (e) { toast(e.message, true); }
    };
  }

  // ---------- Mijozlar ----------
  async function pCustomers(main) {
    main.innerHTML = `<div class="head"><h1>Mijozlar</h1><div class="tools"><input class="in" id="cq" placeholder="Ism yoki telefon"><button class="btn primary" id="addC">+ Mijoz</button></div></div><div id="ctable"></div>`;
    const load = async () => {
      const r = await api('GET', `/api/customers?q=${encodeURIComponent($('#cq').value)}`);
      $('#ctable').innerHTML = `<div class="tbl-wrap"><table><thead><tr><th>Ism</th><th>Telefon</th><th>Manba</th><th class="r">Xaridlar</th><th class="r">Jami</th><th class="r">Qarz</th><th>Qo'shilgan</th></tr></thead><tbody>
        ${r.items.map((c) => `<tr class="click" data-c="${c.id}"><td><b>${esc(c.name)}</b></td><td>${tel(c.phone)}</td><td>${esc(c.source || '—')}</td><td class="r">${c.purchases}</td><td class="r">${sum(c.total)}</td><td class="r">${c.debt ? `<span class="pill debt">${num(c.debt)}</span>` : '—'}</td><td>${dt(c.created_at).slice(0, 10)}</td></tr>`).join('')}
        </tbody></table>${r.items.length ? '' : '<div class="empty">Mijoz topilmadi</div>'}</div>`;
      $$('[data-c]').forEach((r2) => (r2.onclick = () => (location.hash = `#/customer/${r2.dataset.c}`)));
    };
    let t; $('#cq').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
    $('#addC').onclick = () => customerModal(null, load);
    await load();
  }
  function customerModal(c, after) {
    c = c || {};
    openModal(`<h2>${c.id ? 'Mijozni tahrirlash' : 'Yangi mijoz'}</h2><form id="cf"><div class="grid2">
      <label class="f"><span>Ism *</span><input class="in" name="name" required value="${esc(c.name || '')}"></label>
      <label class="f"><span>Telefon</span><input class="in" name="phone" value="${c.phone ? tel(c.phone) : ''}" placeholder="+998 90 123 45 67"></label>
      <label class="f full"><span>Manba (qayerdan keldi)</span><select class="in" name="source">${opts(S.meta.sources, c.source, '—')}</select></label>
      <label class="f full"><span>Izoh</span><textarea class="in" name="note">${esc(c.note || '')}</textarea></label></div>
      <div class="modal-foot">${c.id && isAdmin() ? '<button type="button" class="btn danger" id="cDel" style="margin-right:auto">O\'chirish</button>' : ''}<button type="button" class="btn" data-close>Bekor</button><button class="btn primary" type="submit">Saqlash</button></div></form>`);
    onSubmit($('#cf'), async (v) => { const r = await api(c.id ? 'PUT' : 'POST', c.id ? `/api/customers/${c.id}` : '/api/customers', v); closeModal(); toast('Saqlandi'); if (!c.id && r.id) location.hash = `#/customer/${r.id}`; else (after || refresh)(); });
    const d = $('#cDel');
    if (d) d.onclick = async () => { if (!confirm("Mijozni o'chirasizmi?")) return; try { await api('DELETE', `/api/customers/${c.id}`); closeModal(); location.hash = '#/customers'; } catch (e) { toast(e.message, true); } };
  }
  async function pCustomer(main, id) {
    const c = await api('GET', `/api/customers/${id}`);
    main.innerHTML = `<div class="head"><div><a href="#/customers">← Mijozlar</a><h1>${esc(c.name)}</h1></div>
      <div class="tools"><button class="btn" id="editC">✎ Tahrirlash</button><a class="btn primary" href="#/sell">💳 Unga sotish</a></div></div>
      <div class="profile">
        <div style="display:grid;gap:14px">
          <div class="card"><div class="facts">
            <div><span class="muted">Telefon</span>${c.phone ? `<a href="tel:+${esc(c.phone)}">${tel(c.phone)}</a>` : '—'}</div>
            <div><span class="muted">Manba</span><span>${esc(c.source || '—')}</span></div>
            <div><span class="muted">Xaridlar</span><b>${c.purchases} ta · ${num(c.total)} so'm</b></div>
            <div><span class="muted">Qarz</span>${c.debt ? `<span class="pill debt">${num(c.debt)} so'm</span>` : '<span class="pill paid">yo\'q</span>'}</div>
            <div><span class="muted">Mijoz bo'lgan</span><span>${dt(c.created_at).slice(0, 10)}</span></div>
          </div>${c.note ? `<p style="white-space:pre-wrap;margin:12px 0 0">${esc(c.note)}</p>` : ''}</div>
          <div class="card"><h3>Eslatmalar</h3><div id="ctasks">${taskList(c.tasks)}</div>
            <form id="ctf" style="display:grid;gap:8px;margin-top:10px"><input class="in" name="text" placeholder="Masalan: yangi iPhone kelsa qo'ng'iroq qilish" required><div style="display:flex;gap:8px"><input class="in" type="date" name="due" value="${ymd()}" required><button class="btn primary">Qo'shish</button></div></form></div>
        </div>
        <div style="display:grid;gap:14px">
          <div><h3 style="margin:0 0 8px">Xaridlari (bizdan sotib olgan)</h3>${salesTable(c.sales)}</div>
          ${c.sold_to_us.length ? `<div><h3 style="margin:0 0 8px">Bizga sotgan telefonlari</h3><div class="tbl-wrap"><table><thead><tr><th>Telefon</th><th>IMEI</th>${isAdmin() ? '<th class="r">Xarid narxi</th>' : ''}<th>Status</th><th>Sana</th></tr></thead><tbody>
            ${c.sold_to_us.map((p) => `<tr><td>${esc(p.brand)} ${esc(p.model)} ${esc(p.memory)}</td><td class="mono">${esc(p.imei)}</td>${isAdmin() ? `<td class="r">${sum(p.buy_price)}</td>` : ''}<td><span class="pill ${p.status}">${ST[p.status]}</span></td><td>${dt(p.created_at).slice(0, 10)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
        </div></div>`;
    $('#editC').onclick = () => customerModal(c);
    bindSales(main, refresh); bindTasks(main, refresh);
    onSubmit($('#ctf'), async (v) => { await api('POST', '/api/tasks', { ...v, customer_id: c.id }); toast("Eslatma qo'shildi"); refresh(); });
  }

  // ---------- Eslatmalar ----------
  function taskList(items, showCustomer) {
    if (!items.length) return '<div class="muted">Eslatma yo\'q</div>';
    const today = ymd();
    return items.map((t) => `<div class="task ${t.done ? 'done' : ''}"><input type="checkbox" data-done="${t.id}" ${t.done ? 'checked' : ''} aria-label="Bajarildi">
      <div class="t">${esc(t.text)}${showCustomer && t.customer ? `<div class="muted"><a href="#/customer/${t.customer_id}">${esc(t.customer)}</a> · ${tel(t.customer_phone)}</div>` : ''}${showCustomer && isAdmin() && t.assignee ? `<div class="muted">Mas'ul: ${esc(t.assignee)}</div>` : ''}</div>
      <span class="${!t.done && t.due < today ? 'late' : t.due === today ? '' : 'muted'}">${t.due === today ? 'Bugun' : dmy(t.due)}</span>
      <button class="btn sm danger" data-deltask="${t.id}" aria-label="O'chirish">×</button></div>`).join('');
  }
  function bindTasks(root, reload) {
    $$('[data-done]', root).forEach((b) => (b.onchange = async () => { try { await api('POST', `/api/tasks/${b.dataset.done}/done`); reload(); } catch (e) { toast(e.message, true); } }));
    $$('[data-deltask]', root).forEach((b) => (b.onclick = async () => { try { await api('DELETE', `/api/tasks/${b.dataset.deltask}`); reload(); } catch (e) { toast(e.message, true); } }));
  }
  async function pTasks(main) {
    let scope = 'open';
    const users = isAdmin() ? (await api('GET', '/api/users')).items.filter((u) => u.active) : [];
    main.innerHTML = `<div class="head"><h1>Eslatmalar</h1><div class="seg"><button class="on" data-scope="open">Bajarilmagan</button><button data-scope="done">Bajarilgan</button></div></div>
      <div class="cols"><div class="card" id="tlist"></div>
      <form class="card" id="tf"><h3>Yangi eslatma</h3>
        <label class="f"><span>Nima qilish kerak *</span><textarea class="in" name="text" required placeholder="Masalan: Aliga qarzni eslatish"></textarea></label>
        <label class="f"><span>Sana *</span><input class="in" type="date" name="due" value="${ymd()}" required></label>
        ${isAdmin() ? `<label class="f"><span>Mas'ul xodim</span><select class="in" name="assigned_to">${opts(users.map((u) => [u.id, u.name]), S.me.id)}</select></label>` : ''}
        <button class="btn primary">Qo'shish</button></form></div>`;
    const load = async () => { const r = await api('GET', `/api/tasks?scope=${scope}`); $('#tlist').innerHTML = taskList(r.items, true); bindTasks($('#tlist'), load); if (scope === 'open') { S.dueTasks = r.items.filter((t) => t.due <= ymd()).length; shellBadge(); } };
    $$('[data-scope]').forEach((b) => (b.onclick = () => { scope = b.dataset.scope; $$('[data-scope]').forEach((x) => x.classList.toggle('on', x === b)); load(); }));
    onSubmit($('#tf'), async (v) => { await api('POST', '/api/tasks', v); $('#tf').text.value = ''; toast("Qo'shildi"); load(); });
    await load();
  }

  // ---------- Hisobot (admin) ----------
  async function pReport(main) {
    const now = new Date();
    main.innerHTML = `<div class="head"><h1>Hisobot</h1><div class="tools">
      <input class="in" type="date" id="rf" value="${ymd(new Date(now.getFullYear(), now.getMonth(), 1))}"><input class="in" type="date" id="rt" value="${ymd()}">
      <button class="btn" id="csv">⬇ Sotuvlar CSV</button></div></div><div id="rep"></div>`;
    const tbl = (title, rows) => `<div class="card"><h3>${title}</h3>${rows.length ? `<table><thead><tr><th></th><th class="r">Soni</th><th class="r">Tushum</th><th class="r">Foyda</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.k || '—')}</td><td class="r">${r.n}</td><td class="r">${sum(r.rev)}</td><td class="r">${sum(r.profit)}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">Ma\'lumot yo\'q</div>'}</div>`;
    const load = async () => {
      const r = await api('GET', `/api/report?from=${$('#rf').value}&to=${$('#rt').value}`);
      const margin = r.total.rev ? Math.round((r.total.profit / r.total.rev) * 100) : 0;
      $('#rep').innerHTML = `<div class="kpis">
        <div class="kpi"><span>Sotilgan telefonlar</span><b>${r.total.n} ta</b></div>
        <div class="kpi"><span>Tushum</span><b>${sum(r.total.rev)}</b></div>
        <div class="kpi ok"><span>Sof foyda (sotuv − xarid)</span><b>${sum(r.total.profit)}</b><small>marja ${margin}%</small></div>
        <div class="kpi"><span>Xarid qilingan telefonlar</span><b>${r.bought.n} ta</b><small>${num(r.bought.sum)} so'm sarflandi</small></div>
        <div class="kpi"><span>Kelgan pul (to'lovlar)</span><b>${sum(r.payments.reduce((a, p) => a + p.sum, 0))}</b><small>${r.payments.map((p) => `${esc(p.method)}: ${num(p.sum)}`).join(' · ') || '—'}</small></div></div>
        <div class="cols" style="grid-template-columns:1fr 1fr">${tbl('Brendlar bo\'yicha', r.by_brand)}${tbl('Sotuvchilar bo\'yicha', r.by_seller)}${tbl('Mijoz manbasi bo\'yicha', r.by_source)}</div>`;
    };
    $('#rf').onchange = load; $('#rt').onchange = load;
    $('#csv').onclick = () => { location.href = `/api/export/sales.csv?from=${$('#rf').value}&to=${$('#rt').value}`; };
    await load();
  }

  // ---------- Xodimlar va jurnal (admin) ----------
  async function pStaff(main) {
    const r = await api('GET', '/api/users');
    main.innerHTML = `<div class="head"><h1>Xodimlar</h1><button class="btn primary" id="addU">+ Xodim</button></div>
      <div class="tbl-wrap"><table><thead><tr><th>Ism</th><th>Login</th><th>Rol</th><th>Holat</th><th></th></tr></thead><tbody>
      ${r.items.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td class="mono">${esc(u.login)}</td><td>${u.role === 'admin' ? 'Admin' : 'Sotuvchi'}</td><td>${u.active ? '<span class="pill paid">faol</span>' : '<span class="pill cancelled">o\'chirilgan</span>'}</td><td class="r"><button class="btn sm" data-u="${u.id}">✎</button></td></tr>`).join('')}
      </tbody></table></div>
      <div class="card" style="margin-top:14px"><h3>Rollar</h3><p class="muted" style="margin:0"><b>Admin</b> — hammasi: telefon qabul qilish (xarid narxi bilan), foyda va hisobot, sotuvni bekor qilish, o'chirish, xodimlar.<br><b>Sotuvchi</b> — sotuv qilish, mijozlar, to'lov qabul qilish, bron, eslatmalar. Xarid narxi va foydani ko'rmaydi.</p></div>`;
    const modal = (u) => {
      u = u || { role: 'seller', active: 1 };
      openModal(`<h2>${u.id ? 'Xodimni tahrirlash' : 'Yangi xodim'}</h2><form id="uf"><div class="grid2">
        <label class="f"><span>Ism *</span><input class="in" name="name" required value="${esc(u.name || '')}"></label>
        <label class="f"><span>Login *</span><input class="in" name="login" required ${u.id ? 'disabled' : ''} value="${esc(u.login || '')}" autocomplete="off"></label>
        <label class="f"><span>Rol</span><select class="in" name="role">${opts([['seller', 'Sotuvchi'], ['admin', 'Admin']], u.role)}</select></label>
        <label class="f"><span>${u.id ? 'Yangi parol (ixtiyoriy)' : 'Parol *'} — kamida 10 belgi</span><input class="in" name="password" type="password" autocomplete="new-password" ${u.id ? '' : 'required'}></label>
        ${u.id ? `<label class="f full" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Faol (o'chirilsa tizimga kira olmaydi)</label>` : ''}
        </div><div class="modal-foot"><button type="button" class="btn" data-close>Bekor</button><button class="btn primary" type="submit">Saqlash</button></div></form>`);
      onSubmit($('#uf'), async (v) => {
        if (u.id) await api('PUT', `/api/users/${u.id}`, { name: v.name, role: v.role, active: !!v.active, password: v.password || undefined });
        else await api('POST', '/api/users', v);
        closeModal(); toast('Saqlandi'); refresh();
      });
    };
    $('#addU').onclick = () => modal();
    $$('[data-u]').forEach((b) => (b.onclick = () => modal(r.items.find((u) => u.id === Number(b.dataset.u)))));
  }
  async function pLog(main) {
    const r = await api('GET', '/api/log');
    main.innerHTML = `<div class="head"><div><h1>Amallar jurnali</h1><div class="sub">Kim, qachon, nima qildi (oxirgi 300 ta)</div></div></div>
      <div class="tbl-wrap"><table><thead><tr><th>Vaqt</th><th>Xodim</th><th>Amal</th><th>Tafsilot</th></tr></thead><tbody>
      ${r.items.map((l) => `<tr><td style="white-space:nowrap">${dt(l.created_at)}</td><td>${esc(l.name || '—')}</td><td>${esc(l.action)}</td><td class="muted">${esc(l.detail)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  // ---------- Ishga tushirish ----------
  async function boot() {
    try {
      const [me, meta] = await Promise.all([api('GET', '/api/me'), api('GET', '/api/meta').catch(() => null)]);
      S.me = me.user; S.meta = meta;
      if (!S.me) return renderLogin();
      if (!S.meta) S.meta = await api('GET', '/api/meta');
      if (!location.hash) location.hash = '#/dashboard'; else router();
    } catch (e) { $('#app').innerHTML = `<div class="login"><div class="card">${esc(e.message)}</div></div>`; }
  }
  boot();
})();
