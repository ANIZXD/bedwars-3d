/* Bed Wars v1.7.3 — match end returns to lobby (end screen REMATCH /
   RETURN TO LOBBY, session preserved) + v1.7.2 admin-only fly (profile.isAdmin from backend) +
   v1.7.1 mandatory-account hardening + paid perks (cosmetics/supporter, one-time packs,
   NOT a subscription, never pay-to-win) + player accounts are MANDATORY (Aniz, 2026-12-25).
   First screen is the login/signup gate: no guest play, no skip.
   Backend: aniz-backends /bedwars/* (Supabase storage; Render disk is
   ephemeral). If the backend is waking (Render cold start ~50s) the gate
   shows a clear connecting state and retries — it never falls back to
   guest. A saved token (localStorage) takes returning players straight
   in after the profile check; logout returns to the gate.
   Password is sent once over HTTPS and never stored/logged client-side. */
(function () {
  'use strict';
  /* Hardcoded hosted API: no localStorage override in shipped code —
     a bwAccountApi value must never point accounts at a fake backend. */
  var API = 'https://aniz-backends.onrender.com/bedwars';
  var token = null, profile = null;
  try { token = localStorage.getItem('bwAccountToken'); } catch (e) {}

  function lsSet(k, v) {
    try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); }
    catch (e) {}
  }
  function toast(msg) {
    if (typeof showToast === 'function') showToast(msg);
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  async function api(path, opts) {
    opts = opts || {};
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 65000) : null;
    try {
      var res = await fetch(API + path, {
        method: opts.method || 'GET',
        headers: Object.assign({ 'Content-Type': 'application/json' },
          token ? { Authorization: 'Bearer ' + token } : {}),
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: ctrl ? ctrl.signal : undefined
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || data.ok === false) {
        var err = new Error(data.error || ('Server error ' + res.status));
        err.status = res.status; err.code = data.code || null;
        throw err;
      }
      return data;
    } finally { if (timer) clearTimeout(timer); }
  }
  /* Retry only wake-up failures (network drop / 502 / 503 / 504 from a
     sleeping Render instance). Real answers (401 wrong password, 409
     username taken, 400) are returned immediately. */
  async function apiRetry(path, opts, onWait) {
    var waits = [3000, 6000, 10000, 15000];
    for (var attempt = 0; ; attempt++) {
      try { return await api(path, opts); }
      catch (e) {
        var wakeFail = !e.status || e.status === 502 || e.status === 503 ||
          e.status === 504;
        if (!wakeFail || attempt >= waits.length) throw e;
        if (onWait) onWait(attempt + 1);
        await sleep(waits[attempt]);
      }
    }
  }
  function applyProfile(p) {
    profile = p || null;
    /* v1.7.2 admin fly: buttons/chip follow the server-verified flag;
       logout or a non-admin account cuts fly immediately. */
    if (window.__bwFlySyncUI) window.__bwFlySyncUI();
    if (window.__bwLobby && window.__bwLobby.applyProfile) {
      window.__bwLobby.applyProfile(p);
    }
    renderCard(); renderPerks();
    if (p) {
      hideGate();
      var nameInput = document.getElementById('playerNameInput');
      if (nameInput) nameInput.value = p.username.slice(0, 12);
    }
  }
  async function signup(username, password, onWait) {
    var data;
    try {
      data = await apiRetry('/api/auth/signup',
        { method: 'POST', body: { username: username, password: password } },
        onWait);
    } catch (e) {
      /* If an earlier attempt created the account but its response was
         lost while the server woke, the retry sees "username taken" —
         just log in with the same credentials instead. */
      if (e.status === 409) return login(username, password, onWait);
      throw e;
    }
    token = data.token; lsSet('bwAccountToken', token);
    applyProfile(data.profile);
    return data.profile;
  }
  async function login(username, password, onWait) {
    var data = await apiRetry('/api/auth/login',
      { method: 'POST', body: { username: username, password: password } },
      onWait);
    token = data.token; lsSet('bwAccountToken', token);
    applyProfile(data.profile);
    return data.profile;
  }
  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST', body: {} }); }
    catch (e) { /* local logout regardless */ }
    token = null; lsSet('bwAccountToken', null);
    applyProfile(null);
    showGateForm('Logged out. Log in to play.');
  }
  async function refresh() {
    if (!token) { showGateForm(); warmBackend(); return null; }
    showGateConnecting('Welcome back — connecting to your account…');
    try {
      var data = await apiRetry('/api/profile', {}, function () {
        showGateConnecting('Server is waking up, please wait… ' +
          '(free server, can take up to a minute)');
      });
      applyProfile(data.profile);
      return data.profile;
    } catch (e) {
      if (e.status === 401) {
        token = null; lsSet('bwAccountToken', null);
        applyProfile(null);
        showGateForm('Session expired. Log in again to play.');
      } else {
        applyProfile(null);
        showGateError();
      }
      return null;
    }
  }
  function warmBackend() {
    /* Wake the sleeping backend while the player types. 401 is fine. */
    try { fetch(API + '/api/profile').catch(function () {}); } catch (e) {}
  }
  /* v1.7.3: silent profile refresh after a match / on lobby return —
     updates coins/stats WITHOUT showing the login gate. */
  async function refreshProfile() {
    if (!token || !profile) return null;
    var data = await api('/api/profile');
    applyProfile(data.profile);
    return data.profile;
  }
  async function buySkin(skinId) {
    var data = await api('/api/profile/buy-skin',
      { method: 'POST', body: { skinId: skinId } });
    applyProfile(data.profile);
    return data.profile;
  }
  async function claimDaily() {
    var data = await api('/api/profile/daily-claim', { method: 'POST', body: {} });
    applyProfile(data.profile);
    return data;
  }
  async function leaderboard() {
    var data = await api('/api/leaderboard');
    return data.leaderboard || [];
  }
  async function equipSkin(skinId) {
    var data = await api('/api/profile/equip-skin',
      { method: 'POST', body: { skinId: skinId } });
    applyProfile(data.profile);
    return data.profile;
  }
  /* Paid perks v1.7.0 — display catalog mirrors backend packs; the
     server-side key decides the actual grant. Cosmetics/supporter only:
     no damage/health/armour/speed, not a subscription. */
  var PERK_PACKS = [
    { id: 'starter', name: '⭐ Starter Pack', priceInr: 29,
      blurb: '600 coins + Supporter badge + gold name colour' },
    { id: 'knight', name: '👑 Royal Knight Pack', priceInr: 49,
      blurb: 'Royal Knight skin + Supporter badge + gold name colour' },
    { id: 'coins', name: '🪙 Coin Pack', priceInr: 79,
      blurb: '2,500 coins for skins (look only)' },
    { id: 'season', name: '🎟 Season Pass', priceInr: 99,
      blurb: '30-day Season Pass badge + gold name colour + 1,000 coins' }
  ];
  function perksOf(p) {
    var k = (p && p.perks) || {};
    return { supporter: !!k.supporter, nameColour: k.nameColour || null,
      royalKnight: !!k.royalKnight,
      seasonPass: k.seasonPass || { active: false, expiresAt: null },
      packs: Array.isArray(k.packs) ? k.packs : [] };
  }
  async function redeemPerkKey(key) {
    var data = await api('/api/perks/redeem',
      { method: 'POST', body: { key: key } });
    applyProfile(data.profile);
    return data;
  }
  /* Perks Buy flow: payee info from backend env (never hardcoded here).
     QR is generated on-device by qr.js from the upi:// intent. */
  async function perkPaymentInfo(packId) {
    return api('/api/perks/payment-info',
      { method: 'POST', body: { pack: packId } });
  }
  var payPanel = null;
  function closePayPanel() { if (payPanel) payPanel.style.display = 'none'; }
  function showPayPanel(pack, info) {
    if (!payPanel) {
      payPanel = document.createElement('div');
      payPanel.id = 'bwPayPanel';
      payPanel.style.cssText = 'position:fixed;inset:0;z-index:99995;display:none;' +
        'align-items:center;justify-content:center;background:rgba(2,6,16,.78);' +
        'padding:14px;box-sizing:border-box;font-family:system-ui,sans-serif';
      document.body.appendChild(payPanel);
      payPanel.addEventListener('click', function (e) {
        if (e.target === payPanel) closePayPanel();
      });
    }
    var qrHtml = '';
    try {
      qrHtml = window.__bwQr ? window.__bwQr.svg(info.upiIntent, 220) : '';
    } catch (e) { qrHtml = ''; }
    payPanel.innerHTML =
      '<div style="background:#0b1220;color:#e2e8f0;border:1px solid #2563eb;' +
      'border-radius:16px;max-width:400px;width:100%;max-height:92vh;overflow:auto;' +
      'padding:20px;text-align:center;box-sizing:border-box">' +
      '<div style="font-size:19px;font-weight:900">Buy ' + esc(info.packName) + '</div>' +
      '<div style="font-size:30px;font-weight:900;color:#f5c542;margin:4px 0 10px">₹' +
      info.amountInr + '</div>' +
      (qrHtml
        ? '<div id="bwPayQr" style="display:flex;justify-content:center;margin-bottom:10px">' +
          qrHtml + '</div>' +
          '<div style="font-size:12px;color:#94a3b8;margin-bottom:10px">' +
          'Scan with any UPI app · check the name shows as <b>' +
          esc(info.payeeName) + '</b></div>'
        : '') +
      '<div style="font-size:12px;color:#94a3b8">UPI ID</div>' +
      '<div id="bwPayUpiId" style="font-weight:800;word-break:break-all;margin-bottom:8px">' +
      esc(info.upiId) + '</div>' +
      '<div style="display:flex;gap:8px;margin-bottom:12px">' +
      '<button id="bwPayCopy" class="btn btn-secondary" style="flex:1;min-height:48px">COPY UPI ID</button>' +
      '<a id="bwPayOpen" class="btn btn-primary" style="flex:1;min-height:48px;' +
      'display:flex;align-items:center;justify-content:center;text-decoration:none" href="' +
      esc(info.upiIntent) + '">OPEN UPI APP</a></div>' +
      '<div style="font-size:13px;color:#cbd5e1;text-align:left;line-height:1.55;' +
      'background:#111c30;border-radius:12px;padding:12px;margin-bottom:12px">' +
      '<b>After paying:</b> send the payment <b>screenshot</b> + your Bed Wars ' +
      'username (<b>' + esc(profile ? profile.username : '') + '</b>) + pack name (' +
      esc(info.packName) + ') to <b>Discord @museaniz</b> or ' +
      '<b>Instagram @aniz_huss</b>. You get a single-use <b>BWPERK</b> key — ' +
      'redeem it in the Perks Shop below.</div>' +
      '<button id="bwPayClose" class="btn btn-ghost" style="width:100%;min-height:48px">CLOSE</button>' +
      '</div>';
    payPanel.style.display = 'flex';
    document.getElementById('bwPayClose').onclick = closePayPanel;
    document.getElementById('bwPayCopy').onclick = async function () {
      var btn = this;
      try {
        await navigator.clipboard.writeText(info.upiId);
        btn.textContent = 'COPIED ✓';
      } catch (e) {
        var ta = document.createElement('textarea');
        ta.value = info.upiId; document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); btn.textContent = 'COPIED ✓'; }
        catch (e2) { btn.textContent = 'COPY FAILED'; }
        ta.remove();
      }
      setTimeout(function () { btn.textContent = 'COPY UPI ID'; }, 2000);
    };
  }
  async function buyPack(pack, btn) {
    if (!profile) { toast('Log in first.'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'LOADING…'; }
    try {
      var info = await perkPaymentInfo(pack.id);
      showPayPanel(pack, info);
    } catch (e) {
      toast(e.code === 'payments-unavailable' || e.status === 404
        ? 'UPI buy is not live yet — message Discord @museaniz or Instagram @aniz_huss.'
        : (e.message || 'Could not load payment info. Try again.'));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'BUY ₹' + pack.priceInr; }
    }
  }

  /* Server-issued single-use match token: fetched when a match starts,
     required by match-result. No token = no reward (anti-farming). */
  var matchToken = null, matchTokenPromise = null;
  function beginMatch() {
    matchToken = null;
    if (!token || !profile) { matchTokenPromise = null; return null; }
    matchTokenPromise = api('/api/profile/match-token',
      { method: 'POST', body: {} })
      .then(function (d) { matchToken = d.matchToken; return matchToken; })
      .catch(function () { matchToken = null; return null; });
    return matchTokenPromise;
  }
  async function reportMatch(result) {
    if (!token || !profile) return null;
    if (matchTokenPromise) { try { await matchTokenPromise; } catch (e) {} }
    if (!matchToken) {
      toast('Match reward not saved: no server match token (offline start?)');
      return null;
    }
    var usedToken = matchToken; matchToken = null; matchTokenPromise = null;
    var data = await api('/api/profile/match-result', {
      method: 'POST',
      body: Object.assign({ matchToken: usedToken }, result)
    });
    applyProfile(data.profile);
    if (data.reward) {
      toast('+' + data.reward.coins + ' coins · +' + data.reward.xp +
        ' XP saved to ' + profile.username);
    }
    return data;
  }

  /* ---------------- mandatory account gate (first screen) ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
        "'": '&#39;' }[c];
    });
  }
  function gate() { return document.getElementById('bwGate'); }
  function gateBody() { return document.getElementById('bwGateBody'); }
  function hideGate() {
    var g = gate(); if (g) g.style.display = 'none';
    document.body.classList.remove('bw-gated');
  }
  function showGate() {
    var g = gate(); if (g) g.style.display = 'flex';
    document.body.classList.add('bw-gated');
  }
  function showGateConnecting(msg) {
    showGate();
    var b = gateBody(); if (!b) return;
    b.innerHTML =
      '<div style="font-size:34px;margin-bottom:10px">⏳</div>' +
      '<div id="bwGateMsg" style="color:#cbd5e1;font-weight:700">' +
      esc(msg) + '</div>' +
      '<div style="margin-top:8px;font-size:12px;color:#94a3b8">' +
      'An account is required to play Bed Wars.</div>';
  }
  function showGateError() {
    showGate();
    var b = gateBody(); if (!b) return;
    b.innerHTML =
      '<div style="font-size:34px;margin-bottom:10px">⚠️</div>' +
      '<div style="color:#f87171;font-weight:700;margin-bottom:6px">' +
      'Could not reach the account server.</div>' +
      '<div style="font-size:12px;color:#94a3b8;margin-bottom:14px">' +
      'Check your internet, then try again. The server can take up to ' +
      'a minute to wake.</div>' +
      '<button id="bwGateRetry" class="btn btn-primary" ' +
      'style="width:100%;margin-bottom:8px">RETRY</button>' +
      '<button id="bwGateSwitch" class="btn btn-ghost" ' +
      'style="width:100%">USE A DIFFERENT ACCOUNT</button>';
    document.getElementById('bwGateRetry').onclick = function () { refresh(); };
    document.getElementById('bwGateSwitch').onclick = function () {
      token = null; lsSet('bwAccountToken', null);
      showGateForm(); warmBackend();
    };
  }
  function showGateForm(note) {
    showGate();
    var b = gateBody(); if (!b) return;
    b.innerHTML =
      '<div class="section-title" style="text-align:center">' +
      '👤 LOG IN TO PLAY</div>' +
      '<input type="text" id="bwGateUser" class="styled-input" ' +
      'placeholder="Username (3-16, letters/numbers/_)" maxlength="16" ' +
      'autocomplete="username" style="margin-bottom:8px;width:100%">' +
      '<div style="position:relative;margin-bottom:10px">' +
      '<input type="password" id="bwGatePass" class="styled-input" ' +
      'placeholder="Password (8+ chars)" maxlength="128" ' +
      'autocomplete="current-password" ' +
      'style="width:100%;box-sizing:border-box;padding-right:56px">' +
      '<button type="button" id="bwGatePassEye" aria-label="Show password" ' +
      'aria-pressed="false" title="Show password" ' +
      'style="position:absolute;right:6px;top:50%;transform:translateY(-50%);' +
      'width:44px;height:44px;display:flex;align-items:center;justify-content:center;' +
      'background:#1f2937;border:1px solid #334155;border-radius:8px;' +
      'color:#cbd5e1;cursor:pointer;padding:0"></button></div>' +
      '<div class="btn-row" style="gap:8px;display:flex">' +
      '<button id="bwGateLogin" class="btn btn-primary" style="flex:1">' +
      'LOG IN</button>' +
      '<button id="bwGateSignup" class="btn btn-secondary" style="flex:1">' +
      'CREATE ACCOUNT</button></div>' +
      '<div id="bwGateMsg" style="margin-top:10px;font-size:12px;' +
      'color:#94a3b8;text-align:center">' +
      esc(note || 'An account is required to play. Your coins, skins ' +
        'and stats are saved to it.') + '</div>';
    var msg = document.getElementById('bwGateMsg');
    var busy = false;
    var run = function (fn, label) {
      return async function () {
        if (busy) return;
        var u = document.getElementById('bwGateUser').value.trim();
        var p = document.getElementById('bwGatePass').value;
        if (!/^[A-Za-z0-9_]{3,16}$/.test(u)) {
          msg.textContent = 'Username: 3-16 letters, numbers or _.';
          msg.style.color = '#f87171'; return;
        }
        if (p.length < 8) {
          msg.textContent = 'Password must be at least 8 characters.';
          msg.style.color = '#f87171'; return;
        }
        busy = true;
        document.getElementById('bwGateLogin').disabled = true;
        document.getElementById('bwGateSignup').disabled = true;
        var started = Date.now();
        var tick = setInterval(function () {
          var s = Math.round((Date.now() - started) / 1000);
          msg.textContent = label + '… ' + s + 's' +
            (s >= 5 ? ' (server waking up, up to ~1 min)' : '');
        }, 1000);
        msg.style.color = '#94a3b8';
        msg.textContent = label + '…';
        try {
          var prof = await fn(u, p, function () {});
          clearInterval(tick);
          toast('Welcome, ' + prof.username + '! 🪙 ' + prof.coins);
        } catch (e) {
          clearInterval(tick);
          busy = false;
          var lb = document.getElementById('bwGateLogin');
          var sb = document.getElementById('bwGateSignup');
          if (lb) lb.disabled = false;
          if (sb) sb.disabled = false;
          msg.textContent = (!e.status || e.status >= 502)
            ? 'Could not reach the account server. Check internet and try again.'
            : (e.message || 'Something went wrong. Try again.');
          msg.style.color = '#f87171';
        }
      };
    };
    document.getElementById('bwGateLogin').onclick = run(login, 'Logging in');
    document.getElementById('bwGateSignup').onclick =
      run(signup, 'Creating account');
    var pass = document.getElementById('bwGatePass');
    pass.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') run(login, 'Logging in')();
      ev.stopPropagation();
    });
    /* Eye toggle (Aniz): see what he typed, fix typos before logging in. */
    var eyeBtn = document.getElementById('bwGatePassEye');
    var EYE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/>' +
      '<circle cx="12" cy="12" r="3"/></svg>';
    var EYE_OFF = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M9.9 4.24A9.5 9.5 0 0 1 12 4c6.5 0 10 8 10 8a13.2 13.2 0 0 1-1.67 2.68"/>' +
      '<path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.39-1.61"/>' +
      '<line x1="2" y1="2" x2="22" y2="22"/>' +
      '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/></svg>';
    function paintEye() {
      var shown = pass.type === 'text';
      eyeBtn.innerHTML = shown ? EYE_OFF : EYE;
      eyeBtn.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
      eyeBtn.setAttribute('aria-pressed', shown ? 'true' : 'false');
      eyeBtn.title = shown ? 'Hide password' : 'Show password';
    }
    paintEye();
    eyeBtn.addEventListener('click', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      pass.type = pass.type === 'password' ? 'text' : 'password';
      paintEye();
      pass.focus();
      try { pass.setSelectionRange(pass.value.length, pass.value.length); } catch (e) {}
    });
    document.getElementById('bwGateUser').addEventListener('keydown',
      function (ev) { ev.stopPropagation(); });
  }

  /* ---------------- hub profile card (logged-in only) ---------------- */
  var card = null;
  function renderCard() {
    if (!card) return;
    if (!profile) { card.style.display = 'none'; card.innerHTML = ''; return; }
    card.style.display = '';
    var kd = profile.deaths ? (profile.kills / profile.deaths).toFixed(2)
      : String(profile.kills);
    var perks = perksOf(profile);
    var badge = (profile.isAdmin ? ' 🛡 ADMIN' : '') +
      (perks.seasonPass.active ? ' 🎟 SEASON PASS'
      : perks.supporter ? ' ⭐ SUPPORTER' : '');
    var nameHtml = '<span' + (perks.nameColour === 'gold'
      ? ' style="color:#f5c542"' : '') + '>' + esc(profile.username) + '</span>';
    var nameInput = document.getElementById('playerNameInput');
    if (nameInput) nameInput.style.color =
      perks.nameColour === 'gold' ? '#f5c542' : '';
    card.innerHTML =
      '<div class="section-title">👤 ' + nameHtml +
      ' · LV ' + profile.level + badge + '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;' +
      'text-align:center;font-size:12px;color:#cbd5e1;margin-bottom:10px">' +
      '<div>🪙<br><b style="color:#f5c542">' + profile.coins + '</b> coins</div>' +
      '<div>🏆<br><b>' + profile.wins + '</b> wins / ' + profile.games + '</div>' +
      '<div>⚔<br><b>' + profile.kills + '</b> kills · K/D ' + kd + '</div>' +
      '<div>💀<br><b>' + profile.deaths + '</b> deaths</div>' +
      '<div>✨<br><b>' + profile.xp + '</b> XP</div>' +
      '<div>👕<br><b>' + esc(profile.equippedSkin) + '</b></div></div>' +
      (profile.isAdmin
        ? '<div style="font-size:12px;color:#93c5fd;margin-bottom:10px">' +
          '🕊 Admin fly: press <b>F</b> in lobby/match · Space up · ' +
          'Shift down (mobile: FLY / UP / DOWN buttons)</div>'
        : '') +
      '<button id="bwLogoutBtn" class="btn btn-ghost" style="width:100%">LOG OUT</button>';
    document.getElementById('bwLogoutBtn').onclick = logout;
  }
  var perksCard = null;
  function renderPerks() {
    if (!perksCard) return;
    if (!profile) { perksCard.style.display = 'none'; perksCard.innerHTML = ''; return; }
    perksCard.style.display = '';
    var perks = perksOf(profile);
    var rows = PERK_PACKS.map(function (pack) {
      var owned = perks.packs.indexOf(pack.id) >= 0 ||
        (pack.id === 'knight' && perks.royalKnight && perks.supporter) ||
        (pack.id === 'season' && perks.seasonPass.active);
      var state = owned
        ? '<b style="color:#4ade80">UNLOCKED ✓</b>'
        : '<button class="btn btn-primary bwBuyBtn" data-pack="' + pack.id +
          '" style="min-height:44px;padding:9px 14px;font-weight:900">BUY ₹' +
          pack.priceInr + '</button>';
      var extra = pack.id === 'season' && perks.seasonPass.active &&
          perks.seasonPass.expiresAt
        ? '<div style="font-size:11px;color:#94a3b8">Active until ' +
          esc(String(perks.seasonPass.expiresAt).slice(0, 10)) + '</div>' : '';
      return '<div style="display:flex;justify-content:space-between;gap:10px;' +
        'padding:9px 10px;border:1px solid rgba(148,163,184,.3);' +
        'border-radius:12px;margin-bottom:8px;text-align:left">' +
        '<div><b>' + pack.name + '</b>' +
        '<div style="font-size:12px;color:#cbd5e1">' + pack.blurb + '</div>' +
        extra + '</div><div style="white-space:nowrap">' + state + '</div></div>';
    }).join('');
    perksCard.innerHTML =
      '<div class="section-title">🛒 PERKS SHOP</div>' +
      '<div style="font-size:12px;color:#94a3b8;margin-bottom:10px">' +
      'One-time packs · cosmetics & supporter only · ' +
      '<b>no pay-to-win</b> · not a subscription</div>' + rows +
      '<div style="font-size:12px;color:#cbd5e1;margin:10px 0;text-align:left">' +
      'How to buy: tap <b>BUY</b>, pay by <b>UPI</b> (QR / UPI app), then message ' +
      '<b>Discord @museaniz</b> or <b>Instagram @aniz_huss</b> with your ' +
      'Bed Wars username (<b>' + esc(profile.username) + '</b>) and the pack ' +
      'name. You get a single-use key — redeem it here.</div>' +
      '<input type="text" id="bwPerkKey" class="styled-input" ' +
      'placeholder="BWPERK-XXXX-XXXX-XXXX-XXXX" autocomplete="off" ' +
      'style="width:100%;margin-bottom:8px;text-transform:uppercase">' +
      '<button id="bwPerkRedeem" class="btn btn-primary" style="width:100%">' +
      'REDEEM KEY</button>' +
      '<div id="bwPerkMsg" style="margin-top:8px;font-size:12px;' +
      'color:#94a3b8;text-align:center"></div>';
    var btn = document.getElementById('bwPerkRedeem');
    var msg = document.getElementById('bwPerkMsg');
    btn.onclick = async function () {
      var key = document.getElementById('bwPerkKey').value.trim();
      if (!key) { msg.textContent = 'Enter your perk key first.';
        msg.style.color = '#f87171'; return; }
      btn.disabled = true; msg.style.color = '#94a3b8';
      msg.textContent = 'Redeeming…';
      try {
        var data = await redeemPerkKey(key);
        toast('🎉 ' + data.redeemed.name + ' unlocked!' +
          (data.redeemed.coinsCredited
            ? ' +' + data.redeemed.coinsCredited + ' coins' : ''));
        /* applyProfile already re-rendered both cards */
      } catch (e) {
        btn.disabled = false;
        msg.style.color = '#f87171';
        msg.textContent = e.code === 'perks-unavailable'
          ? 'Perks are not live yet — your key stays valid, try again soon.'
          : (e.message || 'Could not redeem. Check the key and try again.');
      }
    };
    perksCard.querySelectorAll('.bwBuyBtn').forEach(function (b) {
      b.onclick = function () {
        var pack = PERK_PACKS.filter(function (p) {
          return p.id === b.getAttribute('data-pack');
        })[0];
        if (pack) buyPack(pack, b);
      };
    });
  }
  function mount() {
    var hub = document.getElementById('hubView');
    if (!hub || document.getElementById('bwAccountCard')) return;
    card = document.createElement('div');
    card.className = 'home-card'; card.id = 'bwAccountCard';
    var nameCard = document.getElementById('nameCard');
    if (nameCard && nameCard.parentNode === hub) {
      hub.insertBefore(card, nameCard.nextSibling);
    } else hub.appendChild(card);
    perksCard = document.createElement('div');
    perksCard.className = 'home-card'; perksCard.id = 'bwPerksCard';
    hub.insertBefore(perksCard, card.nextSibling);
    renderCard(); renderPerks();
  }

  window.__bwAccount = {
    signup: signup, login: login, logout: logout, refresh: refresh,
    refreshProfile: refreshProfile,
    buySkin: buySkin, equipSkin: equipSkin, reportMatch: reportMatch,
    claimDaily: claimDaily, leaderboard: leaderboard,
    beginMatch: beginMatch,
    requireAuth: function () { return Boolean(token && profile); },
    redeemPerkKey: redeemPerkKey, perkPacks: PERK_PACKS,
    perkPaymentInfo: perkPaymentInfo, showPayPanel: showPayPanel,
    get profile() { return profile; },
    get loggedIn() { return Boolean(token && profile); },
    get isAdmin() { return Boolean(profile && profile.isAdmin === true); },
    get token() { return token && profile ? token : null; },
    api: API
  };
  mount();
  refresh();
})();
