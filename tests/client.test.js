'use strict';
// Profil hesabı, faylların tamlığı və animasiyanın fizikaya toxunmaması
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const core = require('../core.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

function loadProfile(store = {}) {
  const box = { localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }, Date, JSON, Math, Object };
  vm.runInNewContext(read('profile.js') + ';this.Profile = Profile;', box);
  return box.Profile;
}
const out = o => ({ foul: null, saved: false, scored: false, onBreak: false, skill: null, ...o });

test('XP səviyyəyə çevrilir: 100, 150, 200', () => {
  const p = loadProfile();
  assert.equal(p.level(0).level, 1); assert.equal(p.level(99).level, 1);
  assert.equal(p.level(100).level, 2); assert.equal(p.level(249).level, 2);
  assert.equal(p.level(250).level, 3); assert.equal(p.level(450).level, 4);
});
test('bir zərbədə iki top nailiyyəti bir dəfə verilir və saxlanır', () => {
  const store = {}, p = loadProfile(store), got = [];
  p.onEvent(e => got.push(e));
  p.startGame();
  p.shot(out({ scored: true }), 2); p.shot(out({ scored: true }), 2);
  assert.equal(got.filter(e => e.type === 'achievement' && e.item.id === 'double').length, 1);
  assert.equal(p.data.xp, 25 + 20);
  assert.equal(loadProfile(store).data.xp, 45);
});
test('statistika, seriya və qələbə nailiyyətləri', () => {
  const p = loadProfile();
  for (let i = 0; i < 3; i++) { p.startGame(); p.finish({ won: true, online: false, size: 2, arcade: false, level: 2 }); }
  assert.ok(p.data.ach.win1 && p.data.ach.clean && p.data.ach.hard && p.data.ach.streak3);
  assert.ok(!p.data.ach.online);
  p.finish({ won: false, online: true, size: 2, arcade: false, level: 1 });
  assert.equal(p.data.stats.games, 4); assert.equal(p.data.stats.streak, 0); assert.equal(p.data.stats.bestStreak, 3);
});
test('xəta edən oyunçu «Təmiz oyun» almır', () => {
  const p = loadProfile();
  p.startGame(); p.shot(out({ foul: 'none' }), 0);
  p.finish({ won: true, online: false, size: 2, arcade: false, level: 0 });
  assert.ok(!p.data.ach.clean);
});
test('animasiyalar standart açıqdır, oyunçunun seçimi saxlanır', () => {
  const from = d => loadProfile({ 'yerli-bilyard-profil': JSON.stringify(d) }).data.effects;
  assert.equal(loadProfile().data.effects, 'on');
  assert.equal(from({ xp: 5, effects: 'auto', told: true }), 'on'); // köhnə standart
  assert.equal(from({ effects: 'off' }), 'off');
  assert.equal(from({ effects: 'auto', look: 2 }), 'auto'); // özü seçib
});
test('korlanmış yaddaş oyunu dayandırmır', () => {
  assert.equal(loadProfile({ 'yerli-bilyard-profil': '{pozuq' }).data.xp, 0);
});
test('oflayn siyahısındakı və səhifədəki bütün fayllar mövcuddur', () => {
  const list = eval(read('sw.js').match(/const FILES = (\[.*?\]);/s)[1]).filter(f => f !== './');
  const used = [...read('index.html').matchAll(/(?:src|href)="([\w.-]+)(?:\?v=\d+)?"/g)].map(m => m[1]);
  for (const f of [...list, ...used]) assert.ok(fs.existsSync(path.join(root, f)), f);
  for (const f of used) assert.ok(list.includes(f), 'oflayn siyahısında yoxdur: ' + f);
});
test('səhifədəki fayl versiyaları oflayn nüsxənin nömrəsi ilə eynidir', () => {
  const v = read('sw.js').match(/'bilyard-(\d+)'/)[1], html = read('index.html');
  for (const f of ['manifest.webmanifest', 'style.css', 'config.js', 'core.js', 'profile.js', 'fx.js', 'app.js', 'chat.js']) assert.ok(html.includes(`"${f}?v=${v}"`), f);
});
test('telefonda ad «Yerli Bilyard» görünür', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.name, 'Yerli Bilyard'); assert.equal(m.short_name, 'Yerli Bilyard');
  assert.ok(read('index.html').includes('name="apple-mobile-web-app-title" content="Yerli Bilyard"'));
});
test('effekt dinləyicisi fizikanın nəticəsini dəyişmir', () => {
  const a = core.createGame({ size: 2 }), b = core.clone(a);
  const s = core.cleanShot(a, { angle: 0.013, power: 1, spin: 0.4, x: a.balls[0].x, y: a.balls[0].y });
  core.beginShot(a, s); core.beginShot(b, s);
  let events = 0;
  while (!core.step(a, () => events++)) { /* səsli */ }
  while (!core.step(b)) { /* səssiz */ }
  assert.ok(events > 10);
  assert.deepEqual(a, b);
});
