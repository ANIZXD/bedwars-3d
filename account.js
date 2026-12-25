/* Bed Wars 3D v1.6.0 — player accounts (username+password).
   Backend: aniz-backends /bedwars/* (Supabase storage; Render disk is
   ephemeral). Guest play always works: if the backend is unreachable or
   not set up yet, the game stays in local guest mode with local coins.
   Token lives in localStorage; password is sent once over HTTPS to the
   backend and never stored or logged client-side. */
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
  function applyProfile(p) {
    profile = p || null;
    if (window.__bwLobby && window.__bwLobby.applyProfile) {
      window.__bwLobby.applyProfile(p);
    }
    renderCard();
    if (p) {
      var nameInput = document.getElementById('playerNameInput');
      if (nameInput && !nameInput.value) nameInput.value = p.username.slice(0, 12);
    }
  }
  async function signup(username, password) {
    var data = await api('/api/auth/signup',
      { method: 'POST', body: { username: username, password: password } });
    token = data.token; lsSet('bwAccountToken', token);
    applyProfile(data.profile);
    return data.profile;
  }
  async function login(username, password) {
    var data = await api('/api/auth/login',
      { method: 'POST', body: { username: username, password: password } });
    token = data.token; lsSet('bwAccountToken', token);
    applyProfile(data.profile);
    return data.profile;
  }
  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST', body: {} }); }
    catch (e) { /* local logout regardless */ }
    token = null; lsSet('bwAccountToken', null);
    applyProfile(null);
    toast('Logged out — guest mode');
  }
  async function refresh() {
    if (!token) { renderCard(); return null; }
    try {
      var data = await api('/api/profile');
      applyProfile(data.profile);
      return data.profile;
    } catch (e) {
      if (e.status === 401) { token = null; lsSet('bwAccountToken', null); }
      applyProfile(null); // guest mode; never block play on accounts
      return null;
    }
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

  /* ---------------- hub profile card UI ---------------- */
  var card = null;
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
        "'": '&#39;' }[c];
    });
  }
  function renderCard() {
    if (!card) return;
    if (profile) {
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
    } else {
      card.innerHTML =
        '<div class="section-title">👤 ACCOUNT (OPTIONAL)</div>' +
        '<input type="text" id="bwAccUser" class="styled-input" ' +
        'placeholder="Username (3-16)" maxlength="16" autocomplete="username" ' +
        'style="margin-bottom:8px">' +
        '<input type="password" id="bwAccPass" class="styled-input" ' +
        'placeholder="Password (8+ chars)" maxlength="128" ' +
        'autocomplete="current-password" style="margin-bottom:8px">' +
        '<div class="btn-row" style="gap:8px">' +
        '<button id="bwLoginBtn" class="btn btn-primary" style="flex:1">LOG IN</button>' +
        '<button id="bwSignupBtn" class="btn btn-secondary" style="flex:1">SIGN UP</button></div>' +
        '<div id="bwAccMsg" style="margin-top:8px;font-size:11px;color:#94a3b8;' +
        'text-align:center">Save coins, skins & stats across devices. ' +
        'Or just play as guest — no account needed.</div>';
      var msg = document.getElementById('bwAccMsg');
      var run = function (fn, label) {
        return async function () {
          var u = document.getElementById('bwAccUser').value.trim();
          var p = document.getElementById('bwAccPass').value;
          if (!u || !p) { msg.textContent = 'Enter username + password.'; return; }
          msg.textContent = label + '… (server may take ~1 min to wake)';
          try {
            var prof = await fn(u, p);
            toast('Welcome, ' + prof.username + '! 🪙 ' + prof.coins);
          } catch (e) {
            msg.textContent = e.message || 'Could not reach account server.';
            msg.style.color = '#f87171';
          }
        };
      };
      document.getElementById('bwLoginBtn').onclick = run(login, 'Logging in');
      document.getElementById('bwSignupBtn').onclick = run(signup, 'Creating account');
    }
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
