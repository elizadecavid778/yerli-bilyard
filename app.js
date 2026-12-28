// Yerli Bilyard: ekran, idarəetmə, onlayn bağlantı. Qaydalar core.js-dədir.
'use strict';
const core = Bilyard;
const { W, H, R, groupOf } = core;
const $ = id => document.getElementById(id);
const cv = $('c'), ctx = cv.getContext('2d');

let g;                       // oyunun vəziyyəti (core)
let wins = [0, 0], round = 0;
let aim = 0, drag = null, aiTimer = null;
let paused = false;          // fasilə (onlaynda yoxdur)
let strike = null;           // istək vurur: { s, t, power }
let follow = 0;              // zərbədən sonra istəyin solması
let sent = false;            // onlayn: zərbə serverə getdi, cavab gözlənilir
let pending = null;          // onlayn: serverin hazır nəticəsi
let foePower = null;         // kompüterin və ya rəqibin göstərilən gücü
let tut = null;              // təlim
let armed = null;            // seçilmiş bacarıq (bir zərbəyə biri)

/* ---------- Kim kimdir ---------- */
const mode = () => $('mode').value;
const vsAI = () => mode() === 'ai';
const online = () => mode() === 'online';
const isAI = () => vsAI() && !tut && g.turn === 1;
const playing = () => net.phase === 'play';
const mySeat = () => online() ? net.you : vsAI() ? 0 : core.shooter(g);
const myTurn = () => !online() || (playing() && net.live && core.shooter(g) === net.you);
const busy = () => !!strike || g.phase === 'roll' || sent;
const canAct = () => !paused && g.phase === 'aim' && !busy() && !isAI() && myTurn() && !(tut && tut.wait);
const seatName = s => {
  if (!online()) return 'Oyunçu ' + (s + 1);
  if (s === net.you) return 'Sən';
  const p = net.names[s];
  return p ? p.name + (p.ai ? ' 🤖' : '') : 'Rəqib';
};
const nameOf = t => {
  if (vsAI()) return t ? 'Kompüter' : 'Sən';
  if (g.size === 2) return seatName(t);
  if (online()) return t === net.you % 2 ? 'Sizin komanda' : 'Rəqib komanda';
  return (t + 1) + '-ci komanda';
};
const turnName = () => g.size === 4 ? `${seatName(core.shooter(g))} (${nameOf(g.turn)})` : nameOf(g.turn);
// Komandanın oyunçu adları, öz adımla birlikdə
const fullName = s => (isMine(s) && Profile.data.name) || (vsAI() ? nameOf(s) : seatName(s));
const teamNames = t => g.size === 4 ? `${fullName(t)} və ${fullName(t + 2)}` : fullName(t);
const groupName = x => x === 'solid' ? 'bütöv toplar' : 'zolaqlı toplar';
const say = t => { $('msg').textContent = t; };

// 1-ci, 3-cü, 6-cı, 9-cu
const nth = n => n + '-' + (n % 10 ? 'ci ci cü cü ci cı ci ci cu'.split(' ')[n % 10 - 1] : 'cu ci cu cı ci cı ci ci cı'.split(' ')[n / 10 % 10 - 1] || 'cü');

/* ---------- Bildirişlər ---------- */
function banner(text, bad) {
  const el = $('banner');
  el.textContent = text; el.classList.toggle('bad', !!bad);
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(banner.timer); banner.timer = setTimeout(() => el.classList.remove('show'), bad ? 1600 : 1000);
}
function foulFlash() {
  const el = document.querySelector('.stage');
  el.classList.remove('foul'); void el.offsetWidth; el.classList.add('foul');
  clearTimeout(foulFlash.timer); foulFlash.timer = setTimeout(() => el.classList.remove('foul'), 800);
}
function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text;
  toast.queue.push(el);
  if (toast.queue.length === 1) nextToast();
}
// Bildirişlər bir-bir göstərilir ki, qələbə pəncərəsini örtməsin
toast.queue = [];
function nextToast() {
  const el = toast.queue[0];
  if (!el) return;
  $('toasts').appendChild(el);
  setTimeout(() => { el.remove(); toast.queue.shift(); nextToast(); }, toast.queue.length > 1 ? 1800 : 3800);
}
Profile.onEvent(e => {
  if (e.type === 'level') toast(`⬆️ ${nth(e.level)} səviyyə!${e.unlocked.length ? ' Açıldı: ' + e.unlocked.join(', ') : ''}`);
  else toast(`${e.item.icon} Nailiyyət: ${e.item.name}`);
});

/* ---------- Bölmələr: Oyun, Söhbət, Menyu, Profil ---------- */
let tabName = 'play', restByTab = false;
function tab(name) {
  tabName = name;
  document.body.dataset.tab = name;
  for (const b of $('tabs').children) b.setAttribute('aria-current', b.dataset.tab === name ? 'page' : 'false');
  // Başqa bölməyə keçəndə yerli oyun gözləyir, qayıdanda davam edir
  if (name !== 'play' && !paused && canPause() && g.shotNo) { setPaused(true); restByTab = true; }
  else if (name === 'play' && restByTab) { restByTab = false; setPaused(false); }
  if (name === 'chat') Chat.opened();
  if (name === 'profile') openProfile();
  scrollTo(0, 0);
}
for (const b of $('tabs').children) b.onclick = () => tab(b.dataset.tab);
const warn = text => { say(text); if (tabName !== 'play') toast(text); };

/* ---------- Oyunun gedişi ---------- */
function clearShot() {
  strike = null; follow = 0; sent = false; pending = null; drag = null; foePower = null;
  armed = null; FX.clear();
}
// Fasilə: toplar, kompüter və idarəetmə dayanır, sonra qaldığı yerdən davam edir
const canPause = () => !online() && !tut && g.phase !== 'over';
function setPaused(on) {
  if (on === paused || (on && !canPause())) return;
  paused = on; drag = null;
  clearTimeout(aiTimer);
  $('rest').hidden = !on;
  if (!on && isAI() && g.phase === 'aim' && !busy()) aiTimer = setTimeout(aiMove, 600);
  hud();
}
function newGame() {
  clearTimeout(aiTimer);
  paused = restByTab = false; $('rest').hidden = true;
  clearShot();
  tut = null; $('tut').hidden = true; $('players').hidden = false;
  g = core.createGame({ size: vsAI() ? 2 : Number($('seats').value), arcade: $('game').value === 'arcade', starter: online() ? 0 : round % 2 });
  $('win').hidden = $('lobby').hidden = true;
  aim = 0;
  FX.resetLooks();
  Profile.startGame();
  say(turnName() + ': ilk zərbə. Uğurlar!');
  hud();
  if (isAI()) aiTimer = setTimeout(aiMove, 1000);
}

