/* Behaviour for the signed-in pages. Every page works from the server; this makes it quick. */
(() => {
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const root = document.documentElement;
  const naira = (n) => (n < 0 ? '−' : '') + '₦' + Math.abs(Math.round(n)).toLocaleString('en-NG');
  const cookie = () => $('[name=csrfmiddlewaretoken]')?.value || (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || '';
  const remember = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } };
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const dayWords = (iso, o = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(iso + 'T00:00').toLocaleDateString('en-GB', o);

  async function send(url, body, method = 'POST') {
    const options = method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json', 'X-CSRFToken': cookie(), 'X-Requested-With': 'XMLHttpRequest' }, body: JSON.stringify(body || {}) };
    let res, data;
    try { res = await fetch(url, options); } catch (e) { throw new Error('No connection. Check your network and try again.'); }
    if (res.redirected && res.url.includes('/login')) { location.href = '/login/'; throw new Error('Please sign in again.'); }
    try { data = await res.json(); } catch (e) { throw new Error('Something went wrong. Try again.'); }
    if (!res.ok) throw new Error(data.message || 'Something went wrong. Try again.');
    return data;
  }

  /* ---------- small messages ---------- */
  let hiding;
  window.toast = (text, action, run) => {
    const t = $('#toast'); t.replaceChildren(text); t.hidden = false; clearTimeout(hiding);
    if (action) t.append(el('button', { type: 'button', textContent: action, onclick: () => { t.hidden = true; run(); } }));
    // the message has to be inside an open dialog to be seen above it
    (($$('dialog[open]').pop()) || document.body).append(t);
    hiding = setTimeout(() => { t.hidden = true; }, action ? 9000 : 4200);
  };
  const later = (text, undo) => { try { sessionStorage.setItem('later', JSON.stringify({ text, undo })); } catch (e) { /* fine */ } };
  try {
    const kept = JSON.parse(sessionStorage.getItem('later')); sessionStorage.removeItem('later');
    if (kept) toast(kept.text, kept.undo && 'Undo', async () => { try { const r = await send('/say/undo/'); later(r.removed ? 'Undone.' : 'There was nothing left to undo.'); location.reload(); } catch (e) { toast(e.message); } });
  } catch (e) { /* fine */ }
  const said = $$('[data-toast-message]').map((n) => n.textContent.trim()).filter(Boolean);
  if (said.length) toast(said.join(' '));

  /* ---------- dialogs, looks, confirmations ---------- */
  let helloLoaded = false;
  function open(id) {
    $$('dialog[open]').forEach((d) => d.close());
    const d = document.getElementById(id); d.showModal();
    if (id === 'saybox') $('textarea', d).focus();
    if (id === 'coach' && !helloLoaded) { helloLoaded = true; send('/api/copilot/context/', null, 'GET').then((r) => { $('#hello').textContent = r.greeting; }).catch((e) => { helloLoaded = false; $('#hello').textContent = e.message; }); }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button,a'); if (e.target.nodeName === 'DIALOG') { e.target.close(); return; } if (!b) return;
    if (b.dataset.open) open(b.dataset.open);
    if ('close' in b.dataset) b.closest('dialog').close();
    if ('hide' in b.dataset) { const on = root.classList.toggle('hide'); remember('spendwise_privacy', on); toast(on ? 'Amounts are hidden.' : 'Amounts are showing.'); }
    if ('dark' in b.dataset) remember('theme', root.classList.toggle('dark') ? 'dark' : 'light');
    if ('show' in b.dataset) { const i = b.previousElementSibling, on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.textContent = on ? 'Hide' : 'Show'; }
    if (b.dataset.passkey) window.registerPasskeyDevice(b.dataset.passkey + ' device');
  });
  document.addEventListener('submit', (e) => { if (e.target.dataset.sure && !confirm(e.target.dataset.sure)) e.preventDefault(); });
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,textarea,select,dialog')) return;
    if (e.key.toLowerCase() === 'n' && $('#saybox')) { e.preventDefault(); open('saybox'); }
  });
  if (location.hash === '#copilot' && $('#coach')) open('coach');

  /* ---------- type it the way you say it ---------- */
  $$('[data-say]').forEach((form) => {
    const box = $('textarea', form), list = $('.heard', form), save = $('.fill', form), hint = $('.hint', form), usual = hint.textContent;
    let items = [], lists = { categories: [], accounts: [] }, turn = 0, wait, busy = false;
    const today = new Date();
    const when = (iso) => { const gap = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(iso + 'T00:00')) / 864e5); return gap === 0 ? 'today' : gap === 1 ? 'yesterday' : dayWords(iso, { weekday: 'short', day: 'numeric', month: 'short' }); };
    function draw() {
      list.replaceChildren(...items.map((it, i) => {
        const pick = el('select', { ariaLabel: `Category for ${it.note || 'this'}` }, el('option', { value: '', textContent: 'Pick a category' }),
          ...lists.categories.filter((c) => c.type === it.type).map((c) => el('option', { value: c.id, textContent: c.name, selected: c.id === it.category })));
        pick.onchange = () => { it.category = Number(pick.value) || null; };
        const account = lists.accounts.length > 1 ? lists.accounts.find((a) => a.id === it.account)?.name : '';
        return el('li', {}, el('b', { textContent: (it.type === 'INCOME' ? '+' : '−') + naira(it.amount) }), el('span', {}, (it.note || 'No name') + ' ', el('span', { className: 'when', textContent: when(it.date) + (account ? `, ${account}` : '') })),
          el('button', { type: 'button', className: 'drop', textContent: '×', ariaLabel: `Remove ${it.note || naira(it.amount)}`, onclick: () => { items.splice(i, 1); draw(); } }), pick);
      }));
      save.disabled = !items.length; save.textContent = items.length > 1 ? `Save ${items.length} things` : 'Save';
      const lost = box.value.trim() && !items.length;
      hint.textContent = lost ? 'Add a price, like “2k shawarma”.' : usual;
    }
    async function read() {
      const mine = ++turn, text = box.value.trim();
      if (!text) { items = []; draw(); return; }
      try { const r = await send('/say/', { text }); if (mine !== turn) return; items = r.items; lists = r; draw(); } catch (e) { if (mine === turn) hint.textContent = e.message; }
    }
    box.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(read, 260); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); if (busy) return; busy = true; save.disabled = true;
      try {
        clearTimeout(wait); if (!items.length || turn === 0) await read(); if (!items.length) return;
        const r = await send('/say/', { items });
        const pile = window.homePile; if (pile) pile.match(Math.max(0, pile.money - items.reduce((t, i) => t + (i.type === 'EXPENSE' ? Number(i.amount) : 0), 0)), true);
        later(`Saved ${r.saved === 1 ? 'it' : r.saved + ' things'}.${r.days === null ? '' : ` Sapa is ${r.days} day${r.days === 1 ? '' : 's'} away.`}`, true);
        history.scrollRestoration = 'manual'; scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => location.reload(), pile && !form.closest('dialog') ? 900 : 0);
      } catch (err) { toast(err.message); draw(); } finally { busy = false; }
    });
  });

  /* ---------- the money coach ---------- */
  let talk = [];
  $('#ask')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const input = e.target.q, text = input.value.trim(), chat = $('#chat'); if (!text || input.disabled) return;
    input.value = ''; input.disabled = true; const reply = el('p', { textContent: 'Thinking…' });
    chat.append(el('p', { className: 'me', textContent: text }), reply); chat.scrollTop = chat.scrollHeight;
    try { const r = await send('/api/copilot/chat/', { message: text, history: talk.slice(-8) }); reply.textContent = r.reply; talk.push({ role: 'user', text }, { role: 'model', text: r.reply }); } catch (err) { reply.textContent = err.message; }
    input.disabled = false; input.focus(); chat.scrollTop = chat.scrollHeight;
  });

  /* ---------- home ---------- */
  const canvas = $('#pile');
  if (canvas) {
    const money = Math.max(0, Number(canvas.dataset.money) || 0), wide = () => matchMedia('(min-width:900px)').matches;
    const pile = window.NotePile(canvas, (H) => ({ floor: wide() ? H : $('.desk').offsetTop + 6, top: $('#why').offsetTop + $('#why').offsetHeight + 8 }));
    pile.money = money; window.homePile = pile; pile.match(money, false);
  }
  const buy = $('#buy');
  if (buy) {
    const input = $('input', buy), says = $('.says', buy), first = says.textContent; let wait, turn = 0;
    const normal = { mood: root.style.getPropertyValue('--mood'), wide: root.style.getPropertyValue('--wide') };
    const look = (m, w) => { root.style.setProperty('--mood', m); root.style.setProperty('--wide', w); };
    buy.addEventListener('submit', (e) => e.preventDefault());
    input.addEventListener('input', () => {
      const n = Number(input.value.replace(/[^\d]/g, '').slice(0, 9)); input.value = n ? n.toLocaleString('en-NG') : ''; clearTimeout(wait); const mine = ++turn;
      if (!n) { says.textContent = first; look(normal.mood, normal.wide); window.homePile?.match(window.homePile.money, false); return; }
      wait = setTimeout(async () => {
        try {
          const r = await send('/what-if/?amount=' + n, null, 'GET'); if (mine !== turn) return;
          look(r.colour, r.width + '%'); window.homePile?.match(Math.max(0, Number(r.left)), true);
          if (!r.can) says.textContent = `No. You are ${naira(-r.left)} short.`;
          else if (r.days === null) says.textContent = `Yes. You would still have ${naira(r.left)}, and sapa stays far away.`;
          else if (r.days === 0) says.textContent = 'It would take everything you have. Sapa today.';
          else says.textContent = `${r.days >= 30 ? 'Yes' : r.days >= 10 ? 'You can, but it will hurt' : 'Better not'}. Sapa moves to ${dayWords(r.date)}${r.lost ? `, ${r.lost} day${r.lost === 1 ? '' : 's'} sooner` : ''}.`;
        } catch (e) { says.textContent = e.message; }
      }, 220);
    });
  }
  const chart = $('#chart');
  if (chart) {
    const line = JSON.parse($('#line').textContent), W = 600, H = 220, top = Math.max(1, ...line.map((p) => p.balance));
    const x = (i) => (line.length > 1 ? (i / (line.length - 1)) * W : 0), y = (v) => H - Math.max(0, v) / top * (H - 8);
    let d = `M0 ${y(line[0].balance)}`; line.forEach((p, i) => { if (i) d += p.event ? `H${x(i)}V${y(p.balance)}` : `L${x(i)} ${y(p.balance)}`; });
    chart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${d}V${H}H0Z"/><path class="path" d="${d}"/><line class="hit" y1="0" y2="${H}"/></svg>`;
    const bar = $('.hit', chart); chart.tabIndex = 0; chart.setAttribute('role', 'slider'); chart.setAttribute('aria-valuemin', 0); chart.setAttribute('aria-valuemax', line.length - 1); let at = 0;
    const pick = (i) => {
      at = Math.max(0, Math.min(line.length - 1, i)); const p = line[at]; bar.setAttribute('x1', x(at)); bar.setAttribute('x2', x(at));
      $('#when').textContent = (at ? dayWords(p.date) : 'Today') + (p.event ? (p.event < 0 ? `, ${naira(-p.event)} in bills` : `, ${naira(p.event)} comes in`) : ''); $('#have').textContent = naira(Math.max(0, p.balance));
      chart.setAttribute('aria-valuenow', at); chart.setAttribute('aria-valuetext', `${$('#when').textContent}: ${$('#have').textContent}`);
    };
    const move = (e) => { const r = chart.getBoundingClientRect(); pick(Math.round((e.clientX - r.left) / r.width * (line.length - 1))); };
    chart.addEventListener('pointermove', move); chart.addEventListener('pointerdown', move);
    chart.addEventListener('keydown', (e) => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (by) { e.preventDefault(); pick(at + by); } });
    pick(0);
  }

  /* ---------- one transaction ---------- */
  const tx = $('#tx');
  if (tx) {
    const form = $('#tx-form'), split = $('#tx-split'); let now, people = 2;
    const cats = $$('#tx-cat option').map((o) => o.cloneNode(true));
    const showCats = (type, value) => { $('#tx-cat').replaceChildren(...cats.filter((o) => !o.value || o.dataset.type === type).map((o) => o.cloneNode(true))); $('#tx-cat').value = value ?? ''; };
    const wrong = (f, m = '') => { $('.wrong', f).textContent = m; };
    const share = () => Math.ceil(Number(now.amount) / people);
    const drawSplit = () => {
      $('output', split).textContent = people; $('.says', split).textContent = `${naira(share())} each`;
      const name = now.note || 'the bill'; $('a.btn', split).href = 'https://wa.me/?text=' + encodeURIComponent(`We are splitting ${name}: ${naira(now.amount)} between ${people} people. That is ${naira(share())} each.`);
    };
    document.addEventListener('click', (e) => {
      const row = e.target.closest('[data-tx]'); if (!row) return;
      now = { ...JSON.parse(row.dataset.tx), note: row.dataset.note }; people = 2; form.hidden = false; split.hidden = true; wrong(form); wrong(split);
      $('#tx-title').textContent = $('strong', row).textContent; form.type.value = now.type; form.amount.value = Number(now.amount); form.note.value = now.note; form.date.value = now.date; form.account_id.value = now.account_id; showCats(now.type, now.category_id);
      const r = $('#tx-receipt'); r.hidden = !row.dataset.receipt; if (row.dataset.receipt) $('a', r).href = row.dataset.receipt;
      $('#tx-split-open').hidden = now.type !== 'EXPENSE' || Number(now.amount) < 2; open('tx');
    });
    form.addEventListener('change', (e) => { if (e.target.name === 'type') showCats(e.target.value, ''); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); wrong(form);
      try { await send(`/transactions/${now.id}/update/ajax/`, Object.fromEntries(new FormData(form))); later('Saved.'); location.reload(); } catch (err) { wrong(form, err.message); }
    });
    $('#tx-delete').addEventListener('click', async () => {
      if (!confirm(`Delete ${$('#tx-title').textContent}, ${naira(now.amount)}? This cannot be undone.`)) return;
      try { await send(`/transactions/${now.id}/delete/`); later('Deleted.'); location.reload(); } catch (err) { wrong(form, err.message); }
    });
    $('#tx-split-open').addEventListener('click', () => { form.hidden = true; split.hidden = false; drawSplit(); });
    split.addEventListener('click', (e) => { const b = e.target.closest('[data-by]'); if (b) { people = Math.max(2, Math.min(50, people + Number(b.dataset.by))); drawSplit(); } });
    split.addEventListener('submit', async (e) => {
      e.preventDefault(); wrong(split);
      try { const r = await send(`/transactions/${now.id}/split/`, { personal_share: share(), participants: $('#who').value }); later(r.message); location.reload(); } catch (err) { wrong(split, err.message); }
    });
  }

  /* ---------- full forms: only show categories that fit ---------- */
  const model = $('[data-model]'), cat = model && $('select[name=category]', model);
  if (cat) {
    const types = JSON.parse($('#category-types').textContent), all = [...cat.options], hint = $('#spent-hint'), spend = $('#category-spend') && JSON.parse($('#category-spend').textContent);
    const fit = () => { const t = $('input[name=type]:checked', model)?.value; if (!t) return; const keep = cat.value; cat.replaceChildren(...all.filter((o) => !o.value || types[o.value] === t)); cat.value = [...cat.options].some((o) => o.value === keep) ? keep : ''; };
    const past = () => { if (!spend) return; hint.hidden = !cat.value; hint.textContent = spend[cat.value] ? `You spent ${naira(spend[cat.value])} on this in the last 30 days.` : 'You spent nothing on this in the last 30 days.'; };
    model.addEventListener('change', (e) => { if (e.target.name === 'type') fit(); past(); }); fit(); past();
  }

  $$('[data-rain]').forEach((c) => window.NotePile(c, (H) => ({ floor: H, top: H * 0.66 })).match(400000, false));
})();
