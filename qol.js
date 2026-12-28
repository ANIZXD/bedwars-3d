/* Bed Wars v1.3.0 — game-feel + QoL layer (additive).
   Settings/pause, hitmarkers, damage numbers, kill banner/feed, ghost
   health bar, low-HP vignette, overhead enemy bars, compass + objective
   markers, minimap, team panel, respawn timer, place-preview ghost,
   quick chat, FPS/ping chip. Movement/combat tuning lives in the main
   script patches; this file owns DOM/HUD + feedback. */
(function () {
  'use strict';
  var S = { fov: 70, volume: 1, brightness: 0.95, guide: false, shake: true, bob: true, dmgNums: true,
            crosshair: 'plus', mobileScale: 1, mobileOpacity: 0.85, minimap: true, attackBar: true,
            jumpMode: 'hold', crouchMode: 'hold', autoBridge: false };
  try { Object.assign(S, JSON.parse(localStorage.getItem('bwQol') || '{}')); } catch (e) {}
  function save() { try { localStorage.setItem('bwQol', JSON.stringify(S)); } catch (e) {} }

  var css = document.createElement('style');
  css.textContent =
    '#bwHit{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%) rotate(45deg);z-index:99980;pointer-events:none;opacity:0}' +
    '#bwHit i{position:absolute;background:#fff;box-shadow:0 0 6px #000}' +
    '#bwHit i:nth-child(1){left:-14px;top:-1px;width:9px;height:2px}#bwHit i:nth-child(2){left:5px;top:-1px;width:9px;height:2px}' +
    '#bwHit i:nth-child(3){left:-1px;top:-14px;width:2px;height:9px}#bwHit i:nth-child(4){left:-1px;top:5px;width:2px;height:9px}' +
    '#bwHit.kill i{background:#ef4444}#bwHit.crit i{background:#facc15}' +
    '.bwDmg{position:fixed;z-index:99981;pointer-events:none;font:900 22px system-ui;color:#fff;text-shadow:0 2px 6px #000;transform:translate(-50%,-50%)}' +
    '#bwBanner{position:fixed;top:16%;left:0;right:0;z-index:99982;text-align:center;pointer-events:none;opacity:0;font-family:system-ui}' +
    '#bwBanner .big{font-size:min(9vw,54px);font-weight:900;color:#fff;text-shadow:0 0 26px #2563eb,0 4px 0 #1e3a8a;letter-spacing:1px}' +
    '#bwBanner .sub{font-size:17px;font-weight:800;color:#bfdbfe;text-shadow:0 2px 8px #000}' +
    '#bwFeed{position:fixed;top:372px;right:12px;max-width:240px;z-index:99982;text-align:right;font:700 13px system-ui;color:#e2e8f0;pointer-events:none}' +
    '#bwFeed div{background:rgba(8,14,26,.78);border-radius:8px;padding:5px 10px;margin-bottom:5px;text-shadow:0 1px 3px #000}' +
    '#bwHurtDir{position:fixed;left:50%;top:50%;width:190px;height:190px;margin:-95px 0 0 -95px;z-index:99979;pointer-events:none;opacity:0}' +
    '#bwHurtDir i{position:absolute;left:50%;top:0;width:74px;height:26px;margin-left:-37px;border-radius:0 0 60px 60px;background:radial-gradient(ellipse at 50% 0,rgba(239,68,68,.95),rgba(239,68,68,0) 72%)}' +
    '#bwVig{position:fixed;inset:0;z-index:99970;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,transparent 52%,rgba(220,38,38,.55) 100%)}' +
    '#bwRespawn{position:fixed;inset:0;z-index:99983;display:none;align-items:center;justify-content:center;pointer-events:none;font-family:system-ui;text-align:center}' +
    '#bwRespawn .n{font-size:min(26vw,150px);font-weight:900;color:#fff;text-shadow:0 0 36px #dc2626;line-height:1}' +
    '#bwRespawn .l{font-size:20px;font-weight:800;color:#fecaca;letter-spacing:3px}' +
    '#bwCompass{position:fixed;top:10px;left:50%;transform:translateX(-50%);width:min(380px,44vw);height:26px;z-index:99975;pointer-events:none;' +
    'background:rgba(8,14,26,.66);border:1px solid rgba(96,165,250,.45);border-radius:999px;overflow:hidden;font:800 11px system-ui;color:#dbeafe}' +
    '#bwCompass .mk{position:absolute;top:4px;transform:translateX(-50%);white-space:nowrap}' +
    '#bwCompass .ctr{position:absolute;left:50%;top:0;width:2px;height:100%;background:#facc15}' +
    '#bwMap{position:fixed;top:272px;right:12px;width:118px;height:118px;z-index:99975;border:1px solid rgba(96,165,250,.5);border-radius:12px;background:rgba(8,14,26,.72);pointer-events:none}' +
    '#bwTeam{position:fixed;top:118px;left:12px;z-index:99975;background:rgba(8,14,26,.72);border:1px solid rgba(96,165,250,.4);' +
    'border-radius:12px;padding:8px 12px;font:700 12px system-ui;color:#e2e8f0;pointer-events:none;line-height:1.55}' +
    '#bwChip{position:fixed;bottom:12px;left:12px;z-index:99975;background:rgba(8,14,26,.72);border-radius:999px;padding:5px 12px;' +
    'font:800 12px system-ui;color:#93c5fd;pointer-events:none}' +
    '#healthBarGhost{position:absolute;inset:0;background:rgba(248,113,113,.85);border-radius:inherit;transition:width .7s ease .25s}' +
    '.bwPanel{position:fixed;inset:0;z-index:99998;display:none;align-items:center;justify-content:center;background:rgba(2,6,16,.74);font-family:system-ui}' +
    '.bwPanel .card{background:#0b1220;color:#e2e8f0;border:1px solid rgba(96,165,250,.55);border-radius:18px;width:min(480px,94vw);max-height:90vh;overflow:auto;padding:22px}' +
    '.bwPanel h2{margin:0 0 12px}.bwRow{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid rgba(148,163,184,.18);font-weight:700}' +
    '.bwRow input[type=range]{width:170px}.bwRow select,.bwPanel button{min-height:42px;border-radius:10px;border:1px solid #60a5fa;background:#2563eb;color:#fff;font-weight:800;padding:8px 14px;cursor:pointer}' +
    '.bwPanel .wide{width:100%;margin-top:10px}.bwPanel .ghost{background:#111c30;border-color:#475569}' +
    '@keyframes bwShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}' +
    '.bwCantAfford{animation:bwShake .28s ease 2;border-color:#ef4444!important}' +
    'body.bwCross-dot #crosshair{width:6px;height:6px;border-radius:50%;background:#fff;box-shadow:0 0 6px #000}' +
    'body.bwCross-dot #crosshair::before,body.bwCross-dot #crosshair::after{display:none}' +
    'body.bwCross-circle #crosshair{width:22px;height:22px;border:2px solid rgba(255,255,255,.9);border-radius:50%;box-shadow:0 0 6px #000}' +
    'body.bwCross-circle #crosshair::before,body.bwCross-circle #crosshair::after{display:none}' +
    '.bwQuick{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.bwQuick button{min-height:36px;border-radius:999px;border:1px solid #475569;background:#111c30;color:#dbeafe;font-weight:700;padding:6px 12px;cursor:pointer}' +
    '#bwCustomizeBar{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:99999;display:none;align-items:center;gap:8px;' +
    'background:rgba(8,14,26,.94);border:1px solid #60a5fa;border-radius:999px;padding:8px 10px 8px 16px;color:#dbeafe;font:800 13px system-ui;max-width:96vw;box-sizing:border-box}' +
    '#bwCustomizeBar button{min-height:40px;border-radius:999px;border:1px solid #60a5fa;background:#2563eb;color:#fff;font-weight:800;padding:6px 14px;cursor:pointer}' +
    '#bwCustomizeBar button.ghost{background:#111c30;border-color:#475569}';
  document.head.appendChild(css);

  function el(id, html) { var d = document.createElement('div'); d.id = id; if (html) d.innerHTML = html; document.body.appendChild(d); return d; }
  var hitEl = el('bwHit', '<i></i><i></i><i></i><i></i>');
  var bannerEl = el('bwBanner', '<div class="big"></div><div class="sub"></div>');
  var feedEl = el('bwFeed'), vigEl = el('bwVig');
  var hurtDirEl = el('bwHurtDir', '<i></i>'); var hurtDirT = 0;
  function hurtFrom(fromPos) { // red arc pointing at the attacker, so hits are readable
    if (!fromPos || typeof player === 'undefined' || !player.pos) return;
    var ang = Math.atan2(-(fromPos.x - player.pos.x), -(fromPos.z - player.pos.z));
    var rel = ang - player.yaw;
    hurtDirEl.style.transform = 'rotate(' + (-rel) + 'rad)';
    hurtDirEl.style.opacity = '1'; hurtDirT = performance.now();
  }
  var respawnEl = el('bwRespawn', '<div><div class="l">RESPAWNING IN</div><div class="n">3</div></div>');
  var compassEl = el('bwCompass', '<div class="ctr"></div>');
  var teamEl = el('bwTeam'), chipEl = el('bwChip', '— FPS');
  var mapCv = document.createElement('canvas'); mapCv.id = 'bwMap'; mapCv.width = mapCv.height = 132;
  document.body.appendChild(mapCv);

  /* ghost (delayed) health bar behind the real fill */
  var ghost = null;
  (function () {
    var bg = document.getElementById('healthBarBg'), fill = document.getElementById('healthBarFill');
    if (!bg || !fill) return;
    bg.style.position = 'relative'; bg.style.overflow = 'hidden';
    ghost = document.createElement('div'); ghost.id = 'healthBarGhost';
    bg.insertBefore(ghost, fill);
    fill.style.position = 'relative'; fill.style.transition = 'width .12s ease';
  })();

  var hitT = 0, bannerT = 0, heartT = 0;
  function hit(kind, dmg) {
    hitEl.className = kind === 'kill' ? 'kill' : (kind === 'crit' ? 'crit' : '');
    hitEl.id = 'bwHit'; hitEl.style.opacity = '1';
    hitEl.style.transform = 'translate(-50%,-50%) rotate(45deg) scale(' + (kind === 'kill' ? 1.5 : 1.15) + ')';
    hitT = performance.now();
    if (S.dmgNums && dmg) {
      var d = document.createElement('div'); d.className = 'bwDmg';
      d.textContent = '-' + dmg;
      d.style.left = (50 + (Math.random() * 8 - 4)) + '%';
      d.style.top = (46 + (Math.random() * 6 - 3)) + '%';
      d.style.color = kind === 'kill' ? '#f87171' : (kind === 'crit' ? '#facc15' : '#fff');
      if (kind === 'kill') d.style.fontSize = '30px';
      document.body.appendChild(d);
      var t0 = performance.now();
      (function anim(now) {
        var p = (now - t0) / 750;
        if (p >= 1) { d.remove(); return; }
        d.style.transform = 'translate(-50%,' + (-50 - p * 90) + '%) scale(' + (1 + Math.sin(p * Math.PI) * 0.25) + ')';
        d.style.opacity = String(1 - p * p);
        requestAnimationFrame(anim);
      })(t0);
    }
  }
  function banner(big, sub, color) {
    bannerEl.querySelector('.big').textContent = big;
    bannerEl.querySelector('.big').style.color = color || '#fff';
    bannerEl.querySelector('.sub').textContent = sub || '';
    bannerEl.style.opacity = '1';
    bannerEl.style.transform = 'scale(1.12)';
    bannerT = performance.now();
    requestAnimationFrame(function () {
      bannerEl.style.transition = 'transform .35s cubic-bezier(.2,1.6,.4,1),opacity .4s';
      bannerEl.style.transform = 'scale(1)';
    });
  }
  function feed(text) {
    var d = document.createElement('div'); d.textContent = text;
    feedEl.appendChild(d);
    while (feedEl.children.length > 5) feedEl.firstChild.remove();
    setTimeout(function () { d.style.opacity = '0'; d.style.transition = 'opacity .5s'; setTimeout(function () { d.remove(); }, 550); }, 4200);
  }

  /* ---------- settings + pause ---------- */
  function row(label, control) { return '<div class="bwRow"><span>' + label + '</span>' + control + '</div>'; }
  var settingsEl = el('bwSettings');
  settingsEl.className = 'bwPanel';
  var pauseEl = el('bwPause');
  pauseEl.className = 'bwPanel';
  pauseEl.innerHTML = '<div class="card"><h2>⏸ PAUSED</h2>' +
    '<button class="wide" id="bwResume">▶ Resume</button>' +
    '<button class="wide ghost" id="bwPauseSettings">⚙ Settings</button>' +
    '<button class="wide ghost" id="bwQuit">🏝 Quit to lobby</button>' +
    '<div style="margin-top:14px;color:#94a3b8;font-size:13px;line-height:1.7">' +
    'WASD move · Space jump (coyote + buffer) · Ctrl/double-W sprint · Shift sneak<br>' +
    'Left-click slash/mine · Right-click place (hold to bridge) · E/B shop · V camera<br>' +
    'Z wave · X dance · C sit · G victory · P armour preview · F6 render distance</div></div>';

  function renderSettings() {
    settingsEl.innerHTML = '<div class="card"><h2>⚙ SETTINGS</h2>' +
      row('Mouse sensitivity', '<input type="range" id="qSens" min="0.3" max="3" step="0.1">') +
      row('Field of view', '<input type="range" id="qFov" min="60" max="95" step="1">') +
      row('Volume', '<input type="range" id="qVol" min="0" max="1" step="0.05">') +
      row('Brightness', '<input type="range" id="qBright" min="0.6" max="1.3" step="0.05">') +
      row('Graphics quality', '<select id="qQual"><option value="0">Low</option><option value="1">Balanced</option><option value="2">High</option></select>') +
      row('Screen shake', '<input type="checkbox" id="qShake">') +
      row('Head bob', '<input type="checkbox" id="qBob">') +
      row('Damage numbers', '<input type="checkbox" id="qDmg">') +
      row('Minimap', '<input type="checkbox" id="qMap">') +
      row('Controls guide (above hotbar)', '<input type="checkbox" id="qGuide">') +
      row('Attack cooldown bar', '<input type="checkbox" id="qAtkBar">') +
      row('Crosshair', '<select id="qCross"><option value="plus">Plus +</option><option value="dot">Dot</option><option value="circle">Circle</option></select>') +
      row('Mobile button size', '<input type="range" id="qMobS" min="0.7" max="1.4" step="0.05">') +
      row('Mobile button opacity', '<input type="range" id="qMobO" min="0.3" max="1" step="0.05">') +
      row('Jump button', '<select id="qJumpMode"><option value="hold">Hold = keep jumping</option><option value="tap">Tap = one jump</option></select>') +
      row('Crouch button', '<select id="qCrouchMode"><option value="hold">Hold to crouch</option><option value="toggle">Tap to toggle crouch</option></select>') +
      ((typeof isMobile !== 'undefined' && isMobile)
        ? row('Auto-bridge assist (mobile only)', '<input type="checkbox" id="qAutoBridge">') +
          row('Button positions', '<button id="qCustomize">Customize buttons</button>') +
          row('Button layout', '<button id="qResetLayout" class="ghost">Reset to default</button>')
        : '') +
      '<button class="wide" id="qClose">Done</button></div>';
    var $ = function (id) { return settingsEl.querySelector('#' + id); };
    $('qSens').value = (typeof lookSensMult !== 'undefined' ? lookSensMult : 1);
    $('qFov').value = S.fov; $('qVol').value = S.volume;
    try { var bv = parseFloat(localStorage.getItem('bwBrightness')); if (bv >= 0.6 && bv <= 1.3) S.brightness = bv; else S.brightness = 0.85; } catch (e) {}
    $('qBright').value = S.brightness;
    $('qQual').value = String(window.bwQualityIndex ? window.bwQualityIndex() : 1);
    $('qShake').checked = S.shake; $('qBob').checked = S.bob;
    $('qDmg').checked = S.dmgNums; $('qMap').checked = S.minimap; $('qGuide').checked = !!S.guide;
    $('qCross').value = S.crosshair; $('qAtkBar').checked = S.attackBar !== false;
    $('qMobS').value = S.mobileScale; $('qMobO').value = S.mobileOpacity;
    $('qJumpMode').value = S.jumpMode === 'tap' ? 'tap' : 'hold';
    $('qCrouchMode').value = S.crouchMode === 'toggle' ? 'toggle' : 'hold';
    if ($('qAutoBridge')) $('qAutoBridge').checked = S.autoBridge === true;
    $('qSens').oninput = function () {
      if (typeof lookSensMult !== 'undefined') lookSensMult = parseFloat(this.value);
      try { localStorage.setItem('bwLookSens', this.value); } catch (e) {}
      var sl = document.getElementById('sensSlider'); if (sl) sl.value = this.value;
    };
    $('qFov').oninput = function () { S.fov = +this.value; save(); };
    $('qVol').oninput = function () { S.volume = +this.value; save(); };
    $('qBright').oninput = function () { S.brightness = +this.value; save();
      try { localStorage.setItem('bwBrightness', String(S.brightness)); } catch (e) {}
      if (window.__bwGraphics && window.__bwGraphics.setBrightness) window.__bwGraphics.setBrightness(S.brightness);
      var bs = document.getElementById('brightSlider'); if (bs) bs.value = S.brightness;
      var bl = document.getElementById('brightValue'); if (bl) bl.textContent = Math.round(S.brightness * 100) + '%'; };
    $('qQual').onchange = function () {
      try { localStorage.setItem('bwQuality', this.value); } catch (e) {}
      if (window.__bwSetQuality) window.__bwSetQuality(parseInt(this.value, 10) || 0);
      else if (window.__bwGraphics && window.__bwGraphics.setQuality) window.__bwGraphics.setQuality(parseInt(this.value, 10) || 0);
      if (typeof showToast === 'function') showToast('Quality applied');
    };
    $('qShake').onchange = function () { S.shake = this.checked; save(); };
    $('qBob').onchange = function () { S.bob = this.checked; save(); };
    $('qDmg').onchange = function () { S.dmgNums = this.checked; save(); };
    $('qMap').onchange = function () { S.minimap = this.checked; save(); apply(); };
    $('qGuide').onchange = function () { S.guide = this.checked; save(); apply(); };
    $('qCross').onchange = function () { S.crosshair = this.value; save(); apply(); };
    $('qAtkBar').onchange = function () { S.attackBar = this.checked; save(); apply(); };
    $('qMobS').oninput = function () { S.mobileScale = +this.value; save(); apply(); };
    $('qMobO').oninput = function () { S.mobileOpacity = +this.value; save(); apply(); };
    $('qJumpMode').onchange = function () { S.jumpMode = this.value; save(); };
    $('qCrouchMode').onchange = function () { S.crouchMode = this.value; save();
      if (window.bwSyncCrouchBtn) window.bwSyncCrouchBtn(); };
    if ($('qAutoBridge')) $('qAutoBridge').onchange = function () { S.autoBridge = this.checked; save();
      syncAutoBridgeBtn();
      if (typeof showToast === 'function') showToast(this.checked
        ? 'Auto-bridge ON: hold PLACE while moving to bridge'
        : 'Auto-bridge OFF'); };
    if ($('qCustomize')) $('qCustomize').onclick = function () {
      settingsEl.style.display = 'none'; enterCustomize();
    };
    if ($('qResetLayout')) $('qResetLayout').onclick = function () {
      resetLayout();
      if (typeof showToast === 'function') showToast('Button layout reset to default');
    };
    $('qClose').onclick = function () { settingsEl.style.display = 'none'; };
  }
  function apply() {
    document.body.className = document.body.className.replace(/\bbwCross-\w+/g, '').trim() +
      (S.crosshair !== 'plus' ? ' bwCross-' + S.crosshair : '');
    mapCv.style.display = S.minimap ? 'block' : 'none';
    document.body.classList.toggle('bwShowGuide', !!S.guide);
    document.body.classList.toggle('bwHideAttackBar', S.attackBar === false); // guide hidden unless enabled in Settings
    document.querySelectorAll('.tbtn').forEach(function (b) {
      b.style.transform = 'scale(' + S.mobileScale + ')';
      b.style.opacity = S.mobileOpacity;
    });
  }
  apply();

  /* ---------- v1.8.2 auto-bridge button + customizable touch layout ----------
     Mobile only: every entry point checks isMobile, and the buttons live in
     #touchControls which is display:none on PC. Layout is stored as
     viewport fractions (0..1 of the free space) so it survives rotation
     and different phone sizes. */
  var BW_BTN_IDS = ['btnShop', 'btnJump', 'btnAtkL', 'btnPlace', 'btnCrouch',
                    'btnAutoBridge', 'btnFly', 'btnFlyUp', 'btnFlyDown'];
  // <bw-layout-pure>
  var BW_LAYOUT_KEY = 'bwBtnLayout';
  function bwClamp01(v) { v = parseFloat(v); return isFinite(v) ? Math.min(1, Math.max(0, v)) : 0; }
  function bwLayoutLoad(storage) {
    try {
      var raw = JSON.parse((storage || localStorage).getItem(BW_LAYOUT_KEY) || '{}');
      var out = {};
      if (raw && typeof raw === 'object') for (var id in raw) {
        if (raw[id] && isFinite(parseFloat(raw[id].x)) && isFinite(parseFloat(raw[id].y)))
          out[id] = { x: bwClamp01(raw[id].x), y: bwClamp01(raw[id].y) };
      }
      return out;
    } catch (e) { return {}; }
  }
  function bwLayoutSave(layout, storage) {
    try { (storage || localStorage).setItem(BW_LAYOUT_KEY, JSON.stringify(layout || {})); } catch (e) {}
  }
  function bwLayoutReset(storage) {
    try { (storage || localStorage).removeItem(BW_LAYOUT_KEY); } catch (e) {}
    return {};
  }
  // fraction <-> pixel for a button of size w,h in a W,H viewport; the
  // result is always fully on-screen (clamped), even for stale fractions.
  function bwFracToPx(frac, size, view) {
    var free = Math.max(0, view - size);
    return Math.round(Math.min(free, Math.max(0, bwClamp01(frac) * free)));
  }
  function bwPxToFrac(px, size, view) {
    var free = Math.max(0, view - size);
    return free ? bwClamp01(px / free) : 0;
  }
  // </bw-layout-pure>
  var bwLayout = bwLayoutLoad();
  function bwIsMobile() { return typeof isMobile !== 'undefined' && isMobile; }
  function placeBtnAt(el, px, py) {
    // .tbtn may carry a scale() transform (mobile button size setting);
    // compensate so the *visible* rect lands at px,py.
    var r = el.getBoundingClientRect();
    var dx = (el.offsetWidth - r.width) / 2, dy = (el.offsetHeight - r.height) / 2;
    el.style.position = 'absolute';
    el.style.left = (px - dx) + 'px'; el.style.top = (py - dy) + 'px';
    el.style.right = 'auto'; el.style.bottom = 'auto'; el.style.margin = '0';
  }
  function applyLayout() {
    if (!bwIsMobile()) return;
    BW_BTN_IDS.forEach(function (id) {
      var el = document.getElementById(id), pos = bwLayout[id];
      if (!el || !pos) return;
      var r = el.getBoundingClientRect();
      var w = r.width || el.offsetWidth || 54, h = r.height || el.offsetHeight || 54;
      placeBtnAt(el, bwFracToPx(pos.x, w, window.innerWidth),
                     bwFracToPx(pos.y, h, window.innerHeight));
    });
  }
  function clearLayoutStyles() {
    BW_BTN_IDS.forEach(function (id) {
      var el = document.getElementById(id); if (!el) return;
      ['position', 'left', 'top', 'right', 'bottom', 'margin'].forEach(function (p) { el.style[p] = ''; });
    });
  }
  function resetLayout() { bwLayout = bwLayoutReset(); clearLayoutStyles(); }

  /* dedicated AUTO-BRIDGE toggle button, synced with the settings checkbox
     through the same bwQol store the game tick reads (250ms cache there).
     Fairness unchanged: tick stays mobile-gated, 220ms cap, blocks paid
     from inventory via placeBlockCell. */
  function syncAutoBridgeBtn() {
    var b = document.getElementById('btnAutoBridge'); if (!b) return;
    var on = S.autoBridge === true;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  window.bwSyncAutoBridgeBtn = syncAutoBridgeBtn;
  (function () {
    var b = document.getElementById('btnAutoBridge'); if (!b) return;
    syncAutoBridgeBtn();
    b.addEventListener('pointerdown', function (e) {
      if (document.body.classList.contains('bw-customizing')) return; // drag, not toggle
      e.preventDefault(); e.stopPropagation();
      S.autoBridge = !(S.autoBridge === true); save(); syncAutoBridgeBtn();
      if (typeof showToast === 'function') showToast(S.autoBridge
        ? 'Auto-bridge ON: hold PLACE while moving to bridge'
        : 'Auto-bridge OFF');
    });
  })();

  /* customize mode: drag any touch button (touch or mouse), Done saves,
     Reset restores CSS defaults. Game button handlers are blocked in
     capture phase so dragging never jumps/attacks/opens the shop. */
  var customizeBar = el('bwCustomizeBar',
    '<span>Drag buttons anywhere</span>' +
    '<button id="bwCustomizeReset" class="ghost">Reset</button>' +
    '<button id="bwCustomizeDone">Done</button>');
  var customizing = false, prevTouchDisplay = '';
  function enterCustomize() {
    if (!bwIsMobile() || customizing) return;
    customizing = true;
    var ui = document.getElementById('touchControls');
    if (ui) { prevTouchDisplay = ui.style.display; ui.style.display = 'block'; }
    document.body.classList.add('bw-customizing');
    customizeBar.style.display = 'flex';
    applyLayout();
  }
  function exitCustomize() {
    if (!customizing) return;
    customizing = false;
    document.body.classList.remove('bw-customizing');
    customizeBar.style.display = 'none';
    var ui = document.getElementById('touchControls');
    if (ui) ui.style.display = prevTouchDisplay || (bwIsMobile() ? 'block' : 'none');
    bwLayoutSave(bwLayout);
  }
  customizeBar.querySelector('#bwCustomizeDone').onclick = exitCustomize;
  customizeBar.querySelector('#bwCustomizeReset').onclick = function () { resetLayout(); };
  window.bwEnterCustomize = enterCustomize;

  var drag = null;
  function dragTarget(e) {
    if (!customizing) return null;
    var t = e.target && e.target.closest ? e.target.closest('.tbtn') : null;
    return (t && BW_BTN_IDS.indexOf(t.id) >= 0) ? t : null;
  }
  document.addEventListener('pointerdown', function (e) {
    var t = dragTarget(e); if (!t) return;
    e.preventDefault(); e.stopPropagation();
    var r = t.getBoundingClientRect();
    drag = { el: t, id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height };
    try { t.setPointerCapture(e.pointerId); } catch (err) {}
  }, true);
  document.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault(); e.stopPropagation();
    var px = Math.min(window.innerWidth - drag.w, Math.max(0, e.clientX - drag.dx));
    var py = Math.min(window.innerHeight - drag.h, Math.max(0, e.clientY - drag.dy));
    placeBtnAt(drag.el, px, py);
    bwLayout[drag.el.id] = { x: bwPxToFrac(px, drag.w, window.innerWidth),
                             y: bwPxToFrac(py, drag.h, window.innerHeight) };
  }, true);
  function dragEnd(e) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault(); e.stopPropagation();
    drag = null; bwLayoutSave(bwLayout);
  }
  document.addEventListener('pointerup', dragEnd, true);
  document.addEventListener('pointercancel', dragEnd, true);
  // the game's own touch handlers must not fire while dragging
  ['touchstart', 'touchend', 'click'].forEach(function (type) {
    document.addEventListener(type, function (e) {
      if (dragTarget(e)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  });

  applyLayout();
  window.addEventListener('resize', applyLayout);
  window.addEventListener('orientationchange', function () { setTimeout(applyLayout, 60); });
  window.__bwLayout = { ids: BW_BTN_IDS, get: function () { return bwLayout; },
    apply: applyLayout, reset: resetLayout, enterCustomize: enterCustomize,
    exitCustomize: exitCustomize, isCustomizing: function () { return customizing; } };

  var settingsBtn = document.createElement('button');
  settingsBtn.id = 'bwSettingsBtn';
  settingsBtn.textContent = '⚙ Settings';
  settingsBtn.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:99976;min-height:44px;border-radius:999px;' +
    'border:1px solid rgba(96,165,250,.6);background:rgba(8,14,26,.85);color:#dbeafe;font:800 13px system-ui;padding:8px 16px;cursor:pointer';
  settingsBtn.onclick = function () { renderSettings(); settingsEl.style.display = 'flex'; };
  document.body.appendChild(settingsBtn);

  document.addEventListener('pointerlockchange', function () {
    setTimeout(function () {
      var inGame = typeof gameRunning !== 'undefined' && gameRunning;
      var shop = typeof shopOpen !== 'undefined' && shopOpen;
      var lobby = window.__bwLobby && window.__bwLobby.active;
      if (inGame && !shop && !lobby && !document.pointerLockElement &&
          settingsEl.style.display !== 'flex' && !window.__bwSuppressPause) {
        pauseEl.style.display = 'flex';
      }
    }, 250);
  });
  pauseEl.querySelector('#bwResume').onclick = function () {
    pauseEl.style.display = 'none';
    var c = document.querySelector('canvas'); if (c) { try { c.requestPointerLock()?.catch?.(function(){}); } catch(e){} }
  };
  pauseEl.querySelector('#bwPauseSettings').onclick = function () {
    pauseEl.style.display = 'none'; renderSettings(); settingsEl.style.display = 'flex';
  };
  pauseEl.querySelector('#bwQuit').onclick = function () {
    pauseEl.style.display = 'none';
    // v1.7.3: quit goes to Lobby Island, never reload/webpage/login.
    if (window.bwReturnToLobby) window.bwReturnToLobby();
    else location.reload();
  };

  /* quick chat */
  (function () {
    var input = document.getElementById('lobbyChatInput');
    if (!input || !input.parentNode) return;
    var wrap = document.createElement('div'); wrap.className = 'bwQuick';
    ['GG! 👏', 'Rush mid! ⚔️', 'Defend the bed! 🛏️', 'Need diamonds 💎', 'Bridge to me! 🌉'].forEach(function (msg) {
      var b = document.createElement('button'); b.textContent = msg;
      b.onclick = function () {
        input.value = msg;
        var send = document.getElementById('lobbyChatSendBtn'); if (send) send.click();
      };
      wrap.appendChild(b);
    });
    // v1.7.4: chips go BELOW the input+send row (in the card), never inside
    // the flex row -- inside, they squeezed input narrow and SEND tall.
    var card = document.getElementById('lobbyChatCard') || input.parentNode.parentNode;
    card.appendChild(wrap);
  })();

  /* overhead enemy health bars (bot + remotes): name + team colour + HP */
  function overhead(entity, name, team) {
    if (!entity || !entity.mesh) return;
    if (!entity.__bar) {
      var cv = document.createElement('canvas'); cv.width = 256; cv.height = 72;
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false }));
      sp.scale.set(1.9, 0.53, 1); sp.position.y = 2.55;
      entity.mesh.add(sp);
      entity.__bar = { cv: cv, sp: sp, hp: -1 };
      if (entity.marker) entity.marker.visible = false;
    }
    var hp = Math.max(0, Math.round(entity.hp));
    if (entity.__bar.hp === hp && entity.__bar.name === name) return;
    entity.__bar.hp = hp; entity.__bar.name = name;
    var x = entity.__bar.cv.getContext('2d');
    x.clearRect(0, 0, 256, 72);
    x.fillStyle = 'rgba(6,12,24,.72)';
    x.beginPath(); x.roundRect ? x.roundRect(18, 2, 220, 62, 12) : x.rect(18, 2, 220, 62); x.fill();
    x.fillStyle = team === 'red' ? '#f87171' : '#60a5fa';
    x.font = '900 25px system-ui'; x.textAlign = 'center';
    x.fillText((team === 'red' ? '🔴 ' : '🔵 ') + name, 128, 30);
    x.fillStyle = '#1e293b'; x.fillRect(30, 42, 196, 13);
    x.fillStyle = hp > 100 ? '#22c55e' : (hp > 50 ? '#facc15' : '#ef4444');
    x.fillRect(30, 42, 196 * Math.min(1, hp / 200), 13); // max HP 200
    x.strokeStyle = 'rgba(255,255,255,.65)'; x.strokeRect(30, 42, 196, 13);
    entity.__bar.sp.material.map.needsUpdate = true;
    entity.__bar.sp.visible = !entity.dead;
  }

  /* place-preview ghost block (grid snap) */
  var ghostBlock = null;
  function updateGhost() {
    try {
      if (typeof THREE === 'undefined' || typeof scene === 'undefined') return;
      if (!ghostBlock) {
        ghostBlock = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.02, 1.02),
          new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.32, depthWrite: false }));
        var edges = new THREE.LineSegments(new THREE.EdgesGeometry(ghostBlock.geometry),
          new THREE.LineBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.9 }));
        ghostBlock.add(edges);
        scene.add(ghostBlock);
      }
      var slot = (typeof player !== 'undefined') && player.inventory[player.selectedSlot];
      var show = typeof gameRunning !== 'undefined' && gameRunning && slot && slot.type === 'block' && !player.dead;
      if (!show) { ghostBlock.visible = false; return; }
      var hit = getRaycastHit();
      if (!hit || !hit.face || hit.object) { ghostBlock.visible = false; return; }
      if (hit.block) ghostBlock.position.set(
        hit.block.gx + Math.round(hit.face.normal.x) + 0.5,
        hit.block.gy + Math.round(hit.face.normal.y) + 0.5,
        hit.block.gz + Math.round(hit.face.normal.z) + 0.5);
      else ghostBlock.position.set(
        Math.floor(hit.point.x + hit.face.normal.x * 0.5) + 0.5,
        Math.floor(hit.point.y + hit.face.normal.y * 0.5) + 0.5,
        Math.floor(hit.point.z + hit.face.normal.z * 0.5) + 0.5);
      ghostBlock.visible = true;
    } catch (e) { if (ghostBlock) ghostBlock.visible = false; }
  }

  var MARKERS = [
    { label: '◆ MID', x: 0, z: 0, c: '#4ade80' },
    { label: '◆ DIA', x: -75, z: 0, c: '#7dd3fc' },
    { label: '◆ DIA', x: 75, z: 0, c: '#7dd3fc' },
    { label: '🛏 RED', x: 0, z: -55, c: '#f87171' },
    { label: '🛏 BLUE', x: 0, z: 55, c: '#60a5fa' }
  ];
  var mkEls = MARKERS.map(function (m) {
    var d = document.createElement('div'); d.className = 'mk';
    d.textContent = m.label; d.style.color = m.c;
    compassEl.appendChild(d); return d;
  });

  function drawMap() {
    if (!S.minimap || typeof player === 'undefined' || !player.pos) return;
    var x = mapCv.getContext('2d'), W = 132;
    x.clearRect(0, 0, W, W);
    var px = function (wx) { return (wx + 95) / 190 * W; };
    var pz = function (wz) { return (wz + 80) / 160 * W; };
    x.fillStyle = 'rgba(37,99,235,.5)';
    [[0, 60, 17], [0, -60, 17], [0, 0, 20], [-75, 0, 10], [75, 0, 10]].forEach(function (I, i) {
      x.fillStyle = i === 0 ? 'rgba(37,99,235,.65)' : i === 1 ? 'rgba(220,38,38,.65)' :
        i === 2 ? 'rgba(34,197,94,.55)' : 'rgba(56,189,248,.55)';
      x.beginPath(); x.arc(px(I[0]), pz(I[1]), I[2] / 190 * W, 0, 7); x.fill();
    });
    function dot(wx, wz, c, r) { x.fillStyle = c; x.beginPath(); x.arc(px(wx), pz(wz), r, 0, 7); x.fill(); }
    if (typeof bot !== 'undefined' && !bot.dead && bot.pos) dot(bot.pos.x, bot.pos.z, '#ef4444', 4);
    if (typeof remotePlayers !== 'undefined') remotePlayers.forEach(function (rp) {
      if (rp.mesh) dot(rp.mesh.position.x, rp.mesh.position.z, rp.team === 'red' ? '#ef4444' : '#3b82f6', 4);
    });
    dot(player.pos.x, player.pos.z, '#fff', 4.5);
    x.strokeStyle = '#facc15'; x.lineWidth = 2;
    x.beginPath();
    x.moveTo(px(player.pos.x), pz(player.pos.z));
    x.lineTo(px(player.pos.x - Math.sin(player.yaw) * 12), pz(player.pos.z - Math.cos(player.yaw) * 12));
    x.stroke();
    x.fillStyle = '#dbeafe'; x.font = '800 10px system-ui'; x.fillText('MAP', 6, 13);
  }

  var last = performance.now(), frames = 0, fpsT = last, mapT = 0, ghostHp = 200;
  function tick(now) {
    requestAnimationFrame(tick);
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    frames++;
    if (now - fpsT >= 500) {
      var ping = document.getElementById('serverPing');
      chipEl.textContent = Math.round(frames * 1000 / (now - fpsT)) + ' FPS' +
        (ping && ping.textContent ? ' · ' + ping.textContent : '');
      frames = 0; fpsT = now;
    }
    if (hitT && now - hitT > 180) { hitEl.style.opacity = '0'; hitT = 0; }
    if (bannerT && now - bannerT > 2400) { bannerEl.style.opacity = '0'; bannerT = 0; }
    if (hurtDirT && now - hurtDirT > 650) { hurtDirEl.style.opacity = '0'; hurtDirT = 0; }
    try {
      var inGame = typeof gameRunning !== 'undefined' && gameRunning;
      compassEl.style.display = inGame ? 'block' : 'none';
      teamEl.style.display = inGame ? 'block' : 'none';
      mapCv.style.display = inGame && S.minimap ? 'block' : 'none';
      if (typeof player !== 'undefined' && player.hp != null) {
        /* ghost bar drains slowly behind real HP */
        ghostHp += (player.hp - ghostHp) * Math.min(1, dt * 1.6);
        if (ghost) ghost.style.width = Math.max(0, Math.min(100, ghostHp / 2)) + '%'; // 200 HP -> %
        var low = inGame && !player.dead && player.hp <= 60;
        vigEl.style.opacity = low ? String(0.45 + 0.35 * Math.sin(now / 280)) : '0';
        if (low && now - heartT > 850) {
          heartT = now;
          if (typeof sfx !== 'undefined' && sfx.playTone) sfx.playTone(58, 'sine', 0.14, 0.32);
        }
        /* respawn timer UI */
        if (player.dead && (player.bedAlive || player.__respawnGranted) && player.respawnTimer > 0) {
          respawnEl.style.display = 'flex';
          respawnEl.querySelector('.n').textContent = Math.ceil(player.respawnTimer);
        } else respawnEl.style.display = 'none';
        /* compass markers */
        if (inGame) MARKERS.forEach(function (m, i) {
          var ang = Math.atan2(-(m.x - player.pos.x), -(m.z - player.pos.z));
          var rel = ang - player.yaw;
          while (rel > Math.PI) rel -= Math.PI * 2;
          while (rel < -Math.PI) rel += Math.PI * 2;
          var pct = 50 + rel / (Math.PI * 0.75) * 50;
          mkEls[i].style.left = pct + '%';
          mkEls[i].style.opacity = pct < 2 || pct > 98 ? '0.25' : '1';
        });
        /* team status panel */
        if (inGame) {
          var myBed = player.bedAlive, enBed = typeof bot !== 'undefined' ? bot.bedAlive : true;
          teamEl.innerHTML =
            '🔵 YOU&nbsp;&nbsp;' + Math.max(0, Math.round(player.hp)) + ' HP · ' + (myBed ? '🛏 ✓' : '🛏 ✗') +
            '<br>🔴 ENEMY&nbsp;&nbsp;' + (typeof bot !== 'undefined' && !bot.dead ? Math.max(0, Math.round(bot.hp)) + ' HP' : '—') +
            ' · ' + (enBed ? '🛏 ✓' : '🛏 ✗') +
            '<br><span style="color:#93c5fd">⚔ ' + (player.kills || 0) + ' kills · ⭐ ' + (player.finalKills || 0) + ' final</span>';
        }
      }
      if (typeof bot !== 'undefined' && bot.mesh && inGame) overhead(bot, 'ENEMY BOT', 'red');
      if (typeof remotePlayers !== 'undefined') remotePlayers.forEach(function (rp) {
        rp.dead = !!(rp.__anim && rp.__anim.dead);
        overhead(rp, rp.playerName || 'Player', rp.team);
      });
      if (now - mapT > 120) { mapT = now; drawMap(); updateGhost(); }
    } catch (e) { /* HUD cosmetics never break the loop */ }
  }
  requestAnimationFrame(tick);

  window.__qol = {
    settings: S, hit: hit, banner: banner, feed: feed, hurtFrom: hurtFrom,
    openSettings: function () { renderSettings(); settingsEl.style.display = 'flex'; },
    layout: window.__bwLayout, syncAutoBridgeBtn: syncAutoBridgeBtn,
    cantAfford: function () {
      var modal = document.getElementById('shopModal');
      if (modal) { modal.classList.remove('bwCantAfford'); void modal.offsetWidth; modal.classList.add('bwCantAfford'); }
      if (typeof sfx !== 'undefined' && sfx.playTone) sfx.playTone(140, 'square', 0.12, 0.16, 90);
    },
    onLand: function (fallSpeed) {
      if (fallSpeed < 6 || typeof player === 'undefined') return;
      if (typeof spawnBreakParticles === 'function')
        spawnBreakParticles(player.pos.clone().setY(player.pos.y + 0.15), 0xd6c9a8, Math.min(22, 6 + fallSpeed));
      if (S.shake && fallSpeed > 11 && typeof triggerShake === 'function') triggerShake(0.16, 0.16);
    }
  };
})();