function rawShot() {
  return { angle: aim, power: $('power').value / 100, spin: $('spin').value / 100, curve: $('curve').value / 100,
    skill: armed, x: g.balls[0].x, y: g.balls[0].y };
}
function shoot() {
  if (!canAct()) return;
  const raw = rawShot();
  if (online()) {
    // Nəticəni server hesablayır; burada yalnız gözləyirik
    if (!netSend({ t: 'shot', n: g.shotNo, ...raw })) return;
    sent = true; drag = null;
    return hud();
  }
  hit(core.cleanShot(g, raw), raw.power);
}
// İstək irəli gedir, topa çatanda fizika başlayır
function hit(s, power) {
  if (!s) return;
  drag = null; sent = false;
  aim = Math.atan2(s.vy, s.vx);
  g.balls[0].x = s.x; g.balls[0].y = s.y;
  strike = { s, t: 0, power };
  // Bacarığı hər iki tərəf görür
  const note = s.skill ? `${SKILLS[s.skill].icon} ${fullName(core.shooter(g))}: ${SKILLS[s.skill].name}` : '';
  if (note) { banner(note); FX.play('skill'); }
  say(note);
  hud();
}
function contact() {
  const { s, power } = strike;
  strike = null; foePower = null; follow = 0.22;
  FX.play('cue', power);
  FX.chalk(s.x - Math.cos(aim) * R, s.y - Math.sin(aim) * R, aim, power);
  core.beginShot(g, s);
}
function onPhysics(type, v, x, y, n) {
  if (type === 'ball') {
    FX.play('ball', v / 1400); FX.sparks(x, y, v);
    if (g.breakShot && v > 1100) FX.bump(v / 420);
  } else if (type === 'rail') FX.play('rail', v / 1500);
  else if (type === 'pocket') { FX.play('pocket'); FX.drop(n, x, y); }
  else if (type === 'ghost') FX.play('skill');
}
function settle() {
  let out;
  if (tut) return tutorialShot();
  if (pending) {
    out = pending.out; g = pending.game; wins = pending.wins;
    pending = null;
  } else out = core.finishShot(g);
  afterShot(out);
}
// Animasiyanı buraxıb zərbəni dərhal tamamlayır (tab arxa planda qalanda)
function finishNow() {
  if (strike) { const { s } = strike; strike = null; foePower = null; core.beginShot(g, s); }
  if (g.phase !== 'roll') return;
  if (!pending) while (!core.step(g)) { /* sona qədər */ }
  settle();
}

const FOULS = {
  scratch: 'Ağ top cibə düşdü', none: 'Heç bir topa dəymədi', wrong: 'Əvvəlcə öz topuna vurmalı idi',
  not8: 'Əvvəlcə 8-ə vurmalı idi', open8: 'Qrup seçilməmiş 8-ə vurmaq olmaz', time: 'Vaxt bitdi'
};
const isMine = seat => online() ? seat === net.you : vsAI() && seat === 0;
function afterShot(out) {
  armed = null;
  aim = 0;
  if (isMine(out.seat) && out.foul !== 'time') {
    const own = out.potted.filter(n => groupOf(n) && (!g.groups[out.team] || groupOf(n) === g.groups[out.team])).length;
    Profile.shot(out, out.saved ? 0 : own);
  }
  if (out.winner !== null) return gameOver(out);
  if (out.saved) {
    banner('🍀 İkinci şans!'); FX.play('skill');
    say(`${FOULS[out.foul]}, amma «İkinci şans» xətanı sildi. ${turnName()} yenidən vurur.`);
  } else if (out.foul) {
    banner(`Xəta: ${FOULS[out.foul]}`, true); foulFlash(); FX.play('foul');
    say(`Xəta: ${FOULS[out.foul]}. İndi vuran: ${turnName()}. Ağ topu istədiyi yerə qoya bilər.`);
  } else if (out.scored) {
    say((out.assigned ? `${nameOf(out.team)}: ${groupName(out.assigned)}. ` : '') + `${nameOf(out.team)} ${nameOf(out.team) === 'Sən' ? 'davam edirsən' : 'davam edir'}.`);
  } else {
    banner(myTurnNow() ? 'Sənin növbən' : `Növbə: ${seatLabel()}`);
    FX.play('turn');
    say(`Növbə: ${turnName()}.`);
  }
  if (out.eightBack) say('8 ilk zərbədə düşdü və masaya qaytarıldı. ' + $('msg').textContent);
  hud();
  if (isAI()) aiTimer = setTimeout(aiMove, 900);
}
const myTurnNow = () => (online() || vsAI()) && core.shooter(g) === mySeat();
const seatLabel = () => vsAI() ? 'Kompüter' : seatName(core.shooter(g));

function gameOver(out) {
  const w = g.winner, mine = online() ? w === net.you % 2 : vsAI() ? w === 0 : null;
  if (!online()) wins[w]++;
  round++;
  const reason = out.forfeit ? 'Rəqib oyundan çıxdı.' : out.early8 ? '8 vaxtından əvvəl və ya xəta ilə salındı.' : '8 təmiz salındı.';
  const xp = mine === null ? 0 : Profile.finish({ won: mine, online: online(), size: g.size, arcade: g.arcade, level: Number($('level').value) });
  showWin(reason + (xp ? ` +${xp} XP` : ''), out.forfeit);
  say(`${nameOf(w)} ${nameOf(w) === 'Sən' ? 'qalib gəldin' : 'qalib gəldi'}! ${reason}`);
  if (mine !== false) { FX.play('win'); FX.confetti(); } else FX.play('lose');
  hud();
}

function showWin(text, noRematch) {
  const w = g.winner, mine = online() ? w === net.you % 2 : vsAI() ? w === 0 : null;
  $('winTitle').textContent = '🏆 ' + teamNames(w);
  $('winText').textContent = (mine === null ? '' : mine ? 'Qalib gəldin! ' : 'Bu dəfə alınmadı. ') + text;
  const [a, b] = g.stats, pct = s => s.shots ? Math.round(s.scored / s.shots * 100) + '%' : '–';
  const rows = [['', teamNames(0), teamNames(1)], ['Zərbə', a.shots, b.shots], ['Salınan top', a.potted, b.potted], ['Dəqiqlik', pct(a), pct(b)],
    ['Xəta', a.fouls, b.fouls], ['Ən uzun seriya', a.best, b.best]];
  $('winStats').textContent = '';
  rows.forEach((r, i) => { const tr = $('winStats').insertRow(); r.forEach(v => { const c = document.createElement(i ? 'td' : 'th'); c.textContent = v; tr.appendChild(c); }); });
  $('again').hidden = !!noRematch;
  $('again').disabled = false; $('again').textContent = 'Yenidən oyna';
  $('win').hidden = false;
}

/* ---------- Kompüter ---------- */
function aiMove() {
  if (!isAI() || g.phase !== 'aim' || busy()) return;
  const plan = core.aiPlan(g, Number($('level').value));
  g.balls[0].x = plan.x; g.balls[0].y = plan.y;
  aim = plan.angle; foePower = 0.05;
  say('Kompüter nişan alır…');
  const start = performance.now();
  (function pull() {
    if (!isAI() || g.phase !== 'aim') return;
    const t = Math.min(1, (performance.now() - start) / 650);
    foePower = plan.power * t;
    if (t < 1) aiTimer = setTimeout(pull, 30);
    else aiTimer = setTimeout(() => hit(core.cleanShot(g, plan), plan.power), 180);
  })();
}

