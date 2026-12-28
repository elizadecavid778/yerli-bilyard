// Yerli Bilyard serveri: səhifəni verir, otaqları saxlayır, zərbələri özü hesablayır.
// İşə salmaq: npm install, sonra node server.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const core = require('./core.js');

const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/config.js': ['config.js', 'text/javascript; charset=utf-8'],
  '/core.js': ['core.js', 'text/javascript; charset=utf-8'],
  '/fx.js': ['fx.js', 'text/javascript; charset=utf-8'],
  '/profile.js': ['profile.js', 'text/javascript; charset=utf-8'],
  '/chat.js': ['chat.js', 'text/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icon-180.png': ['icon-180.png', 'image/png'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png']
};
const CHAT_COUNT = 12;
const MAX_MESSAGE = 1024; // bundan uzun mesaj oxunmur
const MAX_RTC = 8192;     // zəngin qoşulma məlumatı daha uzundur
const MAX_TEXT = 200, CHAT_LOG = 50;
const STRIKE_MS = 600; // istək animasiyası üçün ehtiyat

function createServer(options = {}) {
  const cfg = {
    turnMs: 30000,        // bir zərbə üçün vaxt
    graceMs: 60000,       // oyunda əlaqəsi kəsilənin yeri bu qədər saxlanır
    lobbyGraceMs: 300000, // otaq kodu paylaşılarkən (WhatsApp-a keçid) otaq bağlanmasın
    aiDelayMs: 1500, heartbeatMs: 5000, maxPlayers: 500, maxTimeouts: 3,
    animScale: 1,         // testlərdə 0: animasiya vaxtı gözlənmir
    ...options
  };
  const bootId = crypto.randomUUID(); // server yenidən başlayanda dəyişir
  const seats = new Map(); // gizli token -> oturacaq
  const rooms = new Map(); // otaq kodu -> dolmağı gözləyən otaq
  const queues = new Map(); // "say/növ" -> təsadüfi rəqib gözləyən otaq

  const server = http.createServer((req, res) => {
    const pathname = req.url.split('?')[0];
    if (pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
      return res.end('ok');
    }
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !Object.hasOwn(FILES, pathname)) { res.writeHead(404); return res.end(); }
    const [name, type] = FILES[pathname];
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(path.join(__dirname, name)).on('error', () => res.destroy()).pipe(res);
  });
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 65536 });
  wss.on('error', () => { /* server xətası aşağıda, http tərəfdə görünür */ });

  const send = (ws, msg) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  const cast = (room, msg, except) => room.seats.forEach(s => { if (s !== except) send(s.ws, msg); });
  const people = room => room.seats.map(s => ({ name: s.name, ai: s.ai, online: s.ai || !!s.ws }));
  const cleanName = v => String(v == null ? '' : v).replace(/[\p{C}<>]/gu, '').trim().slice(0, 14) || 'Oyunçu';

  // Emojilər qalır, idarəedici və yazı istiqamətini çevirən simvollar silinir
  const cleanText = v => typeof v === 'string' ? [...v.replace(/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/gu, ' ').trim()].slice(0, MAX_TEXT).join('') : '';

  function newCode() {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code;
    do { code = Array.from({ length: 5 }, () => abc[crypto.randomInt(abc.length)]).join(''); } while (rooms.has(code));
    return code;
  }

  /* ---------- Otaq ---------- */
  function newRoom(size, arcade, code) {
    return { size, arcade, code, seats: [], started: false, g: null, wins: [0, 0], round: 0, votes: new Set(), log: [],
      turnTimer: null, aiTimer: null, deadline: 0, left: 0, paused: false };
  }
  function lobbyInfo(room) {
    return { t: 'lobby', code: room.code, size: room.size, arcade: room.arcade,
      players: room.seats.map((s, i) => ({ name: s.name, online: !!s.ws, host: !!room.code && i === 0, ready: s.ready })) };
  }
  const castLobby = room => room.seats.forEach((s, i) => send(s.ws, { ...lobbyInfo(room), you: i }));
  // Kodlu otaqda sahib başladır: otaq dolu, hamı yerində və hazır olmalıdır
  const canStart = room => room.seats.length === room.size && room.seats.every((s, i) => s.ws && (i === 0 || s.ready));
  function sit(room, ws, name) {
    const seat = { token: crypto.randomUUID(), name, ws, room, ai: false, dropTimer: null, timeouts: 0, chatAt: 0, ready: false, voice: false };
    seats.set(seat.token, seat);
    room.seats.push(seat);
    ws.seat = seat;
    send(ws, { t: 'seat', token: seat.token });
    if (room.code || room.seats.length < room.size) return castLobby(room);
    begin(room); // təsadüfi rəqib: dolan kimi başlayır
  }
  function begin(room) {
    // Artıq heç kim qoşula bilməz
    if (room.code) rooms.delete(room.code);
    for (const [k, r] of queues) if (r === room) queues.delete(k);
    room.started = true;
    startRound(room);
    room.seats.forEach(s => { if (!s.ws) drop(s); });
  }
  function closeRoom(room) {
    clearTimeout(room.turnTimer); clearTimeout(room.aiTimer);
    if (room.code && rooms.get(room.code) === room) rooms.delete(room.code);
    for (const [k, r] of queues) if (r === room) queues.delete(k);
    for (const s of room.seats) { clearTimeout(s.dropTimer); seats.delete(s.token); if (s.ws) s.ws.seat = null; }
    room.closed = true;
  }

  const timeLeft = room => room.paused ? room.left : Math.max(0, room.deadline - Date.now());
  function snapshot(room, seat, t) {
    return { t, you: room.seats.indexOf(seat), game: room.g, names: people(room), wins: room.wins, round: room.round,
      left: timeLeft(room), paused: room.paused, votes: room.votes.size };
  }
  function startRound(room) {
    room.g = core.createGame({ size: room.size, arcade: room.arcade, starter: room.round % 2 });
    room.votes.clear();
    armTurn(room, 0);
    room.seats.forEach(s => send(s.ws, snapshot(room, s, 'start')));
  }

  /* ---------- Növbə və vaxt ---------- */
  function armTurn(room, wait, budget = cfg.turnMs) {
    clearTimeout(room.turnTimer); clearTimeout(room.aiTimer);
    room.paused = false;
    if (room.g.phase !== 'aim') return;
    const seat = room.seats[core.shooter(room.g)];
    room.deadline = Date.now() + wait + budget;
    if (seat.ai) room.aiTimer = setTimeout(() => aiTurn(room), wait + cfg.aiDelayMs);
    else if (!seat.ws) { room.paused = true; room.left = budget; }
    else room.turnTimer = setTimeout(() => timeUp(room), wait + budget);
  }
  function timeUp(room) {
    const seat = room.seats[core.shooter(room.g)];
    if (++seat.timeouts >= cfg.maxTimeouts) return leave(seat); // yerində deyil
    const out = core.timeFoul(room.g);
    armTurn(room, 0);
    cast(room, { t: 'timeout', out, game: room.g, left: timeLeft(room), paused: room.paused });
  }
  function shoot(room, raw) {
    const g = room.g, seat = core.shooter(g), s = core.cleanShot(g, raw);
    if (!s) return false;
    const { out, steps } = core.playShot(g, s);
    const dur = steps * core.DT * 1000;
    if (out.winner !== null) room.wins[out.winner]++;
    armTurn(room, (dur + STRIKE_MS) * cfg.animScale);
    cast(room, { t: 'shot', seat, s, out, dur, game: g, wins: room.wins, left: timeLeft(room), paused: room.paused });
    return true;
  }
  function aiTurn(room) {
    const plan = core.aiPlan(room.g, 1);
    cast(room, { t: 'aim', seat: core.shooter(room.g), angle: plan.angle, power: plan.power, x: plan.x, y: plan.y });
    room.aiTimer = setTimeout(() => shoot(room, plan), Math.min(700, cfg.aiDelayMs));
  }

  /* ---------- Yazışma və səsli danışıq ---------- */
  function chat(seat, m) {
    const room = seat.room;
    if (!room.started && !room.code) return; // təsadüfi növbədə hələ rəqib yoxdur
    const text = m.text === undefined ? '' : cleanText(m.text);
    if (!text && !(Number.isInteger(m.i) && m.i >= 0 && m.i < CHAT_COUNT)) return;
    if (Date.now() - seat.chatAt < 600) return;
    seat.chatAt = Date.now();
    const line = { seat, name: seat.name, at: seat.chatAt, ...(text ? { text } : { i: m.i }) };
    room.log.push(line);
    if (room.log.length > CHAT_LOG) room.log.shift();
    cast(room, { t: 'chat', ...line, seat: room.seats.indexOf(seat) });
  }
  const voiceList = room => ({ t: 'voice', seats: room.seats.flatMap((s, i) => s.voice ? [i] : []) });
  function setVoice(seat, on) {
    if (seat.voice === on) return;
    seat.voice = on;
    if (seat.room.started) cast(seat.room, voiceList(seat.room));
  }

  /* ---------- Əlaqənin kəsilməsi, qayıdış, çıxış ---------- */
  function presence(room, seat) {
    const i = room.seats.indexOf(seat);
    cast(room, { t: 'presence', seat: i, names: people(room), grace: seat.ai || seat.ws ? 0 : cfg.graceMs,
      left: timeLeft(room), paused: room.paused });
  }
  function drop(seat) {
    const room = seat.room;
    clearTimeout(seat.dropTimer);
    setVoice(seat, false);
    if (!room.started && !room.code) return leave(seat); // təsadüfi növbədə yalnız canlı oyunçular qalır
    seat.dropTimer = setTimeout(() => leave(seat), room.started || seat !== room.seats[0] ? cfg.graceMs : cfg.lobbyGraceMs);
    if (!room.started) { seat.ready = false; return castLobby(room); }
    if (room.g.phase === 'aim' && room.seats[core.shooter(room.g)] === seat && !room.paused) {
      // Vaxt dayanır, qayıdanda qaldığı yerdən davam edir
      clearTimeout(room.turnTimer);
      room.left = Math.min(cfg.turnMs, timeLeft(room));
      room.paused = true;
    }
    presence(room, seat);
  }
  function resume(seat, ws, name) {
    const room = seat.room;
    clearTimeout(seat.dropTimer);
    if (seat.ws && seat.ws !== ws) { const old = seat.ws; old.seat = null; old.close(4001, 'replaced'); }
    seat.ws = ws; ws.seat = seat; seat.name = name;
    send(ws, { t: 'chatlog', list: room.log.map(l => ({ ...l, seat: undefined, me: l.seat === seat })) });
    if (!room.started) return castLobby(room);
    if (room.paused && room.g.phase === 'aim' && room.seats[core.shooter(room.g)] === seat) armTurn(room, 0, Math.max(room.left, Math.min(5000, cfg.turnMs)));
    send(ws, snapshot(room, seat, 'state'));
    presence(room, seat);
    if (seat.voice) setVoice(seat, false); else send(ws, voiceList(room)); // səs yeni bağlantı ilə təzədən qurulur
  }
  // Oyunçu birdəfəlik gedir: özü çıxıb və ya vaxtında qayıtmayıb
  function leave(seat) {
    const room = seat.room, i = room.seats.indexOf(seat);
    clearTimeout(seat.dropTimer);
    seats.delete(seat.token);
    if (seat.ws) { send(seat.ws, { t: 'ended' }); seat.ws.seat = null; seat.ws = null; }
    if (room.closed) return;
    if (!room.started) {
      room.seats.splice(i, 1);
      return room.seats.length ? castLobby(room) : closeRoom(room);
    }
    if (room.size === 2) {
      // İkilikdə: partiya bitməyibsə, qalan oyunçu qalib sayılır
      if (room.g.phase !== 'over') { room.g.phase = 'over'; room.g.winner = 1 - i; room.wins[1 - i]++; }
      seat.gone = true;
      cast(room, { t: 'forfeit', seat: i, game: room.g, wins: room.wins });
      return closeRoom(room);
    }
    // 2×2: yerinə kompüter keçir
    seat.ai = true;
    setVoice(seat, false);
    if (room.seats.every(s => s.ai)) return closeRoom(room);
    if (room.g.phase === 'aim' && core.shooter(room.g) === i) armTurn(room, 0);
    presence(room, seat);
    countVotes(room);
  }
  function countVotes(room) {
    if (room.g.phase !== 'over' || !room.votes.size) return;
    const need = room.seats.filter(s => !s.ai);
    if (need.every(s => room.votes.has(s))) { room.round++; return startRound(room); }
    cast(room, { t: 'votes', votes: room.votes.size, need: need.length });
  }

  /* ---------- Mesajlar ---------- */
  const enter = {
    random(ws, m) {
      const size = m.size === 4 ? 4 : 2, key = size + (m.arcade ? '/arcade' : '/classic');
      if (!queues.has(key)) queues.set(key, newRoom(size, !!m.arcade, ''));
      sit(queues.get(key), ws, ws.name);
    },
    create(ws, m) {
      const room = newRoom(m.size === 4 ? 4 : 2, !!m.arcade, newCode());
      rooms.set(room.code, room);
      sit(room, ws, ws.name);
    },
    join(ws, m) {
      const room = rooms.get(String(m.code || '').toUpperCase());
      if (!room) return send(ws, { t: 'error', code: 'noroom', text: 'Belə otaq tapılmadı və ya oyun artıq başlayıb.' });
      if (room.seats.length >= room.size) return send(ws, { t: 'error', code: 'full', text: 'Bu otaq doludur.' });
      sit(room, ws, ws.name);
    }
  };
  function handle(ws, m) {
    if (m.t === 'ping') return send(ws, { t: 'pong', at: m.at });
    if (m.t === 'hello' || m.t === 'rejoin') {
      ws.name = cleanName(m.name);
      const seat = m.t === 'rejoin' && typeof m.token === 'string' ? seats.get(m.token) : null;
      send(ws, { t: 'welcome', resumed: !!seat, expired: m.t === 'rejoin' && !seat, boot: bootId });
      if (seat) resume(seat, ws, ws.name);
      return;
    }
    if (!ws.name) return; // əvvəl tanışlıq
    if (Object.hasOwn(enter, m.t)) {
      if (ws.seat) leave(ws.seat);
      if (seats.size >= cfg.maxPlayers) return send(ws, { t: 'error', code: 'busy', text: 'Server doludur, bir az sonra yoxla.' });
      return enter[m.t](ws, m);
    }
    const seat = ws.seat;
    if (!seat) return;
    if (m.t === 'leave') return leave(seat);
    if (m.t === 'chat') return chat(seat, m);
    const room = seat.room, i = room.seats.indexOf(seat);
    if (!room.started) {
      if (!room.code) return;
      if (m.t === 'ready' && i > 0) { seat.ready = !!m.on; castLobby(room); }
      else if (m.t === 'start' && i === 0 && canStart(room)) begin(room);
      else if (m.t === 'name') { seat.name = ws.name = cleanName(m.name); castLobby(room); }
      return;
    }
    if (m.t === 'name') { seat.name = ws.name = cleanName(m.name); return cast(room, { t: 'names', names: people(room) }); }
    const myAim = room.g.phase === 'aim' && core.shooter(room.g) === i;
    if (m.t === 'shot') {
      // Növbəsi olmayan, köhnə və ya yararsız zərbə qəbul edilmir; oyunçuya düzgün vəziyyət göndərilir
      if (!myAim || m.n !== room.g.shotNo || !shoot(room, m)) send(ws, snapshot(room, seat, 'state'));
      else seat.timeouts = 0;
    } else if (m.t === 'aim') {
      if (!myAim || ![m.angle, m.power, m.x, m.y].every(Number.isFinite)) return;
      cast(room, { t: 'aim', seat: i, angle: m.angle, power: Math.min(1, Math.max(0.05, m.power)),
        x: Math.min(core.W - core.R, Math.max(core.R, m.x)), y: Math.min(core.H - core.R, Math.max(core.R, m.y)) }, seat);
    } else if (m.t === 'voice') setVoice(seat, !!m.on);
    else if (m.t === 'rtc') {
      // Səs birbaşa gedir; server yalnız ikisi də danışığa qoşulanda onları tanış edir
      const to = Number.isInteger(m.to) ? room.seats[m.to] : null;
      if (seat.voice && to && to !== seat && to.voice && m.data && typeof m.data === 'object') send(to.ws, { t: 'rtc', from: i, data: m.data });
    } else if (m.t === 'rematch') {
      if (room.g.phase === 'over') { room.votes.add(seat); countVotes(room); }
    }
  }

  wss.on('connection', ws => {
    ws.alive = true; ws.tokens = 60; ws.at = Date.now(); ws.dropped = 0;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('message', data => {
      ws.alive = true;
      const now = Date.now();
      ws.tokens = Math.min(60, ws.tokens + (now - ws.at) * 0.03); ws.at = now;
      if (ws.tokens < 1) { if (++ws.dropped > 300) ws.terminate(); return; }
      ws.tokens--;
      if (data.length > MAX_RTC) return;
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (m && typeof m === 'object' && typeof m.t === 'string' && (data.length <= MAX_MESSAGE || m.t === 'rtc')) handle(ws, m);
    });
    ws.on('close', () => {
      const seat = ws.seat;
      if (!seat || seat.ws !== ws) return;
      seat.ws = null; ws.seat = null;
      drop(seat);
    });
  });
  const beat = setInterval(() => wss.clients.forEach(ws => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false; ws.ping();
  }), cfg.heartbeatMs);

  server.stop = () => new Promise(done => {
    clearInterval(beat);
    new Set([...seats.values()].map(s => s.room)).forEach(closeRoom);
    wss.clients.forEach(ws => ws.terminate());
    wss.close(); server.close(done);
  });
  server.stats = () => ({ seats: seats.size, rooms: rooms.size, queues: queues.size });
  return server;
}

module.exports = { createServer };
if (require.main === module) {
  const port = process.env.PORT || 8790;
  createServer().listen(port, () => console.log(`Yerli Bilyard: http://localhost:${port}`));
}
