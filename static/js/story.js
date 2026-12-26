/* The month as a story: tap right for next, left for back, hold to pause. */
(() => {
  const box = document.getElementById('story'), slides = [...box.querySelectorAll('.slide')], ticks = box.querySelector('.ticks');
  if (!box.dataset.top) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pile = window.NotePile(box.querySelector('canvas'), (H) => ({ floor: H, top: H * (innerWidth > 899 ? 0.74 : 0.56) }));
  const theme = document.querySelector('meta[name=theme-color]');
  slides.forEach(() => ticks.append(document.createElement('i'))); let at = -1, timer, left = 0, began = 0, held = false;
  const LONG = 6000;
  const run = (ms) => { clearTimeout(timer); left = ms; began = Date.now(); if (!still && at < slides.length - 1) timer = setTimeout(() => go(at + 1), ms); };
  function count(node) {
    const end = Number(node.dataset.count), t0 = performance.now(); if (still || !end) return;
    const step = (t) => { const p = Math.min(1, (t - t0) / 1100), e = 1 - (1 - p) ** 4; node.textContent = '₦' + Math.round(end * e).toLocaleString('en-NG'); if (p < 1) requestAnimationFrame(step); }; requestAnimationFrame(step);
  }
  function go(n) {
    if (n < 0 || n >= slides.length || n === at) return; at = n; const s = slides[n];
    slides.forEach((x, i) => { x.classList.toggle('on', i === n); x.inert = i !== n; }); [...ticks.children].forEach((t, i) => { t.className = i < n ? 'done' : i === n ? 'on' : ''; });
    box.style.setProperty('--c', s.dataset.c); theme.content = s.dataset.c; pile.match(500000 * Number(s.dataset.notes || 0), true);
    s.querySelectorAll('[data-count]').forEach(count); run(LONG);
  }
  const hold = (on) => { if (on === held) return; held = on; box.classList.toggle('wait', on); if (on) { clearTimeout(timer); left -= Date.now() - began; } else run(Math.max(300, left)); };
  let down = 0;
  box.querySelectorAll('.tap').forEach((b) => {
    b.addEventListener('pointerdown', () => { down = Date.now(); hold(true); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => b.addEventListener(n, () => hold(false)));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', (e) => { if (e.detail && Date.now() - down > 450) return; go(at + (b.classList.contains('f') ? 1 : -1)); });
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(at + 1); if (e.key === 'ArrowLeft') go(at - 1); if (e.key === 'Escape') location.href = box.querySelector('.leave').href; });
  document.addEventListener('visibilitychange', () => hold(document.hidden));
  document.getElementById('again').onclick = () => go(0);

  /* a picture to share, with percentages only */
  document.getElementById('card').onclick = async () => {
    const { month, top, share, kept } = box.dataset, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 1080; c.height = 1920;
    await document.fonts.load('900 200px Anybody'); if ('fontStretch' in g) g.fontStretch = 'expanded';
    g.fillStyle = '#ffc93c'; g.fillRect(0, 0, 1080, 1920); g.fillStyle = '#12241a';
    const text = (t, x, y, size, weight = 900, max = 920) => { let s = size; do { g.font = `${weight} ${s}px Anybody, sans-serif`; s -= 4; } while (g.measureText(t).width > max && s > 30); g.fillText(t, x, y); };
    text(`My ${month}`, 80, 260, 64, 700); text(top, 80, 560, 220); text(`ate ${share}%`, 80, 780, 220); text('of my money.', 80, 900, 80, 700);
    if (kept !== '') text(Number(kept) >= 0 ? `I kept ₦${kept} of every ₦100.` : 'I spent more than I got.', 80, 1090, 66, 700);
    for (let i = 0; i < 46; i++) { g.save(); g.translate((i * 397) % 1080, 1900 - Math.floor(i / 9) * 95 - (i * 53) % 60); g.rotate(((i * 37) % 60 - 30) / 80); g.fillStyle = '#0f6b45'; g.fillRect(-140, -66, 280, 132); g.strokeStyle = '#d9f5b0'; g.lineWidth = 4; g.strokeRect(-126, -52, 252, 104); g.beginPath(); g.arc(0, 0, 36, 0, 7); g.stroke(); g.strokeStyle = '#083019'; g.lineWidth = 2; g.strokeRect(-140, -66, 280, 132); g.restore(); }
    g.fillStyle = '#12241a'; text('SpendWise: when will sapa catch you?', 80, 1250, 44, 700);
    c.toBlob(async (blob) => {
      const file = new File([blob], 'my-month.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { /* closed */ } return; }
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); window.toast('Picture saved.');
    }, 'image/png');
  };
  go(0);
})();