/* ---------- Bacarıqlar ---------- */
const SKILLS = {
  guide: { icon: '🔭', name: 'Uzun nişan', text: 'Topun bütün yolunu bir sıçrayışla göstərir.' },
  power: { icon: '💥', name: 'Güclü zərbə', text: 'Bu zərbə 25% güclü olur.' },
  curve: { icon: '🌀', name: 'Əyri zərbə', text: 'Ağ top yolda əyilir. İstiqaməti «Əyrilik» ilə seç.' },
  ghost: { icon: '👻', name: 'Xəyal top', text: 'Ağ top rəqibin ilk topunun içindən keçir. Qruplar seçiləndən sonra işləyir.' },
  second: { icon: '🍀', name: 'İkinci şans', text: 'Bu zərbədə xəta etsən, masa geri qayıdır və yenidən vurursan. 8-i salıb uduzmağı geri qaytarmır.' }
};
for (const id of core.SKILLS) {
  const b = document.createElement('button');
  b.className = 'skill'; b.dataset.id = id; b.title = SKILLS[id].text;
  b.innerHTML = `<i>${SKILLS[id].icon}</i>${SKILLS[id].name}<em></em>`;
  b.onclick = () => toggleSkill(id);
  $('skills').appendChild(b);
}
function toggleSkill(id) {
  $('skillHelp').textContent = `${SKILLS[id].icon} ${SKILLS[id].name}: ${SKILLS[id].text} Bir zərbəyə bir bacarıq; vurana qədər yenidən basıb ləğv edə bilərsən.`;
  if (!canAct() || !core.canUse(g, core.shooter(g), id)) return;
  armed = armed === id ? null : id;
  FX.play('skill');
  hud();
}
function skillHud() {
  const show = g.arcade && !tut && (!online() || playing());
  $('skills').hidden = $('skillHelp').hidden = !show;
  $('curveBox').hidden = !(show && armed === 'curve');
  if (!show) return;
  const seat = mySeat();
  for (const b of $('skills').children) {
    const id = b.dataset.id, used = g.used[seat].includes(id), on = armed === id;
    b.classList.toggle('used', used && !on); b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
    b.lastChild.textContent = on ? 'seçilib' : used ? 'işlədilib' : id === 'ghost' && !g.groups[seat % 2] ? 'qrup gözləyir' : 'hazır';
  }
}

/* ---------- Göstəricilər ---------- */
function hud() {
  for (let p = 0; p < 2; p++) {
    const el = $('p' + p), box = el.querySelector('.balls'), grp = g.groups[p];
    el.classList.toggle('active', g.turn === p && g.phase !== 'over' && (!online() || playing()));
    el.querySelector('b').textContent = (g.size === 4 && g.turn === p && g.phase !== 'over' ? seatName(core.shooter(g)) + ' · ' : '')
      + (nameOf(p) === 'Sən' && Profile.data.name ? Profile.data.name + ' (sən)' : nameOf(p));
    el.querySelector('.spent').textContent = g.arcade && !tut ? g.used.filter((u, s) => s % 2 === p).flat().map(id => SKILLS[id].icon).join(' ') : '';
    box.textContent = '';
    if (!grp) { box.textContent = 'qrup hələ seçilməyib'; continue; }
    let left = g.balls.filter(b => !b.out && groupOf(b.n) === grp);
    if (!left.length) left = g.balls.filter(b => b.n === 8 && !b.out);
    for (const b of left) {
      const d = document.createElement('span'), c = FX.colorOf(b.n);
      d.className = 'dot'; d.textContent = b.n;
      d.style.background = b.n > 8 ? `linear-gradient(#eee 22%, ${c} 22% 78%, #eee 78%)` : c;
      if (b.n === 8) d.style.color = '#fff';
      box.appendChild(d);
    }
  }
  document.body.classList.toggle('net', online()); document.body.classList.toggle('arcade', g.arcade);
  $('score').textContent = wins[0] + ' : ' + wins[1];
  $('shoot').disabled = !canAct();
  $('new').disabled = online();
  $('pause').hidden = !canPause();
  $('game').disabled = $('seats').disabled = online() && net.phase !== 'off';
  // Başqa bölmədə olanda növbənin gəldiyi bilinsin
  $('tabs').children[0].classList.toggle('dot', online() && tabName !== 'play' && canAct());
  skillHud();
}

/* ---------- Çəkiliş ---------- */
let tall = false, view = [1, 0, 0, 1, 0, 0], traceKey = '', traced = null;
function resize() {
  tall = matchMedia('(orientation: portrait) and (max-width: 700px)').matches;
  const long = (W + FX.B * 2) / (H + FX.B * 2);
  const w = cv.clientWidth || 600, ratio = tall ? long : 1 / long, d = Math.min(2, window.devicePixelRatio || 1);
  cv.style.height = w * ratio + 'px';
  cv.width = Math.round(w * d); cv.height = Math.round(w * ratio * d);
  const k = cv.width / ((tall ? H : W) + FX.B * 2);
  view = tall ? [0, k, -k, 0, (H + FX.B) * k, FX.B * k] : [k, 0, 0, k, FX.B * k, FX.B * k];
  FX.setScale(k, tall);
  FX.buildTable(cv.width, cv.height, view, Profile.felt());
}
function line(x1, y1, x2, y2, style, width) {
  ctx.strokeStyle = style; ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}
