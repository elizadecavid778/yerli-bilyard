'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../core.js');

// Təkrarlana bilən təsadüfi ədədlər
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
// Yalnız verilən toplar masada olan səhnə
function scene({ cue = [300, 250], on = {}, groups = [null, null], breakShot = false, turn = 0, size = 2, arcade = false }) {
  const g = core.createGame({ size, arcade, starter: turn, rng: seeded(1) });
  g.breakShot = breakShot; g.groups = groups;
  for (const b of g.balls) {
    if (b.n === 0) [b.x, b.y] = cue;
    else if (on[b.n]) [b.x, b.y] = on[b.n];
    else b.out = true;
  }
  return g;
}
function play(g, raw) {
  const s = core.cleanShot(g, { power: 0.5, spin: 0, ...raw });
  assert.ok(s, 'zərbə qəbul edilməli idi');
  return core.playShot(g, s).out;
}
const RIGHT = 0, LEFT = Math.PI, UP = -Math.PI / 2;
const S = ['solid', 'stripe'];
// Düz xətt: ağ top, hədəf və sağ üst cib bir xətt üzərində
const toCorner = (n, d = 120, gap = 150) => {
  const len = Math.hypot(1, 1), ux = 1 / len, uy = -1 / len;
  const t = [990 - ux * d, 10 - uy * d];
  return { cue: [t[0] - ux * gap, t[1] - uy * gap], on: { [n]: t }, angle: Math.atan2(uy, ux) };
};

test('fizika: top yavaşlayıb dayanır, masadan çıxmır', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const g = core.createGame({ rng: seeded(seed) }), rng = seeded(seed + 100);
    const s = core.cleanShot(g, { angle: rng() * 6.28, power: 1, spin: rng() * 2 - 1 });
    const { steps } = core.playShot(g, s);
    assert.ok(steps < 600 * 15, 'zərbə 15 saniyədən qısa olmalıdır');
    for (const b of core.live(g)) {
      assert.equal(b.vx, 0); assert.equal(b.vy, 0);
      assert.ok(b.x >= 0 && b.x <= core.W && b.y >= 0 && b.y <= core.H);
    }
  }
});
test('fizika: eyni zərbə JSON-dan keçəndən sonra da bit-bit eyni nəticə verir', () => {
  const a = core.createGame({ rng: seeded(7) }), b = JSON.parse(JSON.stringify(a));
  const s = core.cleanShot(a, { angle: 0.013, power: 1, spin: 0.4 });
  core.playShot(a, s); core.playShot(b, JSON.parse(JSON.stringify(s)));
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
});
test('fizika: geri fırlanma ağ topu geri, irəli fırlanma irəli aparır', () => {
  const end = spin => { const g = scene({ on: { 1: [500, 250], 2: [900, 60] } }); play(g, { angle: RIGHT, power: 0.4, spin }); return g.balls[0].x; };
  assert.ok(end(-1) < end(0) && end(0) < end(1));
});
test('giriş yoxlaması: həddən böyük güc kəsilir, yararsız dəyər rədd edilir', () => {
  const g = core.createGame({ rng: seeded(1) });
  assert.equal(core.cleanShot(g, { angle: 0, power: 99 }).vx, core.MAX_SPEED);
  assert.equal(core.cleanShot(g, { angle: 0, power: 1, spin: 50 }).spin, 1);
  assert.equal(core.cleanShot(g, { angle: NaN, power: 1 }), null);
  assert.equal(core.cleanShot(g, { angle: '0', power: 1 }), null);
  assert.equal(core.cleanShot(g, null), null);
  const s = core.cleanShot(g, { angle: 0, power: 1, x: 500, y: 100 });
  assert.deepEqual([s.x, s.y], [250, 250], 'top əldə deyilsə, yerini dəyişmək olmaz');
});

