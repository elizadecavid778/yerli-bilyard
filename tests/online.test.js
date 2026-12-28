'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const core = require('../core.js');
const { createServer } = require('../server.js');

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function boot(t, options) {
  const server = createServer({ aiDelayMs: 5, animScale: 0, ...options });
  await new Promise(r => server.listen(0, r));
  t.after(() => server.stop());
  server.url = `ws://localhost:${server.address().port}/ws`;
  return server;
}
// Sınaq oyunçusu: gələn mesajları yığır, gözləməyə imkan verir
class Player {
  constructor(server, name) { this.server = server; this.name = name; this.log = []; this.waits = []; this.game = null; }
  open(token) {
    return new Promise((done, fail) => {
      const ws = this.ws = new WebSocket(this.server.url);
      ws.on('error', fail);
      ws.on('close', code => { this.closed = code; });
      ws.on('open', () => { this.send(token ? { t: 'rejoin', name: this.name, token } : { t: 'hello', name: this.name }); });
      ws.on('message', data => {
        const m = JSON.parse(data);
        if (m.t === 'seat') this.token = m.token;
        if (m.game) this.game = m.game;
        if (m.you !== undefined) this.you = m.you;
        if (m.t === 'welcome') done(m);
        this.log.push(m);
        this.waits = this.waits.filter(w => !(w.test(m) && (w.done(m), true)));
      });
    });
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  next(type, test = () => true, ms = 4000) {
    return new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`${this.name}: "${type}" gəlmədi`)), ms);
      this.waits.push({ test: m => m.t === type && test(m), done: m => { clearTimeout(timer); done(m); } });
    });
  }
  shot(raw) { this.send({ t: 'shot', n: this.game.shotNo, angle: 0, power: 0.5, ...raw }); }
  get myTurn() { return this.game.phase === 'aim' && core.shooter(this.game) === this.you; }
  drop() { this.ws.terminate(); }
}
async function room(server, size, extra = {}) {
  const all = Array.from({ length: size }, (_, i) => new Player(server, 'P' + (i + 1)));
  for (const p of all) await p.open();
  const lobby = all[0].next('lobby');
  all[0].send({ t: 'create', size, ...extra });
  const { code } = await lobby;
  const starts = all.map(p => p.next('start'));
  for (const p of all.slice(1)) { const seat = p.next('seat'); p.send({ t: 'join', code }); await seat; }
  const ready = all[0].next('lobby', m => m.players.length === size && m.players.every((x, i) => !i || x.ready));
  for (const p of all.slice(1)) p.send({ t: 'ready', on: true });
  await ready; all[0].send({ t: 'start' });
  await Promise.all(starts);
  return { all, code };
}
// Hamı kompüter planı ilə oynayır, oyun bitənə qədər
async function playOut(all, level = 2) {
  let shots = 0;
  while (all[0].game.phase !== 'over') {
    assert.ok(++shots < 500, 'oyun bitmədi');
    const p = all.find(x => x.myTurn);
    assert.ok(p, 'növbəsi olan oyunçu olmalıdır');
    const got = all.map(x => x.next('shot'));
    const plan = core.aiPlan(p.game, level);
    p.shot(plan);
    const res = await Promise.all(got);
    for (const r of res) assert.deepEqual(r.game, res[0].game, 'hamı eyni vəziyyəti almalıdır');
  }
  return shots;
}