function path(points, style, width, dash) {
  if (points.length < 2) return;
  ctx.strokeStyle = style; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
  ctx.stroke(); ctx.setLineDash([]);
}
function straightAim(c, ux, uy) {
  let d = Math.min(
    ux > 0 ? (W - R - c.x) / ux : ux < 0 ? (R - c.x) / ux : Infinity,
    uy > 0 ? (H - R - c.y) / uy : uy < 0 ? (R - c.y) / uy : Infinity), hitBall = null, skipped = armed !== 'ghost';
  const near = [];
  for (const b of g.balls) {
    if (b.out || b === c) continue;
    const along = (b.x - c.x) * ux + (b.y - c.y) * uy;
    if (along <= 0) continue;
    const side2 = (b.x - c.x) ** 2 + (b.y - c.y) ** 2 - along * along;
    if (side2 < 4 * R * R) near.push([along - Math.sqrt(4 * R * R - side2), b]);
  }
  for (const [at, b] of near.sort((p, q) => p[0] - q[0])) {
    if (at >= d) break;
    if (!skipped && groupOf(b.n) && groupOf(b.n) === g.groups[1 - g.turn]) { skipped = true; continue; }
    d = at; hitBall = b; break;
  }
  return { x: c.x + ux * d, y: c.y + uy * d, ball: hitBall };
}
function drawAim() {
  const c = g.balls[0], ux = Math.cos(aim), uy = Math.sin(aim), mine = canAct() || (sent && !strike);
  if (!strike && follow <= 0) {
    if (mine && (armed === 'guide' || armed === 'curve')) {
      const raw = rawShot(), full = armed === 'guide', key = JSON.stringify([raw, g.shotNo]);
      if (key !== traceKey) {
        const s = core.cleanShot(g, raw);
        traceKey = key; traced = s && core.trace(g, s, full);
      }
      if (traced) {
        path(traced.cue, '#ffffffcc', 1.6, [7, 7]);
        path(traced.ball, '#ffe08a', 2.2, []);
        const end = traced.cue.at(-1);
        if (!full) { ctx.strokeStyle = '#ffffffaa'; ctx.beginPath(); ctx.arc(end[0], end[1], R, 0, 7); ctx.stroke(); }
      }
    } else {
      const to = straightAim(c, ux, uy);
      ctx.setLineDash([7, 7]);
      line(c.x + ux * R, c.y + uy * R, to.x, to.y, '#ffffffaa', 1.5);
      ctx.setLineDash([]);
      ctx.strokeStyle = '#ffffffaa'; ctx.beginPath(); ctx.arc(to.x, to.y, R, 0, Math.PI * 2); ctx.stroke();
      if (to.ball && mine) {
        const nx = (to.ball.x - to.x) / (R * 2), ny = (to.ball.y - to.y) / (R * 2);
        line(to.ball.x, to.ball.y, to.ball.x + nx * 60, to.ball.y + ny * 60, '#ffe08acc', 2);
      }
    }
  }
  drawCue(c.x, c.y, ux, uy);
}
const STRIKE = 0.08;
function drawCue(x, y, ux, uy) {
  const power = strike ? strike.power : foePower ?? $('power').value / 100;
  let gap = R + 6 + power * 70;
  if (strike) { const t = strike.t / STRIKE; gap = R + (gap - R) * (1 - t * t); }
  const look = Profile.cue(), at = d => [x - ux * d, y - uy * d];
  ctx.lineCap = 'round';
  line(...at(gap), ...at(gap + 330), look.shaft, 6);
  line(...at(gap + 220), ...at(gap + 330), look.butt, 8);
  line(...at(gap), ...at(gap + 9), look.tip, 6);
  ctx.lineCap = 'butt';
}
let followAt = null;
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const [ox, oy] = FX.offset();
  ctx.drawImage(FX.table(), 0, 0);
  ctx.setTransform(view[0], view[1], view[2], view[3], view[4] + ox * Math.abs(view[0] || view[1]), view[5] + oy * Math.abs(view[0] || view[1]));
  FX.drawDrops(ctx);
  for (const b of g.balls) if (!b.out) FX.circle(ctx, b.x + 3, b.y + 4, R, '#0005');
  for (const b of g.balls) {
    if (b.out) continue;
    FX.roll(b);
    FX.drawBall(ctx, b.n, b.x, b.y, 1, g.shot && g.shot.ghost === b.n ? 0.45 : 1);
  }
  const show = !online() || playing();
  if (g.phase === 'aim' && show) { drawAim(); followAt = [g.balls[0].x, g.balls[0].y]; }
  else if (follow > 0 && followAt) {
    ctx.globalAlpha = follow / 0.22;
    drawCue(followAt[0], followAt[1], Math.cos(aim), Math.sin(aim));
    ctx.globalAlpha = 1;
  }
  if (g.ballInHand && canAct()) {
    ctx.setLineDash([4, 4]); ctx.strokeStyle = '#ffd98f'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(g.balls[0].x, g.balls[0].y, R + 8, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  FX.drawBits(ctx);
}

let last = performance.now(), acc = 0;
function update(seconds) {
  if (follow > 0) follow -= seconds;
  if (strike) {
    strike.t += seconds;
    if (strike.t < STRIKE) return;
    contact(); acc = 0;
  }
  if (g.phase !== 'roll') { acc = 0; return pump(); }
  acc += seconds;
  while (acc >= core.DT && g.phase === 'roll') {
    acc -= core.DT;
    if (core.step(g, onPhysics)) settle();
  }
}
function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (!paused) { update(dt); FX.update(dt); }
  draw(); clock();
  if (tut) tutorialTick(dt);
  requestAnimationFrame(frame);
}

/* ---------- İdarəetmə ---------- */
function point(e) {
  const r = cv.getBoundingClientRect(), k = ((tall ? H : W) + FX.B * 2) / r.width;
  const x = (e.clientX - r.left) * k - FX.B, y = (e.clientY - r.top) * k - FX.B;
  return tall ? { x: y, y: H - x } : { x, y };
}
const aimAt = p => { aim = Math.atan2(p.y - g.balls[0].y, p.x - g.balls[0].x); };
cv.addEventListener('pointerdown', e => {
  FX.unlock();
  if (!canAct()) return;
  cv.setPointerCapture(e.pointerId);
  const p = point(e), c = g.balls[0];
  if (g.ballInHand && Math.hypot(p.x - c.x, p.y - c.y) < R * (e.pointerType === 'mouse' ? 2.5 : 3.5)) { drag = { type: 'move' }; return; }
  aimAt(p);
  drag = e.pointerType === 'mouse' ? { type: 'pull', start: p, pulled: 0 } : { type: 'aim' };
});
cv.addEventListener('pointermove', e => {
  if (!canAct()) return;
  const p = point(e), c = g.balls[0];
  if (!drag) { if (e.pointerType === 'mouse') aimAt(p); return; }
  if (drag.type === 'move') { if (core.freeSpot(g, p.x, p.y, c)) { c.x = p.x; c.y = p.y; } }
  else if (drag.type === 'aim') aimAt(p);
  else {
    drag.pulled = (drag.start.x - p.x) * Math.cos(aim) + (drag.start.y - p.y) * Math.sin(aim);
    if (drag.pulled > 4) $('power').value = Math.min(100, Math.max(5, drag.pulled / 2.2));
  }
});
cv.addEventListener('pointerup', () => {
  const d = drag; drag = null;
  if (d && d.type === 'pull' && d.pulled > 12) shoot();
});
cv.addEventListener('pointercancel', () => { drag = null; });
addEventListener('keydown', e => {
  if (tabName !== 'play' || /INPUT|SELECT|BUTTON/.test(e.target.tagName) || !canAct()) return;
  const fine = e.shiftKey ? 0.002 : 0.015;
  if (e.key === 'ArrowLeft') aim -= fine;
  else if (e.key === 'ArrowRight') aim += fine;
  else if (e.key === 'ArrowUp') $('power').value = +$('power').value + 4;
  else if (e.key === 'ArrowDown') $('power').value -= 4;
  else if (e.key === ' ') { FX.unlock(); shoot(); }
  else return;
  e.preventDefault();
});
$('shoot').onclick = () => { FX.unlock(); shoot(); };
$('spin').oninput = () => { const v = +$('spin').value; $('spinName').textContent = v > 10 ? 'irəli' : v < -10 ? 'geri' : 'düz'; };
$('curve').oninput = () => { const v = +$('curve').value; $('curveName').textContent = v > 5 ? 'sağa' : v < -5 ? 'sola' : 'düz'; };

/* ---------- Rejim ---------- */
$('pause').onclick = () => setPaused(true);
$('resume').onclick = () => { FX.unlock(); setPaused(false); };
$('restNew').onclick = () => newGame();
$('new').onclick = () => { FX.unlock(); newGame(); tab('play'); };
function restart() {
  leaveOnline();
  wins = [0, 0]; round = 0; newGame();
  $('online').hidden = !online();
  $('onlineHint').textContent = serverUrl() ? 'Təsadüfi rəqib tap, otaq yarat və ya dostunun kodu ilə qoşul.' : NO_SERVER;
  $('seatsBox').hidden = vsAI();
  $('levelBox').hidden = !vsAI();
  hud();
  if (online()) say(serverUrl() ? 'Təsadüfi rəqib tap, otaq yarat və ya kodla qoşul.' : NO_SERVER);
}
$('mode').onchange = $('seats').onchange = $('game').onchange = restart;
$('level').onchange = () => { wins = [0, 0]; round = 0; newGame(); };
$('winClose').onclick = () => { $('win').hidden = true; };
$('again').onclick = () => {
  FX.unlock();
  if (!online()) return newGame();
  if (netSend({ t: 'rematch' })) { $('again').disabled = true; $('again').textContent = 'Rəqib gözlənilir…'; }
};

