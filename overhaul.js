/* Bed Wars v1.1.0 — visual overhaul layer (2026-12-24)
   New map dressing + smoother models, code-built only (no generation).
   Decorative smooth geometry over the existing voxel gameplay surfaces:
   tapered island undersides, base stalls/forges/banners/trees/lanterns,
   diamond crystal shrines, emerald temple mid, floating rocks.
   Decoration is non-colliding; all gameplay coordinates (spawns, beds,
   generators, shop, bot paths) are unchanged from v1.0.0.
   Shared geometries/materials + a few InstancedMeshes keep it low-spec. */
(function () {
  'use strict';
  if (typeof THREE === 'undefined' || typeof scene === 'undefined') return;

  /* ---------- shared smooth-model helpers ---------- */
  var geoCache = {};
  function G(key, make) { return geoCache[key] || (geoCache[key] = make()); }
  function phong(color, opts) {
    opts = opts || {};
    return new THREE.MeshPhongMaterial({
      color: color, shininess: opts.shininess != null ? opts.shininess : 18,
      specular: opts.specular != null ? opts.specular : 0x222233,
      emissive: opts.emissive || 0x000000,
      emissiveIntensity: opts.emissiveIntensity != null ? opts.emissiveIntensity : 1,
      transparent: !!opts.transparent, opacity: opts.opacity != null ? opts.opacity : 1,
      flatShading: !!opts.flat, side: opts.side || THREE.FrontSide
    });
  }
  // Rounded box via extruded rounded-rect shape with bevel (smooth edges).
  function rboxGeo(w, h, d, r) {
    r = Math.min(r || 0.06, w / 2 - 0.01, h / 2 - 0.01);
    var s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    var bev = Math.min(0.045, d / 3);
    var g = new THREE.ExtrudeGeometry(s, {
      depth: Math.max(0.01, d - bev * 2), bevelEnabled: true,
      bevelThickness: bev, bevelSize: bev * 0.9, bevelSegments: 2, curveSegments: 5
    });
    g.translate(0, 0, -d / 2 + bev);
    return g;
  }
  function mesh(geo, mat, x, y, z, parent) {
    var m = new THREE.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    if (parent) parent.add(m);
    return m;
  }

  var THEMES = {
    amazon:     { rock: 0x6b4a2f, rockDark: 0x4a3120, rim: 0x8a6a44, leaf: 0x3e8e3a, leaf2: 0x57a83e, trunk: 0x6b4423, stone: 0x9aa3ad, stoneDark: 0x6e7780, accent: 0xf5c542 },
    lighthouse: { rock: 0xb09a72, rockDark: 0x84704f, rim: 0xd8c49a, leaf: 0x4d9e57, leaf2: 0x6cb96a, trunk: 0x8a6a44, stone: 0xcac2b2, stoneDark: 0x9a927f, accent: 0xf5c542 },
    dragon:     { rock: 0x35304a, rockDark: 0x201c30, rim: 0x4a4468, leaf: 0x2e5e4e, leaf2: 0x3a7a5e, trunk: 0x2a2438, stone: 0x55506e, stoneDark: 0x38344c, accent: 0xa78bfa },
    frostbite:  { rock: 0x8fa3b8, rockDark: 0x64788e, rim: 0xdcecf7, leaf: 0x5e8e7a, leaf2: 0x7ab098, trunk: 0x5a4632, stone: 0xb8c8d8, stoneDark: 0x8498ac, accent: 0x7dd3fc }
  };

  var group = null, animated = [], bannerMats = {};

  function bannerTexture(colorCss, glyph) {
    var c = document.createElement('canvas'); c.width = 128; c.height = 192;
    var x = c.getContext('2d');
    x.fillStyle = colorCss; x.fillRect(0, 0, 128, 192);
    x.fillStyle = 'rgba(255,255,255,.92)'; x.fillRect(0, 0, 128, 14); x.fillRect(0, 178, 128, 14);
    x.beginPath(); x.arc(64, 84, 40, 0, 6.29); x.fillStyle = 'rgba(255,255,255,.95)'; x.fill();
    x.fillStyle = colorCss; x.font = 'bold 52px system-ui,sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(glyph, 64, 88);
    x.fillStyle = 'rgba(0,0,0,.18)';
    for (var i = 0; i < 5; i++) x.fillRect(12 + i * 26, 0, 7, 192); // cloth folds
    var t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  }

  function build(themeName) {
    var T = THEMES[themeName] || THEMES.amazon;
    if (group) { scene.remove(group); }
    group = new THREE.Group(); group.name = 'bwOverhaul'; scene.add(group);
    group.visible = window.__bwRenderZone === 'match';
    animated = [];

    var matRock = phong(T.rock, { flat: true, shininess: 4 });
    var matRockDark = phong(T.rockDark, { flat: true, shininess: 4 });
    var matRim = phong(T.rim, { shininess: 10 });
    var matStone = phong(T.stone, { shininess: 14 });
    var matStoneDark = phong(T.stoneDark, { shininess: 10 });
    var matTrunk = phong(T.trunk, { shininess: 6 });
    var matLeaf = phong(T.leaf, { flat: true, shininess: 6 });
    var matLeaf2 = phong(T.leaf2, { flat: true, shininess: 6 });
    var matWood = phong(0x8a5a33, { shininess: 12 });
    var matWoodDark = phong(0x5f3d22, { shininess: 10 });
    var matGold = phong(0xf5c542, { shininess: 70, specular: 0x886622 });
    var matLamp = phong(0xffd98a, { emissive: 0xffaa33, emissiveIntensity: 0.45, shininess: 30 });
    var matBlue = phong(0x2563eb, { shininess: 22 });
    var matRed = phong(0xdc2626, { shininess: 22 });
    var matWhite = phong(0xf4f6f8, { shininess: 20 });
    var matBlack = phong(0x14181f, { shininess: 26 });
    var matDiamond = phong(0x5fd8e8, { emissive: 0x1a7a8a, emissiveIntensity: 0.35, shininess: 90, specular: 0xaaffff, flat: true });
    var matEmerald = phong(0x2ee06e, { emissive: 0x0d7a34, emissiveIntensity: 0.4, shininess: 90, specular: 0xaaffcc, flat: true });
    var matForgeCore = phong(0xff8a3d, { emissive: 0xff5a00, emissiveIntensity: 0.6, shininess: 20 });

    /* ----- tapered island underside (lathe profile, rock strata) ----- */
    function islandUnderside(cx, cz, topY, radius, depth, crystalMat) {
      var pts = [];
      var prof = [[1.0, 0], [0.97, -0.10], [0.86, -0.26], [0.70, -0.44], [0.52, -0.62], [0.34, -0.78], [0.17, -0.91], [0.02, -1.0]];
      prof.forEach(function (p) { pts.push(new THREE.Vector2(Math.max(0.02, p[0] * radius), p[1] * depth)); });
      var geo = new THREE.LatheGeometry(pts, 26);
      // strata vertex colours: alternate rock shades down the profile
      var posA = geo.attributes.position, colors = new Float32Array(posA.count * 3);
      var cA = new THREE.Color(T.rock), cB = new THREE.Color(T.rockDark), tmp = new THREE.Color();
      for (var i = 0; i < posA.count; i++) {
        var f = Math.min(1, Math.max(0, -posA.getY(i) / depth));
        tmp.copy(cA).lerp(cB, f);
        if (Math.floor(f * 7) % 2 === 0) tmp.multiplyScalar(1.07);
        colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      var m = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
        vertexColors: true, flatShading: true, shininess: 5, specular: 0x111111
      }));
      m.position.set(cx, topY, cz); group.add(m);
      // rim collar under the voxel top
      var rim = mesh(G('rim' + radius, function () { return new THREE.CylinderGeometry(radius * 1.01, radius * 0.94, 0.85, 26); }),
        matRim, cx, topY - 0.55, cz, group);
      rim.scale.y = 1;
      // crystal spikes poking from the underside
      if (crystalMat) {
        for (var k = 0; k < 5; k++) {
          var a = k / 5 * Math.PI * 2 + radius;
          var spike = mesh(G('spike', function () { return new THREE.OctahedronGeometry(0.55); }), crystalMat,
            cx + Math.cos(a) * radius * 0.45, topY - depth * (0.42 + (k % 3) * 0.14), cz + Math.sin(a) * radius * 0.45, group);
          spike.scale.set(0.55, 2.1, 0.55); spike.rotation.z = Math.cos(a) * 0.5; spike.rotation.x = -Math.sin(a) * 0.5;
        }
      }
    }

    function tree(x, y, z, s) {
      var t = new THREE.Group(); t.position.set(x, y, z); t.scale.setScalar(s || 1); group.add(t);
      mesh(G('trunk', function () { return new THREE.CylinderGeometry(0.22, 0.34, 2.2, 8); }), matTrunk, 0, 1.1, 0, t);
      var blobs = [[0, 3.1, 0, 1.55], [-0.95, 2.5, 0.3, 1.05], [0.95, 2.6, -0.25, 1.1], [0.15, 3.95, 0.1, 1.0]];
      blobs.forEach(function (b, i) {
        var m = mesh(G('leafBlob', function () { return new THREE.IcosahedronGeometry(1, 1); }),
          i % 2 ? matLeaf2 : matLeaf, b[0], b[1], b[2], t);
        m.scale.set(b[3], b[3] * 0.86, b[3]);
      });
      // hanging lantern
      mesh(G('lampBall', function () { return new THREE.SphereGeometry(0.17, 12, 10); }), matLamp, 0.95, 2.05, 0.45, t);
      return t;
    }

    function lanternPost(x, y, z, matAccent) {
      var g = new THREE.Group(); g.position.set(x, y, z); group.add(g);
      mesh(G('post', function () { return new THREE.CylinderGeometry(0.09, 0.12, 2.6, 8); }), matBlack, 0, 1.3, 0, g);
      mesh(G('postBase', function () { return new THREE.CylinderGeometry(0.34, 0.42, 0.3, 10); }), matStoneDark, 0, 0.15, 0, g);
      var lamp = mesh(G('lampBall', function () { return new THREE.SphereGeometry(0.26, 14, 12); }), matLamp, 0, 2.85, 0, g);
      mesh(G('lampCap', function () { return new THREE.ConeGeometry(0.42, 0.34, 10); }), matAccent || matBlack, 0, 3.22, 0, g);
      animated.push({ obj: lamp, kind: 'pulse', phase: x + z });
      return g;
    }

    function banner(x, y, z, rotY, colorCss, glyph) {
      var key = colorCss + glyph;
      if (!bannerMats[key]) bannerMats[key] = new THREE.MeshPhongMaterial({
        map: bannerTexture(colorCss, glyph), side: THREE.DoubleSide, shininess: 8
      });
      var g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rotY; group.add(g);
      mesh(G('bannerPole', function () { return new THREE.CylinderGeometry(0.07, 0.09, 4.6, 8); }), matWoodDark, 0, 2.3, 0, g);
      mesh(G('finial', function () { return new THREE.SphereGeometry(0.16, 12, 10); }), matGold, 0, 4.72, 0, g);
      var bar = mesh(G('bannerBar', function () { return new THREE.CylinderGeometry(0.05, 0.05, 1.7, 8); }), matWoodDark, 0, 4.35, 0, g);
      bar.rotation.z = Math.PI / 2;
      // tapered cloth: plane bent slightly, pointed bottom via shape geometry
      var shape = new THREE.Shape();
      shape.moveTo(-0.72, 0); shape.lineTo(0.72, 0); shape.lineTo(0.72, -2.0);
      shape.lineTo(0, -2.55); shape.lineTo(-0.72, -2.0); shape.closePath();
      var clothGeo = new THREE.ShapeGeometry(shape, 4);
      // simple UVs so the banner texture maps across the cloth
      var uv = clothGeo.attributes.uv, pp = clothGeo.attributes.position;
      for (var i = 0; i < uv.count; i++) uv.setXY(i, (pp.getX(i) + 0.72) / 1.44, (pp.getY(i) + 2.55) / 2.55);
      var cloth = new THREE.Mesh(clothGeo, bannerMats[key]);
      cloth.position.y = 4.32; g.add(cloth);
      animated.push({ obj: cloth, kind: 'sway', phase: x * 0.7 + z });
      return g;
    }

    function crystalCluster(x, y, z, mat, s) {
      var g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(s || 1); group.add(g);
      mesh(G('pedestal', function () { return new THREE.CylinderGeometry(1.15, 1.45, 0.55, 10); }), matStoneDark, 0, 0.27, 0, g);
      mesh(G('pedestalTop', function () { return new THREE.CylinderGeometry(0.92, 1.1, 0.3, 10); }), matStone, 0, 0.68, 0, g);
      var shards = [[0, 1.75, 0, 0.62, 2.6, 0], [-0.55, 1.25, 0.25, 0.4, 1.7, 0.42], [0.58, 1.35, -0.2, 0.44, 1.9, -0.38], [0.1, 1.05, 0.6, 0.3, 1.25, 0.2]];
      shards.forEach(function (sh) {
        var m = mesh(G('shard', function () { return new THREE.OctahedronGeometry(0.5); }), mat, sh[0], sh[1], sh[2], g);
        m.scale.set(sh[3] * 1.15, sh[4], sh[3] * 1.15); m.rotation.z = sh[5];
      });
      animated.push({ obj: g, kind: 'bobSpin', baseY: y, phase: x + z });
      return g;
    }

    /* ================= TEAM BASES (blue z=+60, red z=-60) ================= */
    function base(cz, isBlue) {
      var dir = isBlue ? 1 : -1;               // toward own back wall
      var matTeam = isBlue ? matBlue : matRed;
      var css = isBlue ? '#2563eb' : '#dc2626';
      islandUnderside(0.5, cz + 0.5, 0.55, 17.5, 15, matTeam);

      // bed dais + team ring (bed itself at 0.5,1,cz+dir*4.5)
      mesh(G('dais', function () { return new THREE.CylinderGeometry(2.5, 2.9, 0.5, 22); }), matStone, 0.5, 0.78, cz + dir * 4.5, group);
      var ring = mesh(G('daisRing', function () { return new THREE.TorusGeometry(2.55, 0.11, 10, 36); }), matTeam, 0.5, 1.04, cz + dir * 4.5, group);
      ring.rotation.x = Math.PI / 2;

      // spawn pad (spawn 0.5,1,cz-dir*14.5 practice / cz+0.5 room start)
      mesh(G('spawnPad', function () { return new THREE.CylinderGeometry(1.7, 1.95, 0.34, 20); }), matStoneDark, 0.5, 0.85, cz - dir * 13.5, group);
      var sRing = mesh(G('spawnRing', function () { return new THREE.TorusGeometry(1.45, 0.09, 10, 32); }), matTeam, 0.5, 1.04, cz - dir * 13.5, group);
      sRing.rotation.x = Math.PI / 2;
      animated.push({ obj: sRing, kind: 'spinFlat', phase: cz });

      // banners flanking the bed + at spawn
      banner(-4.5, 1, cz + dir * 6.5, dir > 0 ? Math.PI : 0, css, '⚔');
      banner(5.5, 1, cz + dir * 6.5, dir > 0 ? Math.PI : 0, css, '⚔');
      banner(-3.5, 1, cz - dir * 15.5, dir > 0 ? 0 : Math.PI, css, '🛏');

      // shop stall (NPC at 9.5,2,cz-dir*1.5 on endstone platform x6..12)
      var sx = 9.5, sz = cz - dir * 1.5;
      var stall = new THREE.Group(); stall.position.set(sx, 2, sz); stall.rotation.y = dir > 0 ? Math.PI : 0; group.add(stall);
      mesh(rboxGeo(3.6, 0.95, 1.1, 0.1), matWood, 0, 0.48, 1.35, stall);                    // counter
      mesh(rboxGeo(3.85, 0.16, 1.35, 0.06), matWoodDark, 0, 1.02, 1.35, stall);            // counter top
      [[-1.85, 1.7], [1.85, 1.7], [-1.85, -1.15], [1.85, -1.15]].forEach(function (p) {
        mesh(G('stallPost', function () { return new THREE.CylinderGeometry(0.11, 0.13, 3.3, 8); }), matWoodDark, p[0], 1.65, p[1], stall);
      });
      var awning = mesh(rboxGeo(4.5, 0.14, 3.6, 0.06), matTeam, 0, 3.42, 0.3, stall);       // team awning
      awning.rotation.x = 0.16;
      var awningTrim = mesh(rboxGeo(4.5, 0.3, 0.1, 0.04), matWhite, 0, 3.12, 2.02, stall); // scalloped edge strip
      awningTrim.rotation.x = 0.16;
      // goods on the counter: mini sword, apple, wool stack, TNT crate
      var miniBlade = mesh(G('miniBlade', function () { return new THREE.ConeGeometry(0.09, 0.95, 4); }), phong(0xdbe4ee, { shininess: 80, specular: 0x99aacc, flat: true }), -1.25, 1.62, 1.35, stall);
      miniBlade.rotation.z = 0.5;
      mesh(G('appleBall', function () { return new THREE.SphereGeometry(0.21, 14, 12); }), matGold, -0.35, 1.32, 1.35, stall);
      mesh(rboxGeo(0.52, 0.52, 0.52, 0.09), matTeam, 0.55, 1.37, 1.35, stall);
      var tnt = mesh(rboxGeo(0.62, 0.62, 0.62, 0.06), phong(0xc22e22, { shininess: 14 }), 1.45, 1.42, 1.35, stall);
      mesh(rboxGeo(0.66, 0.2, 0.66, 0.04), matWhite, 1.45, 1.42, 1.35, stall);              // TNT band
      // barrels + crates beside stall
      [[-2.7, 0.9], [-2.7, -0.1]].forEach(function (p) {
        mesh(G('barrel', function () { return new THREE.CylinderGeometry(0.42, 0.42, 0.95, 12); }), matWood, p[0], 0.48, p[1], stall);
        var hoop = mesh(G('hoop', function () { return new THREE.TorusGeometry(0.43, 0.045, 8, 20); }), matBlack, p[0], 0.72, p[1], stall);
        hoop.rotation.x = Math.PI / 2;
      });
      mesh(rboxGeo(0.85, 0.85, 0.85, 0.07), matWood, 2.75, 0.43, 0.6, stall);

      // generator forge (drops at -9.5/-7, 2.2, cz-dir*7.5)
      var fx = -8.25, fz = cz - dir * 7.5;
      var forge = new THREE.Group(); forge.position.set(fx, 1, fz); group.add(forge);
      mesh(G('forgeBase', function () { return new THREE.CylinderGeometry(2.3, 2.7, 0.55, 18); }), matStoneDark, 0, 0.28, 0, forge);
      mesh(rboxGeo(2.5, 1.5, 1.7, 0.22), matStone, 0, 1.25, -dir * 0.9, forge);            // furnace body
      var mouth = mesh(G('forgeMouth', function () { return new THREE.CylinderGeometry(0.52, 0.52, 0.24, 18); }), matForgeCore, 0, 1.15, -dir * 0.02, forge);
      mouth.rotation.x = Math.PI / 2;
      animated.push({ obj: mouth, kind: 'forgePulse', phase: cz });
      mesh(G('chimney', function () { return new THREE.CylinderGeometry(0.34, 0.46, 2.3, 10); }), matStoneDark, 0.75, 3.0, -dir * 0.9, forge);
      mesh(G('chimneyCap', function () { return new THREE.ConeGeometry(0.62, 0.5, 10); }), matBlack, 0.75, 4.35, -dir * 0.9, forge);
      // anvil + ingot piles
      mesh(rboxGeo(1.15, 0.34, 0.5, 0.08), phong(0x3a414c, { shininess: 60, specular: 0x667788 }), -1.55, 0.95, dir * 0.9, forge);
      mesh(rboxGeo(0.55, 0.62, 0.55, 0.08), matWoodDark, -1.55, 0.55, dir * 0.9, forge);
      [[1.5, 0xe8edf2], [1.95, 0xf5c542]].forEach(function (p) {
        for (var i = 0; i < 3; i++) {
          var ing = mesh(rboxGeo(0.52, 0.17, 0.3, 0.05), phong(p[1], { shininess: 65, specular: 0x888888 }),
            p[0], 0.65 + i * 0.18, dir * 0.9 + (i % 2) * 0.12, forge);
          ing.rotation.y = i * 0.5;
        }
      });
      // upgrade totems: sharpness sword / protection shield / forge flame / haste boot icons on posts
      var icons = [
        { x: -13.5, build: function (g) { var b = mesh(G('iconBlade', function () { return new THREE.ConeGeometry(0.16, 1.15, 4); }), phong(0xdbe4ee, { shininess: 80, flat: true }), 0, 0.35, 0, g); b.rotation.z = 0.6; } },
        { x: -11.5, build: function (g) { var s = mesh(rboxGeo(0.72, 0.92, 0.14, 0.2), matTeam, 0, 0.2, 0, g); mesh(G('iconBoss', function () { return new THREE.SphereGeometry(0.16, 12, 10); }), matGold, 0, 0.2, -0.1, g); } },
        { x: -5.5, build: function (g) { mesh(G('iconFlame', function () { return new THREE.ConeGeometry(0.3, 0.95, 10); }), matForgeCore, 0, 0.3, 0, g); } },
        { x: -3.5, build: function (g) { mesh(rboxGeo(0.34, 0.62, 0.75, 0.1), phong(0x7dd3fc, { emissive: 0x1a5a7a, emissiveIntensity: 0.5 }), 0, 0.1, 0.12, g); } }
      ];
      icons.forEach(function (ic) {
        var g = new THREE.Group(); g.position.set(ic.x, 1, cz - dir * 11.5); group.add(g);
        mesh(G('totemPost', function () { return new THREE.CylinderGeometry(0.13, 0.17, 1.7, 8); }), matWoodDark, 0, 0.85, 0, g);
        mesh(G('totemTop', function () { return new THREE.CylinderGeometry(0.52, 0.62, 0.22, 12); }), matStone, 0, 1.8, 0, g);
        var holder = new THREE.Group(); holder.position.y = 2.05; g.add(holder); ic.build(holder);
        animated.push({ obj: holder, kind: 'bobSpin', baseY: 2.05, phase: ic.x + cz });
      });

      // trees + lanterns at island edges (away from paths)
      tree(-14.5, 1, cz + dir * 9.5, 1.15);
      tree(14.5, 1, cz - dir * 6.5, 0.95);
      tree(12.5, 1, cz + dir * 11.5, 0.8);
      lanternPost(-6.5, 1, cz - dir * 13.5, matTeam);
      lanternPost(7.5, 1, cz - dir * 13.5, matTeam);
      lanternPost(-6.5, 1, cz + dir * 1.5, matTeam);
      // bridge guide lanterns at the mid-facing edge
      lanternPost(-2.5, 1, cz - dir * 16.5, matTeam);
      lanternPost(3.5, 1, cz - dir * 16.5, matTeam);
    }
    base(60, true);
    base(-60, false);

    /* ================= DIAMOND SHRINES (±75,0) ================= */
    [-75, 75].forEach(function (cx) {
      islandUnderside(cx + 0.5, 0.5, 0.55, 10.5, 11, matDiamond);
      crystalCluster(cx + 0.5, 2.0, -3.2, matDiamond, 1.0);
      crystalCluster(cx - 3.4, 1.0, 3.6, matDiamond, 0.62);
      crystalCluster(cx + 4.4, 1.0, 3.4, matDiamond, 0.5);
      // shrine arch over the generator (drop at cx∓0.5,2.2,0.5)
      var arch = mesh(G('arch', function () { return new THREE.TorusGeometry(2.6, 0.24, 10, 28, Math.PI); }), matStone, cx + 0.5, 2.0, 0.5, group);
      arch.rotation.y = Math.PI / 2;
      [-2.6, 2.6].forEach(function (dz) {
        mesh(G('archFoot', function () { return new THREE.CylinderGeometry(0.42, 0.55, 1.1, 10); }), matStoneDark, cx + 0.5, 1.5, 0.5 + dz, group);
      });
      mesh(G('archGem', function () { return new THREE.OctahedronGeometry(0.42); }), matDiamond, cx + 0.5, 4.95, 0.5, group)
        .scale.set(0.8, 1.5, 0.8);
      lanternPost(cx - 6.5, 1, -5.5, matDiamond);
      lanternPost(cx + 7.5, 1, 6.5, matDiamond);
      tree(cx + (cx < 0 ? -7.5 : 8.5), 1, -6.5, 0.85);
      banner(cx + 0.5, 1, 8.5, Math.PI, '#0e7490', '◆');
    });

    /* ================= EMERALD TEMPLE MID (0,1,0) ================= */
    islandUnderside(0.5, 0.5, 1.55, 19.5, 17, matEmerald);
    // stepped circular dais (voxel top at y=1..2; decor rings sit on it)
    mesh(G('midStep1', function () { return new THREE.CylinderGeometry(8.6, 9.2, 0.5, 30); }), matStone, 0.5, 2.2, 0.5, group);
    mesh(G('midStep2', function () { return new THREE.CylinderGeometry(6.4, 6.9, 0.5, 28); }), matStoneDark, 0.5, 2.65, 0.5, group);
    var midRing = mesh(G('midRing', function () { return new THREE.TorusGeometry(7.5, 0.13, 10, 44); }), matEmerald, 0.5, 2.48, 0.5, group);
    midRing.rotation.x = Math.PI / 2;
    // 4 temple pillars with capitals + floating ring roof
    [[-6, -6], [7, -6], [-6, 7], [7, 7]].forEach(function (p) {
      var g = new THREE.Group(); g.position.set(p[0] + 0.5, 2.4, p[1] + 0.5); group.add(g);
      mesh(G('pillarBase', function () { return new THREE.CylinderGeometry(0.85, 1.0, 0.5, 12); }), matStoneDark, 0, 0.25, 0, g);
      mesh(G('pillar', function () { return new THREE.CylinderGeometry(0.52, 0.62, 5.6, 14); }), matStone, 0, 3.3, 0, g);
      mesh(G('pillarBand', function () { return new THREE.TorusGeometry(0.6, 0.1, 8, 20); }), matGold, 0, 4.6, 0, g).rotation.x = Math.PI / 2;
      mesh(G('capital', function () { return new THREE.CylinderGeometry(0.95, 0.6, 0.55, 12); }), matStoneDark, 0, 6.35, 0, g);
      mesh(G('pillarLamp', function () { return new THREE.SphereGeometry(0.24, 12, 10); }), matLamp, 0, 1.6, p[1] < 0 ? 0.72 : -0.72, g);
    });
    var roofRing = mesh(G('roofRing', function () { return new THREE.TorusGeometry(8.4, 0.42, 12, 44); }), matStone, 0.5, 9.15, 0.5, group);
    roofRing.rotation.x = Math.PI / 2;
    var roofTrim = mesh(G('roofTrim', function () { return new THREE.TorusGeometry(8.4, 0.14, 8, 44); }), matEmerald, 0.5, 9.5, 0.5, group);
    roofTrim.rotation.x = Math.PI / 2;
    // grand rotating emerald above centre (emerald drops at ±3.5,3.2,0.5)
    var grand = mesh(G('grandGem', function () { return new THREE.OctahedronGeometry(1.15); }), matEmerald, 0.5, 7.6, 0.5, group);
    grand.scale.set(0.85, 1.65, 0.85);
    animated.push({ obj: grand, kind: 'bobSpin', baseY: 7.6, phase: 0 });
    crystalCluster(-3.5, 2.9, 0.5, matEmerald, 0.55);
    crystalCluster(4.5, 2.9, 0.5, matEmerald, 0.55);
    // braziers + trees + lanterns around mid
    [[-11, -11], [12, -11], [-11, 12], [12, 12]].forEach(function (p) {
      var g = new THREE.Group(); g.position.set(p[0] + 0.5, 2, p[1] + 0.5); group.add(g);
      mesh(G('brazierStem', function () { return new THREE.CylinderGeometry(0.16, 0.3, 1.3, 10); }), matBlack, 0, 0.65, 0, g);
      mesh(G('brazierBowl', function () { return new THREE.CylinderGeometry(0.72, 0.34, 0.45, 14); }), matBlack, 0, 1.5, 0, g);
      var flame = mesh(G('flame', function () { return new THREE.ConeGeometry(0.42, 1.05, 12); }), matForgeCore, 0, 2.15, 0, g);
      animated.push({ obj: flame, kind: 'flame', phase: p[0] + p[1] });
    });
    tree(-14.5, 2, 8.5, 1.2); tree(15.5, 2, -7.5, 1.05); tree(13.5, 2, 13.5, 0.85);
    lanternPost(-9.5, 2, -14.5, matEmerald); lanternPost(10.5, 2, 15.5, matEmerald);
    banner(0.5, 2, -16.5, 0, '#15803d', '✦');
    banner(0.5, 2, 17.5, Math.PI, '#15803d', '✦');

    /* ================= floating rocks (instanced, bobbing) ================= */
    var rockCount = 46;
    var rocks = new THREE.InstancedMesh(
      G('floatRock', function () { return new THREE.DodecahedronGeometry(1, 0); }),
      phong(T.rock, { flat: true, shininess: 4 }), rockCount);
    rocks.frustumCulled = false; group.add(rocks);
    var rockData = [], seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0; i < rockCount; i++) {
      var ang = rnd() * Math.PI * 2, rad = 34 + rnd() * 85;
      rockData.push({
        x: Math.cos(ang) * rad, z: Math.sin(ang) * rad * 0.82,
        y: -14 + rnd() * 30, s: 0.7 + rnd() * 2.6,
        rx: rnd() * 3, ry: rnd() * 3, ph: rnd() * 6.28, sp: 0.25 + rnd() * 0.5
      });
    }
    animated.push({ obj: rocks, kind: 'rocks', data: rockData });

    // small satellite islets with a tree/lantern (pure decor, off-path)
    [[-38, 26], [38, -26], [-38, -26], [38, 26]].forEach(function (p, idx) {
      islandUnderside(p[0], p[1], 0.4, 5.2, 6.5, idx % 2 ? matDiamond : matEmerald);
      mesh(G('isletTop', function () { return new THREE.CylinderGeometry(5.3, 4.9, 0.7, 18); }),
        phong(themeName === 'dragon' ? 0x3a7a5e : 0x57a83e, { flat: true, shininess: 6 }), p[0], 0.55, p[1], group);
      if (idx % 2) lanternPost(p[0], 0.9, p[1], matGold); else tree(p[0], 0.9, p[1], 0.9);
    });


    /* v1.4.1 light map polish: instanced grass tufts + flowers (3 draw calls
       total, static matrices, no per-frame cost) around bases/mid/diamond. */
    (function () {
      var spots = [], sd = 31;
      function rr() { sd = (sd * 16807) % 2147483647; return sd / 2147483647; }
      [[0.5,60.5,15,1],[0.5,-59.5,15,1],[0.5,0.5,16,2],[-74.5,0.5,8,1],[75.5,0.5,8,1]].forEach(function (c) {
        for (var i = 0; i < 46; i++) {
          var a = rr() * 6.283, r = 4.5 + rr() * (c[2] - 4.5);
          spots.push([c[0] + Math.cos(a) * r, c[3], c[1] + Math.sin(a) * r, rr()]);
        }
      });
      var dummy = new THREE.Object3D();
      var tufts = new THREE.InstancedMesh(G('tuft', function () { return new THREE.ConeGeometry(0.16, 0.42, 5); }),
        phong(T.leaf2, { flat: true, shininess: 4 }), spots.length);
      var heads = new THREE.InstancedMesh(G('flowerHead', function () { return new THREE.OctahedronGeometry(0.11); }),
        phong(0xffffff, { shininess: 20 }), spots.length);
      var cols = [0xfacc15, 0xffffff, 0xf472b6, 0x60a5fa], col = new THREE.Color();
      spots.forEach(function (sp, i) {
        dummy.position.set(sp[0], sp[1] + 0.2, sp[2]);
        dummy.rotation.set(0, sp[3] * 6.28, 0);
        var sc = 0.8 + sp[3] * 0.7; dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix(); tufts.setMatrixAt(i, dummy.matrix);
        dummy.position.y = sp[1] + 0.48 * sc; dummy.scale.setScalar(1);
        dummy.updateMatrix(); heads.setMatrixAt(i, dummy.matrix);
        heads.setColorAt(i, col.setHex(cols[i % 4]));
      });
      tufts.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true;
      if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
      tufts.frustumCulled = false; heads.frustumCulled = false;
      group.add(tufts); group.add(heads);
    })();

    window.__bwOverhaul = { group: group, theme: themeName, animated: animated.length };
  }

  /* animation tick (own rAF; cheap transforms only) */
  var m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(),
      v4 = new THREE.Vector3(), s4 = new THREE.Vector3();
  function tick(now) {
    requestAnimationFrame(tick);
    if (group && !group.visible) return; // v1.8.1 match decor hidden in menu/lobby
    var t = now / 1000;
    for (var i = 0; i < animated.length; i++) {
      var a = animated[i];
      if (a.kind === 'bobSpin') {
        a.obj.rotation.y += 0.012;
        a.obj.position.y = a.baseY + Math.sin(t * 1.7 + a.phase) * 0.16;
      } else if (a.kind === 'sway') {
        a.obj.rotation.x = Math.sin(t * 1.6 + a.phase) * 0.09;
        a.obj.rotation.y = Math.sin(t * 1.1 + a.phase) * 0.14;
      } else if (a.kind === 'pulse') {
        var s = 1 + Math.sin(t * 2.6 + a.phase) * 0.13; a.obj.scale.set(s, s, s);
      } else if (a.kind === 'forgePulse') {
        var f = 1 + Math.sin(t * 5 + a.phase) * 0.1; a.obj.scale.set(f, f, 1);
      } else if (a.kind === 'flame') {
        a.obj.scale.set(1 + Math.sin(t * 9 + a.phase) * 0.16, 1 + Math.sin(t * 11 + a.phase) * 0.24, 1);
        a.obj.rotation.y += 0.05;
      } else if (a.kind === 'spinFlat') {
        a.obj.rotation.z += 0.008;
      } else if (a.kind === 'rocks') {
        for (var j = 0; j < a.data.length; j++) {
          var r = a.data[j];
          e4.set(r.rx + t * 0.05 * r.sp, r.ry + t * 0.07 * r.sp, 0); q4.setFromEuler(e4);
          m4.compose(v4.set(r.x, r.y + Math.sin(t * r.sp + r.ph) * 0.9, r.z), q4, s4.set(r.s, r.s * 0.78, r.s));
          a.obj.setMatrixAt(j, m4);
        }
        a.obj.instanceMatrix.needsUpdate = true;
      }
    }
  }
  requestAnimationFrame(tick);

  /* build now (initial map already generated) + rebuild on every generateMap */
  build(typeof currentMapTheme !== 'undefined' ? currentMapTheme : 'amazon');
  if (typeof generateMap === 'function') {
    var origGenerateMap = generateMap;
    generateMap = function (mapName) {
      var r = origGenerateMap(mapName);
      try { build(mapName); } catch (e) { console.warn('overhaul build failed', e); }
      return r;
    };
  }
})();
