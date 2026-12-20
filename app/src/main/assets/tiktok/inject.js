/* Nexora - pembaca komentar & gift dari halaman live TikTok (web).
 * Jika TikTok mengubah tampilan webnya, edit daftar selector di bawah
 * (atau isi "Selector chat/gift" di Pengaturan > Lanjutan tanpa build ulang). */
(function () {
  'use strict';
  if (window.__nxTT) return;
  window.__nxTT = { ver: 3 };
  var B = window.NexoraTT;
  var CFG = window.__NX_CFG || {};
  if (!B) return;

  var CHAT = ['[data-e2e="chat-message"]', '[data-e2e="live-chat-message"]', '[class*="DivChatMessage"]'];
  var GIFT = ['[data-e2e="gift-message"]', '[data-e2e="social-message"]', '[class*="DivGiftMessage"]', '[class*="DivSocialMessage"]'];
  var ROOM = ['[data-e2e="live-chat"]', '[data-e2e="chat-room"]', '[class*="DivChatRoom"]', '[class*="DivLiveChat"]'];
  if (CFG.chat) CHAT.unshift(CFG.chat);
  if (CFG.gift) GIFT.unshift(CFG.gift);

  var NAME = '[data-e2e="message-owner-name"],[data-e2e="chat-message-owner-name"],[class*="SpanUserName"],[class*="DivUserName"],[class*="UserName"]';
  var BODY = '[data-e2e="chat-message-text"],[data-e2e="message-text"],[data-e2e="social-message-text"]';
  var GIFT_RE = /\b(?:sent|sends|mengirim(?:kan)?|gave|memberikan|kirim)\s+(?:an?\s+|sebuah\s+)?(.+)/i;
  var SKIP_RE = /\b(joined|bergabung|followed|mengikuti|shared|membagikan|liked|menyukai)\b/i;

  var recent = {};
  var ready = false, readyAt = 0, ended = false, pending = false;

  function pick(sels) {
    var out = [];
    for (var i = 0; i < sels.length; i++) {
      try {
        var list = document.querySelectorAll(sels[i]);
        for (var j = 0; j < list.length; j++) if (out.indexOf(list[j]) < 0) out.push(list[j]);
      } catch (e) { /* selector tidak valid */ }
    }
    return out;
  }
  function first(sels) {
    for (var i = 0; i < sels.length; i++) {
      try { var el = document.querySelector(sels[i]); if (el) return el; } catch (e) {}
    }
    return null;
  }
  function txt(n) { return ((n && (n.innerText || n.textContent)) || '').replace(/\s+/g, ' ').trim(); }
  function seen(key, ttl) {
    var n = Date.now();
    for (var k in recent) if (n - recent[k] > ttl * 3) delete recent[k];
    if (recent[key] && n - recent[key] < ttl) return true;
    recent[key] = n;
    return false;
  }

  function parse(el) {
    var nameEl = el.querySelector(NAME);
    var user = txt(nameEl).replace(/^@/, '');
    var full = txt(el);
    var bodyEl = el.querySelector(BODY);
    var body = bodyEl ? txt(bodyEl) : full;
    if (!bodyEl && user && full.indexOf(user) === 0) body = full.slice(user.length).replace(/^[\s:\uFF1A]+/, '');
    if (!user) {
      var m = full.match(/^(.{1,30}?)[:\uFF1A]\s+(.+)$/);
      if (m) { user = m[1].replace(/^@/, ''); body = m[2]; }
    }
    return { user: user, body: body.trim(), full: full };
  }

  function giftInfo(el, p) {
    var m = p.body.match(GIFT_RE) || p.full.match(GIFT_RE);
    var name = m ? m[1] : p.body;
    var count = 1;
    var c = name.match(/[x\u00D7]\s*(\d{1,4})/i);
    if (c) count = parseInt(c[1], 10);
    name = name.replace(/[x\u00D7]\s*\d+.*$/i, '').replace(/\s+\d+$/, '').trim();
    var im = el.querySelector('img[alt]');
    if (im && im.alt && im.alt.length < 30 && !/avatar|profile/i.test(im.alt)) name = im.alt;
    if (!name) name = 'Gift';
    return { name: name.slice(0, 40), count: count };
  }

  function scan(silent) {
    var gifts = pick(GIFT), chats = pick(CHAT), i, el, p;
    for (i = 0; i < gifts.length; i++) {
      el = gifts[i]; p = parse(el);
      if (!p.user || !p.body) continue;
      var isGift = GIFT_RE.test(p.body) || !!el.querySelector('img[src*="gift"],img[alt*="gift" i]');
      if (!isGift || (SKIP_RE.test(p.body) && !/(sent|mengirim|gave|memberikan)/i.test(p.body))) continue;
      var g = giftInfo(el, p);
      if (seen('g|' + p.user + '|' + g.name + '|' + g.count, 3000)) continue;
      if (!silent) { try { B.gift(p.user, g.name, g.count); } catch (e) {} }
    }
    for (i = 0; i < chats.length; i++) {
      el = chats[i];
      if (gifts.indexOf(el) >= 0) continue;
      p = parse(el);
      if (!p.user || !p.body || p.body.length > 300) continue;
      if (seen('c|' + p.user + '|' + p.body, 20000)) continue;
      if (!silent) { try { B.chat(p.user, p.body); } catch (e) {} }
    }
  }

  function tick() {
    try {
      var room = first(ROOM) || first(CHAT);
      if (room && !ready) {
        ready = true;
        readyAt = Date.now() + 2500;
        B.status('connected', 'Terhubung ke chat live');
      }
      if (ready) scan(Date.now() < readyAt);
    } catch (e) {}
  }
  function sched() {
    if (pending) return;
    pending = true;
    setTimeout(function () { pending = false; tick(); }, 150);
  }

  try {
    new MutationObserver(sched).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(tick, 1200);

  // Matikan suara & video agar hemat baterai/kuota (chat tetap berjalan).
  setInterval(function () {
    var v = document.querySelectorAll('video,audio');
    for (var i = 0; i < v.length; i++) { try { v[i].muted = true; v[i].volume = 0; v[i].pause(); } catch (e) {} }
  }, 1500);

  // Pertahankan tata letak desktop.
  setInterval(function () {
    var m = document.querySelector('meta[name=viewport]');
    if (m && m.getAttribute('content') !== 'width=1280') m.setAttribute('content', 'width=1280');
  }, 4000);

  // Deteksi live berakhir / tidak live.
  setInterval(function () {
    if (ended) return;
    var t = ((document.body && document.body.innerText) || '').slice(0, 30000).toLowerCase();
    if (/live has ended|live ended|live telah berakhir|live sudah berakhir|sedang tidak live|isn.t live|not currently live/.test(t)) {
      ended = true;
      B.status('ended', 'Live sedang tidak berlangsung atau sudah berakhir.');
    }
  }, 6000);
})();