/* ---------- Onlayn ---------- */
const NO_SERVER = 'Onlayn server hələ qoşulmayıb. Kompüterə qarşı və bir cihazda oynamaq olar.';
const net = { ws: null, phase: 'off', live: false, you: 0, names: [], token: null, want: null, since: 0, tries: 0, timer: null,
  slow: null, lobby: null, seen: 0, ping: null, deadline: 0, left: 0, paused: false, queue: [], auto: false, lastAim: '', tick: 0, boot: null, recent: true };

function serverUrl() {
  const set = String(window.BILYARD_SERVER || '').trim().replace(/\/+$/, '');
  if (set) return set.replace(/^http/, 'ws') + '/ws';
  if (location.protocol === 'file:' || location.hostname.endsWith('github.io')) return null;
  return location.origin.replace(/^http/, 'ws') + '/ws';
}
function conn(cls, text) { $('conn').className = cls; $('conn').textContent = text; }
function keepToken(token) {
  net.token = token;
  try {
    if (token) { sessionStorage.setItem('yb-token', token); localStorage.setItem('yb-seat', JSON.stringify({ token, boot: net.boot, at: Date.now() })); }
    else { sessionStorage.removeItem('yb-token'); localStorage.removeItem('yb-seat'); }
  } catch { /* yaddaş bağlıdır: yenidən qoşulma yalnız bu açılışda işləyir */ }
}
function netSend(m) {
  if (!net.ws || net.ws.readyState !== 1) return false;
  net.ws.send(JSON.stringify(m));
  return true;
}
function leaveOnline() {
  if (net.phase !== 'off') netSend({ t: 'leave' });
  closeNet();
  keepToken(null);
}
function closeNet() {
  const ws = net.ws;
  clearTimeout(net.timer); clearTimeout(net.slow);
  Object.assign(net, { ws: null, phase: 'off', live: false, want: null, lobby: null, queue: [], ping: null, tries: 0, auto: false });
  if (ws) { ws.onclose = ws.onmessage = ws.onerror = ws.onopen = null; ws.close(); }
  conn('', 'qoşulmayıb');
  $('quit').disabled = true; $('lobby').hidden = $('chatOpen').hidden = $('timer').hidden = true;
  for (const p of [0, 1]) $('p' + p).querySelector('small').textContent = '';
  Chat.reset(false);
}
// want: qoşulandan sonra göndəriləcək istək (random, create, join)
function goOnline(want) {
  if (!serverUrl()) return warn(NO_SERVER);
  FX.unlock();
  leaveOnline();
  Chat.reset(true);
  tab('play');
  wins = [0, 0]; newGame();
  Object.assign(net, { want, phase: 'connecting', since: Date.now() });
  $('quit').disabled = false;
  say('Serverə qoşulur…');
  hud();
  connect();
}
function connect() {
  clearTimeout(net.timer); clearTimeout(net.slow);
  if (net.ws) { net.ws.onclose = null; net.ws.close(); }
  const ws = net.ws = new WebSocket(serverUrl());
  conn('wait', net.tries ? 'yenidən qoşulur…' : 'qoşulur…');
  // Pulsuz server istifadə olunmayanda yatır, oyanması bir dəqiqəyə qədər çəkir
  net.slow = setTimeout(() => {
    if (ws.readyState === 0) { conn('wait', 'server oyanır…'); if (net.phase === 'connecting') say('Server oyanır… Bu, bir dəqiqəyə qədər çəkə bilər.'); }
  }, 2500);
  ws.onopen = () => {
    net.seen = Date.now();
    netSend(net.token ? { t: 'rejoin', name: $('nick').value, token: net.token } : { t: 'hello', name: $('nick').value });
  };
  ws.onmessage = e => { net.seen = Date.now(); receive(JSON.parse(e.data)); };
  ws.onclose = e => {
    if (net.ws !== ws) return;
    if (e.code === 4001) { net.token = null; closeNet(); say('Oyun başqa pəncərədə davam edir.'); return hud(); }
    if (net.live) { net.live = false; net.since = Date.now(); net.tries = 0; }
    retry();
  };
}
function retry() {
  if (Date.now() - net.since > 90000) {
    closeNet(); keepToken(null); hud();
    return notice('Əlaqə alınmadı', 'Serverə qoşulmaq olmur. İnterneti yoxla və yenidən cəhd et.');
  }
  conn('bad', 'əlaqə kəsildi, qayıdır…');
  if (net.phase === 'play') say('Əlaqə kəsildi. Yerin 60 saniyə saxlanılır, yenidən qoşulur…');
  sent = false;
  Chat.refresh();
  net.timer = setTimeout(connect, Math.min(4000, 400 * 2 ** net.tries++));
  hud();
}
// Şəbəkə dəyişəndə və ya telefon açılanda bağlantı dərhal yoxlanır
function wake() {
  if (net.phase === 'off') return;
  if (!net.ws || net.ws.readyState > 1) { net.tries = 0; return connect(); }
  if (!netSend({ t: 'ping', at: Date.now() })) return;
  const asked = Date.now();
  setTimeout(() => { if (net.phase !== 'off' && net.live && net.seen < asked) drop(); }, 2500);
}
function drop() { const ws = net.ws; if (!ws || !ws.onclose) return; ws.onclose({ code: 0 }); ws.onmessage = ws.onclose = null; ws.close(); }

