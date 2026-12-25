/* Bed Wars 3D v1.6.1 — player accounts are MANDATORY (Aniz, 2026-12-25).
   First screen is the login/signup gate: no guest play, no skip.
   Backend: aniz-backends /bedwars/* (Supabase storage; Render disk is
   ephemeral). If the backend is waking (Render cold start ~50s) the gate
   shows a clear connecting state and retries — it never falls back to
   guest. A saved token (localStorage) takes returning players straight
   in after the profile check; logout returns to the gate.
   Password is sent once over HTTPS and never stored/logged client-side. */
(function () {
  'use strict';
  var API = (function () {
    try {
      var override = localStorage.getItem('bwAccountApi');
      if (override) return override.replace(/\/+$/, '');
    } catch (e) {}
    return 'https://aniz-backends.onrender.com/bedwars';
  })();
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
    if (window.__bwLobby && window.__bwLobby.applyProfile) {
      window.__bwLobby.applyProfile(p);
    }
    renderCard();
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
  async function buySkin(skinId) {
    var data = await api('/api/profile/buy-skin',
      { method: 'POST', body: { skinId: skinId } });
    applyProfile(data.profile);
    return data.profile;
  }
  async function equipSkin(skinId) {
    var data = await api('/api/profile/equip-skin',
      { method: 'POST', body: { skinId: skinId } });
    applyProfile(data.profile);
    return data.profile;
  }
  var matchSeq = 0;
  async function reportMatch(result) {
    if (!token || !profile) return null;
    matchSeq++;
    var matchId = 'm-' + Date.now().toString(36) + '-' + matchSeq + '-' +
      Math.random().toString(36).slice(2, 10);
    var data = await api('/api/profile/match-result', {
      method: 'POST',
      body: Object.assign({ matchId: matchId }, result)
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
      'An account is required to play Bed Wars 3D.</div>';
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
      '<input type="password" id="bwGatePass" class="styled-input" ' +
      'placeholder="Password (8+ chars)" maxlength="128" ' +
      'autocomplete="current-password" style="margin-bottom:10px;width:100%">' +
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
    card.innerHTML =
      '<div class="section-title">👤 ' + esc(profile.username) +
      ' · LV ' + profile.level + '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;' +
      'text-align:center;font-size:12px;color:#cbd5e1;margin-bottom:10px">' +
      '<div>🪙<br><b style="color:#f5c542">' + profile.coins + '</b> coins</div>' +
      '<div>🏆<br><b>' + profile.wins + '</b> wins / ' + profile.games + '</div>' +
      '<div>⚔<br><b>' + profile.kills + '</b> kills · K/D ' + kd + '</div>' +
      '<div>💀<br><b>' + profile.deaths + '</b> deaths</div>' +
      '<div>✨<br><b>' + profile.xp + '</b> XP</div>' +
      '<div>👕<br><b>' + esc(profile.equippedSkin) + '</b></div></div>' +
      '<button id="bwLogoutBtn" class="btn btn-ghost" style="width:100%">LOG OUT</button>';
    document.getElementById('bwLogoutBtn').onclick = logout;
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
    renderCard();
  }

  window.__bwAccount = {
    signup: signup, login: login, logout: logout, refresh: refresh,
    buySkin: buySkin, equipSkin: equipSkin, reportMatch: reportMatch,
    get profile() { return profile; },
    get loggedIn() { return Boolean(token && profile); },
    api: API
  };
  mount();
  refresh();
})();
