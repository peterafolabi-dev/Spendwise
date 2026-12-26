/* A pile of naira notes on a canvas. No libraries.
   place(height) says where the notes land and the highest point they may reach. */
window.NotePile = function (canvas, place) {
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* ---------- the pile of notes ---------- */
  let FULL = 170, floor = 0, limit = 0, shown = 0;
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
    const r = canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    if (!r.width || (r.width === W && r.height === H)) return;
    W = r.width; H = r.height; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    noteW = Math.max(74, Math.min(128, W * 0.1)); noteH = noteW * 0.47; sprite = drawSprite(dpr);
    const at = place(H); floor = at.floor; limit = at.top;
    const room = Math.max(40, floor - at.top);
    FULL = Math.max(40, Math.min(190, Math.round((room * 1.05 * W) / (noteW * 0.95 * noteH * 0.3))));
    notes = []; flying = []; heights = new Array(Math.ceil(W / 14) + 1).fill(0);
    const again = wanted(shown);
    for (let i = 0; i < again && add(true); i++);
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
    if (floor - best.top - noteH * 0.8 < limit) return null; // never climb over the words
    const lift = noteH * 0.3; for (let i = best.a; i <= best.b; i++) heights[i] = best.top + lift;
    return { x: best.x, y: floor - best.top - noteH * 0.3, a: best.a, b: best.b, top: best.top };
  }
  function add(settled) {
    const t = rest(); if (!t) return false;
    const tilt = (Math.random() - 0.5) * 0.7;
    notes.push({ t, tilt, x: t.x + (Math.random() - 0.5) * W * 0.3, y: settled ? t.y : -noteH - Math.random() * H * 0.7, vy: 120 + Math.random() * 160, spin: Math.random() * 7, rate: 5 + Math.random() * 6, down: settled });
    if (settled) notes[notes.length - 1].x = t.x;
    return true;
  }
  function take(burst) {
    const n = notes.pop(); if (!n) return;
    for (let i = n.t.a; i <= n.t.b; i++) heights[i] = Math.min(heights[i], n.t.top);
    if (still) return;
    const dir = Math.random() < 0.5 ? -1 : 1;
    flying.push({ x: n.x, y: n.y, vx: dir * (120 + Math.random() * (burst ? 620 : 260)), vy: -(320 + Math.random() * (burst ? 780 : 380)), tilt: n.tilt, twist: (Math.random() - 0.5) * 7, spin: n.spin, rate: 9 + Math.random() * 9 });
  }
  function match(money, burst) {
    shown = money;
    const w = wanted(money);
    while (notes.length < w && add(still));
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
  new ResizeObserver(resize).observe(canvas); resize();
  if (document.fonts) document.fonts.ready.then(() => { if (W) { W = 0; resize(); } });
  return { match };
};
