// Yerli Bilyard: ortaq fizika, qaydalar, bacarıqlar və kompüter rəqib.
// Həm brauzer (window.Bilyard), həm server (require) eyni faylı işlədir.
// Addım hesabında yalnız + - * / və sqrt var: bunlar bütün cihazlarda eyni nəticə verir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Bilyard = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const W = 1000, H = 500, R = 12.5, DT = 1 / 600, MAX_SPEED = 1900, MAX_STEPS = 600 * 40;
  const POCKETS = [[2, 2], [W / 2, -5], [W - 2, 2], [2, H - 2], [W / 2, H + 5], [W - 2, H - 2]];
  const SKILLS = ['guide', 'power', 'curve', 'ghost', 'second'];
  const POWER_BOOST = 1.25, CURVE_RATE = 1.3;
  const AI_NOISE = [0.045, 0.018, 0.004];

  const dist = (x, y) => Math.sqrt(x * x + y * y);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const groupOf = n => n === 0 || n === 8 ? null : n < 8 ? 'solid' : 'stripe';
  const live = g => g.balls.filter(b => !b.out);
  // Oturacaqlar: 0 və 2 birinci komanda, 1 və 3 ikinci
  const shooter = g => g.turn + 2 * Math.max(0, g.member[g.turn]);
  const ball = (g, n) => g.balls.find(b => b.n === n);

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function createGame({ size = 2, arcade = false, starter = 0, rng = Math.random } = {}) {
    const balls = [{ n: 0, x: W * 0.25, y: H / 2, vx: 0, vy: 0, out: false }];
    // Üçbucaq: ortada 8, arxa künclərdə fərqli qruplar
    const solids = shuffle([1, 2, 3, 4, 5, 6, 7], rng), stripes = shuffle([9, 10, 11, 12, 13, 14, 15], rng);
    const cornerA = solids.pop(), cornerB = stripes.pop();
    const rest = shuffle([...solids, ...stripes], rng);
    let i = 0;
    for (let col = 0; col < 5; col++) {
      for (let row = 0; row <= col; row++, i++) {
        const n = i === 4 ? 8 : i === 10 ? cornerA : i === 14 ? cornerB : rest.pop();
        balls.push({ n, x: W * 0.7 + col * R * 1.74, y: H / 2 + (row - col / 2) * R * 2.02, vx: 0, vy: 0, out: false });
      }
    }
    return {
      size, arcade, balls, turn: starter, member: starter ? [-1, 0] : [0, -1], groups: [null, null],
      phase: 'aim', ballInHand: false, breakShot: true, shotNo: 0, winner: null, shot: null,
      used: Array.from({ length: size }, () => []), // hər oyunçunun işlətdiyi bacarıqlar
      stats: [0, 1].map(() => ({ shots: 0, scored: 0, potted: 0, fouls: 0, run: 0, best: 0 }))
    };
  }

  function clone(g) {
    return {
      ...g, balls: g.balls.map(b => ({ ...b })), member: g.member.slice(), groups: g.groups.slice(),
      used: g.used.map(u => u.slice()), stats: g.stats.map(s => ({ ...s })), shot: g.shot && { ...g.shot, potted: g.shot.potted.slice() }
    };
  }

  function passTurn(g, team) {
    g.turn = team;
    g.member[team] = (g.member[team] + 1) % (g.size / 2);
  }

  /* ---------- Masa ---------- */
  function freeSpot(g, x, y, ignore) {
    return x >= R && x <= W - R && y >= R && y <= H - R
      && g.balls.every(b => b.out || b === ignore || dist(b.x - x, b.y - y) > R * 2 + 0.5)
      && POCKETS.every(p => dist(x - p[0], y - p[1]) > 34);
  }
  function respot(g, b, x) {
    b.out = false; b.vx = b.vy = 0;
    let tx = x, k = 0;
    while (!freeSpot(g, tx, H / 2, b) && k < 400) { k++; tx = x + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 4; }
    b.x = tx; b.y = H / 2;
  }
  // Xəyal zərbəsindən sonra ağ top başqa topun içində dayanıbsa, ən yaxın boş yerə çəkilir
  function separateCue(g) {
    const c = g.balls[0];
    if (c.out || g.balls.every(b => b === c || b.out || dist(b.x - c.x, b.y - c.y) >= R * 2 - 0.01)) return;
    const x = c.x, y = c.y;
    for (let r = 2; r < 200; r += 2) {
      for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
        if (freeSpot(g, x + ux * r, y + uy * r, c)) { c.x = x + ux * r; c.y = y + uy * r; return; }
      }
    }
  }

  /* ---------- Bacarıqlar ---------- */
  function canUse(g, seat, id) {
    return g.arcade && SKILLS.includes(id) && !!g.used[seat] && !g.used[seat].includes(id)
      && (id !== 'ghost' || !!g.groups[seat % 2]);
  }

  /* ---------- Zərbə ---------- */
  // Oyunçudan gələn dəyərləri yoxlayır və həddə salır. Yararsızdırsa null.
  function cleanShot(g, raw) {
    if (!raw || g.phase !== 'aim') return null;
    const num = v => typeof v === 'number' && Number.isFinite(v);
    if (!num(raw.angle) || !num(raw.power)) return null;
    const seat = shooter(g), cue = g.balls[0];
    const skill = canUse(g, seat, raw.skill) ? raw.skill : null; // bir zərbəyə bir bacarıq
    const v = MAX_SPEED * clamp(raw.power, 0.05, 1) * (skill === 'power' ? POWER_BOOST : 1);
    const s = {
      vx: Math.cos(raw.angle) * v, vy: Math.sin(raw.angle) * v,
      spin: num(raw.spin) ? clamp(raw.spin, -1, 1) : 0,
      curve: skill === 'curve' && num(raw.curve) ? clamp(raw.curve, -1, 1) : 0,
      skill, x: cue.x, y: cue.y
    };
    if (g.ballInHand && num(raw.x) && num(raw.y) && freeSpot(g, raw.x, raw.y, cue)) { s.x = raw.x; s.y = raw.y; }
    return s;
  }

  function beginShot(g, s) {
    const seat = shooter(g), c = g.balls[0];
    c.x = s.x; c.y = s.y;
    const second = s.skill === 'second';
    g.shot = {
      seat, first: null, potted: [], spin: s.spin, dx: s.vx, dy: s.vy, curve: s.curve, rails: 0, steps: 0,
      ghost: s.skill === 'ghost' ? 0 : -1, // 0: hazırdır, n: n topunun içindən keçir, -1: yoxdur
      ghosted: null, skill: s.skill, second,
      before: second ? { balls: g.balls.map(b => ({ ...b })), ballInHand: g.ballInHand, breakShot: g.breakShot } : null
    };
    if (s.skill) g.used[seat].push(s.skill); // zərbənin nəticəsindən asılı olmayaraq xərclənir
    c.vx = s.vx; c.vy = s.vy;
    g.phase = 'roll'; g.ballInHand = false; g.shotNo++;
  }

  // Bir fizika addımı. on(tip, sürət, x, y, top) yalnız səs və effekt üçündür. Toplar dayananda true qaytarır.
  function step(g, on) {
    const shot = g.shot, balls = g.balls, count = balls.length;
    shot.steps++;
    const c = balls[0];
    if (shot.curve && shot.first === null && !c.out) {
      const w = shot.curve * CURVE_RATE * DT, vx = c.vx;
      c.vx -= w * c.vy; c.vy += w * vx;
    }
    for (let i = 0; i < count; i++) {
      const b = balls[i];
      if (b.out || (!b.vx && !b.vy)) continue;
      const s = dist(b.vx, b.vy);
      b.x += b.vx * DT; b.y += b.vy * DT;
      const ns = s - (110 + s * 0.55) * DT;
      if (ns > 6) { b.vx *= ns / s; b.vy *= ns / s; } else b.vx = b.vy = 0;
    }
    for (let i = 0; i < count; i++) {
      const a = balls[i];
      if (a.out) continue;
      for (let j = i + 1; j < count; j++) {
        const b = balls[j];
        if (b.out) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 >= 4 * R * R || !d2) {
          if (i === 0 && shot.ghost === b.n) shot.ghost = -1; // içindən çıxdı
          continue;
        }
        if (i === 0 && shot.ghost >= 0) {
          if (shot.ghost === 0 && groupOf(b.n) && groupOf(b.n) === g.groups[1 - g.turn]) {
            shot.ghost = shot.ghosted = b.n;
            if (on) on('ghost', 0, b.x, b.y, b.n);
          }
          if (shot.ghost === b.n) continue;
        }
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, push = (R * 2 - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rel <= 0) continue;
        const imp = rel * 0.975;
        a.vx -= imp * nx; a.vy -= imp * ny; b.vx += imp * nx; b.vy += imp * ny;
        if (on) on('ball', rel, a.x + nx * R, a.y + ny * R, b.n);
        if (i === 0 && shot.first === null) {
          shot.first = b.n;
          a.vx += shot.dx * shot.spin * 0.32; a.vy += shot.dy * shot.spin * 0.32;
        }
      }
    }
    let moving = false;
    for (let i = 0; i < count; i++) {
      const b = balls[i];
      if (b.out) continue;
      let pocket = -1;
      for (let p = 0; p < 6; p++) {
        const px = b.x - POCKETS[p][0], py = b.y - POCKETS[p][1], r = p === 1 || p === 4 ? 21 : 27;
        if (px * px + py * py < r * r) { pocket = p; break; }
      }
      if (pocket >= 0 || b.x < 0 || b.x > W || b.y < 0 || b.y > H) {
        const speed = dist(b.vx, b.vy);
        b.out = true; b.vx = b.vy = 0;
        shot.potted.push(b.n);
        if (on) on('pocket', speed, b.x, b.y, b.n);
        continue;
      }
      const corner = (b.x < 32 || b.x > W - 32) && (b.y < 32 || b.y > H - 32);
      if (!corner) {
        let hit = 0;
        if (b.x < R && b.vx < 0) { hit = -b.vx; b.x = R; b.vx *= -0.8; }
        else if (b.x > W - R && b.vx > 0) { hit = b.vx; b.x = W - R; b.vx *= -0.8; }
        if (Math.abs(b.x - W / 2) >= 23) {
          if (b.y < R && b.vy < 0) { hit = -b.vy; b.y = R; b.vy *= -0.8; }
          else if (b.y > H - R && b.vy > 0) { hit = b.vy; b.y = H - R; b.vy *= -0.8; }
        }
        if (hit) { shot.rails++; if (on) on('rail', hit, b.x, b.y, b.n); }
      }
      if (b.vx || b.vy) moving = true;
    }
    if (shot.steps >= MAX_STEPS) { for (const b of balls) b.vx = b.vy = 0; return true; }
    return !moving;
  }

  // Toplar dayanandan sonra qaydaları tətbiq edir
  function finishShot(g) {
    const shot = g.shot, me = g.turn, other = 1 - me, mine = g.groups[me];
    separateCue(g);
    const potted = shot.potted, scratch = potted.includes(0);
    const out = {
      seat: shot.seat, team: me, foul: null, saved: false, assigned: null, scored: false, onBreak: g.breakShot,
      potted: potted.slice(), first: shot.first, winner: null, early8: false, eightBack: false, skill: shot.skill
    };
    // Zərbədən əvvəl öz qrupunda top qalmışdımı?
    const own = () => potted.filter(n => groupOf(n) && (!g.groups[me] || groupOf(n) === g.groups[me])).length;
    const hadLeft = !!mine && g.balls.some(b => groupOf(b.n) === mine && (!b.out || potted.includes(b.n)));

    if (scratch) out.foul = 'scratch';
    else if (shot.first === null) out.foul = 'none';
    else if (mine && hadLeft && groupOf(shot.first) !== mine) out.foul = 'wrong';
    else if (mine && !hadLeft && shot.first !== 8) out.foul = 'not8';
    else if (!mine && !g.breakShot && shot.first === 8) out.foul = 'open8';

    g.shot = null; g.phase = 'aim';
    const eightDown = potted.includes(8) && !out.onBreak;

    // İkinci şans (8-i salıb uduzmağı geri qaytarmır): xəta silinir, masa zərbədən əvvəlki vəziyyətə qayıdır, eyni oyunçu yenidən vurur
    if (out.foul && shot.second && !eightDown) {
      g.balls = shot.before.balls;
      g.ballInHand = shot.before.ballInHand; g.breakShot = shot.before.breakShot;
      out.saved = true;
      return tally(g, out, 0);
    }
    g.breakShot = false;

    if (potted.includes(8)) {
      if (out.onBreak) { respot(g, ball(g, 8), W * 0.7); out.eightBack = true; }
      else {
        const won = !!mine && !hadLeft && !out.foul;
        out.winner = g.winner = won ? me : other;
        out.early8 = !won;
        g.phase = 'over';
        return tally(g, out, own() + (won ? 1 : 0));
      }
    }
    if (!mine && !out.foul && !out.onBreak) {
      const first = potted.find(n => groupOf(n));
      if (first) {
        g.groups[me] = out.assigned = groupOf(first);
        g.groups[other] = g.groups[me] === 'solid' ? 'stripe' : 'solid';
      }
    }
    out.scored = !out.foul && own() > 0;
    if (scratch) respot(g, g.balls[0], W * 0.25);
    if (out.foul) { passTurn(g, other); g.ballInHand = true; }
    else if (!out.scored) passTurn(g, other);
    return tally(g, out, own());
  }
  // Partiya statistikası, komanda üzrə
  function tally(g, out, potted) {
    const s = g.stats[out.team];
    if (out.foul !== 'time') s.shots++;
    s.potted += potted;
    if (out.foul && !out.saved) s.fouls++;
    if (!out.foul && potted) { s.scored++; s.run++; s.best = Math.max(s.best, s.run); } else s.run = 0;
    return out;
  }

  // Vaxt bitdi: növbə rəqibə keçir, ağ top onun əlində
  function timeFoul(g) {
    if (g.phase !== 'aim') return null;
    const out = { seat: shooter(g), team: g.turn, foul: 'time', saved: false, assigned: null, scored: false,
      onBreak: g.breakShot, potted: [], first: null, winner: null, early8: false, eightBack: false, skill: null };
    passTurn(g, 1 - g.turn);
    g.ballInHand = true;
    return tally(g, out, 0);
  }

  // Bütün zərbəni birdən hesablayır (server və testlər üçün)
  function playShot(g, s) {
    beginShot(g, s);
    const shot = g.shot;
    while (!step(g)) { /* toplar dayanana qədər */ }
    return { out: finishShot(g), steps: shot.steps };
  }

  // Nişan xətti: həqiqi fizika ilə yol. full=false: ilk toxunuşa qədər; full=true: bir təkansıçrayışla birlikdə
  function trace(g, s, full) {
    const t = clone(g), res = { cue: [[s.x, s.y]], ball: [], hit: null };
    beginShot(t, s);
    const rails = {};
    const on = (type, v, x, y, n) => { if (type === 'rail') rails[n] = (rails[n] || 0) + 1; };
    for (let i = 1; i <= 1500; i++) {
      const done = step(t, on), c = t.balls[0], first = t.shot.first;
      const cueOn = !c.out && (rails[0] || 0) < 2;
      if (first !== null && res.hit === null) {
        res.hit = first; res.cue.push([c.x, c.y]);
        const h = ball(t, first); res.ball.push([h.x, h.y]);
        if (!full) break;
      }
      const hb = res.hit !== null ? ball(t, res.hit) : null;
      const ballOn = hb && !hb.out && (rails[res.hit] || 0) < 2;
      if (i % 5 === 0) {
        if (cueOn) res.cue.push([c.x, c.y]);
        if (ballOn) res.ball.push([hb.x, hb.y]);
      }
      if (done || (!cueOn && (res.hit === null || !ballOn)) || (!full && (rails[0] || 0) >= 1)) break;
    }
    return res;
  }

  /* ---------- Kompüter rəqib ---------- */
  function blockers(g, x1, y1, x2, y2, skip) {
    const dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy || 1;
    return g.balls.filter(b => {
      if (b.out || skip.includes(b)) return false;
      const t = clamp(((b.x - x1) * dx + (b.y - y1) * dy) / len, 0, 1);
      return dist(b.x - x1 - dx * t, b.y - y1 - dy * t) <= R * 2 - 1;
    });
  }
  function targets(g) {
    const own = g.groups[g.turn];
    const t = g.balls.filter(b => !b.out && b.n && (own ? groupOf(b.n) === own : b.n !== 8));
    return t.length ? t : g.balls.filter(b => b.n === 8 && !b.out);
  }
  function bestShot(g, from, withGhost) {
    const c = g.balls[0], enemy = g.groups[1 - g.turn];
    let best = null;
    for (const b of targets(g)) {
      for (let i = 0; i < 6; i++) {
        const p = POCKETS[i], mid = i === 1 || i === 4;
        const px = mid ? p[0] : p[0] < W / 2 ? 10 : W - 10;
        const py = p[1] < H / 2 ? (mid ? 2 : 10) : (mid ? H - 2 : H - 10);
        const d2 = dist(px - b.x, py - b.y) || 1;
        const ux = (px - b.x) / d2, uy = (py - b.y) / d2;
        const gx = b.x - ux * R * 2, gy = b.y - uy * R * 2;
        if (gx < R || gx > W - R || gy < R || gy > H - R) continue;
        const d1 = dist(gx - from.x, gy - from.y) || 1;
        const cut = ((gx - from.x) * ux + (gy - from.y) * uy) / d1;
        if (cut < 0.3) continue;
        const block = blockers(g, from.x, from.y, gx, gy, [c, b]);
        const ghost = block.length > 0;
        if (ghost && !(withGhost && block.length === 1 && groupOf(block[0].n) === enemy)) continue;
        if (blockers(g, b.x, b.y, px, py, [c, b]).length) continue;
        const score = cut * cut * 1000 - d1 * 0.35 - d2 * 0.55 - (ghost ? 250 : 0);
        if (!best || score > best.score) {
          best = { score, ghost, n: b.n, angle: Math.atan2(gy - from.y, gx - from.x), power: Math.min(0.9, 0.2 + (d1 + d2 / cut) / 2600) };
        }
      }
    }
    return best;
  }
  // Yol bağlıdırsa, topu əyri zərbə ilə tapmağa çalışır
  function curveShot(g, pos) {
    const legal = targets(g).slice().sort((a, b) => dist(a.x - pos.x, a.y - pos.y) - dist(b.x - pos.x, b.y - pos.y)).slice(0, 4);
    const names = legal.map(b => b.n), power = 0.5;
    for (const b of legal) {
      const base = Math.atan2(b.y - pos.y, b.x - pos.x), d = dist(b.x - pos.x, b.y - pos.y);
      for (const curve of [1, -1, 0.6, -0.6]) {
        const turnBy = curve * CURVE_RATE * d / (MAX_SPEED * power);
        for (const k of [0.5, 0.65, 0.4]) {
          const raw = { angle: base - turnBy * k, power, spin: 0, curve, skill: 'curve', x: pos.x, y: pos.y };
          const s = cleanShot(g, raw);
          if (s && names.includes(trace(g, s, false).hit)) return raw;
        }
      }
    }
    return null;
  }
  // level: 0 asan, 1 orta, 2 çətin. Nəticə cleanShot üçün xam zərbədir.
  function aiPlan(g, level = 1, rng = Math.random) {
    const c = g.balls[0], seat = shooter(g), smart = g.arcade && level > 0;
    const has = id => smart && canUse(g, seat, id);
    let pos = { x: c.x, y: c.y };
    let skill = null;
    if (g.breakShot) {
      return { x: pos.x, y: pos.y, spin: 0, curve: 0, power: 1, skill: has('power') ? 'power' : null,
        angle: Math.atan2(H / 2 - pos.y, W * 0.7 - pos.x) + (rng() - 0.5) * 2 * AI_NOISE[level] };
    }
    if (g.ballInHand) {
      let found = null;
      for (let i = 0; i < 250; i++) {
        const x = R + rng() * (W - 2 * R), y = R + rng() * (H - 2 * R);
        if (!freeSpot(g, x, y, c)) continue;
        const s = bestShot(g, { x, y }, false);
        if (s && (!found || s.score > found.score)) found = { score: s.score, x, y };
      }
      if (found) pos = { x: found.x, y: found.y };
    }
    let s = bestShot(g, pos, false), curve = 0;
    if (!s && has('ghost')) s = bestShot(g, pos, true);
    if (s && s.ghost) skill = 'ghost';
    if (!s) {
      const open = targets(g).filter(b => !blockers(g, pos.x, pos.y, b.x, b.y, [c, b]).length);
      const bent = !open.length && has('curve') ? curveShot(g, pos) : null;
      if (bent) { s = { angle: bent.angle, power: bent.power, score: 0 }; curve = bent.curve; skill = 'curve'; }
      else {
        const t = (open.length ? open : targets(g)).sort((a, b) => dist(a.x - pos.x, a.y - pos.y) - dist(b.x - pos.x, b.y - pos.y))[0];
        s = { angle: Math.atan2(t.y - pos.y, t.x - pos.x), power: 0.45, score: 0 };
      }
    }
    const on8 = targets(g)[0].n === 8;
    if (!skill && on8 && has('guide')) skill = 'guide';
    if (!skill && s.score < 250 && has('second')) skill = 'second';
    const noise = AI_NOISE[level] * (skill === 'guide' ? 0.4 : 1); // uzun nişanla daha dəqiq vurur
    return { x: pos.x, y: pos.y, spin: 0, curve, power: s.power, skill, angle: s.angle + (rng() - 0.5) * 2 * noise };
  }

  return {
    W, H, R, DT, MAX_SPEED, POCKETS, SKILLS, POWER_BOOST, groupOf, live, shooter, ball, createGame, clone, freeSpot,
    canUse, cleanShot, beginShot, step, finishShot, timeFoul, playShot, trace, aiPlan, targets
  };
});
