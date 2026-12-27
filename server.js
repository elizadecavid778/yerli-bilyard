// Yerli Bilyard serveri: səhifəni verir, oyunçuları cütləşdirir, gedişləri ötürür.
// Əlavə paket tələb etmir. İşə salmaq: node server.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 8790;
const MAX_PLAYERS = 500;
const players = new Map(); // gizli id -> oyunçu
const rooms = new Map();   // otaq kodu -> dolmağı gözləyən otaq
const waiting = {};        // oyunçu sayı -> təsadüfi rəqib gözləyən otaq

const send = (p, msg) => p.res.write(`data: ${JSON.stringify(msg)}\n\n`);

function newCode() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 5 }, () => abc[crypto.randomInt(abc.length)]).join(''); } while (rooms.has(code));
  return code;
}
function enter(room, p) {
  p.room = room;
  room.members.push(p);
  if (room.members.length < room.size) {
    room.members.forEach(m => send(m, { t: 'wait', count: room.members.length, size: room.size, code: room.code }));
    return;
  }
  // Otaq doldu: artıq heç kim qoşula bilməz
  room.started = true;
  if (room.code) rooms.delete(room.code);
  if (waiting[room.size] === room) delete waiting[room.size];
  room.members.forEach((m, i) => { m.seat = i; send(m, { t: 'matched', you: i, size: room.size }); });
}
function leave(p) {
  if (!players.delete(p.id)) return;
  const room = p.room;
  if (!room) return;
  p.room = null;
  room.members.splice(room.members.indexOf(p), 1);
  if (room.started) {
    // Oyun başlayandan sonra biri çıxsa, partiya bitir
    room.members.forEach(m => { m.room = null; send(m, { t: 'left' }); });
    room.members.length = 0;
  } else if (room.members.length) {
    room.members.forEach(m => send(m, { t: 'wait', count: room.members.length, size: room.size, code: room.code }));
  } else {
    if (room.code) rooms.delete(room.code);
    if (waiting[room.size] === room) delete waiting[room.size];
  }
}

function events(req, res, q) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
  const p = { id: crypto.randomUUID(), res, room: null, seat: 0, count: 0, since: 0 };
  if (players.size >= MAX_PLAYERS) { send(p, { t: 'error', text: 'Server doludur, bir az sonra yoxla.' }); return res.end(); }
  players.set(p.id, p);
  req.on('close', () => leave(p));
  send(p, { t: 'hello', id: p.id });

  const mode = q.get('mode');
  const size = q.get('size') === '4' ? 4 : 2;
  if (mode === 'random') {
    waiting[size] = waiting[size] || { size, members: [], code: '', started: false };
    enter(waiting[size], p);
  } else if (mode === 'create') {
    const room = { size, members: [], code: newCode(), started: false };
    rooms.set(room.code, room);
    enter(room, p);
  } else {
    const room = rooms.get(String(q.get('code') || '').toUpperCase());
    if (!room) { send(p, { t: 'error', text: 'Belə otaq tapılmadı və ya artıq doludur.' }); return res.end(); }
    enter(room, p);
  }
}

function relay(req, res, q) {
  const p = players.get(q.get('id'));
  const done = status => { res.writeHead(status); res.end(); };
  if (!p) return done(404);
  const now = Date.now();
  if (now - p.since > 1000) { p.since = now; p.count = 0; }
  if (++p.count > 60) return done(429);
  let body = '';
  req.on('data', chunk => {
    body += chunk;
    if (body.length > 4096) req.destroy();
  });
  req.on('end', () => {
    let msg;
    try { msg = JSON.parse(body); } catch { return done(400); }
    // Rəqibin mesajı "m" içinə qoyulur ki, server mesajı kimi görünməsin
    if (p.room && p.room.started) p.room.members.forEach(m => { if (m !== p) send(m, { t: 'peer', from: p.seat, m: msg }); });
    done(204);
  });
}

const STATIC = {
  '/manifest.webmanifest': 'application/manifest+json',
  '/sw.js': 'text/javascript',
  '/icon-180.png': 'image/png',
  '/icon-192.png': 'image/png',
  '/icon-512.png': 'image/png'
};

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET' && url.pathname === '/events') return events(req, res, url.searchParams);
  if (req.method === 'POST' && url.pathname === '/send') return relay(req, res, url.searchParams);
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
  }
  if (req.method === 'GET' && Object.hasOwn(STATIC, url.pathname)) {
    res.writeHead(200, { 'Content-Type': STATIC[url.pathname], 'Cache-Control': 'no-cache' });
    return fs.createReadStream(path.join(__dirname, url.pathname.slice(1))).pipe(res);
  }
  res.writeHead(404); res.end();
}).listen(PORT, () => console.log(`Yerli Bilyard: http://localhost:${PORT}`));

// Proksilər boş bağlantını kəsməsin
setInterval(() => players.forEach(p => p.res.write(': ping\n\n')), 20000);