test('xəta: heç bir topa dəymədi', () => {
  const g = scene({ on: { 1: [900, 100] } });
  assert.equal(play(g, { angle: LEFT, power: 0.1 }).foul, 'none');
  assert.equal(g.turn, 1); assert.equal(g.ballInHand, true);
});
test('xəta: ağ top cibə düşdü, sonra masaya qayıdır', () => {
  const g = scene({ cue: [900, 100], on: { 1: [200, 400] } });
  const out = play(g, { angle: Math.atan2(-98, 98), power: 0.4 });
  assert.equal(out.foul, 'scratch');
  assert.equal(g.balls[0].out, false); assert.equal(g.ballInHand, true); assert.equal(g.turn, 1);
});
test('xəta: əvvəlcə rəqibin topuna vurdu', () => {
  const g = scene({ groups: S.slice(), on: { 9: [500, 250], 1: [900, 400] } });
  assert.equal(play(g, { angle: RIGHT, power: 0.3 }).foul, 'wrong');
});
test('xəta: öz topları bitib, amma 8-ə vurmadı', () => {
  const g = scene({ groups: S.slice(), on: { 9: [500, 250], 8: [900, 400] } });
  assert.equal(play(g, { angle: RIGHT, power: 0.3 }).foul, 'not8');
});
test('xəta: qrup seçilməmiş 8-ə vurdu', () => {
  const g = scene({ on: { 8: [500, 250], 1: [900, 400] } });
  assert.equal(play(g, { angle: RIGHT, power: 0.3 }).foul, 'open8');
});
test('xəta: vaxt bitdi', () => {
  const g = scene({ on: { 1: [500, 250] } });
  assert.equal(core.timeFoul(g).foul, 'time');
  assert.equal(g.turn, 1); assert.equal(g.ballInHand, true);
});
test('topu əldə: yalnız boş yerə qoymaq olar', () => {
  const g = scene({ on: { 1: [500, 250] } });
  g.ballInHand = true;
  let s = core.cleanShot(g, { angle: 0, power: 0.3, x: 700, y: 120 });
  assert.deepEqual([s.x, s.y], [700, 120]);
  s = core.cleanShot(g, { angle: 0, power: 0.3, x: 505, y: 250 });
  assert.deepEqual([s.x, s.y], [300, 250], 'başqa topun üstünə qoymaq olmaz');
  s = core.cleanShot(g, { angle: 0, power: 0.3, x: -500, y: 9000 });
  assert.deepEqual([s.x, s.y], [300, 250]);
});