function receive(m) {
  if (m.t === 'pong') { net.ping = Date.now() - m.at; conn('ok', `qoşulub · ${net.ping} ms`); return; }
  if (m.t === 'welcome') {
    clearTimeout(net.slow);
    net.live = true; net.tries = 0;
    conn('ok', 'qoşulub');
    netSend({ t: 'ping', at: Date.now() });
    const restarted = m.expired && !!net.boot && net.boot !== m.boot;
    net.boot = m.boot;
    if (m.resumed) return;
    const queued = net.lobby && !net.lobby.code; // təsadüfi növbədə idik: yenidən növbəyə dururuq
    if (m.expired) keepToken(null);
    if (net.want) return netSend(net.want);
    if (queued) return netSend({ t: 'random', size: net.lobby.size, arcade: net.lobby.arcade });
    const silent = net.auto && !net.recent;
    closeNet(); hud();
    if (silent) return tab('menu'), say('Təsadüfi rəqib tap, otaq yarat və ya kodla qoşul.');
    if (restarted) return notice('Server yenidən başladı', 'Ona görə otaq və davam edən oyun itdi. Yeni otaq yaradıb dostlarını yenidən çağır.');
    return notice('Yerin müddəti bitdi', 'Vaxtında qayıtmadığın üçün oyun başa çatdı.');
  }
  if (m.t === 'seat') { net.want = null; net.auto = false; keepToken(m.token); return; }
  if (m.t === 'lobby') {
    net.phase = 'lobby'; net.lobby = m;
    if (Number($('seats').value) !== m.size || ($('game').value === 'arcade') !== m.arcade) {
      $('seats').value = m.size; $('game').value = m.arcade ? 'arcade' : 'classic';
      newGame();
    }
    showLobby(m);
    return hud();
  }
  if (m.t === 'error') { closeNet(); hud(); return notice('Qoşulmaq olmadı', m.text); }
  if (m.t === 'ended') { closeNet(); keepToken(null); hud(); return notice('Oyundan çıxarıldın', 'Uzun müddət zərbə vurmadın.'); }
  if (m.t === 'state') { net.queue = []; return start(m, true); }
  if (m.t === 'presence') { net.names = m.names; setClock(m); if (!busy()) hud(); presence(m); Chat.refresh(); return; }
  if (m.t === 'names') { net.names = m.names; if (!busy()) hud(); return Chat.refresh(); }
  if (m.t === 'chat' || m.t === 'chatlog') return Chat.receive(m);
  if (m.t === 'voice') return Chat.voice(m);
  if (m.t === 'rtc') return Chat.rtc(m);
  if (m.t === 'votes') return say(`Yenidən oynamaq istəyənlər: ${m.votes}/${m.need}.`);
  if (m.t === 'aim') {
    if (!busy() && g.phase === 'aim' && core.shooter(g) === m.seat && m.seat !== net.you && !net.queue.length) {
      g.balls[0].x = m.x; g.balls[0].y = m.y; aim = m.angle; foePower = m.power;
    }
    return;
  }
  m.at = performance.now();
  net.queue.push(m);
  pump();
}
/* Lobbi: kod, oyunçular, «Hazıram», sahib üçün «Oyunu başlat» */
function showLobby(m) {
  const me = m.players[m.you], host = me.host, missing = m.size - m.players.length;
  const ok = !missing && m.players.every(p => p.online && (p.host || p.ready));
  if (tabName !== 'chat') tab('play');
  Chat.refresh();
  $('code').value = m.code;
  $('lobbyTitle').textContent = m.code ? (host ? 'Sənin otağın' : `${m.players[0].name} — otaq`) : 'Rəqib axtarılır…';
  $('lobbyText').textContent = !m.code ? `${m.players.length}/${m.size} oyunçu. Hamı tapılan kimi oyun başlayacaq.`
    : missing ? `Daha ${missing} oyunçu lazımdır. Kodu və ya linki göndər.`
    : host ? (ok ? 'Hamı hazırdır!' : 'Oyunçuların hazır olmasını gözlə.') : me.ready ? 'Sahibin oyunu başlatmasını gözlə.' : 'Hazır olanda «Hazıram» bas.';
  $('lobbyCode').textContent = m.code; $('lobbyCode').hidden = !m.code;
  $('lobbyList').textContent = '';
  for (let i = 0; i < m.size; i++) {
    const p = m.players[i], li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('span');
    a.textContent = p ? p.name + (i === m.you ? ' (sən)' : '') : 'boş yer';
    b.textContent = !p ? '…' : !p.online ? 'əlaqə yoxdur' : p.host ? 'sahib' : !m.code ? '' : p.ready ? 'hazır ✓' : 'hazır deyil';
    li.classList.toggle('ok', !!p && p.online && (p.host || p.ready));
    li.append(a, b); $('lobbyList').appendChild(li);
  }
  $('lobbyNickBox').hidden = !m.code; if (document.activeElement !== $('lobbyNick')) $('lobbyNick').value = $('nick').value;
  $('ready').hidden = !m.code || host; $('ready').textContent = me.ready ? 'Hazır deyiləm' : 'Hazıram';
  $('begin').hidden = !m.code || !host; $('begin').disabled = !ok;
  $('copy').hidden = !m.code; $('fresh').hidden = true; $('out').hidden = false;
  $('lobby').hidden = false; $('win').hidden = true;
  say('');
}
// Oyun itəndə və ya otaq tapılmayanda aydın mesaj və növbəti addım
function notice(title, text) {
  $('lobbyTitle').textContent = title; $('lobbyText').textContent = text;
  $('lobbyList').textContent = '';
  for (const id of ['lobbyCode', 'lobbyNickBox', 'ready', 'begin', 'copy']) $(id).hidden = true;
  $('fresh').hidden = $('out').hidden = false;
  $('lobby').hidden = false; $('win').hidden = true;
  tab('play');
  say(title + '. ' + text);
}
// Zərbələr sıra ilə göstərilir: növbəti yalnız toplar dayananda başlayır
function pump() {
  while (net.queue.length && !strike && g.phase !== 'roll') {
    const m = net.queue.shift();
    if (m.t === 'start') start(m, false);
    else if (m.t === 'timeout') { g = m.game; sent = false; setClock(m, m.at); afterShot(m.out); }
    else if (m.t === 'forfeit') {
      const counted = g.phase === 'over'; // partiya artıq bitmişdi: rəqib sadəcə getdi, qələbə ikinci dəfə yazılmır
      g = m.game; wins = m.wins; sent = false;
      if (counted) { $('again').hidden = true; say('Rəqib oyundan çıxdı. Yeni rəqib tapa bilərsən.'); }
      else gameOver({ forfeit: true });
      closeNet(); keepToken(null); hud();
    }
    else if (m.t === 'shot') {
      setClock(m, m.at);
      pending = m;
      const age = performance.now() - m.at;
      const power = Math.min(1, Math.hypot(m.s.vx, m.s.vy) / core.MAX_SPEED);
      hit(m.s, power);
      if (document.hidden || age > 1500 || net.queue.length) finishNow(); // geridə qalmışıq
    }
  }
}
function start(m, resumed) {
  clearShot();
  net.phase = 'play'; net.live = true; net.you = m.you; net.names = m.names; net.lobby = null; net.want = null; net.auto = false;
  $('seats').value = m.game.size; $('game').value = m.game.arcade ? 'arcade' : 'classic';
  g = m.game; wins = m.wins; round = m.round; aim = 0;
  $('win').hidden = $('lobby').hidden = true; $('chatOpen').hidden = false; $('quit').disabled = false;
  if (!resumed) tab('play');
  Chat.refresh();
  if (!resumed) { FX.resetLooks(); Profile.startGame(); }
  setClock(m);
  hud();
  const who = core.shooter(g) === net.you ? 'sənin' : seatName(core.shooter(g));
  if (g.phase === 'over') say('Partiya bitib. Yenidən oynamaq üçün «Yenidən oyna» düyməsini bas.');
  else if (resumed) say(`Oyuna qayıtdın. Növbə: ${turnName()}.`);
  else { banner(who === 'sənin' ? 'Sən başlayırsan' : `${who} başlayır`); FX.play('turn'); say(`Oyun başladı. İlk zərbə: ${turnName()}.`); }
  if (g.phase === 'over') showWin('');
}
function presence(m) {
  const p = m.names[m.seat], el = $('p' + m.seat % 2).querySelector('small');
  clearInterval(presence['t' + m.seat % 2]);
  el.textContent = '';
  if (p.ai) return say(`${p.name} çıxdı, yerinə kompüter oynayır 🤖`);
  if (p.online) return;
  const until = Date.now() + m.grace;
  const show = () => {
    const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    el.textContent = `⚠ ${p.name}: əlaqə yoxdur (${s} san)`;
  };
  show();
  presence['t' + m.seat % 2] = setInterval(() => { if (net.phase !== 'play') { clearInterval(presence['t' + m.seat % 2]); el.textContent = ''; } else show(); }, 1000);
}
function bubble(seat, text) {
  const box = $('p' + seat % 2), old = box.querySelector('.bubble');
  if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'bubble';
  el.textContent = (g.size === 4 && seat !== net.you ? seatName(seat) + ': ' : '') + text;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}