for (const size of [2, 4]) {
  test(`${size} oyunçu: otaq yarat, kodla qoşul, tam oyun, yenidən oyna`, async t => {
    const server = await boot(t), { all, code } = await room(server, size, { arcade: true });
    assert.match(code, /^[A-Z2-9]{5}$/);
    assert.deepEqual(all.map(p => p.you), [...Array(size).keys()]);
    const shots = await playOut(all);
    t.diagnostic(`${shots} zərbə`);
    const winner = all[0].game.winner;
    assert.ok(winner === 0 || winner === 1);
    assert.equal(all[0].log.filter(m => m.t === 'shot').at(-1).wins[winner], 1);
    // Yenidən oyna: yalnız hamı razı olanda başlayır, ikinci komanda açır
    const votes = all[0].next('votes');
    all[0].send({ t: 'rematch' });
    assert.deepEqual(await votes, { t: 'votes', votes: 1, need: size });
    const starts = all.map(p => p.next('start'));
    all.slice(1).forEach(p => p.send({ t: 'rematch' }));
    const s = (await Promise.all(starts))[0];
    assert.equal(s.round, 1); assert.equal(s.game.turn, 1); assert.equal(s.wins[winner], 1);
    assert.equal(s.game.phase, 'aim');
    assert.ok(all[1].myTurn);
    if (size === 2) await playOut(all);
  });
  test(`${size} oyunçu: təsadüfi rəqib`, async t => {
    const server = await boot(t), all = Array.from({ length: size }, (_, i) => new Player(server, 'R' + i));
    const other = new Player(server, 'X'); await other.open(); other.send({ t: 'random', size, arcade: true });
    for (const p of all) await p.open();
    const starts = all.map(p => p.next('start'));
    for (const p of all) p.send({ t: 'random', size });
    const got = await Promise.all(starts);
    assert.equal(new Set(got.map(m => m.you)).size, size);
    assert.equal(got[0].game.arcade, false);
    assert.equal(other.game, null, 'Arkada gözləyən Klassikə düşməməlidir');
    await playOut(all);
  });
}

