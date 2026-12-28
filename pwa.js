/* Bed Wars v1.8.2 — PWA + reset protection layer (additive, loads after qol.js).
   Why: on the website one stray click / refresh / back-swipe used to reset
   the whole game. This layer makes the browser form behave like an app:
   - beforeunload confirmation while a match or Quick Play queue is active
   - back-button guard (confirm instead of silently leaving the match)
   - no pull-to-refresh / overscroll, no double-tap zoom, no long-press menu
   - installable PWA (manifest + service worker + small Install App row
     inside the Profile tab, iOS "Add to Home Screen" fallback)
   - screen wake lock during a match; update toast that never reloads
     mid-match. Fullscreen button already exists in the main script. */
(function () {
  'use strict';

  /* ---------- match / queue state ---------- */
  function elVisible(id) {
    var el = document.getElementById(id);
    if (!el) return false;
    var d = el.style.display;
    if (d && d !== 'none') return true;
    if (d === 'none') return false;
    return getComputedStyle(el).display !== 'none';
  }
  function inMatch() {
    var running = typeof gameRunning !== 'undefined' && gameRunning;
    if (!running) return false;
    if (window.__bwMatchEnded) return false;
    if (elVisible('bwEndScreen')) return false;
    return true;
  }
  function inQueue() { return elVisible('bwQueue'); }
  function inCountdown() {
    return document.body.getAttribute('data-hub-view') === 'countdownView' && elVisible('overlay');
  }
  function guardArmed() { return inMatch() || inQueue() || inCountdown(); }

  /* ---------- reset protection ---------- */
  // Refresh / tab close / address-bar navigation during a match or queue.
  window.addEventListener('beforeunload', function (e) {
    if (!guardArmed()) return;
    e.preventDefault();
    e.returnValue = ''; // required for Chrome to show the prompt
    return '';
  });

  // Back button / edge-swipe: keep one guard entry in history while armed.
  // A back press pops it -> we re-push and ask; only a confirmed leave
  // actually navigates away. Outside a match the guard is inert.
  var guardPushed = false;
  function pushGuard() {
    try { history.pushState({ bwGuard: 1 }, '', location.href); guardPushed = true; } catch (e) {}
  }
  window.addEventListener('popstate', function () {
    if (!guardArmed()) { guardPushed = false; return; }
    pushGuard(); // stay on the game page whatever they answer
    var leave = false;
    try {
      leave = window.confirm(inQueue()
        ? 'You are waiting in the Quick Play queue. Leave the queue and go back?'
        : 'Match chal raha hai! Back jaane se match reset ho jayega. Pakka jana hai?');
    } catch (e) {}
    if (leave) {
      guardPushed = false;
      // Step over our own guard entry, then the real previous page.
      try { history.go(-2); } catch (e) {}
    }
  });

  // Pull-to-refresh, overscroll chaining, double-tap zoom, long-press menu.
  var css = document.createElement('style');
  css.textContent =
    'html,body{overscroll-behavior:none!important}' +
    'body{touch-action:manipulation}' +
    '#gameCanvas,#touchControls,#bwQueue,#bwEndScreen{touch-action:none}' +
    'img,canvas{-webkit-touch-callout:none}';
  document.head.appendChild(css);

  document.addEventListener('contextmenu', function (e) {
    var t = e.target;
    var tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return; // keep paste in chat/name
    if (guardArmed() || (t && (t.id === 'gameCanvas' || t.closest && t.closest('#touchControls,#overlay,#bwGate')))) {
      e.preventDefault();
    }
  });
  // iOS Safari pinch/double-tap zoom gestures inside the game.
  ['gesturestart', 'gesturechange'].forEach(function (name) {
    document.addEventListener(name, function (e) { if (guardArmed()) e.preventDefault(); }, { passive: false });
  });
  var lastTouchEnd = 0;
  document.addEventListener('touchend', function (e) {
    var now = Date.now();
    if (guardArmed() && now - lastTouchEnd < 350) e.preventDefault(); // double-tap zoom
    lastTouchEnd = now;
  }, { passive: false });

  /* ---------- wake lock (screen stays on in a match) ---------- */
  var wakeLock = null;
  function requestWakeLock() {
    if (wakeLock || !('wakeLock' in navigator)) return;
    navigator.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () { /* denied / low battery: play on without it */ });
  }
  function releaseWakeLock() {
    if (!wakeLock) return;
    var lock = wakeLock; wakeLock = null;
    try { lock.release(); } catch (e) {}
  }

  /* ---------- visibility: say what happened, never silent-reset ---------- */
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (guardArmed()) requestWakeLock(); // wake locks drop when hidden
    if (inMatch() && hiddenAt && Date.now() - hiddenAt > 3000) {
      if (typeof showToast === 'function') {
        showToast('👋 Welcome back — match still running. If the connection dropped, reconnecting…');
      }
    }
    hiddenAt = 0;
  });

  /* ---------- state watcher: arm/disarm guard + wake lock ---------- */
  var wasArmed = false;
  setInterval(function () {
    var armed = guardArmed();
    if (armed && !wasArmed) { pushGuard(); requestWakeLock(); }
    if (!armed && wasArmed) releaseWakeLock();
    wasArmed = armed;
  }, 500);

  /* ---------- install prompt ---------- */
  var deferredInstall = null;
  var isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true;
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function installButton() { return document.getElementById('bwInstallBtn'); }
  function refreshInstallButton() {
    var btn = installButton(); if (!btn) return;
    var row = document.getElementById('bwInstallRow');
    var note = document.getElementById('bwInstallNote');
    // Whole row hidden when already installed, or when this browser
    // offers no install path (desktop without a prompt event).
    if (isStandalone || (!deferredInstall && !isIOS)) {
      if (row) row.style.display = 'none';
      btn.style.display = 'none';
      if (note) note.style.display = 'none';
      return;
    }
    if (row) row.style.display = 'flex';
    btn.style.display = 'flex';
    if (note) {
      note.style.display = 'block';
      note.textContent = deferredInstall
        ? 'Full screen, no browser buttons, no accidental reset.'
        : 'iPhone/iPad: tap Share, then "Add to Home Screen".';
    }
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstall = e;
    refreshInstallButton();
  });
  window.addEventListener('appinstalled', function () {
    deferredInstall = null;
    isStandalone = true;
    refreshInstallButton();
    if (typeof showToast === 'function') showToast('📱 Bed Wars installed! Open it from your home screen.');
  });
  function onInstallClick() {
    if (deferredInstall) {
      var promptEvent = deferredInstall;
      deferredInstall = null;
      promptEvent.prompt();
      if (promptEvent.userChoice) {
        promptEvent.userChoice.then(function () { refreshInstallButton(); }).catch(function () {});
      }
      refreshInstallButton();
      return;
    }
    if (isIOS && typeof showToast === 'function') {
      showToast('📱 Tap Share (⬆) → "Add to Home Screen" → Add. Bed Wars becomes an app!');
    }
  }

  /* Small install row inside the Profile tab (Aniz: the big Install App
     card looked bad in the hub main area). Never a hub card. */
  function buildInstallRow() {
    if (document.getElementById('bwInstallRow')) { refreshInstallButton(); return; }
    var profile = document.querySelector('[data-bw-section="profile"]');
    if (!profile) { setTimeout(buildInstallRow, 300); return; }
    var row = document.createElement('div');
    row.id = 'bwInstallRow';
    row.style.cssText = 'display:none;grid-column:1/-1;align-items:center;gap:12px;' +
      'background:#111827;border:1px solid #334155;border-radius:12px;' +
      'padding:10px 12px;text-align:left;min-width:0;box-sizing:border-box';
    row.innerHTML =
      '<div style="flex:1;min-width:0">' +
      '<div style="font-size:13px;font-weight:900;color:#f8fafc">📱 Install App</div>' +
      '<div id="bwInstallNote" style="display:none;margin-top:2px;font-size:11px;color:#94a3b8;line-height:1.45"></div>' +
      '</div>' +
      '<button type="button" id="bwInstallBtn" class="btn btn-primary" ' +
      'style="display:none;align-items:center;gap:7px;min-height:44px;' +
      'padding:9px 14px;font-weight:900;white-space:nowrap;flex:0 0 auto">' +
      '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>' +
      'INSTALL</button>';
    profile.appendChild(row);
    document.getElementById('bwInstallBtn').addEventListener('click', onInstallClick);
    refreshInstallButton();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildInstallRow);
  else buildInstallRow();

  /* ---------- service worker + safe update ---------- */
  var updateReady = false;
  function maybeShowUpdate() {
    if (!updateReady || guardArmed()) return; // never interrupt a match
    updateReady = false;
    if (typeof showToast === 'function') {
      showToast('🆕 New Bed Wars update ready — refresh the page to get it.');
    }
  }
  setInterval(maybeShowUpdate, 4000);

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').then(function (reg) {
        reg.addEventListener('updatefound', function () {
          var worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', function () {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              updateReady = true;
              maybeShowUpdate();
            }
          });
        });
      }).catch(function () { /* file:// or unsupported: game still runs */ });
    });
  }

  /* ---------- test/debug surface ---------- */
  window.__bwPwa = {
    guardArmed: guardArmed,
    inMatch: inMatch,
    inQueue: inQueue,
    isStandalone: function () { return isStandalone; },
    hasInstallPrompt: function () { return !!deferredInstall; },
    refreshInstallButton: refreshInstallButton,
    buildInstallRow: buildInstallRow,
    wakeLockHeld: function () { return !!wakeLock; }
  };
})();