function setClock(m, at = performance.now()) {
  if (m.left === undefined) return;
  net.paused = m.paused; net.left = m.left; net.deadline = at + m.left;
}
function clock() {
  const show = online() && playing() && g.phase !== 'over';
  $('timer').hidden = !show;
  if (!show) return;
  const s = Math.min(30, Math.max(0, Math.ceil((net.paused ? net.left : net.deadline - performance.now()) / 1000)));
  if (s === net.tick) return;
  net.tick = s;
  $('timer').textContent = net.paused ? '⏸ ' + s : s;
  $('timer').classList.toggle('low', s <= 8);
  if (s <= 5 && s > 0 && canAct()) FX.play('tick');
}
setInterval(() => {
  if (net.phase === 'off') return;
  if (net.token) keepToken(net.token);
  if (net.live && Date.now() - net.seen > 12000) return drop();
  netSend({ t: 'ping', at: Date.now() });
}, 4000);
setInterval(() => {
  if (!online() || !canAct()) return;
  const m = { t: 'aim', angle: Math.round(aim * 1000) / 1000, power: $('power').value / 100, x: g.balls[0].x, y: g.balls[0].y };
  const key = JSON.stringify(m);
  if (key !== net.lastAim && netSend(m)) net.lastAim = key;
}, 120);
// Tab görünməyəndə brauzer kadrları dayandırır: onda nəticə animasiyasız tətbiq olunur
setInterval(() => {
  if (online() && performance.now() - last > 1000) { finishNow(); pump(); clock(); }
}, 500);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return g.shotNo ? setPaused(true) : undefined; // başqa tətbiqə keçəndə oyun özü dayanır
  last = performance.now();
  if (online()) { finishNow(); pump(); wake(); }
});
addEventListener('online', wake);
addEventListener('offline', () => { if (net.phase !== 'off') drop(); });

const lobbyWish = t => ({ t, size: Number($('seats').value), arcade: $('game').value === 'arcade' });
$('random').onclick = () => goOnline(lobbyWish('random'));
$('create').onclick = () => goOnline(lobbyWish('create'));
$('join').onclick = () => {
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 5) return warn('5 simvollu otaq kodunu yaz.');
  goOnline({ t: 'join', code });
};
$('code').onkeydown = e => { if (e.key === 'Enter') $('join').click(); };
$('quit').onclick = () => { leaveOnline(); newGame(); say('Oyundan çıxdın.'); hud(); tab('menu'); };
$('copy').onclick = async () => {
  const url = location.origin + location.pathname + '?otaq=' + $('code').value;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Yerli Bilyard', text: `Gəl bilyard oynayaq! Otaq: ${$('code').value}`, url }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  navigator.clipboard.writeText(url).then(() => toast('Link kopyalandı'), () => say(url));
};
$('chatOpen').onclick = () => tab('chat');
$('nick').value = Profile.data.name;
// Ad hər yerdə eynidir: Profil, Menyu və lobbi
function rename(value) {
  const name = value.trim().slice(0, 14);
  Profile.data.name = $('nick').value = $('lobbyNick').value = name; Profile.save();
  if (net.phase === 'lobby' || net.phase === 'play') netSend({ t: 'name', name });
  hud();
}
$('nick').onchange = $('lobbyNick').onchange = e => rename(e.target.value);
$('ready').onclick = () => { FX.unlock(); netSend({ t: 'ready', on: !net.lobby.players[net.lobby.you].ready }); };
$('begin').onclick = () => { FX.unlock(); netSend({ t: 'start' }); };
$('fresh').onclick = () => $('create').click();
$('out').onclick = () => { $('quit').onclick(); };

/* ---------- Təlim ---------- */
const TUTORIAL = [
  { title: '1/5 · Nişan al', text: 'Siçanı və ya barmağını masada gəzdir. Kəsik xətti sarı topa tuşla və bir az saxla.',
    cue: [300, 250], balls: { 1: [680, 330] }, noShot: true,
    tick(dt) { const c = g.balls[0], to = straightAim(c, Math.cos(aim), Math.sin(aim)); this.held = to.ball ? (this.held || 0) + dt : 0; return this.held > 0.6; } },
  { title: '2/5 · Vur', text: 'Topu künc cibinə sal. Siçanla: bas, geri çək, burax. Telefonda: nişan al, gücü seç, «Vur».',
    cue: [780, 212], balls: { 1: [880, 112] }, done: s => s.potted.includes(1) && !s.potted.includes(0), again: 'Az qaldı! Sarı topu düz künc cibinə tuşla. Ağ top düşməsin.' },
  { title: '3/5 · Fırlanma', text: '«Fırlanma»nı sola, «geri»yə çək və topa vur: ağ top dəyəndən sonra geri qayıdacaq.',
    cue: [420, 250], balls: { 2: [600, 250] }, done: s => s.first === 2 && s.spin < -0.3, again: '«Fırlanma»nı sola çəkib mavi topa vur.' },
  { title: '4/5 · Top əldə', text: 'Rəqib xəta edəndə ağ topu istədiyin yerə qoyursan. Ağ topu tutub başqa yerə apar.',
    cue: [250, 250], balls: { 3: [700, 150], 11: [760, 360] }, hand: true, noShot: true,
    tick() { return !drag && Math.hypot(g.balls[0].x - 250, g.balls[0].y - 250) > 80; } },
  { title: '5/5 · Qaydalar', text: 'İlk saldığın top qrupunu seçir: bütöv (1–7) və ya zolaqlı (9–15). Qrupunu bitir, sonra 8-i sal. 8-i tez salan və ya 8 ilə birlikdə ağ topu salan uduzur. Arkadada hər oyunçunun 5 birdəfəlik bacarığı var.',
    cue: [250, 250], balls: { 1: [600, 200], 9: [660, 300], 8: [740, 250] }, info: true }
];
function tutorialStep(i) {
  tab('play');
  const step = TUTORIAL[i];
  clearShot(); clearTimeout(aiTimer);
  tut = { i, step, wait: false };
  step.held = 0;
  g = core.createGame({ size: 2 });
  g.breakShot = false; g.ballInHand = !!step.hand;
  for (const b of g.balls) {
    const at = b.n ? step.balls[b.n] : step.cue;
    if (at) [b.x, b.y] = at; else b.out = true;
  }
  aim = step.noShot ? -0.6 : 0;
  $('spin').value = 0; $('spin').oninput(); $('power').value = 45;
  FX.resetLooks();
  $('win').hidden = true; $('players').hidden = true; $('tut').hidden = false;
  $('tutTitle').textContent = step.title; $('tutText').textContent = step.text;
  $('tutNext').textContent = i === TUTORIAL.length - 1 ? 'Oyuna başla' : 'Növbəti';
  $('tutNext').disabled = !step.info;
  say('');
  hud();
}
function tutorialPass() {
  tut.wait = true;
  FX.play('win');
  say('Əla! «Növbəti» düyməsini bas.');
  $('tutNext').disabled = false;
  hud();
}
function tutorialTick(dt) {
  if (!tut.wait && tut.step.tick && tut.step.tick(dt)) tutorialPass();
}
function tutorialShot() {
  const shot = g.shot, { i, step } = tut;
  g.shot = null; g.phase = 'aim';
  if (step.done && step.done(shot)) return tutorialPass();
  tutorialStep(i);
  if (step.again) say(step.again);
}
$('teach').onclick = () => {
  if (online() && net.phase !== 'off') return warn('Əvvəlcə onlayn oyundan çıx.');
  FX.unlock();
  $('mode').value = 'ai'; restart();
  tutorialStep(0);
};
$('tutNext').onclick = () => {
  if (tut.i < TUTORIAL.length - 1) return tutorialStep(tut.i + 1);
  const xp = Profile.tutorialDone();
  newGame();
  if (xp) toast(`🎓 Təlim bitdi: +${xp} XP`);
};
$('tutQuit').onclick = () => newGame();

