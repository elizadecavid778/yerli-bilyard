// Yerli Bilyard: rəqiblə yazışma və səsli danışıq. app.js-dən sonra yüklənir (net, netSend, warn oradadır).
'use strict';
const Chat = (() => {
  const QUICK = ['Salam! 👋', 'Uğurlar!', 'Əla zərbə! 👏', 'Bəxtin gətirdi 😄', 'Təşəkkürlər!', 'Tələsmə, düşün', 'Bir də oynayaq?', 'Yaxşı oyun idi 🤝', '😂', '😮', '🔥', '🎱'];
  let unread = 0, muted = false, sentAt = 0;
  const call = { on: false, busy: false, stream: null, micOff: false, ignored: false, seats: [], peers: new Map() };
  const myIndex = () => net.phase === 'lobby' && net.lobby ? net.lobby.you : net.you;
  const others = () => (net.phase === 'play' ? net.names.filter(p => !p.ai) : net.lobby ? net.lobby.players : [])
    .filter((p, i, all) => net.phase === 'play' ? net.names.indexOf(p) !== net.you : i !== net.lobby.you);
  const canWrite = () => net.live && (net.phase === 'play' || (net.phase === 'lobby' && !!net.lobby && !!net.lobby.code));

  /* ---------- Yazışma ---------- */
  function addLine(m) {
    const row = document.createElement('div'), text = document.createElement('span'), time = document.createElement('time');
    row.className = 'line' + (m.me ? ' me' : '');
    if (!m.me) { const b = document.createElement('b'); b.textContent = m.name; row.appendChild(b); }
    text.textContent = m.text || QUICK[m.i] || '';
    time.textContent = new Date(m.at).toTimeString().slice(0, 5);
    row.append(text, time);
    $('lines').appendChild(row);
    while ($('lines').children.length > 200) $('lines').firstChild.remove();
    $('lines').scrollTop = $('lines').scrollHeight;
  }
  function badge() {
    for (const el of [$('unread'), $('unreadPlay')]) { el.textContent = unread > 9 ? '9+' : unread; el.hidden = !unread; }
  }
  function receive(m) {
    if (m.t === 'chatlog') { $('lines').textContent = ''; m.list.forEach(addLine); return refresh(); }
    const me = m.seat === myIndex();
    if (!me && muted) return;
    addLine({ ...m, me });
    if (net.phase === 'play') bubble(m.seat, (m.text || QUICK[m.i]).slice(0, 80));
    if (!me) {
      FX.play('chat');
      if (tabName !== 'chat') { unread++; badge(); if (tabName !== 'play') toast(`💬 ${m.name}: ${(m.text || QUICK[m.i]).slice(0, 60)}`); }
    }
    refresh();
  }
  function write(m) {
    if (!canWrite() || Date.now() - sentAt < 650) return false;
    sentAt = Date.now();
    return netSend({ t: 'chat', ...m });
  }
  function opened() { unread = 0; badge(); refresh(); $('lines').scrollTop = $('lines').scrollHeight; }
  function refresh() {
    const list = others(), ok = canWrite();
    $('chatName').textContent = list.length ? list.map(p => p.name).join(', ') : 'Söhbət';
    $('chatState').textContent = !ok ? (net.phase === 'off' ? 'onlayn deyilsən' : 'qoşulur…')
      : !list.length ? 'rəqib gözlənilir' : list.every(p => p.online) ? 'onlayn' : 'əlaqə kəsilib';
    $('chatEmpty').hidden = $('lines').children.length > 0;
    $('chatHint').textContent = ok ? 'Hələ mesaj yoxdur. Salam yaz!' : 'Rəqiblə yazışmaq və danışmaq üçün onlayn oyuna qoşul.';
    $('chatGo').hidden = net.phase !== 'off';
    $('text').disabled = $('send').disabled = !ok; $('quickWords').hidden = !ok;
    $('callStart').disabled = !(ok && net.phase === 'play' && list.length) || call.on || call.busy;
    $('hush').hidden = net.phase === 'off';
    $('hush').textContent = muted ? '🔕' : '🔔';
    $('hush').title = muted ? 'Mesajları və zəngləri göstər' : 'Mesajları və zəngləri gizlət';
    callBar();
  }

  /* ---------- Səsli danışıq (WebRTC, birbaşa oyunçular arasında) ---------- */
  function callBar() {
    const rest = call.seats.filter(s => s !== net.you), who = rest.map(s => net.names[s] ? net.names[s].name : '').join(', ');
    const ringing = !call.on && !call.busy && rest.length > 0 && !call.ignored && !muted;
    $('callBar').hidden = !(call.on || call.busy || ringing);
    $('callBar').classList.toggle('ring', ringing);
    document.body.classList.toggle('call', !$('callBar').hidden);
    const states = [...call.peers.values()].map(p => p.pc.connectionState);
    $('callText').textContent = ringing ? `📞 ${who} səni danışığa çağırır`
      : call.busy ? 'Mikrofon açılır…' : !rest.length ? '📞 Zəng gedir… rəqib gözlənilir'
      : states.includes('failed') ? `⚠ ${who}: səs qoşulmadı` : states.length && states.every(s => s === 'connected') ? `🎙️ ${who} ilə danışırsan` : `${who} qoşulur…`;
    $('callJoin').hidden = $('callNo').hidden = !ringing;
    $('callMic').hidden = $('callEnd').hidden = !call.on;
    $('callMic').textContent = call.micOff ? '🔇 Səsini aç' : '🎤 Səsini bağla';
  }
  async function join() {
    if (call.on || call.busy) return;
    if (!navigator.mediaDevices || !window.RTCPeerConnection) return warn('Bu brauzerdə və ya ünvanda mikrofon işləmir. Oyunu https linki ilə aç.');
    FX.unlock();
    call.busy = true; refresh();
    let stream = null;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { warn(e.name === 'NotFoundError' ? 'Mikrofon tapılmadı.' : 'Mikrofona icazə verilmədi. Brauzerin ayarlarında icazə ver.'); }
    call.busy = false;
    if (stream && (net.phase !== 'play' || !netSend({ t: 'voice', on: true }))) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    if (stream) Object.assign(call, { on: true, stream, micOff: false });
    refresh();
  }
  function closePeer(seat) {
    const p = call.peers.get(seat);
    if (!p) return;
    call.peers.delete(seat);
    p.pc.onconnectionstatechange = p.pc.onicecandidate = p.pc.ontrack = null;
    p.pc.close(); p.audio.srcObject = null;
  }
  function hang(tell = true) {
    if (call.on && tell) netSend({ t: 'voice', on: false });
    [...call.peers.keys()].forEach(closePeer);
    if (call.stream) call.stream.getTracks().forEach(t => t.stop());
    Object.assign(call, { on: false, stream: null, ignored: true });
    refresh();
  }
  function peer(seat) {
    closePeer(seat);
    const pc = new RTCPeerConnection({ iceServers: window.BILYARD_ICE || [] }), audio = new Audio(), p = { pc, audio, jobs: Promise.resolve() };
    call.peers.set(seat, p);
    audio.autoplay = true;
    call.stream.getTracks().forEach(t => pc.addTrack(t, call.stream));
    pc.ontrack = e => { audio.srcObject = e.streams[0]; audio.play().catch(() => {}); };
    pc.onicecandidate = e => { if (e.candidate) netSend({ t: 'rtc', to: seat, data: { ice: e.candidate.toJSON() } }); };
    pc.onconnectionstatechange = () => {
      callBar();
      if (pc.connectionState === 'failed' && net.you < seat && !p.again) { p.again = true; offer(seat, true); }
    };
    return p;
  }
  // Təklifi həmişə kiçik nömrəli oturacaq göndərir ki, ikisi eyni anda zəng etməsin
  async function offer(seat, again) {
    const p = peer(seat);
    p.again = again;
    await p.pc.setLocalDescription();
    netSend({ t: 'rtc', to: seat, data: { sdp: p.pc.localDescription } });
  }
  function voice(m) {
    const before = call.seats;
    call.seats = m.seats;
    if (!m.seats.some(s => s !== net.you)) call.ignored = false; // zəng bitib, növbətisi yenə görünür
    if (!call.on) {
      if (!muted && !call.ignored && m.seats.some(s => s !== net.you && !before.includes(s))) FX.play('turn');
      return refresh();
    }
    if (!m.seats.includes(net.you)) { // əlaqə kəsilib qayıtmışıq: səs təzədən qurulur
      [...call.peers.keys()].forEach(closePeer);
      netSend({ t: 'voice', on: true });
      return refresh();
    }
    for (const seat of [...call.peers.keys()]) if (!m.seats.includes(seat)) closePeer(seat);
    for (const seat of m.seats) if (net.you < seat && !call.peers.has(seat)) offer(seat).catch(() => {});
    refresh();
  }
  function rtc(m) {
    if (!call.on || !m.data) return;
    if (m.data.sdp && m.data.sdp.type === 'offer') peer(m.from);
    const p = call.peers.get(m.from);
    if (!p) return;
    // Məlumatlar gəldiyi sıra ilə işlənir
    p.jobs = p.jobs.then(async () => {
      if (call.peers.get(m.from) !== p) return;
      if (m.data.ice) return p.pc.addIceCandidate(m.data.ice);
      await p.pc.setRemoteDescription(m.data.sdp);
      if (m.data.sdp.type !== 'offer') return;
      await p.pc.setLocalDescription();
      netSend({ t: 'rtc', to: m.from, data: { sdp: p.pc.localDescription } });
    }).catch(() => {});
  }

  /* ---------- Düymələr ---------- */
  $('chatForm').onsubmit = e => {
    e.preventDefault();
    const text = $('text').value.trim();
    if (text && write({ text })) $('text').value = '';
  };
  QUICK.forEach((text, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = text; b.onclick = () => write({ i });
    $('quickWords').appendChild(b);
  });
  $('callStart').onclick = $('callJoin').onclick = join;
  $('callNo').onclick = () => { call.ignored = true; callBar(); };
  $('callEnd').onclick = () => hang();
  $('callMic').onclick = () => { call.micOff = !call.micOff; call.stream.getTracks().forEach(t => { t.enabled = !call.micOff; }); callBar(); };
  $('hush').onclick = () => { muted = !muted; refresh(); };
  $('chatGo').onclick = () => { if (!online()) { $('mode').value = 'online'; restart(); } tab('menu'); };

  // Onlayn oyun bitəndə və ya yenisi başlayanda
  function reset(clear) {
    hang(false); call.seats = []; call.ignored = false;
    if (clear) { $('lines').textContent = ''; unread = 0; muted = false; badge(); }
    refresh();
  }
  return { receive, voice, rtc, refresh, opened, reset, call };
})();
Chat.refresh();
boot();