test('qrup: ilk düzgün salınan top qrupu təyin edir, növbə davam edir', () => {
  const c = toCorner(11), g = scene({ cue: c.cue, on: { ...c.on, 1: [200, 100], 8: [200, 400] } });
  const out = play(g, { angle: c.angle, power: 0.35, spin: -0.4 });
  assert.equal(out.foul, null); assert.equal(out.assigned, 'stripe'); assert.equal(out.scored, true);
  assert.deepEqual(g.groups, ['stripe', 'solid']); assert.equal(g.turn, 0);
});
test('qrup: ilk zərbədə (break) salınan top qrup təyin etmir', () => {
  const c = toCorner(3), g = scene({ cue: c.cue, on: { ...c.on, 8: [200, 400] }, breakShot: true });
  const out = play(g, { angle: c.angle, power: 0.35, spin: -0.4 });
  assert.equal(out.scored, true); assert.equal(out.assigned, null);
  assert.deepEqual(g.groups, [null, null]); assert.equal(g.turn, 0);
});
test('8: ilk zərbədə düşsə, masaya qayıdır, oyun davam edir', () => {
  const c = toCorner(8), g = scene({ cue: c.cue, on: { ...c.on, 1: [200, 100] }, breakShot: true });
  const out = play(g, { angle: c.angle, power: 0.35, spin: -0.4 });
  assert.equal(out.eightBack, true); assert.equal(g.phase, 'aim'); assert.equal(g.winner, null);
  assert.equal(core.ball(g, 8).out, false);
});
test('8: vaxtından əvvəl düşsə, məğlubiyyət', () => {
  const c = toCorner(8), g = scene({ groups: S.slice(), cue: c.cue, on: { ...c.on, 1: [200, 100] } });
  const out = play(g, { angle: c.angle, power: 0.35, spin: -0.4 });
  assert.equal(out.winner, 1); assert.equal(out.early8, true); assert.equal(g.phase, 'over');
});
test('8: öz topları bitəndən sonra təmiz salınsa, qələbə', () => {
  const c = toCorner(8), g = scene({ groups: S.slice(), cue: c.cue, on: { ...c.on, 9: [200, 100] } });
  const out = play(g, { angle: c.angle, power: 0.35, spin: -0.4 });
  assert.equal(out.winner, 0); assert.equal(out.early8, false);
});
test('8: ağ topla birlikdə düşsə, məğlubiyyət', () => {
  const c = toCorner(8, 60, 60), g = scene({ groups: S.slice(), cue: c.cue, on: { ...c.on, 9: [200, 100] } });
  const out = play(g, { angle: c.angle, power: 0.6, spin: 1 });
  assert.deepEqual(out.potted.slice().sort(), [0, 8]); assert.equal(out.winner, 1);
});
test('2×2: növbə 1 → 2 → 3 → 4 → 1 fırlanır', () => {
  const g = scene({ size: 4, on: { 1: [900, 400] } }), order = [];
  for (let i = 0; i < 6; i++) { order.push(core.shooter(g) + 1); play(g, { angle: UP, power: 0.05 }); }
  assert.deepEqual(order, [1, 2, 3, 4, 1, 2]);
});
test('2×2: ikinci komanda başlayanda sıra 2 → 1 → 4 → 3', () => {
  const g = scene({ size: 4, turn: 1, on: { 1: [900, 400] } }), order = [];
  for (let i = 0; i < 5; i++) { order.push(core.shooter(g) + 1); play(g, { angle: UP, power: 0.05 }); }
  assert.deepEqual(order, [2, 1, 4, 3, 2]);
});

