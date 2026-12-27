// Səs, fırlanan toplar, masa və effektlər. Yalnız görüntüdür: oyunun vəziyyətinə heç vaxt yazmır.
'use strict';
const FX = (() => {
  const { W, H, R, POCKETS } = Bilyard;
  const B = 46;
  const COLORS = ['#f4f1e6', '#f2c11d', '#1f57c3', '#d0342c', '#6a3fa0', '#ee7a21', '#1e8a4c', '#8c2332', '#161616'];
  const colorOf = n => COLORS[n > 8 ? n - 8 : n];
  const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');
  // 'auto' cihazın ayarına baxır; oyunçu onu Profildə dəyişə bilər
  let effects = 'auto';
  const calm = () => effects === 'auto' ? calmQuery.matches : effects === 'off';
  function setEffects(mode) { effects = mode; document.body.classList.toggle('calm', calm()); }
  calmQuery.addEventListener('change', () => setEffects(effects));

  /* ---------- Səs ---------- */
  let ac = null, master = null, noise = null, volume = 0.7, recent = [];
  function unlock() {
    try {
      if (!ac) {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        master = ac.createGain(); master.gain.value = volume;
        master.connect(ac.createDynamicsCompressor()).connect(ac.destination);
        noise = ac.createBuffer(1, ac.sampleRate / 2, ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state !== 'running') ac.resume();
    } catch { ac = null; }
  }
  function env(vol, dur, delay) {
    const g = ac.createGain(), t = ac.currentTime + delay;
    g.gain.setValueAtTime(Math.max(0.0002, vol), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(master);
    return [g, t];
  }
  function tone(from, to, vol, dur, type = 'sine', delay = 0) {
    const [g, t] = env(vol, dur, delay), o = ac.createOscillator();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur);
  }
  function hiss(kind, freq, vol, dur, delay = 0) {
    const [g, t] = env(vol, dur, delay), s = ac.createBufferSource(), f = ac.createBiquadFilter();
    s.buffer = noise; f.type = kind; f.frequency.value = freq;
    s.connect(f).connect(g); s.start(t, Math.random() * 0.3, dur);
  }
  const sounds = {
    cue: v => { hiss('bandpass', 1700, 0.5 * v + 0.12, 0.05); tone(260, 90, 0.35 * v + 0.1, 0.09, 'triangle'); },
    ball: v => { tone(2300, 1900, 0.3 * v, 0.04); tone(3900, 3500, 0.14 * v, 0.025); hiss('highpass', 3000, 0.25 * v, 0.018); },
    rail: v => { tone(150, 75, 0.5 * v, 0.12); hiss('lowpass', 420, 0.6 * v, 0.09); },
    pocket: v => { tone(170, 55, 0.45, 0.25); for (let i = 0; i < 3; i++) hiss('bandpass', 700 - i * 120, 0.3 - i * 0.07, 0.06, 0.05 + i * 0.075); },
    foul: () => { tone(330, 300, 0.22, 0.16, 'triangle'); tone(220, 190, 0.22, 0.28, 'triangle', 0.16); },
    turn: () => { tone(660, 660, 0.12, 0.09, 'triangle'); tone(880, 880, 0.12, 0.13, 'triangle', 0.09); },
    tick: () => tone(1200, 1000, 0.1, 0.04, 'square'),
    skill: () => { tone(500, 1300, 0.16, 0.22, 'triangle'); },
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.2, 0.3, 'triangle', i * 0.12)),
    lose: () => [392, 330, 262].forEach((f, i) => tone(f, f * 0.98, 0.18, 0.32, 'triangle', i * 0.17)),
    chat: () => tone(900, 1200, 0.1, 0.08)
  };
  function play(name, strength = 1) {
    if (!ac || ac.state !== 'running' || volume === 0) return;
    const now = performance.now();
    recent = recent.filter(t => now - t < 40);
    if (recent.length > 7) return; // toplar səpələnəndə səs boğulmasın
    recent.push(now);
    sounds[name](Math.min(1, strength));
  }
  function setVolume(v) { volume = v; if (master) master.gain.value = v; }

  /* ---------- Fırlanan toplar ---------- */
  // Hər topun üç oxu saxlanır; top hərəkət etdikcə oxlar fırlanır və səthi piksel-piksel yenidən çəkilir.
  let radius = 0, shape = null, tall = false;
  const looks = new Map();
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const digits = new Map();
  function digit(n) {
    if (!digits.has(n)) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.font = `700 ${n > 9 ? 40 : 48}px system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(n, 32, 35);
      const d = x.getImageData(0, 0, 64, 64).data, a = new Uint8Array(4096);
      for (let i = 0; i < 4096; i++) a[i] = d[i * 4 + 3];
      digits.set(n, a);
    }
    return digits.get(n);
  }
  function setScale(pixelsPerUnit, isTall) {
    tall = isTall;
    const r = Math.max(6, Math.min(40, Math.ceil(R * pixelsPerUnit)));
    if (r === radius) return;
    radius = r;
    const size = r * 2 + 2, px = [];
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const x = (i + 0.5 - size / 2) / r, y = (j + 0.5 - size / 2) / r, d = Math.sqrt(x * x + y * y);
        const alpha = Math.min(1, Math.max(0, (1 - d) * r + 0.5));
        if (!alpha) continue;
        const z = Math.sqrt(Math.max(0, 1 - d * d));
        const light = Math.max(0, -0.42 * x - 0.5 * y + 0.76 * z);
        px.push(j * size + i, x, y, z, 0.42 + 0.66 * light, Math.pow(light, 38) * 235, alpha * 255);
      }
    }
    shape = { size, px: Float32Array.from(px) };
    looks.forEach(l => { l.canvas = null; l.dirty = true; });
  }
  function look(n) {
    if (!looks.has(n)) looks.set(n, { n, dirty: true, canvas: null, x: null, y: null });
    return looks.get(n);
  }
  function resetLooks() {
    for (let n = 0; n < 16; n++) {
      const l = look(n);
      l.a = tall ? [0, -1, 0] : [1, 0, 0]; l.b = tall ? [1, 0, 0] : [0, 1, 0]; l.c = [0, 0, 1];
      l.x = null; l.dirty = true;
    }
  }
  function turnVec(v, kx, ky, s, c) {
    const dot = (kx * v[0] + ky * v[1]) * (1 - c), [x, y, z] = v;
    v[0] = x * c + ky * z * s + kx * dot;
    v[1] = y * c - kx * z * s + ky * dot;
    v[2] = z * c + (kx * y - ky * x) * s;
  }
  // Topun yeni yerinə görə fırlanmanı yeniləyir
  function roll(b) {
    const l = look(b.n);
    if (l.x !== null) {
      const dx = b.x - l.x, dy = b.y - l.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d > 0.01 && d < 90) { // daha uzaq: top yerinə qoyulub, yuvarlanmayıb
        const kx = -dy / d, ky = dx / d, s = Math.sin(d / R), c = Math.cos(d / R);
        turnVec(l.a, kx, ky, s, c); turnVec(l.b, kx, ky, s, c);
        // Yığılan yuvarlaqlaşdırma xətasını silir
        const la = Math.hypot(...l.a); l.a = l.a.map(v => v / la);
        const p = l.a[0] * l.b[0] + l.a[1] * l.b[1] + l.a[2] * l.b[2];
        l.b = l.b.map((v, i) => v - p * l.a[i]);
        const lb = Math.hypot(...l.b); l.b = l.b.map(v => v / lb);
        const [ax, ay, az] = l.a, [bx, by, bz] = l.b;
        l.c = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        l.dirty = true;
      }
    }
    l.x = b.x; l.y = b.y;
  }
  function paint(l) {
    if (!l.canvas) {
      l.canvas = document.createElement('canvas'); l.canvas.width = l.canvas.height = shape.size;
      l.ctx = l.canvas.getContext('2d', { willReadFrequently: true }); l.img = l.ctx.createImageData(shape.size, shape.size);
    }
    const out = l.img.data, px = shape.px, { a, b, c, n } = l;
    const [cr, cg, cb] = rgb(colorOf(n)), tex = n ? digit(n) : null, stripe = n > 8;
    for (let i = 0; i < px.length; i += 7) {
      const x = px[i + 1], y = px[i + 2], z = px[i + 3];
      const u = a[0] * x + a[1] * y + a[2] * z, v = b[0] * x + b[1] * y + b[2] * z, w = c[0] * x + c[1] * y + c[2] * z;
      let r = cr, g = cg, bl = cb;
      if (stripe && (v > 0.6 || v < -0.6)) { r = 244; g = 241; bl = 230; }
      if (n) {
        if (w * w > 0.73) { // nömrə dairəsi, topun iki üzündə
          const m = 1 - tex[((v / 0.52 * 0.5 + 0.5) * 63 | 0) * 64 + (((w > 0 ? u : -u) / 0.52 * 0.5 + 0.5) * 63 | 0)] / 255;
          r = g = bl = 18 + 230 * m;
        }
      } else if (u * u > 0.965 || v * v > 0.965 || w * w > 0.965) { r = 200; g = 60; bl = 50; } // ağ topda kiçik nöqtələr
      const o = px[i] * 4, s = px[i + 4], h = px[i + 5];
      out[o] = r * s + h; out[o + 1] = g * s + h; out[o + 2] = bl * s + h; out[o + 3] = px[i + 6];
    }
    l.ctx.putImageData(l.img, 0, 0);
    l.dirty = false;
  }
  function drawBall(ctx, n, x, y, scale = 1, fade = 1) {
    const l = look(n);
    if (l.dirty || !l.canvas) paint(l);
    const r = R * scale * shape.size / (radius * 2);
    if (fade < 1) ctx.globalAlpha = fade;
    ctx.drawImage(l.canvas, x - r, y - r, r * 2, r * 2);
    if (fade < 1) ctx.globalAlpha = 1;
  }

  /* ---------- Masa ---------- */
  let table = null;
  function circle(ctx, x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); }
  // Masa bir dəfə çəkilib saxlanır, hər kadrda hazır şəkil göstərilir
  function buildTable(width, height, transform, felt) {
    table = table || document.createElement('canvas');
    table.width = width; table.height = height;
    const ctx = table.getContext('2d');
    ctx.setTransform(...transform);
    const wood = ctx.createLinearGradient(0, -B, 0, H + B);
    wood.addColorStop(0, '#7a4a26'); wood.addColorStop(0.5, '#5a3318'); wood.addColorStop(1, '#3f230f');
    ctx.fillStyle = wood; ctx.fillRect(-B, -B, W + B * 2, H + B * 2);
    ctx.fillStyle = felt.rail; ctx.fillRect(-14, -14, W + 28, H + 28);
    const cloth = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, W * 0.65);
    cloth.addColorStop(0, felt.inner); cloth.addColorStop(1, felt.outer);
    ctx.fillStyle = cloth; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#ffffff22'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W * 0.25, 0); ctx.lineTo(W * 0.25, H); ctx.stroke();
    // Buta naxışlı nişanlar
    ctx.fillStyle = '#e8c27c';
    const diamond = (x, y) => { ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 4, y); ctx.fill(); };
    for (const x of [1, 2, 3, 5, 6, 7]) for (const y of [-30, H + 30]) diamond(W * x / 8, y);
    for (const y of [1, 2, 3]) for (const x of [-30, W + 30]) diamond(x, H * y / 4);
    POCKETS.forEach((p, i) => {
      const mid = i === 1 || i === 4;
      circle(ctx, p[0], p[1] + (mid ? Math.sign(p[1]) * 5 : 0), mid ? 23 : 29, '#080605');
    });
  }

  /* ---------- Hissəciklər, düşən toplar, titrəmə ---------- */
  const DROP = 0.25; // top cibə bu qədər saniyəyə düşür
  let bits = [], drops = [], shake = 0;
  function add(bit) { if (bits.length < 260) bits.push(bit); }
  function chalk(x, y, angle, power) {
    if (calm()) return;
    for (let i = 0; i < 6 + power * 12; i++) {
      const a = angle + Math.PI + (Math.random() - 0.5) * 2, v = 20 + Math.random() * 70;
      add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5, age: 0, size: 3 + Math.random() * 5, color: '#bfe4f2', kind: 'puff' });
    }
  }
  function sparks(x, y, speed) {
    if (calm() || speed < 450) return;
    for (let i = 0; i < Math.min(12, speed / 130); i++) {
      const a = Math.random() * 6.283, v = 60 + Math.random() * speed * 0.2;
      add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.28, age: 0, size: 1.6, color: '#ffe6a3', kind: 'spark' });
    }
  }
  // Konfetti bütün ekranın önündə, ayrıca kətanda uçur; toxunuşlara mane olmur
  let paper = null;
  function confetti() {
    if (calm()) return;
    stopConfetti();
    const el = document.createElement('canvas'), c = el.getContext('2d'), w = el.width = innerWidth, h = el.height = innerHeight;
    el.id = 'confetti';
    document.body.appendChild(el);
    const colors = ['#e8b96a', '#d0342c', '#1f57c3', '#1e8a4c', '#f4f1e6', '#ee7a21'], list = [];
    for (let i = 0; i < 140; i++) {
      const left = i % 2, up = 0.7 + Math.random() * 0.8;
      list.push({ x: left ? 0 : w, y: h * 0.75, vx: (left ? 1 : -1) * w * Math.random() * 0.9, vy: -h * up, size: 6 + Math.random() * 6,
        color: colors[i % 6], spin: Math.random() * 6, turn: 4 + Math.random() * 8 });
    }
    const me = paper = { el, end: performance.now() + 3500, last: performance.now() };
    (function fly(now) {
      if (paper !== me) return;
      if (now > me.end) return stopConfetti();
      const dt = Math.min(0.05, Math.max(0, (now - me.last) / 1000)), left = me.end - now;
      me.last = now;
      c.clearRect(0, 0, w, h);
      c.globalAlpha = Math.min(1, left / 700);
      for (const p of list) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.spin += p.turn * dt;
        p.vx *= 1 - 0.9 * dt; p.vy += h * 1.1 * dt; p.vy = Math.min(p.vy, h * 0.35);
        const s = p.size * Math.abs(Math.cos(p.spin)) + 1;
        c.fillStyle = p.color; c.fillRect(p.x - s / 2, p.y - p.size / 2, s, p.size);
      }
      requestAnimationFrame(fly);
    })(me.last);
  }
  function stopConfetti() { if (paper) paper.el.remove(); paper = null; }
  function drop(n, x, y) {
    let best = POCKETS[0], d = 1e9;
    for (const p of POCKETS) { const e = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (e < d) { d = e; best = p; } }
    drops.push({ n, x, y, tx: best[0], ty: best[1], age: 0 });
  }
  function update(dt) {
    for (const b of bits) {
      b.age += dt; b.x += b.vx * dt; b.y += b.vy * dt;
      const drag = 1 - Math.min(0.9, 4 * dt);
      b.vx *= drag; b.vy *= drag;
    }
    bits = bits.filter(b => b.age < b.life);
    for (const d of drops) d.age += dt;
    drops = drops.filter(d => d.age < DROP);
    shake = Math.max(0, shake - Math.min(dt, 0.04) * 22);
  }
  function drawDrops(ctx) {
    for (const d of drops) {
      const t = d.age / DROP, e = 1 - (1 - t) * (1 - t);
      drawBall(ctx, d.n, d.x + (d.tx - d.x) * e, d.y + (d.ty - d.y) * e, 1 - 0.55 * t, 1 - t * t);
    }
  }
  function drawBits(ctx) {
    for (const b of bits) {
      const left = 1 - b.age / b.life;
      ctx.globalAlpha = b.kind === 'puff' ? left * 0.4 : Math.min(1, left * 2);
      ctx.fillStyle = b.color;
      circle(ctx, b.x, b.y, b.kind === 'puff' ? b.size * (1.6 - left * 0.6) : b.size * left + 0.4, b.color);
    }
    ctx.globalAlpha = 1;
  }
  return {
    B, colorOf, calm, setEffects, unlock, play, setVolume, setScale, resetLooks, roll, drawBall, buildTable, chalk, sparks, confetti, drop,
    update, drawDrops, drawBits, circle,
    table: () => table,
    bump(v) { if (!calm()) shake = Math.max(shake, Math.min(5, v)); },
    offset: () => shake ? [(Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake] : [0, 0],
    clear() { bits = []; drops = []; shake = 0; stopConfetti(); }
  };
})();
