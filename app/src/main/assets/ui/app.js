(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  // Pengganti sementara saat dibuka di browser PC (tanpa aplikasi Android)
  var A = window.Android || (function () {
    var st = { apiKey: '', model: 'gemini-3.5-flash-lite', tiktokUser: '', voiceRate: 1.05, voicePitch: 0.9, persona: '', replyMode: 'smart', cooldown: 3, thankGifts: true, quality: 2, chatSelector: '', giftSelector: '', ttLogged: false, ver: 'preview' };
    var n = function () {};
    return { getSettings: function () { return JSON.stringify(st); }, saveSettings: function (j) { st = Object.assign(st, JSON.parse(j)); },
      testKey: n, listModels: n, openLogin: n, logoutTikTok: n, connectLive: n, disconnectLive: n, ask: n, speakTest: n,
      stopTalking: n, clearMemory: n, showTikTok: n, openUrl: n, startOverlay: n, stopOverlay: n, openTtsSettings: n, getDiag: function () { return ''; } };
  })();

  var OV = /[?&]overlay=1/.test(location.search);
  if (OV) document.body.classList.add('ov');
  var S = {};
  var live = { v: 'off', msg: '' }, holdErr = false, wantLive = false, retryN = 0, retryT = 0;
  var capTimer = 0, toastTimer = 0, splashTimer = 0;
  var COLORS = ['#6df4ff', '#9fe7ff', '#7ef0c8', '#b5a8ff', '#ffd27a', '#ff9fb2'];

  function toast(msg, ok) {
    var t = $('toast');
    t.textContent = msg; t.className = 'toast show' + (ok ? ' ok' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast' + (ok ? ' ok' : ''); }, ok ? 4200 : 8000);
  }

  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

  // ---------- umpan komentar & gift ----------
  var feed = $('feed');
  function trimFeed() { while (feed.children.length > 7) feed.removeChild(feed.firstChild); }
  function addMsg(user, text) {
    var row = document.createElement('div'); row.className = 'msg';
    var av = document.createElement('div'); av.className = 'av';
    av.textContent = (user || '?').charAt(0).toUpperCase();
    av.style.background = COLORS[hash(user || '') % COLORS.length];
    var b = document.createElement('div'); b.className = 'b';
    var w = document.createElement('span'); w.className = 'who'; w.textContent = user;
    b.appendChild(w); b.appendChild(document.createTextNode(text));
    row.appendChild(av); row.appendChild(b);
    feed.appendChild(row); trimFeed();
  }
  var noteTimes = [];
  function addNote(kind, user, text) {
    var now = Date.now(); noteTimes = noteTimes.filter(function (t) { return now - t < 5000; });
    if (noteTimes.length >= 3) return;
    noteTimes.push(now);
    var row = document.createElement('div'); row.className = 'msg note ' + kind;
    var b = document.createElement('div'); b.className = 'b';
    var w = document.createElement('span'); w.className = 'who'; w.textContent = user;
    b.appendChild(w); b.appendChild(document.createTextNode(text));
    row.appendChild(b); feed.appendChild(row); trimFeed();
  }
  var lastGift = { key: '', el: null, n: null, t: 0 };
  var GIFT_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="#2a1a00" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="9" width="18" height="12" rx="2"/><path d="M12 9v12M3 13h18M12 9c-2-4-6-4-6-1.5S10 9 12 9zm0 0c2-4 6-4 6-1.5S14 9 12 9z"/></svg>';
  function addGift(user, gift, count) {
    var key = user + '|' + gift, now = Date.now();
    if (lastGift.key === key && now - lastGift.t < 6000 && lastGift.el && lastGift.el.parentNode === feed) {
      lastGift.n.textContent = 'x' + count; lastGift.t = now; return;
    }
    var row = document.createElement('div'); row.className = 'msg gift';
    var av = document.createElement('div'); av.className = 'av'; av.innerHTML = GIFT_SVG;
    var b = document.createElement('div'); b.className = 'b';
    var w = document.createElement('span'); w.className = 'who'; w.textContent = user;
    var g = document.createElement('span'); g.textContent = 'mengirim ' + gift + ' ';
    var n = document.createElement('b'); n.className = 'n'; n.textContent = 'x' + count;
    b.appendChild(w); b.appendChild(g); b.appendChild(n);
    row.appendChild(av); row.appendChild(b); feed.appendChild(row); trimFeed();
    lastGift = { key: key, el: row, n: n, t: now };
  }
  function splash(user, gift, count) {
    var s = $('splash');
    $('spFrom').textContent = 'dari ' + user;
    $('spGift').textContent = gift + (count > 1 ? '  x' + count : '');
    s.classList.remove('show'); void s.offsetWidth; s.classList.add('show');
    clearTimeout(splashTimer); splashTimer = setTimeout(function () { s.classList.remove('show'); }, 2900);
  }

  // ---------- caption jawaban ----------
  var capWords = [];
  function say(text, to, ctx) {
    clearTimeout(capTimer);
    var cap = $('cap'), p = $('capText');
    p.textContent = ''; capWords = [];
    var re = /\S+/g, m;
    while ((m = re.exec(text))) {
      var sp = document.createElement('span');
      sp.textContent = m[0]; sp.dataset.s = m.index; sp.dataset.e = m.index + m[0].length;
      p.appendChild(sp); p.appendChild(document.createTextNode(' '));
      capWords.push(sp);
    }
    $('capTo').textContent = to ? 'Membalas @' + to + (ctx ? ': ' + ctx : '') : (ctx ? ctx : '');
    cap.classList.add('on');
  }
  function word(s, e) {
    var w = '', cur = null;
    for (var i = 0; i < capWords.length; i++) {
      var sp = capWords[i], ws = +sp.dataset.s;
      if (ws < s) { sp.className = 'said'; }
      else if (ws === s || (ws >= s && ws < e)) { if (!cur) { cur = sp; w = sp.textContent; sp.className = 'now'; } }
    }
    if (w) Holo.word(w);
  }
  function endSay() {
    capWords.forEach(function (sp) { sp.className = 'said'; });
    clearTimeout(capTimer);
    capTimer = setTimeout(function () { $('cap').classList.remove('on'); }, 3500);
  }

  // ---------- status TikTok ----------
  function setLive(v, msg, initial) {
    if (v === 'off' && holdErr) { holdErr = false; return; }
    live = { v: v, msg: msg || '' };
    var dot = $('ttDot'), txt = $('ttText'), btn = $('btnLive');
    dot.className = 'dot';
    if (v === 'connecting') {
      dot.classList.add('connecting'); txt.textContent = 'Menghubungkan...'; btn.textContent = 'Hentikan'; btn.className = 'live-btn busy';
    } else if (v === 'connected') {
      retryN = 0; dot.classList.add('on'); txt.textContent = S.tiktokUser ? '@' + S.tiktokUser.replace(/^@/, '') + ' live' : 'Live terhubung';
      btn.textContent = 'Hentikan'; btn.className = 'live-btn on';
    } else if (v === 'error' || v === 'ended') {
      if (wantLive) {
        retryN++;
        dot.classList.add('connecting'); txt.textContent = 'Menunggu live...'; btn.textContent = 'Hentikan'; btn.className = 'live-btn busy';
        if (retryN === 1 && msg) toast(msg + ' Nexora mencoba lagi otomatis.');
        clearTimeout(retryT);
        retryT = setTimeout(function () { if (wantLive) A.connectLive(); }, Math.min(60000, 8000 * retryN));
      } else {
        dot.classList.add('error'); txt.textContent = v === 'ended' ? 'Live tidak aktif' : 'Gagal terhubung';
        btn.textContent = 'Mulai live'; btn.className = 'live-btn'; if (msg) toast(msg);
      }
      holdErr = true; A.disconnectLive();
    } else {
      if (!initial && wantLive) { wantLive = false; clearTimeout(retryT); A.saveSettings(JSON.stringify({ autoLive: false })); S.autoLive = false; }
      txt.textContent = S.ttLogged ? 'TikTok siap' : 'TikTok belum terhubung'; btn.textContent = 'Mulai live'; btn.className = 'live-btn';
    }
  }
  function stopLive() {
    wantLive = false; clearTimeout(retryT); retryN = 0;
    A.saveSettings(JSON.stringify({ autoLive: false })); S.autoLive = false;
    A.disconnectLive();
    holdErr = false; setLive('off', '', true);
  }

  // ---------- event dari Kotlin ----------
  window.NX = {
    event: function (e) {
      switch (e.t) {
        case 'comment': addMsg(e.user, e.text); break;
        case 'gift': addGift(e.user, e.gift, e.count); splash(e.user, e.gift, e.count); Holo.gift(); break;
        case 'join': addNote('join', e.user, 'bergabung'); break;
        case 'like': addNote('like', e.user, 'menyukai live'); break;
        case 'follow': addNote('follow', e.user, 'mulai mengikuti'); break;
        case 'state': Holo.setState(e.v); break;
        case 'say': say(e.text, e.to, e.ctx); break;
        case 'word': word(e.s, e.e); break;
        case 'endsay': endSay(); break;
        case 'live': setLive(e.v, e.msg); break;
        case 'login': S.ttLogged = !!e.v; if (e.user && !$('fUser').value) { $('fUser').value = e.user; S.tiktokUser = e.user; } renderTT(); setLive(live.v, ''); if (e.v) toast('Login TikTok berhasil', true); break;
        case 'error': Holo.error(); toast(e.msg); break;
        case 'keytest': var k = $('keyMsg'); k.className = 'result ' + (e.ok ? 'ok' : 'bad'); k.textContent = e.ok ? 'Berhasil. Nexora: ' + e.msg : e.msg; if (e.ok) Holo.gift(); break;
        case 'models': fillModels(e.list); break;
        case 'overlay': S.overlay = !!e.v; renderOv(); break;
      }
    },
    back: function () { if ($('sheet').classList.contains('open')) { closeSheet(); return true; } return false; }
  };

  // ---------- pengaturan ----------
  function renderTT() {
    $('ttState').textContent = S.ttLogged ? 'Sudah login TikTok.' : 'Belum login. Login dulu supaya komentar dan gift bisa dibaca.';
    $('btnLogin').textContent = S.ttLogged ? 'Login ulang' : 'Login TikTok';
    $('btnLogout').style.display = S.ttLogged ? '' : 'none';
  }
  function renderOv() {
    $('btnOverlay').classList.toggle('on', !!S.overlay);
    $('btnOverlay2').textContent = S.overlay ? 'Tutup mode overlay' : 'Mode overlay (satu HP)';
  }
  function toggleOverlay() {
    if (S.overlay) { A.stopOverlay(); return; }
    if (!S.apiKey) { openSheet(true); return; }
    if (!$('fUser').value.trim() && !S.tiktokUser) { openSheet(false); toast('Isi username TikTok yang akan live dulu.'); return; }
    persist(); A.startOverlay();
  }
  function fillModels(list) {
    if (!list || !list.length) { toast('Daftar model kosong.'); return; }
    var dl = $('models'); dl.innerHTML = '';
    list.forEach(function (m) { var o = document.createElement('option'); o.value = m; dl.appendChild(o); });
    toast(list.length + ' model tersedia. Ketuk kolom model untuk memilih.', true);
  }
  function fillForm() {
    $('fKey').value = S.apiKey || ''; $('fModel').value = S.model || '';
    $('fUser').value = S.tiktokUser || '';
    $('fRate').value = S.voiceRate; $('oRate').textContent = (+S.voiceRate).toFixed(2);
    $('fPitch').value = S.voicePitch; $('oPitch').textContent = (+S.voicePitch).toFixed(2);
    $('fMode').value = S.replyMode; $('fCool').value = S.cooldown; $('fThanks').checked = !!S.thankGifts; $('fJoins').checked = S.greetJoins !== false; $('fLikes').checked = S.thankLikes !== false; $('fFollows').checked = S.thankFollows !== false;
    $('fPersona').value = S.persona || ''; $('fQual').value = String(S.quality);
    $('fChatSel').value = S.chatSelector || ''; $('fGiftSel').value = S.giftSelector || '';
    $('ver').textContent = 'Nexora ' + (S.ver || '') + ' - dikembangkan oleh Renzz';
    renderTT();
  }
  function collect() {
    return {
      apiKey: $('fKey').value.trim(), model: $('fModel').value.trim(),
      tiktokUser: $('fUser').value.trim().replace(/^@/, ''),
      voiceRate: parseFloat($('fRate').value), voicePitch: parseFloat($('fPitch').value),
      replyMode: $('fMode').value, cooldown: Math.max(0, Math.min(30, parseInt($('fCool').value, 10) || 0)),
      thankGifts: $('fThanks').checked, greetJoins: $('fJoins').checked, thankLikes: $('fLikes').checked, thankFollows: $('fFollows').checked, persona: $('fPersona').value.trim(),
      quality: parseInt($('fQual').value, 10), chatSelector: $('fChatSel').value.trim(), giftSelector: $('fGiftSel').value.trim()
    };
  }
  function persist() {
    var o = collect(); A.saveSettings(JSON.stringify(o));
    var q = S.quality; S = Object.assign(S, o); return q !== o.quality;
  }
  function openSheet(first) {
    fillForm(); $('intro').classList.toggle('show', !!first);
    $('keyMsg').textContent = ''; $('keyMsg').className = 'result';
    $('sheet').classList.add('open'); $('sheet').setAttribute('aria-hidden', 'false');
  }
  function closeSheet() { $('sheet').classList.remove('open'); $('sheet').setAttribute('aria-hidden', 'true'); document.activeElement && document.activeElement.blur(); }

  // ---------- init ----------
  function init() {
    try { S = JSON.parse(A.getSettings()); } catch (e) { S = {}; }
    Holo.init(OV ? Math.min(S.quality || 2, 2) : (S.quality || 2));

    var bl = $('barsL'), br = $('barsR'), bars = [];
    for (var i = 0; i < 14; i++) { var a = document.createElement('i'), b = document.createElement('i'); bl.appendChild(a); br.appendChild(b); bars.push(a, b); }
    var ph = bars.map(function (_, i) { return Math.random() * 6 + i; });
    (function loop(t) {
      var lv = Holo.level || 0;
      for (var i = 0; i < bars.length; i++) {
        var v = 0.18 + lv * (0.55 + 0.45 * Math.sin(t / 130 + ph[i])) + 0.1 * Math.sin(t / 700 + ph[i]);
        bars[i].style.width = Math.max(4, Math.min(34, 6 + v * 28)) + 'px';
      }
      requestAnimationFrame(loop);
    })(0);

    $('btnSettings').onclick = function () { openSheet(false); };
    $('btnOverlay').onclick = toggleOverlay;
    $('btnOverlay2').onclick = function () { closeSheet(); toggleOverlay(); };
    $('btnClose').onclick = closeSheet;
    $('ttPill').onclick = function () { openSheet(false); };
    $('btnSave').onclick = function () { var reload = persist(); closeSheet(); setLive(live.v, ''); toast('Pengaturan disimpan', true); if (reload) setTimeout(function () { location.reload(); }, 300); };
    $('btnShowKey').onclick = function () { var k = $('fKey'); var show = k.type === 'password'; k.type = show ? 'text' : 'password'; this.textContent = show ? 'Sembunyi' : 'Lihat'; };
    $('btnGetKey').onclick = function () { A.openUrl('https://aistudio.google.com/apikey'); };
    $('btnTest').onclick = function () { persist(); var k = $('keyMsg'); k.className = 'result'; k.textContent = 'Menghubungi Nexora...'; A.testKey(); };
    $('btnModels').onclick = function () { persist(); A.listModels(); };
    $('btnLogin').onclick = function () { persist(); A.openLogin(); };
    $('btnLogout').onclick = function () { A.logoutTikTok(); };
    $('btnView').onclick = function () { persist(); if (live.v === 'off') toast('Tekan Mulai live dulu, lalu buka halaman live.'); else { closeSheet(); A.showTikTok(true); } };
    $('btnDiag').onclick = function () {
      var o = $('diagOut'), raw = '';
      try { raw = A.getDiag(); } catch (e) {}
      o.classList.add('show');
      if (!raw) { o.textContent = 'Belum ada data. Tekan Mulai live dulu, tunggu 10 detik, lalu ketuk lagi.'; return; }
      try { var d = JSON.parse(raw); o.textContent = JSON.stringify(d, null, 1); } catch (e) { o.textContent = raw; }
    };
    $('btnTts').onclick = function () { A.openTtsSettings(); };
    $('btnVoice').onclick = function () { persist(); A.speakTest(); };
    $('btnMem').onclick = function () { A.clearMemory(); toast('Nexora melupakan percakapan sebelumnya', true); };
    $('fRate').oninput = function () { $('oRate').textContent = (+this.value).toFixed(2); };
    $('fPitch').oninput = function () { $('oPitch').textContent = (+this.value).toFixed(2); };

    $('composer').onsubmit = function (ev) {
      ev.preventDefault();
      var inp = $('askInput'), t = inp.value.trim();
      if (!t) return;
      if (!S.apiKey) { openSheet(true); return; }
      addMsg('Kamu', t); inp.value = ''; A.ask(t);
    };
    $('btnLive').onclick = function () {
      if (wantLive || live.v === 'connecting' || live.v === 'connected') { stopLive(); return; }
      if (!S.apiKey) { openSheet(true); return; }
      if (!S.tiktokUser) { openSheet(false); toast('Isi username TikTok yang sedang live.'); return; }
      wantLive = true; retryN = 0; S.autoLive = true;
      A.saveSettings(JSON.stringify({ autoLive: true }));
      A.connectLive();
    };
    $('holo').addEventListener('click', function () { document.body.classList.toggle('clean'); });

    wantLive = OV ? true : !!S.autoLive;
    setLive('off', '', true);
    renderOv();
    if (!OV && wantLive) {
      if (S.apiKey && S.tiktokUser) setTimeout(function () { if (wantLive) A.connectLive(); }, 900);
      else wantLive = false;
    }
    if (!S.apiKey && !OV) openSheet(true);
  }
  init();
})();
