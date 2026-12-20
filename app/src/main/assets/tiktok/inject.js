/* Nexora - pembaca live TikTok (web) v4.
 * Mengenali baris chat lewat 2 cara: (1) selector data-e2e/kelas yang dikenal, (2) otomatis: mencari daftar pesan
 * di sisi kanan halaman dan membaca setiap barisnya. Jenis: chat, gift, join, like, follow, share.
 * Jika TikTok mengubah web-nya, isi selector di Pengaturan > Lanjutan atau lihat "Diagnosa pembaca". */
(function () {
  'use strict';
  if (window.__nxTT) return;
  window.__nxTT = { ver: 4 };
  var B = window.NexoraTT;
  var CFG = window.__NX_CFG || {};
  if (!B) return;
  var NOLAYOUT = !!window.__NX_NOLAYOUT;

  var CHAT = ['[data-e2e="chat-message"]', '[data-e2e="live-chat-message"]', '[class*="DivChatMessage"]', '[class*="ChatMessage"]'];
  var SYS = ['[data-e2e="social-message"]', '[data-e2e="gift-message"]', '[data-e2e="member-message"]', '[data-e2e="like-message"]',
    '[class*="DivSocialMessage"]', '[class*="DivGiftMessage"]', '[class*="DivMemberMessage"]', '[class*="SocialMessage"]'];
  if (CFG.chat) CHAT.unshift(CFG.chat);
  if (CFG.gift) SYS.unshift(CFG.gift);
  var NAME = '[data-e2e="message-owner-name"],[data-e2e="chat-message-owner-name"],[data-e2e*="owner-name"],[class*="SpanUserName"],[class*="DivUserName"],[class*="UserName"],[class*="Nickname"]';
  var BODY = '[data-e2e="chat-message-text"],[data-e2e="message-text"],[data-e2e="social-message-text"],[class*="DivComment"],[class*="SpanContent"]';

  var VERB = '(?:has joined|joined|telah bergabung|bergabung|liked|menyukai|menekan suka|sent likes|followed|started following|mengikuti|shared|membagikan|sent|sends|mengirim(?:kan)?|gave|memberikan|memberi)';
  var LINE_RE = new RegExp('^(.{1,32}?)\\s+(' + VERB + ')\\b(.*)$', 'i');
  var BODY_RE = new RegExp('^(' + VERB + ')\\b(.*)$', 'i');

  var recent = {}, ready = false, readyAt = 0, ended = false, pending = false;
  var container = null, lastFind = 0, history = [], seenRows = 0;

  function txt(n) { return ((n && (n.innerText || n.textContent)) || '').replace(/\s+/g, ' ').trim(); }
  function seen(key, ttl) {
    var n = Date.now();
    for (var k in recent) if (n - recent[k] > ttl * 3 + 600000) delete recent[k];
    if (recent[key] && n - recent[key] < ttl) return true;
    recent[key] = n;
    return false;
  }
  function all(sels) {
    var out = [];
    for (var i = 0; i < sels.length; i++) {
      try {
        var l = document.querySelectorAll(sels[i]);
        for (var j = 0; j < l.length; j++) if (out.indexOf(l[j]) < 0) out.push(l[j]);
      } catch (e) { /* selector tidak valid */ }
    }
    return out;
  }

  // ---------- cari daftar pesan otomatis ----------
  function findContainer() {
    var W = window.innerWidth || 1280, best = null, bs = 0;
    var els = document.querySelectorAll('div,ul,ol,section');
    for (var i = 0; i < els.length; i++) {
      var el = els[i], n = el.children.length;
      if (n < 3 || n > 700) continue;
      var r = el.getBoundingClientRect();
      if (!NOLAYOUT) {
        if (r.height < 120 || r.width < 80) continue;
        if (W >= 700 && (r.left < W * 0.45 || r.width > W * 0.5)) continue;
      }
      var tot = Math.min(n, 30), ok = 0;
      for (var j = 0; j < tot; j++) {
        var t = txt(el.children[n - 1 - j]);
        if (t.length >= 2 && t.length <= 300) ok++;
      }
      if (ok / tot < 0.7) continue;
      var sc = n * 10 + (NOLAYOUT ? 0 : r.height / 100);
      if (sc > bs) { bs = sc; best = el; }
    }
    return best;
  }

  // ---------- baca satu baris ----------
  function parse(el, loose) {
    var user = '', body = '', full = txt(el);
    var ne = el.querySelector(NAME), be = el.querySelector(BODY);
    if (ne) {
      user = txt(ne).replace(/^@/, '');
      body = be ? txt(be) : full;
      if (!be && full.indexOf(txt(ne)) === 0) body = full.slice(txt(ne).length).replace(/^[\s:\uFF1A]+/, '');
    } else {
      var kids = [], c = el.children;
      for (var i = 0; i < c.length; i++) { var t = txt(c[i]); if (t) kids.push(t); }
      if (kids.length >= 2 && kids[0].length <= 40) { user = kids[0].replace(/[:\uFF1A]\s*$/, '').replace(/^@/, ''); body = kids.slice(1).join(' '); }
      else {
        var lines = ((el.innerText || '').split(/\n+/)).map(function (x) { return x.trim(); }).filter(Boolean);
        if (lines.length >= 2 && lines[0].length <= 40) { user = lines[0].replace(/[:\uFF1A]\s*$/, '').replace(/^@/, ''); body = lines.slice(1).join(' '); }
        else {
          var m = full.match(/^(.{1,32}?)\s*[:\uFF1A]\s+(.+)$/);
          if (m) { user = m[1].replace(/^@/, ''); body = m[2]; }
          else if (loose) { var m2 = full.match(LINE_RE); if (m2) { user = m2[1].replace(/^@/, ''); body = (m2[2] + m2[3]).trim(); } else body = full; }
          else body = full;
        }
      }
    }
    return { user: user.trim(), body: body.trim(), full: full };
  }

  function classify(el, p, bySys) {
    var b = p.body, m = b.match(BODY_RE), hasImg = !!el.querySelector('img[src*="gift"],img[alt*="gift" i],img[class*="Gift"]');
    if (m) {
      var v = m[1].toLowerCase(), rest = (m[2] || '').trim();
      if (/join|bergabung/.test(v)) return { k: 'join', t: '', c: 1 };
      if (/like|suka|menyukai/.test(v)) { var lc = rest.match(/(\d{1,5})/); return { k: 'like', t: '', c: lc ? parseInt(lc[1], 10) : 1 }; }
      if (/follow|mengikuti/.test(v)) return { k: 'follow', t: '', c: 1 };
      if (/share|membagikan/.test(v)) return { k: 'share', t: '', c: 1 };
      if (/sent|sends|mengirim|gave|memberi/.test(v) && (bySys || hasImg || /[x\u00D7]\s*\d/.test(rest) || rest.length < 28)) {
        var name = rest.replace(/^(an?\s+|sebuah\s+)/i, ''), cnt = 1, cm = name.match(/[x\u00D7]\s*(\d{1,4})/i);
        if (cm) cnt = parseInt(cm[1], 10);
        name = name.replace(/[x\u00D7]\s*\d+.*$/i, '').replace(/\s+\d+$/, '').trim();
        var im = el.querySelector('img[alt]');
        if (im && im.alt && im.alt.length < 30 && !/avatar|profile/i.test(im.alt)) name = im.alt;
        return { k: 'gift', t: (name || 'Gift').slice(0, 40), c: cnt };
      }
    }
    if (bySys && !p.user) return null;
    return { k: 'chat', t: b, c: 1 };
  }

  function emit(kind, user, text, count) {
    history.push(kind + ':' + user + ':' + text); if (history.length > 6) history.shift();
    try { B.event(kind, user || '', text || '', count || 1); } catch (e) {}
  }

  function handle(el, bySys, silent) {
    var p = parse(el, true);
    if (!p.body && !p.user) return;
    if (p.body.length > 300) return;
    var c = classify(el, p, bySys);
    if (!c) return;
    if (c.k === 'chat' && !p.user) return;
    if (!p.user && c.k !== 'chat') return;
    var sig = c.k + '|' + p.user + '|' + c.t + '|' + c.c;
    if (el.__nxSig === sig) return;
    el.__nxSig = sig;
    var ttl = c.k === 'chat' ? 20000 : c.k === 'gift' ? 3000 : c.k === 'like' ? 25000 : 600000;
    var key = c.k + '|' + p.user + '|' + (c.k === 'chat' ? c.t : c.k === 'gift' ? c.t + '|' + c.c : '');
    if (seen(key, ttl)) return;
    seenRows++;
    if (!silent) emit(c.k, p.user, c.t, c.c);
  }

  function scan(silent) {
    var sys = all(SYS), chats = all(CHAT), i, el;
    for (i = 0; i < sys.length; i++) handle(sys[i], true, silent);
    for (i = 0; i < chats.length; i++) { el = chats[i]; if (sys.indexOf(el) < 0) handle(el, false, silent); }
    if (container && document.documentElement.contains(container)) {
      var rows = container.children;
      for (i = 0; i < rows.length; i++) {
        el = rows[i];
        if (sys.indexOf(el) >= 0 || chats.indexOf(el) >= 0) continue;
        // bungkus tunggal: turun satu tingkat
        if (el.children.length === 1 && txt(el.children[0]) === txt(el)) el = el.children[0];
        handle(el, false, silent);
      }
    }
  }

  function tick() {
    try {
      var now = Date.now();
      if ((!container || !document.documentElement.contains(container)) && now - lastFind > 3000) {
        lastFind = now; container = findContainer();
      }
      var found = container || all(CHAT).length || all(SYS).length;
      if (found && !ready) {
        ready = true; readyAt = now + 2500;
        B.status('connected', 'Terhubung ke chat live');
      }
      if (ready) scan(now < readyAt);
    } catch (e) {}
  }
  function sched() { if (pending) return; pending = true; setTimeout(function () { pending = false; tick(); }, 150); }

  try { new MutationObserver(sched).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
  setInterval(tick, 1200);

  setInterval(function () {
    var v = document.querySelectorAll('video,audio');
    for (var i = 0; i < v.length; i++) { try { v[i].muted = true; v[i].volume = 0; v[i].pause(); } catch (e) {} }
  }, 1500);
  setInterval(function () {
    var m = document.querySelector('meta[name=viewport]');
    if (m && m.getAttribute('content') !== 'width=1280') m.setAttribute('content', 'width=1280');
  }, 4000);
  setInterval(function () {
    if (ended) return;
    var t = ((document.body && document.body.innerText) || '').slice(0, 30000).toLowerCase();
    if (/live has ended|live ended|live telah berakhir|live sudah berakhir|sedang tidak live|isn.t live|not currently live/.test(t)) {
      ended = true; B.status('ended', 'Live sedang tidak berlangsung atau sudah berakhir.');
    }
  }, 6000);

  // diagnosa untuk layar Pengaturan
  setInterval(function () {
    try {
      var tags = {}, els = document.querySelectorAll('[data-e2e]'), names = [];
      for (var i = 0; i < els.length; i++) {
        var v = els[i].getAttribute('data-e2e');
        if (/chat|message|social|gift|like|member|comment|join|live/i.test(v) && !tags[v]) { tags[v] = 1; names.push(v); }
      }
      var t = ((document.body && document.body.innerText) || '').slice(0, 4000).toLowerCase();
      B.diag(JSON.stringify({
        lebar: window.innerWidth, wadahOtomatis: !!container, barisChat: all(CHAT).length, barisSistem: all(SYS).length,
        barisDibaca: seenRows, video: document.querySelectorAll('video').length, perluLogin: /log in to|masuk untuk|log in|login/.test(t) && !container,
        data_e2e: names.slice(0, 14), terakhir: history.slice(-4)
      }));
    } catch (e) {}
  }, 4000);
})();
