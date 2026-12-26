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

  /* on phones the money lands on the card, on wide screens on the floor */
  const { match } = window.NotePile($('pile'), (H) => ({
    floor: matchMedia('(min-width:900px)').matches ? H : document.querySelector('.desk').offsetTop + 6,
    top: $('why').offsetTop + $('why').offsetHeight,
  }));

  /* ---------- words, colour and width ---------- */
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const RED = [255, 104, 72], AMBER = [255, 201, 60], LIME = [201, 240, 107];
  function mood(days) {
    const t = Math.min(1, Math.max(0, days / 45)), c = t < 0.4 ? mix(RED, AMBER, t / 0.4) : mix(AMBER, LIME, (t - 0.4) / 0.6);
    document.documentElement.style.setProperty('--mood', `rgb(${c})`);
    document.documentElement.style.setProperty('--wide', `${Math.round(58 + 50 * t)}%`);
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

  show(false);
})();