test('bacarıq: klassik rejimdə heç biri işləmir', () => {
  const g = scene({ groups: S.slice(), on: { 1: [500, 250] } });
  for (const id of core.SKILLS) assert.equal(core.canUse(g, 0, id), false);
  for (const skill of core.SKILLS) assert.equal(core.cleanShot(g, { angle: 0, power: 1, skill }).skill, null);
});
test('bacarıq 1, uzun nişan: yolu həqiqi zərbə ilə eyni göstərir, yalnız zərbədə xərclənir', () => {
  const g = scene({ arcade: true, on: { 1: [600, 250], 2: [100, 60] } });
  const s = core.cleanShot(g, { angle: 0.02, power: 0.8, skill: 'guide' });
  const path = core.trace(g, s, true);
  assert.equal(path.hit, 1); assert.ok(path.ball.length > 2);
  const turns = path.ball.slice(2).filter((p, i) => Math.sign(p[0] - path.ball[i + 1][0]) !== Math.sign(path.ball[i + 1][0] - path.ball[i][0])).length;
  assert.ok(turns >= 1, 'sıçrayışdan sonrakı yol da görünməlidir');
  const real = core.clone(g); core.beginShot(real, s);
  for (let i = 0; i < 100; i++) core.step(real);
  const c = real.balls[0];
  assert.ok(path.cue.some(p => p[0] === c.x && p[1] === c.y), 'xətt həqiqi yolla üst-üstə düşməlidir');
  assert.deepEqual(g.used[0], [], 'zərbəyə qədər ləğv etmək olar');
  core.playShot(g, s); assert.deepEqual(g.used[0], ['guide']);
});
test('bacarıq 2, güclü zərbə: 25% çox sürət, bir dəfə', () => {
  const g = scene({ arcade: true, on: { 1: [900, 400] } });
  const s = core.cleanShot(g, { angle: 0, power: 1, skill: 'power' });
  assert.equal(s.vx, core.MAX_SPEED * 1.25);
  core.playShot(g, s);
  assert.deepEqual(g.used[0], ['power']); assert.equal(core.canUse(g, 0, 'power'), false); assert.equal(core.canUse(g, 1, 'power'), true);
});
test('bacarıq 3, əyri zərbə: top yolunu əyir, istiqamət işarəyə görə dəyişir', () => {
  const y = curve => {
    const g = scene({ arcade: true, on: { 1: [100, 60] } });
    core.beginShot(g, core.cleanShot(g, { angle: 0, power: 0.5, curve, skill: 'curve' }));
    for (let i = 0; i < 200; i++) core.step(g);
    return g.balls[0].y;
  };
  assert.ok(y(1) > 265); assert.ok(y(-1) < 235); assert.equal(y(0), 250);
  const g = scene({ arcade: true, on: { 1: [100, 60] } });
  assert.equal(core.cleanShot(g, { angle: 0, power: 0.5, curve: 1 }).curve, 0, 'bacarıqsız əyri olmaz');
});
test('bacarıq 4, xəyal top: rəqibin ilk topundan keçib öz topuna dəyir', () => {
  const g = scene({ arcade: true, groups: S.slice(), on: { 9: [450, 250], 1: [650, 250], 2: [100, 60] } });
  const out = play(g, { angle: 0, power: 0.4, skill: 'ghost' });
  assert.equal(out.first, 1); assert.equal(out.foul, null);
  assert.deepEqual([core.ball(g, 9).x, core.ball(g, 9).y], [450, 250], 'keçilən top tərpənməməlidir');
});
test('bacarıq 4: yalnız BİR topdan keçir, ikincisi bərkdir', () => {
  const g = scene({ arcade: true, groups: S.slice(), on: { 9: [420, 250], 10: [520, 250], 1: [800, 400] } });
  assert.equal(play(g, { angle: 0, power: 0.4, skill: 'ghost' }).first, 10);
});
test('bacarıq 4: qrup seçilməyibsə, işləmir; içəridə dayansa, kənara çəkilir', () => {
  assert.equal(core.canUse(scene({ arcade: true, on: { 1: [500, 250] } }), 0, 'ghost'), false);
  const g = scene({ arcade: true, groups: S.slice(), on: { 9: [345, 250], 1: [800, 400] } });
  play(g, { angle: 0, power: 0.055, skill: 'ghost' });
  const c = g.balls[0], b = core.ball(g, 9);
  assert.ok(Math.hypot(c.x - b.x, c.y - b.y) >= core.R * 2);
});
test('bacarıq 5, ikinci şans: xətanı silir, masa geri qayıdır, eyni oyunçu vurur', () => {
  const g = scene({ arcade: true, on: { 1: [900, 400] } });
  const before = JSON.stringify(g.balls);
  const out = play(g, { angle: LEFT, power: 0.1, skill: 'second' });
  assert.equal(out.foul, 'none'); assert.equal(out.saved, true);
  assert.equal(JSON.stringify(g.balls), before); assert.equal(g.turn, 0); assert.equal(g.ballInHand, false);
  assert.equal(core.canUse(g, 0, 'second'), false);
  assert.equal(play(g, { angle: LEFT, power: 0.1, skill: 'second' }).saved, false, 'ikinci dəfə işləməməlidir');
});
test('bacarıq 5: xəta olmasa da, xərclənir', () => {
  const g = scene({ arcade: true, on: { 1: [500, 250] } });
  const out = play(g, { angle: 0, power: 0.3, skill: 'second' });
  assert.equal(out.foul, null); assert.equal(out.saved, false);
  assert.equal(core.canUse(g, 0, 'second'), false);
});
test('bacarıq 5: 8-i vaxtından əvvəl və ya xəta ilə salan yenə uduzur', () => {
  let c = toCorner(8), g = scene({ arcade: true, groups: S.slice(), cue: c.cue, on: { ...c.on, 1: [200, 100] } });
  let out = play(g, { angle: c.angle, power: 0.35, spin: -0.4, skill: 'second' });
  assert.equal(out.saved, false); assert.equal(out.winner, 1); assert.equal(g.phase, 'over');
  c = toCorner(8, 60, 60); g = scene({ arcade: true, groups: S.slice(), cue: c.cue, on: { ...c.on, 9: [200, 100] } });
  out = play(g, { angle: c.angle, power: 0.6, spin: 1, skill: 'second' });
  assert.equal(out.foul, 'scratch'); assert.equal(out.saved, false); assert.equal(out.winner, 1);
});
test('bacarıq 4: xəyal top heç vaxt 8-in içindən keçmir', () => {
  const g = scene({ arcade: true, groups: S.slice(), on: { 8: [450, 250], 9: [650, 250], 1: [100, 60] } });
  const out = play(g, { angle: 0, power: 0.4, skill: 'ghost' });
  assert.equal(out.first, 8); assert.equal(out.foul, 'wrong');
});
test('bacarıqlar: bir zərbəyə yalnız biri, xəta olsa da xərclənir', () => {
  const g = scene({ arcade: true, on: { 1: [900, 400] } });
  assert.equal(core.cleanShot(g, { angle: 0, power: 1, skill: ['power', 'curve'] }).skill, null);
  assert.equal(core.cleanShot(g, { angle: 0, power: 1, skills: ['power', 'curve'] }).skill, null);
  const out = play(g, { angle: LEFT, power: 0.1, skill: 'power' });
  assert.equal(out.foul, 'none'); assert.equal(out.skill, 'power'); assert.deepEqual(g.used[0], ['power']);
});
test('statistika: zərbə, salınan top, xəta və seriya komanda üzrə sayılır', () => {
  const c = toCorner(3), g = scene({ cue: c.cue, on: { ...c.on, 8: [200, 400], 9: [100, 60], 1: [100, 440] } });
  play(g, { angle: c.angle, power: 0.35, spin: -0.4 });
  assert.deepEqual(g.stats[0], { shots: 1, scored: 1, potted: 1, fouls: 0, run: 1, best: 1 });
  play(g, { angle: UP, power: 0.05 });
  assert.deepEqual(g.stats[0], { shots: 2, scored: 1, potted: 1, fouls: 1, run: 0, best: 1 });
  core.timeFoul(g);
  assert.deepEqual(g.stats[1], { shots: 0, scored: 0, potted: 0, fouls: 1, run: 0, best: 0 });
});
test('bacarıqlar: hər oyunçu üçün ayrıdır (2×2)', () => {
  const g = scene({ size: 4, arcade: true, on: { 1: [900, 400] } });
  play(g, { angle: UP, power: 0.1, skill: 'power' });
  assert.deepEqual(g.used, [['power'], [], [], []]);
});

