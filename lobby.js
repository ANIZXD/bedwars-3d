/* Bed Wars v1.1.0 — Lobby Island (first map) + skins + countdown flow.
   Hub-island features in the spirit of Blockman GO / Roblox BedWars lobbies
   (portals, skin shop, boards, parkour, queue -> teleport -> countdown);
   all models original, code-built, smooth rounded style.
   Lobby island at (0,60,500) — v1.8.1 moved far from the match map
   (was z=220) and zone-hidden during matches. Voxel floor is
   re-registered after every generateMap (clearWorld wipes blocks). */
(function () {
  'use strict';
  if (typeof THREE === 'undefined' || typeof scene === 'undefined') return;

  var L = { x: 0, y: 60, z: 500 };           // lobby island centre (voxel top y=60), far from match map
  var SPAWN = { x: 0.5, y: 61, z: 516.5 };
  var ISLAND_R = 24; // v1.8.2 enlarged (was 16.5): skin displays/portals clipped outside
  var lobbyActive = false, countdownActive = false;

  /* ---------------- skins (economy is server profile only) ---------------- */
  var SKINS = [
    { id: 'classic', name: 'Classic Aniz', price: 0, shirt: 0x2563eb, pants: 0x27355e, hair: 0x3a2412, accent: 0xffffff, shoe: 0xf1f3f5, acc: null },
    { id: 'crimson', name: 'Crimson Rush', price: 750, shirt: 0xdc2626, pants: 0x1c2230, hair: 0x14100c, accent: 0xf5c542, shoe: 0xffffff, acc: 'cap' },
    { id: 'emerald', name: 'Emerald Guard', price: 1500, shirt: 0x159947, pants: 0x14532d, hair: 0x2a1a0c, accent: 0xf5c542, shoe: 0xf1f3f5, acc: 'scarf' },
    { id: 'frost', name: 'Frost Walker', price: 2500, shirt: 0x7dd3fc, pants: 0xe8f4fc, hair: 0xe8eef4, accent: 0x2563eb, shoe: 0xffffff, acc: 'halo' },
    { id: 'shadow', name: 'Shadow Ops', price: 4000, shirt: 0x1c2230, pants: 0x11151d, hair: 0x0c0e12, accent: 0xdc2626, shoe: 0x1c2230, acc: 'phones' },
    { id: 'royal', name: 'Royal Knight', price: 10000, note: 'or ₹49 Knight Pack in Perks Shop', shirt: 0xd7dee8, pants: 0x3a4252, hair: 0x3a2412, accent: 0xf5c542, shoe: 0x2a2f3a, acc: 'crown', knight: true }, // Crimson Knight full armour look (skin only, no protection)
    { id: 'original-knight', name: 'Original Knight', price: 15000, shirt: 0xc3ccd8, pants: 0x5b6675, hair: 0x3a2412, accent: 0xf5c542, shoe: 0x2a2f3a, acc: null, note: 'static lobby skin', knightModel: true } // Aniz's original knight GLB: static lobby preview/equip only (no rig/animations, rotated 180deg), base avatar in matches
  ];
  /* localStorage coins/skins/stats are NEVER trusted at boot (forgeable):
     defaults until the server profile sets them via applyProfile(). */
  var coins = 0;
  var owned = ['classic'];
  var equipped = 'classic';
  var stats = { wins: 0, games: 0, finalKills: 0, kills: 0, deaths: 0, xp: 0, level: 1 };
  var accountProfile = null, matchDeaths = 0, matchStartAt = 0, wasDead = false;
  function saveEconomy() { /* server profile is the only economy store */ }
  function skinById(id) { return SKINS.filter(function (s) { return s.id === id; })[0] || SKINS[0]; }

  function accessoryMesh(kind) {
    var g = new THREE.Group();
    function P(c, s) { return new THREE.MeshPhongMaterial({ color: c, shininess: s || 24, specular: 0x333a44 }); }
    if (kind === 'cap') {
      var dome = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), P(0xdc2626));
      dome.scale.set(0.95, 0.75, 0.95); dome.position.y = 0.1; g.add(dome);
      var brim = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.05, 16, 1, false, -0.9, 1.8), P(0xb91c1c));
      brim.position.set(0, 0.12, -0.22); g.add(brim);
    } else if (kind === 'crown') {
      var band = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.18, 14, 1, true), P(0xf5c542, 80));
      band.position.y = 0.22; g.add(band);
      for (var i = 0; i < 6; i++) {
        var a = i / 6 * Math.PI * 2;
        var spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 8), P(0xf5c542, 80));
        spike.position.set(Math.cos(a) * 0.27, 0.42, Math.sin(a) * 0.27); g.add(spike);
        var gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05),
          P(i % 2 ? 0x2563eb : 0xdc2626, 90));
        gem.position.set(Math.cos(a) * 0.29, 0.22, Math.sin(a) * 0.29); g.add(gem);
      }
    } else if (kind === 'halo') {
      var halo = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 10, 28),
        new THREE.MeshPhongMaterial({ color: 0xfff3c4, emissive: 0xffcc55, emissiveIntensity: 0.5, shininess: 60 }));
      halo.rotation.x = Math.PI / 2 - 0.25; halo.position.y = 0.48; g.add(halo);
      g.userData.spin = halo;
    } else if (kind === 'phones') {
      var arc = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 10, 22, Math.PI), P(0x14181f, 40));
      arc.position.y = 0.08; g.add(arc);
      [-1, 1].forEach(function (side) {
        var cup = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 14), P(0xdc2626, 36));
        cup.rotation.z = Math.PI / 2; cup.position.set(0.33 * side, 0.02, 0); g.add(cup);
      });
    } else if (kind === 'scarf') {
      var wrap = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.09, 10, 22), P(0xf5c542, 16));
      wrap.rotation.x = Math.PI / 2; wrap.position.y = -0.34; g.add(wrap);
      var tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.05), P(0xf5c542, 16));
      tail.position.set(0.18, -0.62, 0.16); tail.rotation.z = 0.18; g.add(tail);
    }
    return g;
  }

  function applySkin(model, skin) {
    if (!model || !model.group || !model.group.userData.mats) return;
    var m = model.group.userData.mats;
    m.shirtMat.color.setHex(skin.shirt);
    m.pantsMat.color.setHex(skin.pants);
    m.hairMat.color.setHex(skin.hair);
    m.accentMat.color.setHex(skin.accent);
    m.shoeMat.color.setHex(skin.shoe);
    var old = model.group.getObjectByName('bwAccessory');
    if (old) model.group.remove(old);
    if (skin.acc) {
      var acc = accessoryMesh(skin.acc);
      acc.name = 'bwAccessory';
      acc.position.y = model.group.userData.headY; acc.scale.setScalar(0.85); // v1.4 head
      model.group.add(acc);
    }
  }
  window.__bwSkins = { SKINS: SKINS, applySkin: applySkin };
  function applyEquippedSkin() {
    var skin = skinById(equipped);
    window.__bwSkinKnight = !!skin.knight;
    window.__bwSkinOriginalKnight = !!skin.knightModel;
    if (typeof playerModel !== 'undefined') {
      applySkin(playerModel, skin);
      if (playerModel.equipArmor) playerModel.equipArmor(typeof player !== 'undefined' ? (player.armorTier || 0) : 0);
    }
  }

  /* ---------------- lobby island build ---------------- */
  var group = null, animated = [], displays = [];
  function P(c, s, e, ei) {
    return new THREE.MeshPhongMaterial({ color: c, shininess: s || 18, specular: 0x2a2f3a,
      emissive: e || 0, emissiveIntensity: ei == null ? 1 : ei });
  }
  function rbox(w, h, d, r) {
    r = Math.min(r || 0.08, w / 2 - 0.01, h / 2 - 0.01);
    var s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    var bev = Math.min(0.05, d / 3);
    var g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, d - bev * 2), bevelEnabled: true,
      bevelThickness: bev, bevelSize: bev * 0.9, bevelSegments: 2, curveSegments: 5 });
    g.translate(0, 0, -d / 2 + bev); return g;
  }
  function M(geo, mat, x, y, z, parent) {
    var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); (parent || group).add(m); return m;
  }
  function textSprite(lines, opts) {
    opts = opts || {};
    var c = document.createElement('canvas'); c.width = 512; c.height = 64 * lines.length + 24;
    var x = c.getContext('2d');
    x.fillStyle = opts.bg || 'rgba(8,14,26,.88)';
    if (x.roundRect) { x.beginPath(); x.roundRect(4, 4, 504, c.height - 8, 22); x.fill(); }
    else x.fillRect(4, 4, 504, c.height - 8);
    x.strokeStyle = opts.border || '#3b82f6'; x.lineWidth = 5; x.stroke();
    x.textAlign = 'center'; x.textBaseline = 'middle';
    lines.forEach(function (ln, i) {
      x.fillStyle = ln.color || '#ffffff';
      x.font = (ln.bold ? 'bold ' : '') + (ln.size || 40) + 'px system-ui,sans-serif';
      x.fillText(ln.text, 256, 44 + i * 64);
    });
    var tex = new THREE.CanvasTexture(c); tex.anisotropy = 8;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    var w = opts.w || 5;
    sp.scale.set(w, w * c.height / 512, 1);
    return sp;
  }
  function boardTexture(title, rows, accent) {
    var c = document.createElement('canvas'); c.width = 512; c.height = 640;
    var x = c.getContext('2d');
    x.fillStyle = '#0b1526'; x.fillRect(0, 0, 512, 640);
    x.fillStyle = accent; x.fillRect(0, 0, 512, 92);
    x.fillStyle = '#fff'; x.font = 'bold 44px system-ui,sans-serif'; x.textAlign = 'center';
    x.fillText(title, 256, 60);
    x.textAlign = 'left'; x.font = '30px system-ui,sans-serif';
    rows.forEach(function (r, i) {
      x.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'transparent';
      x.fillRect(18, 116 + i * 62, 476, 54);
      x.fillStyle = '#dbeafe'; x.fillText(r[0], 36, 152 + i * 62);
      x.fillStyle = '#f5c542'; x.textAlign = 'right'; x.fillText(r[1], 476, 152 + i * 62); x.textAlign = 'left';
    });
    var t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
  }

  /* Aniz 2026-12-28: clean physical board — ONLY level + coins, big.
     No leaderboard / goals clutter (floating panel removed). */
  var BOARD_POS = { x: L.x + 10.5, z: L.z + 7 };
  function levelCoinsTexture() {
    var c = document.createElement('canvas'); c.width = 512; c.height = 640;
    var x = c.getContext('2d');
    x.fillStyle = '#0b1526'; x.fillRect(0, 0, 512, 640);
    x.fillStyle = '#2563eb'; x.fillRect(0, 0, 512, 92);
    x.fillStyle = '#fff'; x.font = 'bold 46px system-ui,sans-serif'; x.textAlign = 'center';
    x.fillText('YOUR BOARD', 256, 62);
    x.fillStyle = '#93c5fd'; x.font = 'bold 40px system-ui,sans-serif';
    x.fillText('⭐ LEVEL', 256, 190);
    x.fillStyle = '#ffffff'; x.font = '900 150px system-ui,sans-serif';
    x.fillText(String(stats.level || 1), 256, 330);
    x.fillStyle = '#f5c542'; x.font = 'bold 40px system-ui,sans-serif';
    x.fillText('🪙 COINS', 256, 440);
    x.font = '900 110px system-ui,sans-serif';
    x.fillText(String(coins), 256, 555);
    var daily = accountProfile && accountProfile.daily;
    if (daily && daily.canClaim) {
      x.fillStyle = '#4ade80'; x.font = 'bold 30px system-ui,sans-serif';
      x.fillText('🎁 Daily +' + daily.nextReward + ' — press C', 256, 612);
    }
    var t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
  }

  var PORTALS = [
    // Aniz 2026-12-28: solo/practice was clipping the NW tree (-20,489);
    // moved in toward spawn/centre, clear of tree + how-to board.
    { id: 'practice', x: -14, z: L.z - 10.5, color: 0x22c55e, label: 'PRACTICE', sub: 'vs Bot' },
    // Matchmaking as a portal too (same queue as hub Quick Play button),
    // centre-north so it is the first portal seen from spawn.
    { id: 'quick', x: 0.5, z: L.z - 11, color: 0x38bdf8, label: 'QUICK PLAY', sub: 'MATCHMAKING' },
    { id: 'create', x: -6, z: L.z - 16.5, color: 0x2563eb, label: 'CREATE ROOM', sub: 'host a match' },
    { id: 'join', x: 7, z: L.z - 16.5, color: 0xdc2626, label: 'JOIN ROOM', sub: 'enter a code' },
    // v1.7.3: gold START portal — host only, starts the game for everyone
    { id: 'start', x: 14, z: L.z - 10.5, color: 0xf5c542, label: 'START MATCH', sub: 'HOST ONLY' }
  ];
  var roomInfo = null; // {code,isHost,players} while waiting in a room

  function buildLobby() {
    if (group) scene.remove(group);
    group = new THREE.Group(); group.name = 'bwLobby'; scene.add(group);
    group.visible = window.__bwRenderZone !== 'match';
    animated = []; displays = [];

    var matStone = P(0xaeb8c4, 16), matStoneDark = P(0x78828f, 12), matWhite = P(0xf4f6f8, 20);
    var matBlue = P(0x2563eb, 24), matRed = P(0xdc2626, 24), matGold = P(0xf5c542, 75);
    var matWood = P(0x8a5a33, 14), matWoodDark = P(0x5f3d22, 12), matBlack = P(0x14181f, 28);
    var matLeaf = P(0x3e9e4a, 8), matLeaf2 = P(0x57b84e, 8), matLamp = P(0xffd98a, 30, 0xffaa33, 0.9);

    /* voxel floor (collision) — plaza disc + paths + parkour */
    if (typeof setBlock === 'function' && typeof BlockType !== 'undefined') {
      for (var dx = -ISLAND_R; dx <= ISLAND_R; dx++) for (var dz = -ISLAND_R; dz <= ISLAND_R; dz++) {
        var d = Math.sqrt(dx * dx + dz * dz);
        if (d > ISLAND_R) continue;
        var type = d > ISLAND_R - 1.3 ? BlockType.STONE_BRICKS
          : (Math.abs(dx) <= 1 || Math.abs(dz) <= 1) ? BlockType.PLANKS
          : (dx * dx + dz * dz < 30) ? BlockType.ENDSTONE : BlockType.GRASS;
        setBlock(L.x + dx, L.y, L.z + dz, type, true);
        if (d < 20) setBlock(L.x + dx, L.y - 1, L.z + dz, BlockType.DIRT, true);
        if (d < 14) setBlock(L.x + dx, L.y - 2, L.z + dz, BlockType.DIRT, true);
      }
      // parkour steps spiralling up the east side to a reward pad
      var steps = [[18, 1, 11], [19, 2, 7], [18, 3, 3], [16, 4, -1], [17, 5, -5], [19, 6, -8], [17, 7, -11], [15, 8, -14]];
      steps.forEach(function (s, i) {
        setBlock(L.x + s[0], L.y + s[1], L.z + s[2],
          i === steps.length - 1 ? BlockType.EMERALD_BLOCK : BlockType.PLANKS, true);
      });
    }

    /* tapered underside + rim */
    var pts = [[1, 0], [.96, -.12], [.84, -.3], [.66, -.5], [.46, -.68], [.26, -.84], [.03, -1]]
      .map(function (p) { return new THREE.Vector2(Math.max(0.03, p[0] * ISLAND_R), p[1] * 18); });
    var under = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), P(0x6b4a2f, 5));
    under.material.flatShading = true;
    under.position.set(L.x + 0.5, L.y + 0.4, L.z + 0.5); group.add(under);
    M(new THREE.CylinderGeometry(ISLAND_R + 0.2, ISLAND_R - 0.6, 0.8, 44), P(0x8a6a44, 10), L.x + 0.5, L.y - 0.35, L.z + 0.5);
    [[-8, -6, 0x2563eb], [9, 5, 0xdc2626], [2, 11, 0x2ee06e]].forEach(function (s) {
      var spike = M(new THREE.OctahedronGeometry(0.6), P(s[2], 80, s[2], 0.45), L.x + s[0], L.y - 6.5, L.z + s[1]);
      spike.scale.set(0.55, 2.2, 0.55);
    });

    /* spawn plaza centrepiece: rotating bed hologram over fountain disc */
    M(new THREE.CylinderGeometry(3.4, 3.9, 0.55, 26), matStone, L.x + 0.5, L.y + 1.28, L.z + 0.5);
    var plazaRing = M(new THREE.TorusGeometry(3.45, 0.12, 10, 40), matBlue, L.x + 0.5, L.y + 1.58, L.z + 0.5);
    plazaRing.rotation.x = Math.PI / 2;
    if (typeof buildBedMesh === 'function') {
      var holoBed = buildBedMesh(true);
      holoBed.position.set(L.x + 0.5, L.y + 2.6, L.z + 0.5);
      holoBed.scale.setScalar(1.5); group.add(holoBed);
      animated.push({ obj: holoBed, kind: 'bobSpin', baseY: L.y + 2.6, phase: 0, speed: 0.008 });
    }
    var title = textSprite([
      { text: 'BED WARS', bold: true, size: 54, color: '#ffffff' },
      { text: 'LOBBY ISLAND', bold: true, size: 36, color: '#93c5fd' }
    ], { w: 8.5, border: '#2563eb' });
    title.position.set(L.x + 0.5, L.y + 8.6, L.z + 0.5); group.add(title);

    /* mode portals (walk-in pads) */
    PORTALS.forEach(function (pt) {
      var g = new THREE.Group(); g.position.set(pt.x, L.y + 1, pt.z); group.add(g);
      var matC = P(pt.color, 30, pt.color, 0.35);
      M(new THREE.CylinderGeometry(2.0, 2.35, 0.4, 22), matStoneDark, 0, 0.2, 0, g);
      var padRing = M(new THREE.TorusGeometry(1.85, 0.11, 10, 36), matC, 0, 0.42, 0, g);
      padRing.rotation.x = Math.PI / 2;
      [-1.7, 1.7].forEach(function (px) {
        M(new THREE.CylinderGeometry(0.17, 0.23, 4.4, 12), matStone, px, 2.2, 0, g);
        M(new THREE.SphereGeometry(0.3, 14, 12), matC, px, 4.62, 0, g);
      });
      var arch = M(new THREE.TorusGeometry(1.7, 0.2, 12, 30, Math.PI), matC, 0, 4.4, 0, g);
      var veil = M(new THREE.CircleGeometry(1.62, 26),
        new THREE.MeshPhongMaterial({ color: pt.color, transparent: true, opacity: 0.34,
          emissive: pt.color, emissiveIntensity: 0.75, side: THREE.DoubleSide, depthWrite: false }),
        0, 2.55, 0, g);
      veil.scale.y = 1.42;
      animated.push({ obj: veil, kind: 'veil', phase: pt.x });
      var sign = textSprite([
        { text: pt.label, bold: true, size: 46 },
        { text: pt.sub, size: 34, color: '#bfdbfe' }
      ], { w: 4.6, border: '#' + pt.color.toString(16).padStart(6, '0') });
      sign.position.set(0, 5.9, 0); g.add(sign);
      pt.group = g;
    });

    /* skin shop: arc of display pedestals (west side) */
    var shopSign = textSprite([
      { text: 'SKIN SHOP', bold: true, size: 50, color: '#fde68a' },
      { text: 'walk up + press E', size: 32, color: '#bfdbfe' }
    ], { w: 6, border: '#f5c542' });
    shopSign.position.set(L.x - 13, L.y + 6.4, L.z + 8.5); group.add(shopSign);
    SKINS.forEach(function (skin, i) {
      var mid = (SKINS.length - 1) / 2;
      var px = L.x - 13 + (i - mid) * 2.5;   // outermost display ~21.6 from centre, inside R=24
      var pz = L.z + 9.5 - Math.abs(i - mid) * 0.55;
      var g = new THREE.Group(); g.position.set(px, L.y + 1, pz); g.rotation.y = (i - mid) * 0.14; // face plaza (-Z)
      group.add(g);
      M(new THREE.CylinderGeometry(0.95, 1.15, 0.5, 18), matStoneDark, 0, 0.25, 0, g);
      var trim = M(new THREE.TorusGeometry(0.98, 0.07, 8, 28), owned.indexOf(skin.id) >= 0 ? matGold : matStone, 0, 0.52, 0, g);
      trim.rotation.x = Math.PI / 2;
      var model = null;
      if (typeof buildSteveMesh === 'function') {
        model = buildSteveMesh(skin.shirt);
        applySkin(model, skin);
        if (skin.knight && typeof buildKnightMesh === 'function') { model = buildKnightMesh(0xf5c542, model, 'crimson'); } // Crimson Knight full set
        model.group.position.y = 0.5;
        if (skin.knightModel && window.__knightTemplate) {
          // Original Knight: static GLB preview on the turntable (no rig,
          // exported backwards -> rotate 180deg so the front faces front)
          var holder = new THREE.Group(); holder.position.y = 0.5;
          var knight = window.__knightTemplate.clone(true);
          knight.scale.setScalar(0.52); knight.rotation.y = Math.PI;
          knight.traverse(function (o) { if (o.isMesh) { o.frustumCulled = true; o.castShadow = true; } }); // v1.8.1 cull offscreen
          holder.add(knight); g.add(holder);
          displays.push({ skin: skin, model: model, group: g, x: px, z: pz });
          animated.push({ obj: holder, kind: 'display', baseY: 0.5, phase: i * 1.1, model: model });
        } else {
          g.add(model.group);
          displays.push({ skin: skin, model: model, group: g, x: px, z: pz });
          animated.push({ obj: model.group, kind: 'display', baseY: 0.5, phase: i * 1.1, model: model });
        }
      }
      var tag = textSprite([
        { text: skin.name, bold: true, size: 38 },
        { text: owned.indexOf(skin.id) >= 0 ? (equipped === skin.id ? 'EQUIPPED' : 'OWNED') : '🪙 ' + skin.price,
          size: 36, color: owned.indexOf(skin.id) >= 0 ? '#4ade80' : '#f5c542' }
      ], { w: 2.9, border: '#f5c542' });
      tag.position.set(0, 3.15, 0); g.add(tag);
    });
    // knight armour + sword showcase (east of shop)
    var showcase = new THREE.Group();
    showcase.position.set(L.x + 16.5, L.y + 1, L.z + 10.5); showcase.rotation.y = -0.5; group.add(showcase);
    M(new THREE.CylinderGeometry(1.5, 1.8, 0.55, 20), matStoneDark, 0, 0.28, 0, showcase);
    if (typeof buildSteveMesh === 'function') {
      var knightDisplay = buildSteveMesh(0x2563eb);
      knightDisplay.group.position.y = 0.55; showcase.add(knightDisplay.group);
      if (typeof buildKnightMesh === 'function') buildKnightMesh(0x2563eb, knightDisplay, 3);
      animated.push({ obj: knightDisplay.group, kind: 'display', baseY: 0.55, phase: 2, model: knightDisplay });
    }
    var kSign = textSprite([
      { text: 'DIAMOND KNIGHT', bold: true, size: 40, color: '#a5f3fc' },
      { text: 'top armour in match shop', size: 30, color: '#bfdbfe' }
    ], { w: 4.2, border: '#22d3ee' });
    kSign.position.set(0, 3.6, 0); showcase.add(kSign);

    /* how-to + stats + level/coins boards */
    function board(x, z, rotY, tex) {
      var g = new THREE.Group(); g.position.set(x, L.y + 1, z); g.rotation.y = rotY; group.add(g);
      [-1.9, 1.9].forEach(function (px) {
        M(new THREE.CylinderGeometry(0.14, 0.18, 4.6, 10), matWoodDark, px, 2.3, 0.18, g);
      });
      M(rbox(4.6, 5.4, 0.24, 0.12), matWood, 0, 3.1, 0.1, g);
      var face = new THREE.Mesh(new THREE.PlaneGeometry(4.25, 5.05),
        new THREE.MeshPhongMaterial({ map: tex, shininess: 8 }));
      face.position.set(0, 3.1, 0.24); g.add(face);
      var roof = M(rbox(5.1, 0.16, 1.1, 0.06), matRed, 0, 6.0, 0, g);
      roof.rotation.x = 0.18;
      return g;
    }
    board(L.x - 18.5, L.z - 4.5, 0.85, boardTexture('HOW TO PLAY', [
      ['🛏 Protect your bed', ''], ['⛏ Collect iron + gold', ''], ['🛒 Buy gear in shop', 'E / B'],
      ['🌉 Bridge to diamonds', ''], ['💎 Emeralds at mid', ''], ['⚔ Break bed = final kill', ''],
      ['🏃 WASD + Space', ''], ['🖱 Click attack / place', '']
    ], '#2563eb'));
    board(L.x + 18.5, L.z - 4.5, -0.85, boardTexture('YOUR STATS', [
      ['🏆 Wins', String(stats.wins)], ['🎮 Games', String(stats.games)],
      ['⚔ Kills / deaths', (stats.kills || 0) + ' / ' + (stats.deaths || 0)],
      ['⭐ Level ' + (stats.level || 1), (stats.xp || 0) + ' XP'], ['🪙 Coins', String(coins)],
      ['👕 Skins owned', owned.length + ' / ' + SKINS.length],
      ['✨ Equipped', skinById(equipped).name], ['', ''], ['Win = +100 coins', '']
    ], '#b45309'));
    // Level + coins board near spawn (east of plaza, faces spawn).
    board(BOARD_POS.x, BOARD_POS.z, -0.8, levelCoinsTexture());

    /* trees, lanterns, banners, crates */
    function tree(x, z, s) {
      var g = new THREE.Group(); g.position.set(x, L.y + 1, z); g.scale.setScalar(s); group.add(g);
      M(new THREE.CylinderGeometry(0.24, 0.38, 2.4, 10), P(0x6b4423, 8), 0, 1.2, 0, g);
      [[0, 3.4, 0, 1.7], [-1, 2.7, 0.3, 1.15], [1, 2.8, -0.3, 1.2], [0.1, 4.3, 0, 1.05]].forEach(function (b, i) {
        var m = M(new THREE.IcosahedronGeometry(1, 1), i % 2 ? matLeaf2 : matLeaf, b[0], b[1], b[2], g);
        m.scale.set(b[3], b[3] * 0.88, b[3]); m.material.flatShading = true;
      });
      M(new THREE.SphereGeometry(0.18, 12, 10), matLamp, 1, 2.2, 0.5, g);
    }
    tree(L.x - 19.5, L.z + 13.5, 1.15); tree(L.x + 20, L.z + 15, 1); tree(L.x - 20, L.z - 11, 0.9);
    [[-7.5, 17.5], [8.5, 17.5], [-18, -0.5], [19, -0.5]].forEach(function (p) {
      var g = new THREE.Group(); g.position.set(L.x + p[0], L.y + 1, L.z + p[1]); group.add(g);
      M(new THREE.CylinderGeometry(0.09, 0.12, 2.7, 8), matBlack, 0, 1.35, 0, g);
      var lamp = M(new THREE.SphereGeometry(0.27, 14, 12), matLamp, 0, 2.95, 0, g);
      M(new THREE.ConeGeometry(0.44, 0.36, 10), matBlue, 0, 3.32, 0, g);
      animated.push({ obj: lamp, kind: 'pulse', phase: p[0] + p[1] });
    });
    [[-4.5, matBlue], [5.5, matRed]].forEach(function (b) {
      var g = new THREE.Group(); g.position.set(L.x + b[0], L.y + 1, L.z + 19.5); group.add(g);
      M(new THREE.CylinderGeometry(0.08, 0.1, 5.2, 8), matWoodDark, 0, 2.6, 0, g);
      M(new THREE.SphereGeometry(0.17, 12, 10), matGold, 0, 5.32, 0, g);
      var cloth = M(rbox(1.5, 2.6, 0.07, 0.05), b[1], 0, 3.7, 0, g);
      M(new THREE.OctahedronGeometry(0.3), matWhite, 0, 3.9, -0.08, g).scale.set(0.8, 1.4, 0.4);
      animated.push({ obj: cloth, kind: 'sway', phase: b[0] });
    });
    // reward pad sign at parkour top
    var pk = textSprite([{ text: 'PARKOUR', bold: true, size: 44, color: '#a7f3d0' },
      { text: 'reach the emerald!', size: 32, color: '#bfdbfe' }], { w: 4, border: '#22c55e' });
    pk.position.set(L.x + 16.5, L.y + 4.5, L.z + 13.5); group.add(pk);
  }

  /* ---------------- DOM: enter-lobby button, skin shop, countdown ---------------- */
  var css = document.createElement('style');
  css.textContent =
    '#bwLobbyBtn{width:100%;margin-top:10px;padding:14px;border-radius:12px;border:1px solid #1d4ed8;' +
    'background:#1d4ed8;color:#fff;font-weight:800;font-size:15px;cursor:pointer;min-height:52px}' +
    '#bwLobbyBtn:hover{background:#1e40af}' +
    '#bwCoins{pointer-events:none;position:fixed;top:10px;right:12px;z-index:99990;background:rgba(8,14,26,.85);color:#f5c542;' +
    'border:1px solid rgba(245,197,66,.55);border-radius:999px;padding:8px 16px;font:800 15px system-ui,sans-serif;display:none}' +
    '#bwLobbyHint{pointer-events:none;position:fixed;bottom:26px;left:50%;transform:translateX(-50%);z-index:99990;display:none;' +
    'background:rgba(8,14,26,.85);color:#dbeafe;border:1px solid rgba(96,165,250,.5);border-radius:12px;' +
    'padding:10px 18px;font:600 14px system-ui,sans-serif;text-align:center}' +
    '#bwBoardClaim{position:fixed;bottom:84px;left:50%;transform:translateX(-50%);z-index:99992;display:none;' +
    'background:#dc2626;color:#fff;border:0;border-radius:12px;padding:14px 22px;min-height:52px;' +
    'font:800 15px system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.45)}' +
    '#bwSkinShop{position:fixed;inset:0;z-index:99996;display:none;align-items:center;justify-content:center;background:rgba(2,6,16,.72);font-family:system-ui,sans-serif}' +
    '#bwSkinShop .card{background:#0b1220;color:#e2e8f0;border:1px solid rgba(245,197,66,.55);border-radius:18px;' +
    'max-width:640px;width:94%;max-height:90vh;overflow:auto;padding:22px}' +
    '#bwSkinShop h2{margin:0 0 4px;font-size:24px}#bwSkinShop .sub{color:#94a3b8;font-size:13px;margin-bottom:14px}' +
    '.bwSkinRow{display:flex;align-items:center;gap:12px;padding:11px 12px;border:1px solid rgba(148,163,184,.3);border-radius:12px;margin-bottom:9px}' +
    '.bwSwatch{width:42px;height:42px;border-radius:11px;border:2px solid rgba(255,255,255,.35);flex:none}' +
    '.bwSkinRow .nm{flex:1;font-weight:800}.bwSkinRow .pr{color:#f5c542;font-weight:800}' +
    '.bwSkinRow button{min-height:44px;padding:9px 16px;border-radius:10px;border:1px solid #60a5fa;background:#1d4ed8;color:#fff;font-weight:800;cursor:pointer}' +
    '.bwSkinRow button:disabled{background:#1e293b;border-color:#475569;color:#94a3b8;cursor:default}' +
    '#bwCountdown{position:fixed;inset:0;z-index:99997;display:none;align-items:center;justify-content:center;pointer-events:none;' +
    'font-family:system-ui,sans-serif;text-align:center}' +
    '#bwCountdown .num{font-size:min(34vw,220px);font-weight:900;color:#fff;text-shadow:0 0 44px #2563eb,0 8px 0 #1e3a8a;line-height:1}' +
    '#bwCountdown .lbl{font-size:24px;font-weight:800;color:#bfdbfe;letter-spacing:3px}' +
    '@media (max-height:500px){#bwLobbyHint{bottom:98px;max-width:44vw;font-size:12px;padding:7px 10px}' +
    '#bwBoardClaim{bottom:154px}}' +
    '@keyframes bwCdPulse{0%{transform:scale(1.65);opacity:.2}35%{transform:scale(1);opacity:1}80%{transform:scale(.94)}100%{transform:scale(.9);opacity:.85}}' +
    '#bwCountdown .num.pulse{animation:bwCdPulse .92s cubic-bezier(.2,1.4,.4,1) both}';
  document.head.appendChild(css);

  var coinsEl = document.createElement('div'); coinsEl.id = 'bwCoins'; document.body.appendChild(coinsEl);
  var roomBannerEl = document.createElement('div'); roomBannerEl.id = 'bwRoomBanner';
  roomBannerEl.style.cssText = 'pointer-events:none;position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:99991;display:none;' +
    'background:rgba(8,14,26,.9);color:#fde68a;border:1px solid rgba(245,197,66,.6);border-radius:12px;' +
    'padding:10px 18px;font:800 14px system-ui,sans-serif;text-align:center;max-width:92vw';
  document.body.appendChild(roomBannerEl);
  function renderRoomBanner() {
    if (!roomInfo || !lobbyActive) { roomBannerEl.style.display = 'none'; return; }
    roomBannerEl.style.display = 'block';
    roomBannerEl.innerHTML = '🌐 Room <b>' + roomInfo.code + '</b> · ' +
      roomInfo.players + '/2 players · ' + (roomInfo.isHost
        ? '👑 You are HOST — enter the gold START MATCH portal to start for everyone'
        : '⏳ Waiting for host — host enters the gold START MATCH portal');
  }
  function updateRoomBanner(info) {
    if (info && info.code) roomInfo = info;
    renderRoomBanner();
  }
  function clearRoom() { roomInfo = null; renderRoomBanner(); }
  function enterRoomWaiting(info) {
    // v1.7.3: waiting-room mode — walk Lobby Island, game does NOT start.
    roomInfo = info || roomInfo;
    enterLobby();
    renderRoomBanner();
    if (typeof showToast === 'function') showToast(roomInfo && roomInfo.isHost
      ? '🏝 Lobby: share code ' + roomInfo.code + ', then enter gold START portal when ready'
      : '🏝 Lobby: waiting for host to enter the gold START portal');
  }
  function leaveForMatch() {
    lobbyActive = false;
    if (window.__bwSetZone) window.__bwSetZone('match');
    coinsEl.style.display = 'none'; hintEl.style.display = 'none'; renderBoardClaim(); renderRoomBanner();
  }
  var hintEl = document.createElement('div'); hintEl.id = 'bwLobbyHint'; document.body.appendChild(hintEl);
  var shopEl = document.createElement('div'); shopEl.id = 'bwSkinShop'; document.body.appendChild(shopEl);
  var cdEl = document.createElement('div'); cdEl.id = 'bwCountdown';
  cdEl.innerHTML = '<div><div class="lbl">MATCH STARTS IN</div><div class="num">5</div></div>';
  document.body.appendChild(cdEl);

  function refreshCoins() { coinsEl.textContent = '🪙 ' + coins; }
  refreshCoins();

  /* ---- daily reward: small claim at the level/coins board only ----
     (floating goals panel removed 2026-12-28; hub Quick Play stays) */
  var boardClaimEl = document.createElement('button');
  boardClaimEl.id = 'bwBoardClaim';
  document.body.appendChild(boardClaimEl);
  var nearBoard = false, claimingDaily = false;
  function renderBoardClaim() {
    var daily = accountProfile && accountProfile.daily;
    var show = lobbyActive && nearBoard && daily && daily.canClaim && !claimingDaily;
    boardClaimEl.style.display = show ? 'block' : 'none';
    if (show) boardClaimEl.textContent =
      '🎁 Claim daily +' + daily.nextReward + ' coins — press C';
  }
  async function claimDailyAtBoard() {
    var daily = accountProfile && accountProfile.daily;
    if (!lobbyActive || !nearBoard || !daily || !daily.canClaim || claimingDaily) return;
    claimingDaily = true; renderBoardClaim();
    try {
      var data = await window.__bwAccount.claimDaily(); // applyProfile rebuilds board
      if (typeof showToast === 'function')
        showToast('Daily reward +' + data.reward.coins + ' coins — streak ' + data.reward.streak);
    } catch (e) {
      if (typeof showToast === 'function') showToast(e.message);
    }
    claimingDaily = false; renderBoardClaim();
  }
  boardClaimEl.onclick = claimDailyAtBoard;

  function renderSkinShop() {
    var rows = SKINS.map(function (s) {
      var isOwned = owned.indexOf(s.id) >= 0, isEq = equipped === s.id;
      var btn = isEq ? '<button disabled>EQUIPPED ✓</button>'
        : isOwned ? '<button data-eq="' + s.id + '">EQUIP</button>'
        : '<button data-buy="' + s.id + '"' + (coins < s.price ? ' disabled' : '') + '>BUY 🪙 ' + s.price + '</button>';
      return '<div class="bwSkinRow"><div class="bwSwatch" style="background:#' +
        s.shirt.toString(16).padStart(6, '0') + ';border-bottom:10px solid #' + s.pants.toString(16).padStart(6, '0') + '"></div>' +
        '<div class="nm">' + s.name + ((s.note || s.acc) ? ' <span style="color:#94a3b8;font-weight:600">· ' + (s.note || s.acc) + '</span>' : '') + '</div>' +
        '<div class="pr">' + (isOwned ? '' : '🪙 ' + s.price) + '</div>' + btn + '</div>';
    }).join('');
    shopEl.innerHTML = '<div class="card"><h2>👕 SKIN SHOP</h2>' +
      '<div class="sub">Coins: <b style="color:#f5c542">🪙 ' + coins + '</b> · win matches to earn +100 · skins are look only · armour tiers give protection</div>' +
      rows + '<button id="bwSkinClose" style="width:100%;min-height:48px;border-radius:12px;border:1px solid #475569;' +
      'background:#111c30;color:#fff;font-weight:800;cursor:pointer;margin-top:6px">CLOSE (E)</button></div>';
    shopEl.querySelectorAll('[data-buy]').forEach(function (b) {
      b.onclick = async function () {
        var s = skinById(b.getAttribute('data-buy'));
        if (coins < s.price || owned.indexOf(s.id) >= 0) return;
        if (!(window.__bwAccount && window.__bwAccount.loggedIn)) {
          if (typeof showToast === 'function') showToast('Log in to buy skins.');
          return;
        }
        try { await window.__bwAccount.buySkin(s.id); }
        catch (e) { if (typeof showToast === 'function') showToast(e.message); return; }
        renderSkinShop();
        if (typeof showToast === 'function') showToast('Skin unlocked: ' + s.name + ' 🎉');
      };
    });
    shopEl.querySelectorAll('[data-eq]').forEach(function (b) {
      b.onclick = async function () {
        var id = b.getAttribute('data-eq');
        if (!(window.__bwAccount && window.__bwAccount.loggedIn)) {
          if (typeof showToast === 'function') showToast('Log in to equip skins.');
          return;
        }
        try { await window.__bwAccount.equipSkin(id); }
        catch (e) { if (typeof showToast === 'function') showToast(e.message); return; }
        renderSkinShop();
      };
    });
    document.getElementById('bwSkinClose').onclick = function () { toggleSkinShop(false); };
  }
  function authed() { return Boolean(window.__bwAccount && window.__bwAccount.loggedIn); }
  function toggleSkinShop(show) {
    if (!authed()) { if (typeof showToast === 'function') showToast('Log in to play.'); return; }
    var open = show == null ? shopEl.style.display !== 'flex' : show;
    if (open) renderSkinShop();
    shopEl.style.display = open ? 'flex' : 'none';
    if (open && document.exitPointerLock) document.exitPointerLock();
  }

  /* ---------------- flow: enter lobby / portals / countdown ---------------- */
  function enterLobby() {
    if (!authed()) { if (typeof showToast === 'function') showToast('Log in to play.'); return; }
    lobbyActive = true; nearBoard = false;
    if (window.__bwSetZone) window.__bwSetZone('lobby');
    var endEl = document.getElementById('bwEndScreen'); // v1.7.3
    if (endEl) endEl.style.display = 'none';
    var ov = document.getElementById('overlay');
    if (ov) ov.style.display = 'none';
    coinsEl.style.display = 'block';
    hintEl.style.display = 'block';
    renderBoardClaim();
    hintEl.innerHTML = '🏝 <b>Lobby Island</b> — walk into a portal to play · <b>E</b> skin shop · <b>Esc</b> menu';
    if (typeof player !== 'undefined') {
      var spawnX = SPAWN.x + (roomInfo
        ? ((typeof myTeam !== 'undefined' && myTeam === 'red') ? 2.5 : -2.5) : 0);
      player.pos.set(spawnX, SPAWN.y, SPAWN.z);
      player.vel.set(0, 0, 0); player.yaw = Math.PI; player.pitch = -0.06; player.dead = false; player.__respawnGranted = false;
    }
    if (typeof bot !== 'undefined' && bot.mesh) bot.mesh.visible = false;
    applyEquippedSkin();
    var cv = document.querySelector('canvas');
    if (cv && cv.requestPointerLock) { try { cv.requestPointerLock()?.catch?.(function(){}); } catch(e){} }
  }
  function exitLobbyToMenu() {
    lobbyActive = false;
    coinsEl.style.display = 'none'; hintEl.style.display = 'none'; renderBoardClaim(); renderRoomBanner();
    var ov = document.getElementById('overlay');
    if (ov) ov.style.display = 'flex';
    // In a waiting room, Esc goes back to the waiting hub screen.
    if (roomInfo && typeof showHubView === 'function') showHubView('lobbyHubView');
    else if (typeof showMainHub === 'function') showMainHub();
  }
  function portalAction(id) {
    if (!authed()) { if (typeof showToast === 'function') showToast('Log in to play.'); return; }
    var inRoom = Boolean(roomInfo && typeof myRoomCode !== 'undefined' && myRoomCode);
    if (id === 'start') {
      // v1.7.3 host-only portal (server also validates host on START_GAME)
      if (!inRoom) {
        if (typeof showToast === 'function') showToast('🌀 Create or join a room first — START portal is for room hosts.');
        return; // stay in lobby, nothing starts
      }
      if (!(typeof isHost !== 'undefined' && isHost)) {
        if (typeof showToast === 'function') showToast('🌀 Only the HOST can enter the START portal. Waiting for host…');
        return; // non-host: nothing happens
      }
      if (typeof lobbyPlayerList !== 'undefined' && lobbyPlayerList.length < 2) {
        if (typeof showToast === 'function') showToast('⏳ Waiting for opponent — share room code ' + roomInfo.code + ' first!');
        return;
      }
      if (typeof startMultiplayerMatch === 'function') startMultiplayerMatch();
      return; // GAME_STARTING takes everyone to countdown -> match map
    }
    if (inRoom) {
      if (typeof showToast === 'function') showToast('🌐 You are in room ' + roomInfo.code + ' — host uses the gold START portal, or Esc back to waiting room.');
      return;
    }
    lobbyActive = false;
    coinsEl.style.display = 'none'; hintEl.style.display = 'none'; renderBoardClaim();
    if (id === 'quick') {
      // Same matchmaking queue as the hub Quick Play button: show hub
      // behind the queue card so Cancel lands back on the hub, not a
      // hidden-overlay lobby.
      var ovQ = document.getElementById('overlay');
      if (ovQ) ovQ.style.display = 'flex';
      if (document.exitPointerLock) document.exitPointerLock();
      if (typeof showMainHub === 'function') showMainHub();
      if (window.quickPlay) window.quickPlay();
    } else if (id === 'practice') {
      if (typeof startLocalGame === 'function') startLocalGame();
    } else {
      var ov = document.getElementById('overlay');
      if (ov) ov.style.display = 'flex';
      if (document.exitPointerLock) document.exitPointerLock();
      if (typeof showHubView === 'function') showHubView(id === 'create' ? 'createRoomView' : 'joinRoomView');
    }
  }

  function pulseNum(el){ el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
  // 5s frozen countdown after any match start (practice + multiplayer + legacy)
  function withCountdown(orig) {
    return function () {
      window.__bwMatchEnded = false; // v1.7.3: new match may end again
      var endEl = document.getElementById('bwEndScreen');
      if (endEl) endEl.style.display = 'none';
      var r = orig.apply(this, arguments);
      lobbyActive = false;
      coinsEl.style.display = 'none'; hintEl.style.display = 'none'; renderBoardClaim();
      matchDeaths = 0; wasDead = false; matchStartAt = Date.now();
      if (window.__bwAccount && window.__bwAccount.beginMatch) window.__bwAccount.beginMatch();
      if (typeof gameRunning !== 'undefined') gameRunning = false;
      countdownActive = true;
      cdEl.style.display = 'flex';
      var numEl = cdEl.querySelector('.num'), lblEl = cdEl.querySelector('.lbl');
      lblEl.textContent = 'MATCH STARTS IN'; numEl.textContent = 5; pulseNum(numEl);
      if (typeof sfx !== 'undefined' && sfx.playTone) sfx.playTone(660, 'sine', 0.15, 0.2);
      // Camera at spawn during countdown (world must be visible, not black):
      // gameRunning is paused, so updatePlayer will not move the camera.
      var snapCam = function () {
        try {
          if (typeof camera !== 'undefined' && typeof player !== 'undefined') {
            camera.position.set(player.pos.x, player.pos.y + 1.62, player.pos.z);
            camera.rotation.order = 'YXZ'; camera.rotation.y = player.yaw; camera.rotation.x = player.pitch || 0;
          }
        } catch (e) {}
      };
      snapCam();
      // Deadline-based (not decrement-per-tick): a throttled/slow interval can
      // never stretch the countdown or leave gameRunning=false with a frozen
      // timer. Failsafe timeout forces GO even if the interval is starved.
      var deadline = Date.now() + 5000, lastN = 5, done = false;
      var finish = function () {
        if (done) return; done = true;
        clearInterval(iv);
        lblEl.textContent = ''; numEl.textContent = 'GO!'; pulseNum(numEl);
        numEl.style.color = '#4ade80';
        if (typeof sfx !== 'undefined' && sfx.playTone) sfx.playTone(1180, 'sine', 0.3, 0.25);
        snapCam();
        if (typeof gameRunning !== 'undefined') gameRunning = true;
        countdownActive = false;
        setTimeout(function () { cdEl.style.display = 'none'; numEl.style.color = '#fff'; }, 650);
      };
      var iv = setInterval(function () {
        snapCam();
        var remain = deadline - Date.now();
        if (remain <= 0) { finish(); return; }
        var n = Math.ceil(remain / 1000);
        if (n !== lastN) {
          lastN = n; numEl.textContent = n; pulseNum(numEl);
          if (typeof sfx !== 'undefined' && sfx.playTone) sfx.playTone(660, 'sine', 0.15, 0.2);
        }
      }, 200);
      setTimeout(finish, 5400); // failsafe GO
      return r;
    };
  }
  ['startLocalGame', 'startMultiplayerGame', 'startMatch'].forEach(function (name) {
    if (typeof window[name] === 'function') window[name] = withCountdown(window[name]);
  });
  // localPlayBtn onclick was bound to the original startLocalGame reference;
  // rebind so practice also gets the countdown. Portal uses window lookup too.
  var lpBtn = document.getElementById('localPlayBtn');
  if (lpBtn) lpBtn.onclick = function () { window.startLocalGame(); };

  // coin rewards on match end
  if (typeof endGame === 'function') {
    var origEnd = endGame;
    endGame = function (isVictory) {
      var kills = typeof player !== 'undefined' ? (player.kills || 0) : 0;
      var finalKills = typeof player !== 'undefined' ? (player.finalKills || 0) : 0;
      if (window.__bwAccount && window.__bwAccount.loggedIn) {
        // Server computes + saves the reward (idempotent match id);
        // local coins are NOT touched, profile refresh overwrites them.
        window.__bwAccount.reportMatch({
          result: isVictory ? 'win' : 'loss', kills: kills,
          mode: (typeof isMultiplayer !== 'undefined' && isMultiplayer) ? 'multiplayer' : 'practice',
          deaths: matchDeaths, finalKills: finalKills,
          durationSec: Math.max(0, Math.round((Date.now() - matchStartAt) / 1000))
        }).catch(function () {
          if (typeof showToast === 'function') showToast('Match reward could not be saved (server waking?)');
        });
      } /* not logged in: no local coins/stats fallback, ever */
      return origEnd(isVictory);
    };
  }

  // Enter-lobby button in the hub (above SOLO card content)
  var hub = document.getElementById('hubView');
  if (hub) {
    var btn = document.createElement('button');
    btn.id = 'bwLobbyBtn';
    btn.textContent = '🏝 ENTER LOBBY ISLAND — portals · skin shop · parkour';
    btn.onclick = enterLobby;
    var soloCard = document.getElementById('localPlayBtn');
    if (soloCard && soloCard.parentNode) soloCard.parentNode.insertBefore(btn, soloCard);
    else hub.appendChild(btn);
  }

  document.addEventListener('keydown', function (e) {
    if (!lobbyActive) return;
    if (e.key === 'e' || e.key === 'E') toggleSkinShop();
    if (e.key === 'c' || e.key === 'C') claimDailyAtBoard();
    if (e.key === 'Escape' && shopEl.style.display === 'flex') toggleSkinShop(false);
  });
  document.addEventListener('pointerlockchange', function () {
    // Esc in lobby (no shop open) returns to menu after a beat
    if (lobbyActive && !document.pointerLockElement && shopEl.style.display !== 'flex' && !countdownActive) {
      setTimeout(function () {
        if (lobbyActive && !document.pointerLockElement && shopEl.style.display !== 'flex') exitLobbyToMenu();
      }, 350);
    }
  });

  /* ---------------- per-frame: lobby walk, portals, menu orbit, anim ---------------- */
  var last = performance.now(), portalCooldown = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    // v1.8.1: lobby group hidden during a match — skip its animation
    // work entirely instead of posing displays nobody can see.
    if (group && !group.visible && !lobbyActive) return;
    var t = now / 1000;
    animated.forEach(function (a) {
      if (a.kind === 'bobSpin') { a.obj.rotation.y += a.speed || 0.012; a.obj.position.y = a.baseY + Math.sin(t * 1.7 + a.phase) * 0.14; }
      else if (a.kind === 'veil') { a.obj.material.opacity = 0.24 + 0.16 * (0.5 + 0.5 * Math.sin(t * 2.6 + a.phase)); var vs = 1 + Math.sin(t * 3.4 + a.phase) * 0.035; a.obj.scale.set(vs, 1 + Math.sin(t * 2.2 + a.phase) * 0.02, 1); }
      else if (a.kind === 'pulse') { var s = 1 + Math.sin(t * 2.6 + a.phase) * 0.12; a.obj.scale.set(s, s, s); }
      else if (a.kind === 'sway') { a.obj.rotation.x = Math.sin(t * 1.6 + a.phase) * 0.07; }
      else if (a.kind === 'display') {
        a.obj.rotation.y += dt * 0.85;   // turntable
        a.obj.position.y = a.baseY + Math.abs(Math.sin(t * 2.2 + a.phase)) * 0.07;
        if (window.__anim) window.__anim.pose(a.model,
          { t: t + a.phase, speed: 0, onGround: true,
            emote: 'wave', emoteP: ((t + a.phase) % 4) / 1.6 }, dt);
      }
    });

    if (typeof player !== 'undefined' && typeof gameRunning !== 'undefined' && gameRunning) {
      if (player.dead && !wasDead) matchDeaths++;
      wasDead = !!player.dead;
    }
    var ovEl = document.getElementById('overlay');
    var inMenu = typeof gameRunning !== 'undefined' && !gameRunning && !lobbyActive && !countdownActive && !preview && (!ovEl || ovEl.style.display !== 'none'); // v1.4.9: never menu-orbit during match countdown (black join)
    if (inMenu && typeof camera !== 'undefined') {
      // slow orbit around lobby island behind the hub menu
      var ang = t * 0.07;
      camera.position.set(L.x + Math.sin(ang) * 40, L.y + 16, L.z + Math.cos(ang) * 40);
      camera.up.set(0, 1, 0);
      camera.lookAt(L.x, L.y + 3.5, L.z);
      if (typeof playerModel !== 'undefined' && playerModel.group) {
        playerModel.group.position.set(SPAWN.x, SPAWN.y, SPAWN.z - 4);
        playerModel.group.rotation.y = Math.PI + Math.sin(t * 0.6) * 0.3;
      }
    }

    if (lobbyActive && typeof player !== 'undefined') {
      if (shopEl.style.display !== 'flex' && typeof updatePlayer === 'function') {
        try { updatePlayer(dt); } catch (e) {}
      }
      if (player.pos.y < L.y - 14) {           // fell off: back to spawn plaza
        player.pos.set(SPAWN.x, SPAWN.y + 1, SPAWN.z); player.vel.set(0, 0, 0);
      }
      portalCooldown -= dt;
      if (portalCooldown <= 0) {
        for (var i = 0; i < PORTALS.length; i++) {
          var pt = PORTALS[i];
          var dx = player.pos.x - pt.x, dz = player.pos.z - pt.z;
          if (dx * dx + dz * dz < 2.6 && Math.abs(player.pos.y - (L.y + 1)) < 2.5) {
            portalCooldown = 2;
            portalAction(pt.id);
            break;
          }
        }
      }
      // v1.7.3: broadcast lobby position so roommates see your character
      if (roomInfo && typeof sendPlayerUpdate === 'function' &&
          now - (window.__bwLobbyUpdateAt || 0) > 100) {
        window.__bwLobbyUpdateAt = now;
        try { sendPlayerUpdate(); } catch (e) {}
      }
      var bdx = player.pos.x - BOARD_POS.x, bdz = player.pos.z - BOARD_POS.z;
      var wasNearBoard = nearBoard;
      nearBoard = bdx * bdx + bdz * bdz < 30;
      if (nearBoard !== wasNearBoard) renderBoardClaim();
      // near skin displays -> hint
      var nearShop = displays.some(function (d) {
        var dx = player.pos.x - d.x, dz = player.pos.z - d.z;
        return dx * dx + dz * dz < 16;
      });
      hintEl.innerHTML = nearBoard
        ? '⭐ <b>Level ' + (stats.level || 1) + '</b> · 🪙 <b>' + coins + ' coins</b>' +
          ((accountProfile && accountProfile.daily && accountProfile.daily.canClaim)
            ? ' · <b>C</b> claim daily' : '')
        : nearShop
        ? '👕 <b>Skin Shop</b> — press <b>E</b> to buy / equip · 🪙 ' + coins
        : roomInfo
          ? (roomInfo.isHost
            ? '👑 <b>Host</b> — gold START MATCH portal starts for everyone · <b>Esc</b> waiting room'
            : '⏳ <b>Waiting for host</b> — gold START portal is host-only · <b>Esc</b> waiting room')
          : '🏝 <b>Lobby Island</b> — walk into a portal to play · <b>E</b> skin shop · <b>Esc</b> menu';
    }
  }
  requestAnimationFrame(tick);

  /* build + rebuild voxel floor after each generateMap (chained wrapper) */
  buildLobby();
  applyEquippedSkin();
  if (typeof generateMap === 'function') {
    var prevGenerate = generateMap;
    generateMap = function (mapName) {
      var r = prevGenerate(mapName);
      try { buildLobby(); } catch (e) { console.warn('lobby rebuild failed', e); }
      return r;
    };
  }

  /* preview-photo mode: ?preview=lobby|shop|portal|bed|map — clean camera, no UI */
  var preview = new URLSearchParams(location.search).get('preview');
  if (preview) {
    var hide = function () {
      ['overlay', 'bwEnhBar', 'gpuDiagnostic'].forEach(function (id) {
        var el = document.getElementById(id); if (el) el.style.display = 'none';
      });
      var st = document.createElement('style');
      st.textContent = 'body *{visibility:hidden!important}canvas{visibility:visible!important}';
      document.head.appendChild(st);
    };
    hide(); setTimeout(hide, 600);
    lobbyActive = false;
    if (typeof inHandGroup !== 'undefined') inHandGroup.visible = false;
    var views = {
      lobby:  { pos: [L.x + 32, L.y + 19, L.z + 40], look: [L.x, L.y + 2, L.z - 2] },
      shop:   { pos: [L.x - 13, L.y + 4.2, L.z + 0.5], look: [L.x - 13, L.y + 2.6, L.z + 9.5] },
      portal: { pos: [L.x + 0.5, L.y + 8, L.z + 26], look: [L.x, L.y + 2, L.z - 12] },
      board:  { pos: [BOARD_POS.x - 7.5, L.y + 4.6, BOARD_POS.z + 7.5], look: [BOARD_POS.x, L.y + 3.4, BOARD_POS.z] },
      map:    { pos: [52, 42, 88], look: [0, 1, 6] },
      base:   { pos: [24, 15, 88], look: [0, 2, 58] },
      mid:    { pos: [26, 17, 30], look: [0, 4, 0] }
    };
    var v = views[preview] || views.lobby;
    var fixCam = function () {
      camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
      camera.up.set(0, 1, 0);
      camera.lookAt(v.look[0], v.look[1], v.look[2]);
    };
    fixCam();
    setInterval(fixCam, 120);
    if (typeof playerModel !== 'undefined' && playerModel.group && preview !== 'shop') {
      playerModel.group.position.set(SPAWN.x, SPAWN.y - 80, SPAWN.z - 6); // out of preview frame
      playerModel.group.rotation.y = Math.PI;
    }
  }

  function applyProfile(p) {
    accountProfile = p || null;
    if (!p) {
      coins = 0; owned = ['classic']; equipped = 'classic';
      stats = { wins: 0, games: 0, finalKills: 0, kills: 0, deaths: 0, xp: 0, level: 1 };
      refreshCoins(); applyEquippedSkin(); renderBoardClaim();
    }
    if (p) {
      coins = p.coins; owned = p.ownedSkins.slice(); equipped = p.equippedSkin;
      stats = { wins: p.wins, games: p.games, finalKills: p.finalKills,
        kills: p.kills, deaths: p.deaths, xp: p.xp, level: p.level };
      saveEconomy(); refreshCoins(); applyEquippedSkin(); buildLobby(); renderBoardClaim();
    }
  }
  window.__bwLobby = {
    enter: enterLobby, skins: SKINS, rebuild: buildLobby, applyProfile: applyProfile,
    enterRoomWaiting: enterRoomWaiting, updateRoomBanner: updateRoomBanner,
    clearRoom: clearRoom, leaveForMatch: leaveForMatch,
    get roomInfo() { return roomInfo; },
    get coins() { return coins; }, get equipped() { return equipped; },
    get active() { return lobbyActive; },
    portals: PORTALS, boardPos: BOARD_POS,
    get nearBoard() { return nearBoard; }
  };
})();
