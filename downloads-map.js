// Downloads around the world: a dot-matrix map coloured by downloads per country, with a timeline
// you can scrub or play. Data comes from the download counter's /stats endpoint (hourly, anonymous).

const COLORS = { none: '#14493c', few: '#ffc48a', steady: '#ff7a1f', hot: '#d9431b' };
const fmtN = (n) => n.toLocaleString('en');
const fmtDate = (t) => new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fmtDay = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export async function mountDownloadsMap(root, { statsUrl, gridUrl = 'assets/world-grid.json' }) {
  root.innerHTML = `
    <div class="dm-head">
      <div class="dm-stat"><b data-total>–</b><span>downloads</span></div>
      <div class="dm-stat"><b data-countries>–</b><span>countries</span></div>
      <div class="dm-stat"><b data-last>–</b><span>latest download</span></div>
    </div>
    <div class="dm-stage"><canvas></canvas><div class="dm-tip" hidden></div><div class="dm-msg" hidden></div></div>
    <div class="dm-legend">
      <span><i style="background:${COLORS.none}"></i>No downloads yet</span>
      <span><i style="background:${COLORS.few}"></i>A few downloads</span>
      <span><i style="background:${COLORS.steady}"></i>A steady stream</span>
      <span><i style="background:${COLORS.hot}"></i>A hotspot</span>
    </div>
    <div class="dm-timeline">
      <button class="dm-play" aria-label="Play timeline">▶</button>
      <div class="dm-track"><canvas class="dm-hist"></canvas><input type="range" min="0" max="1000" value="1000" aria-label="Timeline"></div>
      <div class="dm-when" data-when></div>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const canvas = $('.dm-stage canvas'), ctx = canvas.getContext('2d');
  const hist = $('.dm-hist'), hctx = hist.getContext('2d');
  const tip = $('.dm-tip'), msg = $('.dm-msg'), slider = $('input[type=range]'), playBtn = $('.dm-play');

  let grid, stats;
  try {
    [grid, stats] = await Promise.all([
      fetch(gridUrl).then((r) => r.json()),
      fetch(statsUrl, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    ]);
  } catch (e) {
    if (!grid) try { grid = await fetch(gridUrl).then((r) => r.json()); } catch {}
    stats = null;
  }
  if (!grid) { root.innerHTML = '<p class="dm-msg-static">The map couldn’t load.</p>'; return; }

  // ---- grid lookup tables
  const cells = [];                          // {c, r, cc}
  const byCountry = new Map();               // cc -> [cell indices]
  const at = new Map();                      // "c,r" -> cell index
  for (let i = 0; i < grid.cells.length; i += 3) {
    const cc = grid.countries[grid.cells[i + 2]];
    const k = cells.length;
    cells.push({ c: grid.cells[i], r: grid.cells[i + 1], cc });
    at.set(`${grid.cells[i]},${grid.cells[i + 1]}`, k);
    if (!byCountry.has(cc)) byCountry.set(cc, []);
    byCountry.get(cc).push(k);
  }
  const nameOf = Object.fromEntries(grid.countries.map((c, i) => [c, grid.names[i]]));

  // Where to flash a download: its rounded location, snapped to the nearest cell of its country.
  function cellFor(cc, lat, lon) {
    const c0 = lat === null || lon === null ? null : Math.floor((lon - grid.lon0) / grid.cell);
    const r0 = lat === null || lon === null ? null : Math.floor((grid.lat0 - lat) / grid.cell);
    const pool = cc && byCountry.has(cc) ? byCountry.get(cc) : null;
    if (c0 !== null) {
      const direct = at.get(`${c0},${r0}`);
      if (direct !== undefined && (!pool || cells[direct].cc === cc)) return direct;
    }
    const cand = pool || (c0 !== null ? cells.map((_, i) => i) : null);
    if (!cand) return null;
    if (c0 === null) return cand[Math.floor(cand.length / 2)];
    let best = cand[0], bd = Infinity;
    for (const i of cand) { const d = (cells[i].c - c0) ** 2 + (cells[i].r - r0) ** 2; if (d < bd) { bd = d; best = i; } }
    return best;
  }

  const events = ((stats && stats.events) || []).map(([t, cc, lat, lon, n]) => ({ t, cc, n, cell: cellFor(cc, lat, lon) }));
  const now = Math.floor(Date.now() / 1000);
  const t0 = events.length ? events[0].t : now - 86400;
  const t1 = Math.max(now, events.length ? events[events.length - 1].t + 3600 : now);

  // Colour thresholds scale with the busiest country, so the map stays readable at 10 or 10,000 downloads.
  const finalCounts = new Map();
  for (const e of events) if (e.cc) finalCounts.set(e.cc, (finalCounts.get(e.cc) || 0) + e.n);
  const max = Math.max(0, ...finalCounts.values());
  const tSteady = Math.max(3, Math.ceil(max * 0.15)), tHot = Math.max(10, Math.ceil(max * 0.5));
  const colorFor = (n) => (!n ? COLORS.none : n >= tHot ? COLORS.hot : n >= tSteady ? COLORS.steady : COLORS.few);

  // ---- state at time T
  let T = t1, counts = new Map(), total = 0, lastT = null;
  const pulses = [];                         // {cell, born}
  function seek(t, { pulse = false } = {}) {
    if (t < T) { counts = new Map(); total = 0; lastT = null; T = t0 - 1; }
    for (const e of events) {
      if (e.t <= T) continue;
      if (e.t > t) break;
      if (e.cc) counts.set(e.cc, (counts.get(e.cc) || 0) + e.n);
      total += e.n; lastT = e.t;
      if (pulse && e.cell !== null) pulses.push({ cell: e.cell, born: performance.now() });
    }
    T = t;
    $('[data-total]').textContent = fmtN(total);
    $('[data-countries]').textContent = fmtN([...counts.keys()].length);
    $('[data-last]').textContent = lastT ? fmtDay(lastT) : '–';
    $('[data-when]').textContent = T >= now - 60 ? 'Now' : fmtDate(T);
    slider.value = Math.round(((T - t0) / Math.max(1, t1 - t0)) * 1000);
  }

  // ---- drawing
  let W = 0, H = 0, dpr = 1, cs = 1;
  function resize() {
    const w = canvas.parentElement.clientWidth;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cs = w / grid.cols; W = w; H = cs * grid.rows;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.height = `${H}px`;
    const hw = hist.parentElement.clientWidth;
    hist.width = Math.round(hw * dpr); hist.height = Math.round(34 * dpr);
    drawHist();
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const s = Math.max(1, cs * 0.74), o = (cs - s) / 2;
    for (const cell of cells) {
      ctx.fillStyle = colorFor(counts.get(cell.cc) || 0);
      ctx.fillRect(cell.c * cs + o, cell.r * cs + o, s, s);
    }
    const tnow = performance.now();
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i], k = (tnow - p.born) / 1400;
      if (k >= 1) { pulses.splice(i, 1); continue; }
      const cell = cells[p.cell], x = (cell.c + 0.5) * cs, y = (cell.r + 0.5) * cs;
      ctx.strokeStyle = `rgba(255,214,170,${(1 - k) * 0.9})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, cs * (0.6 + k * 3.2), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = `rgba(255,240,220,${1 - k})`;
      ctx.fillRect(cell.c * cs + o, cell.r * cs + o, s, s);
    }
  }
  function drawHist() {
    const w = hist.width / dpr, h = hist.height / dpr, bins = Math.max(20, Math.min(120, Math.floor(w / 5)));
    const b = new Array(bins).fill(0);
    for (const e of events) b[Math.min(bins - 1, Math.floor(((e.t - t0) / Math.max(1, t1 - t0)) * bins))] += e.n;
    const m = Math.max(1, ...b);
    hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    hctx.clearRect(0, 0, w, h);
    const bw = w / bins;
    b.forEach((v, i) => {
      if (!v) return;
      const bh = Math.max(2, (v / m) * (h - 4));
      hctx.fillStyle = (i + 0.5) / bins <= (T - t0) / Math.max(1, t1 - t0) ? COLORS.steady : 'rgba(255,122,31,.25)';
      hctx.fillRect(i * bw + 0.5, h - bh, Math.max(1, bw - 1), bh);
    });
  }

  // ---- playback
  let playing = false, raf = 0, lastFrame = 0;
  const DURATION = 12000;                      // whole history replays in ~12 s
  function frame(ts) {
    if (playing) {
      const dt = lastFrame ? ts - lastFrame : 16;
      const next = Math.min(t1, T + ((t1 - t0) * dt) / DURATION);
      seek(next, { pulse: true });
      drawHist();
      if (next >= t1) stop();
    }
    lastFrame = ts;
    draw();
    if (playing || pulses.length) raf = requestAnimationFrame(frame);
    else raf = 0;
  }
  const kick = () => { if (!raf) { lastFrame = 0; raf = requestAnimationFrame(frame); } };
  function play() { if (T >= t1) seek(t0 - 1); playing = true; playBtn.textContent = '❚❚'; playBtn.setAttribute('aria-label', 'Pause timeline'); kick(); }
  function stop() { playing = false; playBtn.textContent = '▶'; playBtn.setAttribute('aria-label', 'Play timeline'); }
  playBtn.addEventListener('click', () => (playing ? stop() : play()));
  slider.addEventListener('input', () => { stop(); seek(t0 + ((t1 - t0) * slider.value) / 1000); drawHist(); draw(); });

  // ---- hover
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    const k = at.get(`${Math.floor((e.clientX - r.left) / cs)},${Math.floor((e.clientY - r.top) / cs)}`);
    if (k === undefined) { tip.hidden = true; return; }
    const cc = cells[k].cc, n = counts.get(cc) || 0;
    tip.textContent = `${nameOf[cc] || cc} · ${n ? `${fmtN(n)} download${n === 1 ? '' : 's'}` : 'no downloads yet'}`;
    tip.hidden = false;
    tip.style.left = `${Math.min(e.clientX - r.left + 12, r.width - tip.offsetWidth - 4)}px`;
    tip.style.top = `${e.clientY - r.top + 12}px`;
  });
  canvas.addEventListener('pointerleave', () => { tip.hidden = true; });

  new ResizeObserver(() => { resize(); draw(); }).observe(canvas.parentElement);
  resize(); seek(t1); draw();

  if (!stats) { msg.textContent = 'Download stats are unavailable right now.'; msg.hidden = false; playBtn.disabled = true; slider.disabled = true; }
  else if (!events.length) { msg.textContent = 'No downloads yet. Yours could be the first dot on the map.'; msg.hidden = false; playBtn.disabled = true; slider.disabled = true; }

  // Replay once when the map first scrolls into view.
  if (events.length) {
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io.disconnect(); play(); } }, { threshold: 0.4 });
    io.observe(canvas);
  }
}
