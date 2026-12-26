/* "When will sapa catch you?" Runs entirely in the browser: nothing typed here is sent anywhere. */
(() => {
  const M = window.SapaMath, $ = (id) => document.getElementById(id);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const naira = (n) => '₦' + Math.round(n).toLocaleString('en-NG');
  const START = {
    money: 150000,
    habits: [
      { name: 'Buying food', price: 2500, times: 6 },
      { name: 'Transport', price: 900, times: 10 },
      { name: 'Data', price: 3000, times: 1 },
      { name: 'Going out', price: 12000, times: 1 },
    ],
  };
  const TREATS = [['Urgent 2k', 2000], ['Shawarma for two', 9000], ['New sneakers', 35000], ['Asoebi', 40000]];
  const state = { money: START.money, habits: START.habits.map((h) => ({ ...h })), blown: [] };
  const left = () => Math.max(0, state.money - state.blown.reduce((a, b) => a + b, 0));

  /* ---------- the pile of notes ---------- */
  const canvas = $('pile'), ctx = canvas.getContext('2d');
  let FULL = 170, floor = 0;
  let W = 0, H = 0, noteW = 0, noteH = 0, notes = [], flying = [], heights = [], sprite, raf = 0, prev = 0;
  const wanted = (m) => (m <= 0 ? 0 : Math.max(1, Math.round(FULL * Math.min(1, Math.sqrt(m / 600000)))));

  function drawSprite(dpr) {
    const c = document.createElement('canvas'), w = noteW * dpr, h = noteH * dpr;
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#0f6b45'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d9f5b0'; g.lineWidth = Math.max(1, w * 0.012); g.strokeRect(w * 0.045, h * 0.1, w * 0.91, h * 0.8);
    g.globalAlpha = 0.35;
    for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse(w * 0.5, h * 0.5, w * (0.1 + i * 0.042), h * (0.14 + i * 0.03), 0, 0, 7); g.stroke(); }
    g.globalAlpha = 1; g.fillStyle = '#0f6b45'; g.beginPath(); g.ellipse(w / 2, h / 2, w * 0.13, h * 0.3, 0, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#d9f5b0'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${h * 0.4}px Anybody, sans-serif`; g.fillText('₦', w / 2, h * 0.53);
    return c;
  }
  function resize() {
    const had = notes.length;
    const r = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    if (!r.width || (r.width === W && r.height === H)) return;
    W = r.width; H = r.height; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    noteW = Math.max(74, Math.min(128, W * 0.1)); noteH = noteW * 0.47; sprite = drawSprite(dpr);
    const desk = document.querySelector('.desk'), wide = matchMedia('(min-width:900px)').matches;
    floor = wide ? H : desk.offsetTop + 6; // on phones the money lands on the card
    const room = floor - ($('why').offsetTop + $('why').offsetHeight);
    FULL = Math.max(40, Math.min(190, Math.round((room * 1.05 * W) / (noteW * 0.95 * noteH * 0.3))));
    const count = notes.length; notes = []; flying = []; heights = new Array(Math.ceil(W / 14) + 1).fill(0);
    const again = had ? wanted(left()) : count;
    for (let i = 0; i < again; i++) add(true);
    kick();
  }
  /** Find where a note comes to rest: the lowest of a few random spots on the pile. */
  function rest() {
    let best = null;
    for (let k = 0; k < 4; k++) {
      const x = Math.random() * W, a = Math.max(0, Math.floor((x - noteW * 0.4) / 14)), b = Math.min(heights.length - 1, Math.floor((x + noteW * 0.4) / 14));
      let top = 0; for (let i = a; i <= b; i++) top = Math.max(top, heights[i]);
      if (!best || top < best.top) best = { x, a, b, top };
    }
    const lift = noteH * 0.3; for (let i = best.a; i <= best.b; i++) heights[i] = best.top + lift;
    return { x: best.x, y: floor - best.top - noteH * 0.3, a: best.a, b: best.b, top: best.top };
  }
  function add(settled) {
    const t = rest(), tilt = (Math.random() - 0.5) * 0.7;
    notes.push({ t, tilt, x: t.x + (Math.random() - 0.5) * W * 0.3, y: settled ? t.y : -noteH - Math.random() * H * 0.7, vy: 120 + Math.random() * 160, spin: Math.random() * 7, rate: 5 + Math.random() * 6, down: settled });
    if (settled) notes[notes.length - 1].x = t.x;
  }
  function take(burst) {
    const n = notes.pop(); if (!n) return;
    for (let i = n.t.a; i <= n.t.b; i++) heights[i] = Math.min(heights[i], n.t.top);
    if (still) return;
    const dir = Math.random() < 0.5 ? -1 : 1;
    flying.push({ x: n.x, y: n.y, vx: dir * (120 + Math.random() * (burst ? 620 : 260)), vy: -(320 + Math.random() * (burst ? 780 : 380)), tilt: n.tilt, twist: (Math.random() - 0.5) * 7, spin: n.spin, rate: 9 + Math.random() * 9 });
  }
  function match(money, burst) {
    const w = wanted(money);
    while (notes.length < w) add(still);
    if (burst && notes.length - w < 3) for (let i = 0; i < 3 && notes.length; i++) { take(true); if (notes.length < w) add(true); }
    while (notes.length > w) take(burst);
    kick();
  }
  function paint(n, flip, tilt) {
    ctx.save(); ctx.translate(n.x, n.y); ctx.rotate(tilt); ctx.scale(1, flip);
    ctx.drawImage(sprite, -noteW / 2, -noteH / 2, noteW, noteH);
    const shade = 1 - Math.abs(flip); if (shade > 0.05) { ctx.fillStyle = `rgba(8,40,25,${shade * 0.45})`; ctx.fillRect(-noteW / 2, -noteH / 2, noteW, noteH); }
    ctx.strokeStyle = 'rgba(8,40,25,.55)'; ctx.lineWidth = 1; ctx.strokeRect(-noteW / 2, -noteH / 2, noteW, noteH);
    ctx.restore();
  }
  function frame(now) {
    raf = 0; const dt = Math.min(0.033, (now - prev) / 1000 || 0.016); prev = now; let busy = false;
    ctx.clearRect(0, 0, W, H);
    for (const n of notes) {
      if (!n.down) {
        busy = true; n.vy = Math.min(H * 1.1, n.vy + 900 * dt); n.y += n.vy * dt; n.spin += n.rate * dt; n.x += (n.t.x - n.x) * Math.min(1, dt * 3) + Math.sin(n.spin) * 1.2;
        if (n.y >= n.t.y) { n.y = n.t.y; n.x = n.t.x; n.down = true; }
      }
      const near = n.down ? 0 : Math.min(1, (n.t.y - n.y) / 160);
      paint(n, 1 - near + near * Math.cos(n.spin), n.tilt * (1 + near));
    }
    flying = flying.filter((f) => f.y < H + 200 && f.x > -200 && f.x < W + 200);
    for (const f of flying) { busy = true; f.vy += 1100 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.spin += f.rate * dt; f.tilt += f.twist * dt; paint(f, Math.cos(f.spin) || 0.05, f.tilt); }
    if (busy) kick();
  }
  function kick() { if (!raf && W) { if (!prev || performance.now() - prev > 100) prev = performance.now(); raf = requestAnimationFrame(frame); } }

  /* ---------- words, colour and width ---------- */
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const RED = [255, 104, 72], AMBER = [255, 201, 60], LIME = [201, 240, 107];
  function mood(days) {
    const t = Math.min(1, Math.max(0, days / 45)), c = t < 0.4 ? mix(RED, AMBER, t / 0.4) : mix(AMBER, LIME, (t - 0.4) / 0.6);
    document.documentElement.style.setProperty('--mood', `rgb(${c})`);
    document.documentElement.style.setProperty('--wide', `${Math.round(58 + 64 * t)}%`);
  }
  function headline(a, b) { $('d1').textContent = a; $('d2').textContent = b; }
  const today = new Date();
  const dateWords = (d) => [d.toLocaleDateString('en-GB', { weekday: 'long' }), d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + (d.getFullYear() !== today.getFullYear() && d - today > 300 * M.DAY ? ' ' + d.getFullYear() : '')];

  let running = 0;
  function show(burst) {
    if (running) stop();
    const money = left(), daily = M.perDay(state.habits), days = M.daysLeft(money, state.habits);
    mood(days); match(money, burst);
    if (days === 0) { headline('Today.', 'Sorry.'); $('why').innerHTML = `<b>${naira(money)}</b> left does not cover one day of your spending.`; }
    else if (!Number.isFinite(days)) { headline('Never.', 'Teach us.'); $('why').textContent = 'You are not spending anything, so your money never runs out.'; }
    else if (days > 730) { headline('Not in', '2 years'); $('why').innerHTML = `<b>${naira(money)}</b> at <b>${naira(daily)}</b> a day keeps you safe for a long time.`; }
    else { headline(...dateWords(M.dateAfter(today, days))); $('why').innerHTML = `That is <b>${days} ${days === 1 ? 'day' : 'days'}</b> away. You have <b>${naira(money)}</b> and spend about <b>${naira(daily)}</b> a day.`; }
    $('undo').hidden = !state.blown.length; $('run').textContent = 'Watch it happen'; $('run').disabled = !Number.isFinite(days) || days === 0;
    if (document.activeElement !== $('money')) $('money').value = state.money.toLocaleString('en-NG');
    $('slide').value = Math.min(600000, state.money); $('slide').setAttribute('aria-valuetext', naira(state.money));
    habits(); gains(); clearTimeout(show.t);
    show.t = setTimeout(() => { $('live').textContent = `${$('d1').textContent} ${$('d2').textContent}. ${$('why').textContent}`; }, 700);
  }

  /* ---------- fast forward ---------- */
  function stop() { cancelAnimationFrame(running); running = 0; }
  function broke(days) {
    headline('Sapa', 'is here.'); mood(0); match(0, true); $('run').textContent = 'Give me my money back';
    $('why').innerHTML = `Day <b>${days}</b>. ${naira(left())} gone, and not on one big thing. It went in small ones.`; running = -1;
  }
  function watch() {
    if (running) { show(false); return; }
    const money = left(), days = M.daysLeft(money, state.habits), span = Math.min(9000, 2600 + days * 110); let t0 = 0, last = -1;
    if (still) { broke(days); return; }
    $('run').textContent = 'Stop';
    const tick = (now) => {
      t0 = t0 || now; const p = Math.min(1, (now - t0) / span), day = Math.floor(p * days);
      if (day !== last) {
        last = day; headline(...dateWords(M.dateAfter(today, day))); mood(days - day); match(money * (1 - p), false);
        $('why').innerHTML = `Day <b>${day}</b> of ${days}. <b>${naira(money * (1 - day / days))}</b> left.`;
      }
      if (p < 1) running = requestAnimationFrame(tick); else broke(days);
    };
    running = requestAnimationFrame(tick);
  }

  /* ---------- weekly habits and cuts ---------- */
  function buildHabits() {
    $('habits').innerHTML = state.habits.map((h, i) => `<li><strong>${h.name}</strong>
      <span class="price"><span aria-hidden="true">₦</span><input inputmode="numeric" data-price="${i}" value="${h.price.toLocaleString('en-NG')}" aria-label="Price of ${h.name.toLowerCase()} each time, in naira"></span>
      <span class="step"><button type="button" data-step="-1" data-i="${i}" aria-label="${h.name}: once less a week">−</button><output data-times="${i}"></output><button type="button" data-step="1" data-i="${i}" aria-label="${h.name}: once more a week">+</button></span>
      <span class="week" data-week="${i}"></span></li>`).join('');
  }
  function habits() {
    state.habits.forEach((h, i) => {
      document.querySelector(`[data-times="${i}"]`).textContent = h.times + (h.times === 1 ? ' time a week' : ' times a week');
      document.querySelector(`[data-week="${i}"]`).textContent = naira(h.price * h.times) + ' a week';
      const input = document.querySelector(`[data-price="${i}"]`); if (document.activeElement !== input) input.value = h.price.toLocaleString('en-NG');
    });
  }
  function gains() {
    const list = M.cuts(left(), state.habits).slice(0, 3);
    $('gains').innerHTML = list.length ? list.map((c) => `<li><button type="button" data-cut="${c.index}" data-less="${c.less}"><span>${state.habits[c.index].name}, ${c.less === 1 ? 'once' : 'twice'} less a week</span><b>+${c.gain} ${c.gain === 1 ? 'day' : 'days'}</b></button></li>`).join('') : '<li>Nothing small left to cut. Change your weekly spending above to see more.</li>';
  }

  /* ---------- wiring ---------- */
  const digits = (v) => M.num(String(v).replace(/[^\d]/g, ''), 100000000);
  $('blow').innerHTML = TREATS.map(([n, p]) => `<button type="button" data-blow="${p}">${n}<span>${naira(p)}</span></button>`).join('');
  buildHabits();
  $('slide').addEventListener('input', (e) => { state.money = M.num(e.target.value, 600000); state.blown = []; show(false); });
  $('money').addEventListener('input', (e) => { state.money = digits(e.target.value); state.blown = []; show(false); });
  document.addEventListener('focusin', (e) => { if (e.target.matches('#money,[data-price]')) setTimeout(() => e.target.select()); }); // typing replaces the old amount
  $('money').addEventListener('blur', (e) => { e.target.value = state.money.toLocaleString('en-NG'); });
  $('blow').addEventListener('click', (e) => {
    const b = e.target.closest('[data-blow]'); if (!b) return;
    if (running) show(false);
    const spend = Math.min(left(), Number(b.dataset.blow)); if (spend) { state.blown.push(spend); show(true); }
  });
  $('undo').addEventListener('click', () => { state.blown.pop(); show(false); $('run').focus({ preventScroll: true }); });
  $('run').addEventListener('click', watch);
  $('habits').addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (!b) return; const h = state.habits[b.dataset.i]; h.times = M.num(h.times + Number(b.dataset.step), 50); show(false); });
  $('habits').addEventListener('input', (e) => { if (e.target.dataset.price) { state.habits[e.target.dataset.price].price = digits(e.target.value); show(false); } });
  $('habits').addEventListener('focusout', () => setTimeout(habits));
  $('gains').addEventListener('click', (e) => { const b = e.target.closest('[data-cut]'); if (!b) return; state.habits[b.dataset.cut].times -= Number(b.dataset.less); show(false); const next = $('gains').querySelector('button'); if (next) next.focus({ preventScroll: true }); });

  new ResizeObserver(resize).observe(canvas); resize(); show(false);
  if (document.fonts) document.fonts.ready.then(() => { if (W) { sprite = drawSprite(Math.min(2, devicePixelRatio || 1)); kick(); } });
})();