/* ---------- Profil ---------- */
const EFFECTS = [['on', 'Açıq'], ['off', 'Bağlı'], ['auto', 'Cihazın ayarı ilə']];
function openProfile() {
  const d = Profile.data, s = d.stats, lv = Profile.level(), box = $('profile');
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
  const stat = (name, v) => `<div><b>${v}</b>${name}</div>`;
  const swatch = (kind, i, fill) => `<button data-kind="${kind}" data-id="${i.id}" class="${d[kind] === i.id ? 'on' : ''}" ${i.level > lv.level ? 'disabled' : ''}><span style="background:${fill}"></span>${i.name}${i.level > lv.level ? ` 🔒 ${nth(i.level)} səviyyə` : ''}</button>`;
  // Buradakı mətnlər proqramın özündəndir; oyunçunun adı aşağıda ayrıca, mətn kimi yazılır
  box.innerHTML = `
    <form class="card nameCard"><label>Adın <input type="text" maxlength="14" autocomplete="off" placeholder="Adını yaz"></label><button class="main">Yadda saxla</button></form>
    <h2>${nth(lv.level)} səviyyə</h2>
    <div class="xp"><div style="width:${lv.into / lv.need * 100}%"></div></div>
    <small>${lv.into} / ${lv.need} XP</small>
    <h3>İstək</h3><div class="swatches">${Profile.CUES.map(c => swatch('cue', c, `linear-gradient(90deg, ${c.butt} 40%, ${c.shaft} 40%)`)).join('')}</div>
    <h3>Mahud</h3><div class="swatches">${Profile.FELTS.map(f => swatch('felt', f, f.inner)).join('')}</div>
    <h3>Animasiyalar</h3><div class="swatches">${EFFECTS.map(([id, name]) => `<button data-kind="effects" data-id="${id}" class="${d.effects === id ? 'on' : ''}">${name}</button>`).join('')}</div>
    <h3>Statistika</h3>
    <div class="stats">${stat('partiya', s.games)}${stat('qələbə', s.wins)}${stat('qələbə faizi', pct(s.wins, s.games))}${stat('onlayn qələbə', `${s.onlineWins}/${s.onlineGames}`)}${stat('salınan top', s.potted)}${stat('dəqiqlik', pct(s.scored, s.shots))}${stat('xəta', s.fouls)}${stat('ən uzun top seriyası', s.bestRun)}${stat('ən uzun qələbə seriyası', s.bestStreak)}</div>
    <h3>Nailiyyətlər (${Object.keys(d.ach).length}/${Profile.ACHIEVEMENTS.length})</h3>
    <div class="ach">${Profile.ACHIEVEMENTS.map(a => `<div class="${d.ach[a.id] ? 'got' : ''}">${a.icon} <b>${a.name}</b><br>${a.text}</div>`).join('')}</div>`;
  box.querySelector('input').value = d.name;
}
$('profile').onsubmit = e => {
  e.preventDefault();
  const box = e.target.querySelector('input');
  rename(box.value); box.value = Profile.data.name; box.blur();
  toast(Profile.data.name ? `Adın: ${Profile.data.name} ✓` : 'Ad silindi');
};
$('profile').onclick = e => {
  const b = e.target.closest('button');
  if (!b || !b.dataset.kind) return;
  Profile.data[b.dataset.kind] = b.dataset.id; Profile.save();
  FX.setEffects(Profile.data.effects);
  resize(); openProfile();
};
function applyVolume() {
  const d = Profile.data;
  $('volume').value = d.volume; $('sound').textContent = d.muted || !d.volume ? '🔇' : '🔊';
  FX.setVolume(d.muted ? 0 : d.volume / 100);
  Profile.save();
}
$('volume').oninput = () => { Profile.data.volume = +$('volume').value; Profile.data.muted = false; applyVolume(); };
$('volume').onchange = () => { FX.unlock(); FX.play('ball', 0.8); };
$('sound').onclick = () => { FX.unlock(); Profile.data.muted = !Profile.data.muted; applyVolume(); };

/* ---------- Telefona quraşdırma ---------- */
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
let installPrompt = null;
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ua = navigator.userAgent;
// iPhone və iPad-də yalnız Safari-nin özü quraşdıra bilir, tətbiq içi brauzerlər yox
const iosSafari = (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) && /Version\/.*Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|FBAN|Instagram/.test(ua);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); if (!installed) { installPrompt = e; $('install').hidden = false; } });
addEventListener('appinstalled', () => { $('install').hidden = true; });
if (iosSafari && !installed) $('install').hidden = false;
$('install').onclick = () => {
  if (!installPrompt) return warn('Safari-də «Paylaş» düyməsini, sonra «Ana ekrana əlavə et» seçimini bas.');
  installPrompt.prompt();
  installPrompt = null;
  $('install').hidden = true;
};

/* ---------- Başlanğıc ---------- */
applyVolume();
FX.setEffects(Profile.data.effects);
resize();
newGame();
tab('play');
new ResizeObserver(resize).observe(document.querySelector('.stage'));
requestAnimationFrame(frame);
// chat.js yüklənəndən sonra çağırılır
function boot() {
  const invite = (new URLSearchParams(location.search).get('otaq') || '').toUpperCase().slice(0, 5);
  let token = null, age = Infinity;
  try {
    token = sessionStorage.getItem('yb-token');
    // Tətbiq tam bağlanıb açılıbsa: başqa canlı pəncərə yoxdursa, yerə qayıdırıq
    const old = JSON.parse(localStorage.getItem('yb-seat'));
    if (old) { age = Date.now() - old.at; net.boot = old.boot; }
    if (!token && age > 9000 && age < 300000) token = old.token;
  } catch { /* yaddaş bağlıdır */ }
  if (invite) history.replaceState(null, '', location.pathname);
  if (!invite && !token) {
    if (!Profile.data.tutorial && !Profile.data.stats.games) say('İlk dəfədir? «Təlim» düyməsi iki dəqiqəyə hər şeyi göstərir.');
    return;
  }
  $('mode').value = 'online'; restart();
  $('code').value = invite;
  if (!serverUrl()) return tab('menu');
  Object.assign(net, { phase: 'connecting', since: Date.now(), token, auto: !invite, recent: age < 300000, want: invite ? { t: 'join', code: invite } : null });
  $('quit').disabled = false;
  say(token ? 'Oyuna qayıdılır…' : 'Otağa qoşulur…');
  hud();
  connect();
}