test('səhv kod, dolu otaq, başlamış oyun', async t => {
  const server = await boot(t), p = new Player(server, 'A');
  await p.open();
  let err = p.next('error'); p.send({ t: 'join', code: 'ZZZZZ' });
  assert.equal((await err).code, 'noroom');
  err = p.next('error'); p.send({ t: 'join' });
  assert.equal((await err).code, 'noroom');
  const a = new Player(server, 'H'), b = new Player(server, 'G'); await a.open(); await b.open();
  const lobby = a.next('lobby'); a.send({ t: 'create', size: 2 }); const full = (await lobby).code;
  const seat = b.next('seat'); b.send({ t: 'join', code: full }); await seat;
  err = p.next('error'); p.send({ t: 'join', code: full });
  assert.equal((await err).code, 'full');
  const { code } = await room(server, 2);
  err = p.next('error'); p.send({ t: 'join', code });
  assert.equal((await err).code, 'noroom');
});
test('lobbi: oyunu yalnız sahib və yalnız hamı hazır olanda başladır; sahib çıxsa, növbəti sahib olur', async t => {
  const server = await boot(t), [a, b, c] = ['A', 'B', 'C'].map(n => new Player(server, n));
  for (const p of [a, b, c]) await p.open();
  let lobby = a.next('lobby'); a.send({ t: 'create', size: 2 }); const { code } = await lobby;
  lobby = a.next('lobby', m => m.players.length === 2); b.send({ t: 'join', code });
  let m = await lobby;
  assert.deepEqual(m.players, [{ name: 'A', online: true, host: true, ready: false }, { name: 'B', online: true, host: false, ready: false }]);
  const quiet = async p => { const pong = p.next('pong'); p.send({ t: 'ping', at: 1 }); await pong; assert.equal(a.game, null, 'oyun başlamamalı idi'); };
  a.send({ t: 'start' }); await quiet(a); // B hazır deyil
  lobby = a.next('lobby'); b.send({ t: 'ready', on: true }); assert.equal((await lobby).players[1].ready, true);
  b.send({ t: 'start' }); await quiet(b); // B sahib deyil
  lobby = a.next('lobby'); b.send({ t: 'ready', on: false }); assert.equal((await lobby).players[1].ready, false);
  a.send({ t: 'start' }); await quiet(a);
  lobby = a.next('lobby'); b.send({ t: 'name', name: '  Yeni<ad> ' }); assert.equal((await lobby).players[1].name, 'Yeniad');
  // Sahib çıxır: B sahib olur və C ilə başlayır
  lobby = b.next('lobby', x => x.players.length === 1); a.send({ t: 'leave' });
  m = await lobby; assert.equal(m.players[0].host, true); assert.equal(m.you, 0);
  lobby = b.next('lobby', x => x.players.length === 2 && x.players[1].ready);
  const seat = c.next('seat'); c.send({ t: 'join', code }); await seat; c.send({ t: 'ready', on: true }); await lobby;
  const starts = [b.next('start'), c.next('start')]; b.send({ t: 'start' }); await Promise.all(starts);
});
test('lobbi: əlaqəsi kəsilən qonağın hazırlığı ləğv olunur, qayıdanda yeri qalır', async t => {
  const server = await boot(t), a = new Player(server, 'A'), b = new Player(server, 'B');
  await a.open(); await b.open();
  let lobby = a.next('lobby'); a.send({ t: 'create', size: 2 }); const { code } = await lobby;
  lobby = a.next('lobby', m => m.players[1]?.ready); b.send({ t: 'join', code }); await b.next('seat'); b.send({ t: 'ready', on: true }); await lobby;
  lobby = a.next('lobby'); b.drop();
  assert.deepEqual((await lobby).players[1], { name: 'B', online: false, host: false, ready: false });
  a.send({ t: 'start' });
  const b2 = new Player(server, 'B'), back = b2.next('lobby');
  assert.equal((await b2.open(b.token)).resumed, true);
  const m = await back; assert.equal(m.you, 1); assert.equal(m.players[1].online, true); assert.equal(a.game, null);
});
test('server yenidən başlayanda köhnə yer tanınmır və boot nömrəsi dəyişir', async t => {
  const one = await boot(t), { all: [a] } = await room(one, 2);
  const first = a.log.find(m => m.t === 'welcome').boot;
  const two = await boot(t), late = await new Player(two, 'P1').open(a.token);
  assert.equal(late.resumed, false); assert.equal(late.expired, true);
  assert.ok(first && late.boot && first !== late.boot);
});
test('mesajlar: naməlum, çox uzun və çox tez-tez gələnlər oyuna təsir etmir', async t => {
  const server = await boot(t), { all: [a, b] } = await room(server, 2);
  const before = JSON.stringify(a.game);
  a.send({ t: 'hack', game: {} });
  a.send({ t: 'shot', n: 0, angle: 0, power: 1, pad: 'x'.repeat(5000) }); // 1 KB-dan uzun
  let pong = a.next('pong'); a.send({ t: 'ping', at: 1 }); await pong;
  assert.equal(b.log.filter(m => m.t === 'shot').length, 0);
  assert.equal(JSON.stringify(b.game), before);
  const got = b.log.filter(m => m.t === 'aim').length;
  for (let i = 0; i < 250; i++) a.send({ t: 'aim', angle: 1, power: 1, x: 250, y: 250 });
  await sleep(200);
  assert.ok(b.log.filter(m => m.t === 'aim').length - got < 80, 'artıq mesajlar atılmalıdır');
  await sleep(300);
  const shot = b.next('shot'); a.shot({ angle: 0, power: 1 }); await shot; // bağlantı sağ qalıb
});
test('server hakimdir: növbəsiz, köhnə, yararsız və şişirdilmiş zərbələr', async t => {
  const server = await boot(t), { all: [a, b] } = await room(server, 2);
  const start = JSON.stringify(a.game);
  let sync = b.next('state'); b.shot({ angle: 0, power: 1 });
  assert.equal(JSON.stringify((await sync).game), start, 'növbəsi olmayan masanı dəyişə bilməz');
  sync = a.next('state'); a.shot({ n: 7 }); await sync;
  sync = a.next('state'); a.send({ t: 'shot', n: 0, angle: 'x', power: 1 }); await sync;
  sync = a.next('state'); a.send({ t: 'shot', n: 0, angle: null, power: 1 });
  assert.equal(JSON.stringify((await sync).game), start);
  const shot = b.next('shot');
  a.shot({ angle: 0, power: 1e9, x: 900, y: 20, skill: 'power', wins: [9, 9], game: { winner: 0 } });
  const m = await shot;
  assert.equal(m.s.vx, core.MAX_SPEED); assert.deepEqual([m.s.x, m.s.y], [250, 250]);
  assert.equal(m.s.skill, null, 'Klassikdə bacarıq keçmir'); assert.deepEqual(m.wins, [0, 0]);
  // Zibil mesajlar serveri yıxmamalıdır
  for (const junk of ['{', '5', 'null', '{"t":"constructor"}', '{"t":"chat","i":99}', '{"t":"aim"}']) a.ws.send(junk);
  const pong = a.next('pong'); a.send({ t: 'ping', at: 1 }); await pong;
});
test('Arkada onlayn: bacarıq hamıya görünür, bir dəfə işləyir, təkrarını server rədd edir', async t => {
  const server = await boot(t), { all: [a, b] } = await room(server, 2, { arcade: true });
  let shot = b.next('shot');
  a.shot({ angle: Math.PI, power: 0.1, skill: 'second' });
  let m = await shot;
  assert.equal(m.s.skill, 'second'); assert.equal(m.seat, 0); assert.equal(m.out.saved, true);
  assert.deepEqual(m.game.used, [['second'], []]); assert.equal(core.shooter(m.game), 0);
  shot = b.next('shot'); a.shot({ angle: Math.PI, power: 0.1, skill: 'second' }); m = await shot;
  assert.equal(m.s.skill, null); assert.equal(m.out.saved, false); assert.equal(m.game.turn, 1);
});
test('qayıdış: 60 saniyə pəncərəsində eyni yerə, vaxt dayanmış halda', async t => {
  const server = await boot(t, { turnMs: 3000, graceMs: 5000 }), { all: [a, b] } = await room(server, 2);
  const away = b.next('presence'); a.drop();
  const p = await away;
  assert.equal(p.names[0].online, false); assert.equal(p.paused, true); assert.equal(p.grace, 5000);
  await sleep(300);
  const back = b.next('presence'), a2 = new Player(server, 'P1'), sync = a2.next('state');
  assert.equal((await a2.open(a.token)).resumed, true);
  const s = await sync;
  assert.equal(s.you, 0); assert.equal(s.paused, false); assert.ok(s.left > 2000);
  assert.equal((await back).names[0].online, true);
  const shot = b.next('shot'); a2.shot({ angle: 0, power: 1 }); await shot;
});
test('qayıdış: rəqib vurarkən kəsilən oyunçu yekun masanı alır', async t => {
  const server = await boot(t), { all: [a, b] } = await room(server, 2);
  b.drop(); await a.next('presence');
  const shot = a.next('shot'); a.shot({ angle: 0, power: 1 }); const m = await shot;
  const b2 = new Player(server, 'P2'), sync = b2.next('state');
  await b2.open(b.token);
  assert.deepEqual((await sync).game, m.game);
});
test('eyni yerə ikinci tab: köhnə bağlantı 4001 ilə bağlanır', async t => {
  const server = await boot(t), { all: [a] } = await room(server, 2);
  const a2 = new Player(server, 'P1'), sync = a2.next('state');
  await a2.open(a.token); await sync; await sleep(50);
  assert.equal(a.closed, 4001);
});
test('2 oyunçu: vaxtında qayıtmayan uduzur, token köhnəlir', async t => {
  const server = await boot(t, { graceMs: 150 }), { all: [a, b] } = await room(server, 2);
  const forfeit = b.next('forfeit'); a.drop();
  const m = await forfeit;
  assert.equal(m.game.winner, 1); assert.deepEqual(m.wins, [0, 1]);
  const late = await new Player(server, 'P1').open(a.token);
  assert.equal(late.resumed, false); assert.equal(late.expired, true);
  assert.deepEqual(server.stats(), { seats: 0, rooms: 0, queues: 0 }, 'otaq təmizlənməlidir');
});
test('2 oyunçu: «Çıx» dərhal rəqibi qalib edir', async t => {
  const server = await boot(t), { all: [a, b] } = await room(server, 2);
  const forfeit = a.next('forfeit'); b.send({ t: 'leave' });
  assert.equal((await forfeit).game.winner, 0);
});
test('2×2: çıxanın yerinə kompüter keçir və oyun sona çatır', async t => {
  const server = await boot(t, { graceMs: 100 }), { all } = await room(server, 4);
  const gone = all[0].next('presence', m => m.names[1].ai); all[1].send({ t: 'leave' }); await gone;
  const lost = all[0].next('presence', m => m.names[2].ai); all[2].drop(); await lost;
  const humans = [all[0], all[3]];
  for (let i = 0; i < 500 && all[0].game.phase !== 'over'; i++) {
    const p = humans.find(x => x.myTurn), got = Promise.all(humans.map(x => x.next('shot')));
    if (p) p.shot(core.aiPlan(p.game, 2));
    await got;
  }
  assert.equal(all[0].game.phase, 'over');
  const start = all[0].next('start'); humans.forEach(p => p.send({ t: 'rematch' })); await start;
  humans.forEach(p => p.send({ t: 'leave' })); await sleep(50);
  assert.equal(server.stats().seats, 0);
});
test('taymer: vaxt bitəndə növbə keçir; 3 dəfə dalbadal vurmayan çıxarılır', async t => {
  const server = await boot(t, { turnMs: 80 }), { all: [a, b] } = await room(server, 2);
  const m = await a.next('timeout');
  assert.equal(m.out.foul, 'time'); assert.equal(m.game.turn, 1); assert.equal(m.game.ballInHand, true);
  const end = await b.next('forfeit');
  assert.equal(end.seat, 0);
});
test('gözləmə: otaq sahibi kod paylaşarkən kəsilsə, otaq qalır; təsadüfi növbədə kəsilən silinir', async t => {
  const server = await boot(t), a = new Player(server, 'A'), b = new Player(server, 'B');
  await a.open(); await b.open();
  const lobby = a.next('lobby'); a.send({ t: 'create', size: 2 }); const { code } = await lobby;
  a.drop(); await sleep(50);
  const a2 = new Player(server, 'A'), again = a2.next('lobby');
  await a2.open(a.token); assert.equal((await again).code, code);
  const ready = a2.next('lobby', m => m.players[1]?.ready);
  const seat = b.next('seat'); b.send({ t: 'join', code }); await seat; b.send({ t: 'ready', on: true }); await ready;
  const start = a2.next('start'); a2.send({ t: 'start' }); await start;
  const c = new Player(server, 'C'); await c.open(); c.send({ t: 'random', size: 2 }); await c.next('lobby');
  c.drop(); await sleep(50);
  assert.equal(server.stats().queues, 0);
});
test('ləqəb təmizlənir, hazır çat ötürülür, ping cavab verir', async t => {
  const server = await boot(t), a = new Player(server, '  <b>Əli\u202e\n və uzun ad çox uzun  '), b = new Player(server, '');
  await a.open(); await b.open();
  const lobby = a.next('lobby'); a.send({ t: 'create', size: 2 }); const { code } = await lobby;
  const ready = a.next('lobby', m => m.players[1]?.ready);
  const seat = b.next('seat'); b.send({ t: 'join', code }); await seat; b.send({ t: 'ready', on: true }); await ready;
  const start = b.next('start'); a.send({ t: 'start' });
  const names = (await start).names.map(n => n.name);
  assert.ok(names[0].length <= 14 && !/[<>\n\u202e]/.test(names[0]) && names[0].includes('Əli')); assert.equal(names[1], 'Oyunçu');
  const chat = b.next('chat'); a.send({ t: 'chat', i: 3 });
  const { at, ...line } = await chat;
  assert.ok(at); assert.deepEqual(line, { t: 'chat', seat: 0, name: names[0], i: 3 });
});
test('yazışma: mətn təmizlənir, hamıya çatır, qayıdan oyunçu tarixçəni alır', async t => {
  const server = await boot(t), { all: [a, b] } = await room(server, 2);
  let got = b.next('chat'); a.send({ t: 'chat', text: '  Salam\u202e\n necəsən? 👨‍👩‍👧 <b>' });
  let m = await got; assert.equal(m.text, 'Salam   necəsən? 👨‍👩‍👧 <b>'); assert.equal(m.seat, 0); assert.equal(m.name, 'P1');
  a.send({ t: 'chat', text: 'çox tez' }); // 0,6 saniyə keçməyib
  got = a.next('chat'); b.send({ t: 'chat', text: 'ə'.repeat(400) });
  m = await got; assert.equal(m.seat, 1); assert.equal([...m.text].length, 200);
  await sleep(650);
  for (const bad of ['   ', 5, null, {}]) a.send({ t: 'chat', text: bad });
  const pong = a.next('pong'); a.send({ t: 'ping', at: 1 }); await pong;
  assert.equal(b.log.filter(x => x.t === 'chat').length, 2);
  a.drop(); await b.next('presence');
  const a2 = new Player(server, 'P1'), log = a2.next('chatlog'); await a2.open(a.token);
  assert.deepEqual((await log).list.map(l => l.me), [true, false]);
});
test('ad oyunun ortasında dəyişir və hamıya göndərilir', async t => {
  const server = await boot(t), { all: [a, b] } = await room(server, 2);
  const got = b.next('names'); a.send({ t: 'name', name: ' <Rəşad> ' });
  assert.deepEqual((await got).names.map(n => n.name), ['Rəşad', 'P2']);
  const line = b.next('chat'); a.send({ t: 'chat', text: 'salam' }); assert.equal((await line).name, 'Rəşad');
});
test('yazışma lobbidə də işləyir, təsadüfi növbədə yox', async t => {
  const server = await boot(t), a = new Player(server, 'A'), b = new Player(server, 'B'); await a.open(); await b.open();
  const lobby = a.next('lobby'); a.send({ t: 'create', size: 2 }); const { code } = await lobby;
  const seat = b.next('seat'); b.send({ t: 'join', code }); await seat;
  const got = a.next('chat'); b.send({ t: 'chat', text: 'Gəldim' }); assert.equal((await got).name, 'B');
  const c = new Player(server, 'C'); await c.open(); const q = c.next('lobby'); c.send({ t: 'random', size: 2 }); await q;
  const pong = c.next('pong'); c.send({ t: 'chat', text: 'kimsə var?' }); c.send({ t: 'ping', at: 1 }); await pong;
  assert.equal(c.log.filter(m => m.t === 'chat').length, 0);
});
test('zəng: məlumat yalnız ikisi də qoşulanda ötürülür, kəsiləndə danışıqdan çıxır', async t => {
  const server = await boot(t), { all: [a, b] } = await room(server, 2);
  let v = b.next('voice'); a.send({ t: 'voice', on: true }); assert.deepEqual((await v).seats, [0]);
  a.send({ t: 'rtc', to: 1, data: { ice: 'gizli ünvan' } }); // b hələ razı deyil
  v = a.next('voice'); b.send({ t: 'voice', on: true }); assert.deepEqual((await v).seats, [0, 1]);
  assert.equal(b.log.filter(m => m.t === 'rtc').length, 0);
  let r = b.next('rtc'); a.send({ t: 'rtc', to: 1, data: { sdp: 'x'.repeat(4000) } });
  let m = await r; assert.equal(m.from, 0); assert.equal(m.data.sdp.length, 4000);
  a.send({ t: 'rtc', to: 1, data: { sdp: 'x'.repeat(9000) } }); a.send({ t: 'rtc', to: 7, data: {} }); a.send({ t: 'rtc', to: 0, data: {} });
  v = b.next('voice'); a.drop(); assert.deepEqual((await v).seats, [1]);
  assert.equal(b.log.filter(x => x.t === 'rtc').length, 1);
  const a2 = new Player(server, 'P1'), list = a2.next('voice'); await a2.open(a.token); assert.deepEqual((await list).seats, [1]);
  v = a2.next('voice'); b.send({ t: 'voice', on: false }); assert.deepEqual((await v).seats, []);
});
test('heartbeat: cavab verməyən bağlantı kəsilir', async t => {
  const server = await boot(t, { heartbeatMs: 60 }), { all: [a, b] } = await room(server, 2);
  a.ws._socket.pause(); // telefon şəbəkədən düşüb, amma bağlantı «açıq» görünür
  const m = await b.next('presence');
  assert.equal(m.names[0].online, false);
  a.ws.terminate();
});
test('http: səhifə və sağlamlıq yoxlaması verilir, digər fayllar yox', async t => {
  const server = await boot(t), base = server.url.replace('ws:', 'http:').replace('/ws', '');
  assert.equal(await (await fetch(base + '/health')).text(), 'ok');
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/core.js')).status, 200);
  for (const p of ['/server.js', '/package.json', '/../server.js', '/tests/core.test.js']) assert.equal((await fetch(base + p)).status, 404, p);
});
