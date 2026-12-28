/* Bed Wars — enhancement layer (app build, 2026-12-24)
   Additive only: sky/clouds/particles, generator holograms, island rings,
   FPS + quality control, help overlay (H), Local/Online server toggle,
   hitmarker. Does not touch gameplay, economy, or server validation. */
(function () {
  'use strict';
  var ONLINE_WS = 'wss://aniz-bedwars.onrender.com';

  /* ---------- server mode toggle (read by connectWebSocket) ---------- */
  window.__bwIsPublicHost = window.__bwIsPublicHost || function () {
    var host = window.location.hostname || '';
    return !!host && host !== 'localhost' && host !== '127.0.0.1' &&
      !/^192\.168\./.test(host) && !/^10\./.test(host) && !/^172\.(1[6-9]|2\d|3[01])\./.test(host);
  };
  // Public website: ALWAYS Online (stored 'local' from the app must not leak
  // in). Local/file: only an explicit toggle persists.
  window.__bwServerMode = function () {
    if (window.__bwIsPublicHost()) return 'online';
    if (window.__bwSessionOnline) return 'online';
    try {
      if (localStorage.getItem('bwServerModeExplicit') === '1')
        return localStorage.getItem('bwServerMode') === 'online' ? 'online' : 'local';
    } catch (e) {}
    return 'local';
  };

  /* ---------- help / quality / server overlay ---------- */
  var css = document.createElement('style');
  css.textContent =
    '#bwEnhBar{position:fixed;top:10px;left:12px;z-index:99990;display:flex;gap:6px;font-family:system-ui,sans-serif}' +
    '#bwEnhBar button{background:rgba(5,8,16,.78);color:#e2e8f0;border:1px solid rgba(148,163,184,.45);border-radius:8px;padding:7px 11px;font-size:12px;font-weight:700;cursor:pointer;min-height:36px}' +
    '#bwEnhBar button:hover{border-color:#3b82f6;color:#fff}' +
    '#bwFps{color:#4ade80;font-size:12px;font-weight:800;align-self:center;background:rgba(5,8,16,.65);padding:6px 8px;border-radius:8px}' +
    '#bwHelp{position:fixed;inset:0;z-index:99995;display:none;align-items:center;justify-content:center;background:rgba(2,6,16,.72);font-family:system-ui,sans-serif}' +
    '#bwHelp .card{background:#0b1220;color:#e2e8f0;border:1px solid rgba(59,130,246,.5);border-radius:16px;max-width:520px;width:92%;max-height:88vh;overflow:auto;padding:22px 24px;box-shadow:0 24px 60px rgba(0,0,0,.6)}' +
    '#bwHelp h2{margin:0 0 4px;font-size:22px;letter-spacing:.5px}#bwHelp h2 span{color:#ef4444}' +
    '#bwHelp h3{margin:16px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:1.5px;color:#93c5fd}' +
    '#bwHelp p,#bwHelp li{font-size:13.5px;line-height:1.55;color:#cbd5e1}#bwHelp ul{margin:4px 0;padding-left:18px}' +
    '#bwHelp kbd{background:#1e293b;border:1px solid #475569;border-bottom-width:2px;border-radius:5px;padding:1px 6px;font-size:12px;color:#fff}' +
    '#bwHelp .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}' +
    '#bwHelp .row button{flex:1;min-height:44px;border-radius:10px;border:1px solid rgba(148,163,184,.5);background:#111c30;color:#e2e8f0;font-weight:800;cursor:pointer;padding:10px}' +
    '#bwHelp .row button.on{background:#2563eb;border-color:#60a5fa;color:#fff}' +
    '#bwHit{position:fixed;left:50%;top:50%;z-index:99989;pointer-events:none;transform:translate(-50%,-50%) rotate(45deg);width:14px;height:14px;border:2px solid rgba(255,255,255,0);border-radius:2px;transition:border-color .18s,transform .18s}' +
    'html.is-mobile #bwEnhBar{top:auto;bottom:228px;left:8px}';
  document.head.appendChild(css);

  var bar = document.createElement('div');
  bar.id = 'bwEnhBar';
  bar.innerHTML = '<span id="bwFps">-- FPS</span>' +
    '<button id="bwHelpBtn" title="Help (H)">? HELP</button>' +
    '<button id="bwQualityBtn" title="Graphics quality">QUALITY</button>' +
    '<button id="bwServerBtn" title="Multiplayer server"></button>';
  document.body.appendChild(bar);

  var hit = document.createElement('div'); hit.id = 'bwHit'; document.body.appendChild(hit);

  var help = document.createElement('div');
  help.id = 'bwHelp';
  help.innerHTML = '<div class="card">' +
    '<h2>BED WARS <span>3D</span></h2><p>Protect your bed. Break theirs. A broken bed means no respawn — final kill wins.</p>' +
    '<h3>Objective</h3><ul><li>Collect iron/gold at your base generator, diamonds &amp; emeralds at the side/middle islands.</li>' +
    '<li>Buy blocks, swords, armour and team upgrades in the shop (<kbd>E</kbd> / <kbd>B</kbd>).</li>' +
    '<li>Bridge to the enemy island, break their bed, then finish them.</li></ul>' +
    '<h3>Controls</h3><ul><li><kbd>W A S D</kbd> move · <kbd>Space</kbd> jump · <kbd>Shift</kbd> sneak · double-tap <kbd>W</kbd> sprint</li>' +
    '<li>Left click attack / break · Right click place block · <kbd>1</kbd>–<kbd>9</kbd> / wheel hotbar · <kbd>Q</kbd> bare hand</li>' +
    '<li><kbd>V</kbd> camera · <kbd>R</kbd> spin · <kbd>F6</kbd> render distance · <kbd>H</kbd> this help</li></ul>' +
    '<h3>Multiplayer server</h3><p id="bwServerNote"></p><div class="row">' +
    '<button id="bwSrvLocal">LOCAL / LAN<br><small>rooms on this PC</small></button>' +
    '<button id="bwSrvOnline">ONLINE<br><small>rooms on Render</small></button></div>' +
    '<h3>Graphics</h3><p>Quality cycles Low → Balanced → High (pixel ratio). F6 cycles render distance. Settings are saved.</p>' +
    '<div class="row"><button id="bwHelpClose">CLOSE (H)</button></div></div>';
  document.body.appendChild(help);

  function serverLabel() {
    var online = window.__bwServerMode() === 'online';
    document.getElementById('bwServerBtn').textContent = online ? '🌐 ONLINE' : '🏠 LOCAL';
    document.getElementById('bwSrvLocal').className = online ? '' : 'on';
    document.getElementById('bwSrvOnline').className = online ? 'on' : '';
    document.getElementById('bwServerNote').textContent = window.__bwIsPublicHost()
      ? 'Online: you are on the website, so rooms always live on the Render server (free tier can take ~30s to wake). Local/LAN is only in the desktop app.'
      : online
      ? 'Online: rooms live on the Render server (free tier can take ~30s to wake). Switching reloads the game.'
      : 'Local: rooms live on this PC — friends on the same Wi-Fi can join. Practice vs Bot works either way. Switching reloads the game.';
  }
  function setServer(mode) {
    if (window.__bwIsPublicHost() && mode === 'local') { serverLabel(); return; } // website is always Online
    if (window.__bwServerMode() === mode) { toggleHelp(false); return; }
    try { localStorage.setItem('bwServerMode', mode); localStorage.setItem('bwServerModeExplicit', '1'); } catch (e) {}
    location.reload();
  }
  function toggleHelp(show) {
    var el = document.getElementById('bwHelp');
    el.style.display = (show === undefined ? el.style.display !== 'flex' : show) ? 'flex' : 'none';
    if (el.style.display === 'flex' && document.exitPointerLock) document.exitPointerLock();
  }
  document.getElementById('bwHelpBtn').onclick = function () { toggleHelp(true); };
  document.getElementById('bwHelpClose').onclick = function () { toggleHelp(false); };
  document.getElementById('bwServerBtn').onclick = function () { toggleHelp(true); };
  document.getElementById('bwSrvLocal').onclick = function () { setServer('local'); };
  document.getElementById('bwSrvOnline').onclick = function () { setServer('online'); };
  help.addEventListener('click', function (e) { if (e.target === help) toggleHelp(false); });
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'h' || e.key === 'H') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) toggleHelp();
  });
  serverLabel();

  /* ---------- quality: persisted pixel-ratio cycle ---------- */
  var QUALITIES = [
    { name: 'LOW' }, { name: 'BALANCED' }, { name: 'HIGH' }
  ];
  // Default Balanced; render scale via bwBasePixelRatio (mobile
  // 1.5/1.75/2 capped by DPR — was a blurry forced 0.75 on phones).
  var qIdx = (window.bwQualityIndex ? window.bwQualityIndex() : 1);
  function applyQuality() {
    var q = QUALITIES[qIdx];
    document.getElementById('bwQualityBtn').textContent = 'QUALITY: ' + q.name;
    try { localStorage.setItem('bwQuality', String(qIdx)); } catch (e) {}
    var mob = document.documentElement.classList.contains('is-mobile');
    // v1.8.1: mobile never gets shadows/bloom/fog layers (graphics Q>=1)
    if (window.__bwGraphics && window.__bwGraphics.setQuality) window.__bwGraphics.setQuality(mob ? 0 : qIdx);
    if (typeof renderer !== 'undefined' && renderer.setPixelRatio) {
      renderer.setPixelRatio(window.bwBasePixelRatio ? window.bwBasePixelRatio(qIdx) : Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.setSize(window.innerWidth, window.innerHeight);
    }
  }
  document.getElementById('bwQualityBtn').onclick = function () { qIdx = (qIdx + 1) % 3; applyQuality(); };
  window.__bwApplyQuality = applyQuality;
  window.__bwSetQuality = function (idx) {
    qIdx = Math.min(2, Math.max(0, idx | 0)); applyQuality();
  };

  /* ---------- hitmarker on attack click ---------- */
  document.addEventListener('mousedown', function (e) {
    if (e.button !== 0 || !document.pointerLockElement) return;
    hit.style.borderColor = 'rgba(239,68,68,.95)';
    hit.style.transform = 'translate(-50%,-50%) rotate(45deg) scale(1.35)';
    setTimeout(function () {
      hit.style.borderColor = 'rgba(255,255,255,0)';
      hit.style.transform = 'translate(-50%,-50%) rotate(45deg) scale(1)';
    }, 130);
  });

  /* ---------- 3D polish (needs the game's scene) ---------- */
  function buildPolish() {
    if (typeof THREE === 'undefined' || typeof scene === 'undefined') return false;
    var group = new THREE.Group(); group.name = 'bwEnhance'; scene.add(group);
    // v1.8.1: match-only decor (rings/gems/clouds/sparks) in its own
    // group so zone culling hides it in menu/lobby; sky/sun stay.
    var matchDecor = new THREE.Group(); matchDecor.name = 'bwMatchDecor'; scene.add(matchDecor);
    matchDecor.visible = window.__bwRenderZone === 'match';
    var isMob = document.documentElement.classList.contains('is-mobile');

    // Gradient sky dome (deep blue top -> pale horizon), fog-exempt.
    var skyGeo = new THREE.SphereGeometry(420, 24, 14);
    var skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x2f6fd6) }, mid: { value: new THREE.Color(0x78a7ff) }, bot: { value: new THREE.Color(0xdbeafe) } },
      vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP;' +
        'void main(){ float h=normalize(vP).y; vec3 c=h>0.12?mix(mid,top,smoothstep(0.12,0.65,h)):mix(bot,mid,smoothstep(-0.25,0.12,h)); gl_FragColor=vec4(c,1.0); }'
    });
    group.add(new THREE.Mesh(skyGeo, skyMat));

    // Sun disc + glow.
    var sun = new THREE.Mesh(new THREE.CircleGeometry(16, 32),
      new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false, transparent: true, opacity: 0.95 }));
    sun.position.set(180, 210, 130); sun.lookAt(0, 0, 0); group.add(sun);
    var glow = new THREE.Mesh(new THREE.CircleGeometry(34, 32),
      new THREE.MeshBasicMaterial({ color: 0xffedb0, fog: false, transparent: true, opacity: 0.28 }));
    glow.position.copy(sun.position); glow.lookAt(0, 0, 0); group.add(glow);

    // Drifting voxel clouds (one InstancedMesh, cheap).
    var cloudGeo = new THREE.BoxGeometry(1, 1, 1);
    var cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 });
    var cloudCount = isMob ? 30 : 90;
    var clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
    clouds.frustumCulled = false;
    var m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    var cloudData = [];
    for (var i = 0; i < cloudCount; i++) {
      cloudData.push({
        x: (Math.random() - 0.5) * 340, y: 42 + Math.random() * 26, z: (Math.random() - 0.5) * 340,
        sx: 10 + Math.random() * 22, sz: 6 + Math.random() * 12, v: 0.6 + Math.random() * 0.9
      });
    }
    matchDecor.add(clouds);

    // Void sparkle particles under the islands.
    var pGeo = new THREE.BufferGeometry();
    var pCount = isMob ? 120 : 420, pos = new Float32Array(pCount * 3);
    for (var j = 0; j < pCount; j++) {
      pos[j * 3] = (Math.random() - 0.5) * 260;
      pos[j * 3 + 1] = -34 + Math.random() * 30;
      pos[j * 3 + 2] = (Math.random() - 0.5) * 260;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var sparks = new THREE.Points(pGeo, new THREE.PointsMaterial({
      color: 0x93c5fd, size: 0.55, transparent: true, opacity: 0.75, fog: false
    }));
    sparks.frustumCulled = false; matchDecor.add(sparks);

    // Island identity rings (blue/red bases, emerald mid, diamond sides).
    function ring(x, y, z, r, color) {
      var mesh = new THREE.Mesh(
        new THREE.RingGeometry(r - 0.55, r, 64),
        new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
      mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, y, z); matchDecor.add(mesh); return mesh;
    }
    var rings = [
      ring(0, 1.15, 60, 18.6, 0x3b82f6), ring(0, 1.15, -60, 18.6, 0xef4444),
      ring(0, 2.15, 0, 20.6, 0x22c55e),
      ring(-75, 1.15, 0, 10.6, 0x38bdf8), ring(75, 1.15, 0, 10.6, 0x38bdf8)
    ];

    // Generator holograms: spinning gem + light pillar at each generator.
    var genDefs = [
      { x: -9.5, y: 2.2, z: 52.5, c: 0xe2e8f0 }, { x: -7, y: 2.2, z: 52.5, c: 0xfacc15 },
      { x: -9.5, y: 2.2, z: -52.5, c: 0xe2e8f0 }, { x: -7, y: 2.2, z: -52.5, c: 0xfacc15 },
      { x: -75.5, y: 2.2, z: 0.5, c: 0x38bdf8 }, { x: 75.5, y: 2.2, z: 0.5, c: 0x38bdf8 },
      { x: -3.5, y: 3.2, z: 0.5, c: 0x22c55e }, { x: 3.5, y: 3.2, z: 0.5, c: 0x22c55e }
    ];
    var gems = genDefs.map(function (g) {
      var gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.42),
        new THREE.MeshBasicMaterial({ color: g.c, transparent: true, opacity: 0.92 }));
      gem.position.set(g.x, g.y + 1.7, g.z); matchDecor.add(gem);
      var pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, 3.4, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: g.c, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
      pillar.position.set(g.x, g.y + 1.7, g.z); matchDecor.add(pillar);
      return { gem: gem, pillar: pillar, baseY: g.y + 1.7, phase: Math.random() * 6.28 };
    });

    // Animation + FPS meter (own rAF, no game-loop edits).
    var frames = 0, fpsT = performance.now(), last = performance.now();
    function tick(now) {
      requestAnimationFrame(tick);
      var dt = Math.min(0.05, (now - last) / 1000); last = now;
      // sky dome follows the camera (lobby is at z=500, match at z=0)
      if (typeof camera !== 'undefined') group.position.set(camera.position.x, 0, camera.position.z);
      if (!matchDecor.visible) { // menu/lobby: no cloud/gem updates
        frames++; if (now - fpsT >= 500) { document.getElementById('bwFps').textContent = Math.round(frames * 1000 / (now - fpsT)) + ' FPS'; frames = 0; fpsT = now; }
        return;
      }
      frames++;
      if (now - fpsT >= 500) {
        document.getElementById('bwFps').textContent = Math.round(frames * 1000 / (now - fpsT)) + ' FPS';
        frames = 0; fpsT = now;
      }
      for (var i = 0; i < cloudData.length; i++) {
        var c = cloudData[i];
        c.x += c.v * dt; if (c.x > 190) c.x = -190;
        m.compose(p.set(c.x, c.y, c.z), q, s.set(c.sx, 1.6, c.sz));
        clouds.setMatrixAt(i, m);
      }
      clouds.instanceMatrix.needsUpdate = true;
      sparks.rotation.y += dt * 0.012;
      var t = now / 1000;
      gems.forEach(function (g) {
        g.gem.rotation.y += dt * 2.2;
        g.gem.position.y = g.baseY + Math.sin(t * 2 + g.phase) * 0.22;
        g.pillar.material.opacity = 0.16 + 0.09 * (0.5 + 0.5 * Math.sin(t * 2.4 + g.phase));
      });
      rings.forEach(function (r, i) { r.material.opacity = 0.38 + 0.16 * (0.5 + 0.5 * Math.sin(t * 1.6 + i)); });
    }
    requestAnimationFrame(tick);
    applyQuality();
    return true;
  }

  // Scene is built by the main script before this file runs; retry briefly anyway.
  var tries = 0;
  (function waitScene() {
    if (buildPolish() || ++tries > 40) { applyQuality(); return; }
    setTimeout(waitScene, 250);
  })();
})();