test('kompüter: bütün səviyyələrdə oyun sona çatır, yalnız Orta və Çətin bacarıq işlədir', () => {
  for (const level of [0, 1, 2]) {
    const skillsUsed = new Set();
    for (let seed = 1; seed <= 12; seed++) {
      const rng = seeded(seed * 31 + level), g = core.createGame({ arcade: true, rng });
      let shots = 0;
      while (g.phase !== 'over' && shots < 400) {
        const plan = core.aiPlan(g, level, rng);
        core.playShot(g, core.cleanShot(g, plan));
        shots++;
      }
      assert.equal(g.phase, 'over', `səviyyə ${level}, oyun ${seed} bitmədi`);
      g.used.flat().forEach(id => skillsUsed.add(id));
      for (const u of g.used) assert.equal(new Set(u).size, u.length, 'bacarıq təkrar işlədilib');
    }
    if (level === 0) assert.equal(skillsUsed.size, 0);
    else assert.ok(skillsUsed.size >= 4, `səviyyə ${level}: ${[...skillsUsed]}`);
  }
});
test('kompüter: Çətin Asandan güclüdür', () => {
  let hard = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const rng = seeded(seed * 77), g = core.createGame({ rng, starter: seed % 2 });
    for (let i = 0; i < 400 && g.phase !== 'over'; i++) core.playShot(g, core.cleanShot(g, core.aiPlan(g, g.turn ? 2 : 0, rng)));
    if (g.winner === 1) hard++;
  }
  assert.ok(hard >= 20, `Çətin 30 oyundan ${hard}-ni udub`);
});
