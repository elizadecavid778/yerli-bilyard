// Səviyyə, nailiyyətlər, statistika və açılan rənglər. Hamısı bu cihazda (localStorage) saxlanır.
'use strict';
const Profile = (() => {
  const KEY = 'yerli-bilyard-profil';
  const CUES = [
    { id: 'klassik', name: 'Klassik', level: 1, shaft: '#d9a860', butt: '#4a2410', tip: '#8fd0ea' },
    { id: 'qoz', name: 'Qoz ağacı', level: 2, shaft: '#b98350', butt: '#2b1509', tip: '#8fd0ea' },
    { id: 'mercan', name: 'Mərcan', level: 3, shaft: '#f0c9a0', butt: '#b3372e', tip: '#f7e3c8' },
    { id: 'firuze', name: 'Firuzə', level: 5, shaft: '#e9dcc0', butt: '#14808a', tip: '#ffd98f' },
    { id: 'qizil', name: 'Qızıl', level: 8, shaft: '#f3cf6b', butt: '#6d4a08', tip: '#ffffff' }
  ];
  const FELTS = [
    { id: 'yasil', name: 'Yaşıl', level: 1, inner: '#178a5c', outer: '#0f6b47', rail: '#0d5c3f' },
    { id: 'goy', name: 'Göy', level: 2, inner: '#2374a8', outer: '#155380', rail: '#10446a' },
    { id: 'serab', name: 'Şərab', level: 4, inner: '#94343f', outer: '#6b1f2a', rail: '#561822' },
    { id: 'boz', name: 'Boz', level: 6, inner: '#6a7480', outer: '#4a525c', rail: '#3c434b' },
    { id: 'benovse', name: 'Bənövşəyi', level: 9, inner: '#6b4a9c', outer: '#4b3175', rail: '#3d2761' }
  ];
  const ACHIEVEMENTS = [
    { id: 'win1', icon: '🏆', name: 'İlk qələbə', text: 'Bir partiya ud' },
    { id: 'double', icon: '✌️', name: 'Bir zərbə, iki top', text: 'Bir zərbədə öz topundan ikisini sal' },
    { id: 'triple', icon: '🎯', name: 'Üçlük', text: 'Bir zərbədə öz topundan üçünü sal' },
    { id: 'break', icon: '💥', name: 'Güclü başlanğıc', text: 'İlk zərbədə top sal' },
    { id: 'run4', icon: '🔥', name: 'Seriya', text: 'Dalbadal 4 zərbədə top sal' },
    { id: 'clean', icon: '✨', name: 'Təmiz oyun', text: 'Xətasız ud' },
    { id: 'hard', icon: '🧠', name: 'Ustad', text: '«Çətin» səviyyəni məğlub et' },
    { id: 'online', icon: '🌍', name: 'Dünyaya qarşı', text: 'Onlayn partiya ud' },
    { id: 'team', icon: '🤝', name: 'Komanda ruhu', text: 'Onlayn 2×2 partiya ud' },
    { id: 'arcade', icon: '⚡', name: 'Sehrbaz', text: 'Arkada partiyasını ud' },
    { id: 'pure', icon: '🧘', name: 'Bacarıqsız da olar', text: 'Arkadada bacarıq işlətmədən ud' },
    { id: 'streak3', icon: '📈', name: 'Dayanmaq olmaz', text: 'Dalbadal 3 partiya ud' },
    { id: 'pot100', icon: '🎱', name: 'Yüz top', text: 'Cəmi 100 top sal' },
    { id: 'level5', icon: '⭐', name: 'Təcrübəli', text: '5-ci səviyyəyə çat' }
  ];
  const fresh = () => ({
    xp: 0, name: '', cue: 'klassik', felt: 'yasil', volume: 70, muted: false, effects: 'on', look: 2, tutorial: false, ach: {},
    stats: { games: 0, wins: 0, onlineGames: 0, onlineWins: 0, shots: 0, scored: 0, potted: 0, fouls: 0, streak: 0, bestStreak: 0, bestRun: 0 }
  });
  let data = fresh();
  try {
    const old = JSON.parse(localStorage.getItem(KEY));
    if (old && typeof old === 'object') data = { ...data, ...old, ach: { ...old.ach }, stats: { ...data.stats, ...old.stats } };
    // Əvvəlki versiyalarda standart «Cihazın ayarı ilə» idi, indi animasiyalar açıqdır; sonrakı seçimə toxunulmur
    if (old && !old.look && data.effects === 'auto') data.effects = 'on';
  } catch { /* yaddaş bağlıdırsa, profil yalnız bu açılış üçün işləyir */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* yer yoxdur və ya bağlıdır */ } };

  // Hər səviyyə əvvəlkindən 50 XP çox tələb edir: 100, 150, 200…
  function level(xp = data.xp) {
    let lv = 1, need = 100;
    while (xp >= need) { xp -= need; lv++; need += 50; }
    return { level: lv, into: xp, need };
  }
  let game = { run: 0, fouls: 0, skills: 0 };
  const listeners = [];
  const tell = ev => listeners.forEach(f => f(ev));

  function addXp(amount) {
    const before = level().level;
    data.xp += amount;
    const after = level().level;
    if (after > before) {
      tell({ type: 'level', level: after, unlocked: [...CUES, ...FELTS].filter(i => i.level > before && i.level <= after).map(i => i.name) });
      if (after >= 5) achieve('level5');
    }
  }
  function achieve(id) {
    if (data.ach[id]) return;
    data.ach[id] = Date.now();
    tell({ type: 'achievement', item: ACHIEVEMENTS.find(a => a.id === id) });
    addXp(25);
  }
  return {
    CUES, FELTS, ACHIEVEMENTS, data, save, level,
    onEvent: f => listeners.push(f),
    cue: () => CUES.find(c => c.id === data.cue) || CUES[0],
    felt: () => FELTS.find(f => f.id === data.felt) || FELTS[0],
    startGame() { game = { run: 0, fouls: 0, skills: 0 }; },
    // own: bu zərbədə salınan öz toplarımın sayı
    shot(out, own) {
      const s = data.stats;
      s.shots++; s.potted += own; if (out.skill) game.skills++;
      if (out.foul && !out.saved) { s.fouls++; game.fouls++; }
      if (out.scored) { s.scored++; game.run++; addXp(5 * own); } else game.run = 0;
      s.bestRun = Math.max(s.bestRun, game.run);
      if (out.scored && own >= 2) achieve('double');
      if (out.scored && own >= 3) achieve('triple');
      if (out.scored && out.onBreak) achieve('break');
      if (game.run >= 4) achieve('run4');
      if (s.potted >= 100) achieve('pot100');
      save();
    },
    // Qazanılan XP-ni qaytarır
    finish({ won, online, size, arcade, level: ai }) {
      const s = data.stats, before = data.xp;
      s.games++; if (online) s.onlineGames++;
      if (won) {
        s.wins++; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak);
        if (online) s.onlineWins++;
        addXp(online ? 100 : [30, 50, 80][ai]);
        achieve('win1');
        if (!game.fouls) achieve('clean');
        if (!online && ai === 2) achieve('hard');
        if (online) achieve('online');
        if (online && size === 4) achieve('team');
        if (arcade) achieve('arcade');
        if (arcade && !game.skills) achieve('pure');
        if (s.streak >= 3) achieve('streak3');
      } else { s.streak = 0; addXp(online ? 25 : 10); }
      save();
      return data.xp - before;
    },
    tutorialDone() { if (!data.tutorial) { data.tutorial = true; addXp(20); save(); return 20; } return 0; }
  };
})();
