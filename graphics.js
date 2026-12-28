/* Bed Wars v1.1.0 — graphics keywords layer, QUALITY-gated.
   Low:      ACES tonemap + sRGB, procedural noise normal/roughness (cheap),
             cheap static void disc, no shadows/bloom/fog layers.
   Balanced: + soft shadows 1024, fake-SSS crystals, 3 volumetric fog layers,
             light bloom (half-res).  [Low is default]
   High:     + shadows 2048,
             6 fog layers + light shafts, stronger bloom.
   Honest labels: SSS and volumetrics are approximations (wrap-lighting rim
   shader; layered translucent planes/cones), bloom is a custom threshold+
   blur composite in the spirit of UnrealBloomPass (examples modules aren't
   bundled). All textures procedural canvas fbm noise. */
(function () {
  'use strict';
  if (typeof THREE === 'undefined' || typeof scene === 'undefined' || typeof renderer === 'undefined') return;

  function quality() {
    // v1.8.1: mobile always Low — no shadow map, bloom passes or fog
    // layers on a phone GPU, whatever quality was saved on PC.
    if (document.documentElement.classList.contains('is-mobile')) return 0;
    try { var v = localStorage.getItem('bwQuality');
      return v === null ? 1 : Math.min(2, Math.max(0, parseInt(v, 10) || 0)); }
    catch (e) { return 1; }
  }
  var Q = quality();

  /* ---------- ACES filmic tone mapping + sRGB output ---------- */
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // v1.4.7: user brightness (default 80% — lighting/glow reduced again)
  function brightness() {
    // v1.4.9: safe floor. Old default 0.8 x exposure 0.82 + dim lights read
    // as a black screen on join; migrate too-dark saved values up.
    try { var v = parseFloat(localStorage.getItem('bwBrightness'));
      if (v >= 0.6 && v <= 1.3) return v; // saved user value respected
      return 0.85; } // v1.7.2 default a little lower (Aniz playtest)
    catch (e) { return 0.85; }
  }
  var BRIGHT = brightness();
  renderer.toneMappingExposure = 1.02 * BRIGHT;
  renderer.outputEncoding = THREE.sRGBEncoding;
  // DOM HUD is not tone-mapped, so UI colours stay readable by construction.

  /* ---------- procedural fbm noise textures (height/normal/roughness/AO) ---------- */
  function fbmCanvas(size, octaves, seed) {
    var c = document.createElement('canvas'); c.width = c.height = size;
    var x = c.getContext('2d'), img = x.createImageData(size, size);
    function hash(ix, iy) {
      var n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453;
      return n - Math.floor(n);
    }
    function vnoise(px, py) {
      var ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
      var sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      var a = hash(ix % 64, iy % 64), b = hash((ix + 1) % 64, iy % 64);
      var cc = hash(ix % 64, (iy + 1) % 64), d = hash((ix + 1) % 64, (iy + 1) % 64);
      return a + (b - a) * sx + (cc - a) * sy + (a - b - cc + d) * sx * sy;
    }
    var heights = new Float32Array(size * size);
    for (var j = 0; j < size; j++) for (var i = 0; i < size; i++) {
      var amp = 0.55, f = 4 / size, v = 0, norm = 0;
      for (var o = 0; o < octaves; o++) { v += vnoise(i * f, j * f) * amp; norm += amp; amp *= 0.55; f *= 2.1; }
      heights[j * size + i] = v / norm;
    }
    return { canvas: c, ctx: x, img: img, heights: heights, size: size };
  }
  function makeMaps() {
    var S = 256, base = fbmCanvas(S, 5, 3), H = base.heights;
    function tex(draw) {
      var c = document.createElement('canvas'); c.width = c.height = S;
      var x = c.getContext('2d'), img = x.createImageData(S, S);
      for (var j = 0; j < S; j++) for (var i = 0; i < S; i++) {
        var k = (j * S + i) * 4, rgb = draw(i, j);
        img.data[k] = rgb[0]; img.data[k + 1] = rgb[1]; img.data[k + 2] = rgb[2]; img.data[k + 3] = 255;
      }
      x.putImageData(img, 0, 0);
      var t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      return t;
    }
    var at = function (i, j) { return H[((j + S) % S) * S + ((i + S) % S)]; };
    return {
      normal: tex(function (i, j) {                     // height -> tangent normal
        var dx = (at(i + 1, j) - at(i - 1, j)) * 2.4, dy = (at(i, j + 1) - at(i, j - 1)) * 2.4;
        var inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        return [(-dx * inv * 0.5 + 0.5) * 255, (dy * inv * 0.5 + 0.5) * 255, inv * 255];
      }),
      roughness: tex(function (i, j) { var v = 120 + at(i, j) * 120; return [v, v, v]; }),
      ao: tex(function (i, j) { var v = 165 + at(i, j) * 90; return [v, v, v]; })
    };
  }
  var MAPS = makeMaps();

  /* apply normal + roughness(specular) maps to smooth Phong materials;
     AO map needs uv2 — set uv2=uv where geometry allows (approx baked AO). */
  var dressed = new WeakSet();
  function dressMaterials() {
    scene.traverse(function (o) {
      if (!o.isMesh || !o.material) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(function (m) {
        if (dressed.has(m) || !m.isMeshPhongMaterial || m.transparent) return;
        dressed.add(m);
        m.normalMap = MAPS.normal;
        m.normalScale = new THREE.Vector2(0.16, 0.16);
        if (m.specular) m.specular.multiplyScalar(0.35); // v1.4.1 kill armour specular flash
        m.specularMap = MAPS.roughness;               // roughness variation
        if (o.geometry && o.geometry.attributes && o.geometry.attributes.uv &&
            !o.geometry.attributes.uv2) {
          o.geometry.setAttribute('uv2', o.geometry.attributes.uv);
          m.aoMap = MAPS.ao; m.aoMapIntensity = 0.55; // ambient occlusion (approx)
        }
        m.needsUpdate = true;
      });
    });
  }

  /* ---------- fake SSS shader for crystals/gems (wrap light + fresnel rim) ---------- */
  function sssMaterial(colorHex, glowHex) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uGlow: { value: new THREE.Color(glowHex) },
        uTime: { value: 0 }
      },
      vertexShader: 'varying vec3 vN; varying vec3 vW;' +
        'void main(){ vN = normalize(mat3(modelMatrix) * normal);' +
        ' vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz;' +
        ' gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform vec3 uColor; uniform vec3 uGlow; uniform float uTime;' +
        'varying vec3 vN; varying vec3 vW;' +
        'void main(){ vec3 N = normalize(vN); vec3 V = normalize(cameraPosition - vW);' +
        ' vec3 L = normalize(vec3(0.45, 0.8, 0.35));' +
        ' float wrap = clamp((dot(N,L) + 0.65) / 1.65, 0.0, 1.0);' +          // SSS wrap lighting
        ' float back = pow(clamp(dot(V, -L) * 0.5 + 0.5, 0.0, 1.0), 3.0);' +  // translucency
        ' float fres = pow(1.0 - abs(dot(N,V)), 2.6);' +                      // fresnel rim
        ' float pulse = 0.85 + 0.3 * sin(uTime * 2.2 + vW.x * 0.4 + vW.z * 0.3);' +
        ' vec3 c = uColor * (0.32 + 0.85 * wrap) + uGlow * (back * 0.55 + fres * 0.9) * pulse;' +
        ' gl_FragColor = vec4(c, 1.0); }'
    });
  }
  var sssMats = [];
  function dressCrystals() {
    if (Q < 1) return;
    scene.traverse(function (o) {
      if (!o.isMesh || o.userData.__sss || !o.material || Array.isArray(o.material)) return;
      var m = o.material;
      var isGem = o.geometry && o.geometry.type === 'OctahedronGeometry' &&
        m.emissive && m.emissiveIntensity >= 0.4;
      if (!isGem) return;
      o.userData.__sss = true;
      var sm = sssMaterial(m.color.getHex(), m.emissive.getHex());
      sssMats.push(sm);
      o.material = sm;
    });
  }

  /* ---------- soft directional shadows ---------- */
  var shadowsOn = null;
  function applyShadows() {
    var on = Q >= 1;
    var toggled = shadowsOn !== null && shadowsOn !== on;
    shadowsOn = on;
    renderer.shadowMap.enabled = on;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (typeof sunLight !== 'undefined') {
      sunLight.castShadow = on;
      if (on) {
        var size = Q >= 2 ? 2048 : 1024;
        if (sunLight.shadow.mapSize.x !== size) {
          sunLight.shadow.mapSize.set(size, size);
          if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
        }
        var cam = sunLight.shadow.camera;
        cam.left = -55; cam.right = 55; cam.top = 55; cam.bottom = -55;
        cam.near = 5; cam.far = 260; cam.updateProjectionMatrix();
        sunLight.shadow.bias = -0.0006;
        sunLight.shadow.radius = 4;                    // soft edges (PCFSoft)
        if (!sunLight.target.parent) scene.add(sunLight.target);
      }
    }
    scene.traverse(function (o) {
      if (!o.isMesh || o.isSprite) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      var transparent = mats.some(function (m) { return m && m.transparent; });
      var huge = o.geometry && o.geometry.type === 'SphereGeometry' && o.geometry.parameters &&
        o.geometry.parameters.radius > 100;
      if (transparent || huge) { o.castShadow = false; o.receiveShadow = false; return; }
      o.receiveShadow = on;
      o.castShadow = on && !(o.isInstancedMesh && Q < 2);
      if (toggled) mats.forEach(function (m) { if (m) m.needsUpdate = true; });
    });
  }
  function followShadow() {
    if (Q < 1 || typeof sunLight === 'undefined') return;
    var focus = (typeof player !== 'undefined' && player.pos) ? player.pos : null;
    if (!focus) return;
    var sx = Math.round(focus.x / 8) * 8, sz = Math.round(focus.z / 8) * 8, sy = focus.y;
    sunLight.position.set(sx + 45, sy + 75, sz + 32);
    sunLight.target.position.set(sx, sy, sz);
  }

  /* ---------- cheap static void (v1.4.1: water effect removed for FPS) ----------
     One vertex-coloured disc, MeshBasicMaterial: no shader loop, no render
     target, no per-frame cost. Dark blue centre fading to near-black edge. */
  var voidGeo = new THREE.CircleGeometry(390, 48);
  (function () {
    var pos = voidGeo.attributes.position, cols = new Float32Array(pos.count * 3);
    var inner = new THREE.Color(0x14365e), outer = new THREE.Color(0x050a16), tmp = new THREE.Color();
    for (var i = 0; i < pos.count; i++) {
      var r = Math.min(1, Math.hypot(pos.getX(i), pos.getY(i)) / 390);
      tmp.copy(inner).lerp(outer, Math.pow(r, 0.65));
      cols[i*3] = tmp.r; cols[i*3+1] = tmp.g; cols[i*3+2] = tmp.b;
    }
    voidGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  })();
  var voidDisc = new THREE.Mesh(voidGeo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  voidDisc.rotation.x = -Math.PI / 2;
  voidDisc.position.y = -17;
  voidDisc.renderOrder = -1;
  voidDisc.matrixAutoUpdate = false; voidDisc.updateMatrix();
  scene.add(voidDisc);

  /* ---------- volumetric fog approximation: layered planes + light shafts ---------- */
  var fogGroup = new THREE.Group(); scene.add(fogGroup);
  function buildFog() {
    while (fogGroup.children.length) fogGroup.remove(fogGroup.children[0]);
    if (Q < 1) return;
    var layers = Q >= 2 ? 6 : 3;
    for (var i = 0; i < layers; i++) {
      var y = -10 + i * 5.5;
      var m = new THREE.Mesh(new THREE.PlaneGeometry(320, 320),
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
          uniforms: { uTime: { value: 0 }, uSeed: { value: i * 7.3 },
            uAlpha: { value: 0.05 - i * 0.006 } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv;' +
            ' gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
          fragmentShader: 'uniform float uTime; uniform float uSeed; uniform float uAlpha; varying vec2 vUv;' +
            'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }' +
            'float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);' +
            ' return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }' +
            'void main(){ vec2 p = vUv * 14.0 + uSeed;' +
            ' float n = noise(p + vec2(uTime*0.05, uTime*0.02)) * 0.65' +
            ' + noise(p * 2.3 - vec2(uTime*0.04, 0.0)) * 0.35;' +
            ' float edge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x)' +
            ' * smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);' +
            ' gl_FragColor = vec4(vec3(0.82, 0.9, 1.0), n * uAlpha * edge); }'
        }));
      m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = 5;
      fogGroup.add(m);
    }
    if (Q >= 2) {  // light shafts at mid temple + lobby plaza
      [[0.5, 6, 0.5], [-75, 5, 0.5], [75, 5, 0.5]].forEach(function (p) {
        var shaft = new THREE.Mesh(new THREE.ConeGeometry(7, 26, 20, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xfff2c4, transparent: true, opacity: 0.055,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
        shaft.position.set(p[0], p[1] + 9, p[2]);
        shaft.rotation.z = 0.32;
        shaft.renderOrder = 6;
        fogGroup.add(shaft);
      });
    }
  }

  /* ---------- emissive bloom (custom threshold + blur composite) ---------- */
  var bloom = null, bloomOK = true;
  function makeBloom() {
    var w = Math.max(2, Math.floor(renderer.domElement.width / 2));
    var h = Math.max(2, Math.floor(renderer.domElement.height / 2));
    var rtScene = new THREE.WebGLRenderTarget(renderer.domElement.width, renderer.domElement.height);
    var rtA = new THREE.WebGLRenderTarget(w, h), rtB = new THREE.WebGLRenderTarget(w, h);
    var quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    var quadScene = new THREE.Scene();
    var quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    quadScene.add(quad);
    var brightMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: null }, uThresh: { value: 0.97 } }, // only the brightest bits bloom
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
      fragmentShader: 'uniform sampler2D t; uniform float uThresh; varying vec2 vUv;' +
        'void main(){ vec3 c = texture2D(t, vUv).rgb;' +
        ' float l = dot(c, vec3(0.2126,0.7152,0.0722));' +
        ' gl_FragColor = vec4(c * smoothstep(uThresh, uThresh + 0.45, l), 1.0); }'
    });
    var blurMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: null }, uDir: { value: new THREE.Vector2(1, 0) },
        uRes: { value: new THREE.Vector2(w, h) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
      fragmentShader: 'uniform sampler2D t; uniform vec2 uDir; uniform vec2 uRes; varying vec2 vUv;' +
        'void main(){ vec2 px = uDir / uRes; vec3 c = texture2D(t, vUv).rgb * 0.227;' +
        ' c += texture2D(t, vUv + px * 1.38).rgb * 0.316; c += texture2D(t, vUv - px * 1.38).rgb * 0.316;' +
        ' c += texture2D(t, vUv + px * 3.23).rgb * 0.07; c += texture2D(t, vUv - px * 3.23).rgb * 0.07;' +
        ' gl_FragColor = vec4(c, 1.0); }'
    });
    var compMat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, tBloom: { value: null }, uStrength: { value: 0.55 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
      fragmentShader: 'uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uStrength; varying vec2 vUv;' +
        'void main(){ vec3 c = texture2D(tScene, vUv).rgb;' +
        ' c += texture2D(tBloom, vUv).rgb * uStrength;' +
        ' gl_FragColor = vec4(c, 1.0); }'
    });
    return { rtScene: rtScene, rtA: rtA, rtB: rtB, quadCam: quadCam, quadScene: quadScene,
      quad: quad, brightMat: brightMat, blurMat: blurMat, compMat: compMat };
  }
  var origRender = renderer.render.bind(renderer);
  renderer.render = function (scn, cam) {
    if (scn !== scene || Q < 1 || !bloomOK) return origRender(scn, cam);
    try {
      if (!bloom || bloom.rtScene.width !== renderer.domElement.width ||
          bloom.rtScene.height !== renderer.domElement.height) {
        if (bloom) { bloom.rtScene.dispose(); bloom.rtA.dispose(); bloom.rtB.dispose(); }
        bloom = makeBloom();
      }
      bloom.compMat.uniforms.uStrength.value = (Q >= 2 ? 0.13 : 0.08) * BRIGHT; // v1.4.7 glow cut again
      renderer.setRenderTarget(bloom.rtScene);
      origRender(scn, cam);
      // bright pass -> rtA, blur ping-pong x2
      bloom.quad.material = bloom.brightMat;
      bloom.brightMat.uniforms.t.value = bloom.rtScene.texture;
      renderer.setRenderTarget(bloom.rtA);
      origRender(bloom.quadScene, bloom.quadCam);
      bloom.quad.material = bloom.blurMat;
      for (var i = 0; i < 2; i++) {
        bloom.blurMat.uniforms.t.value = bloom.rtA.texture;
        bloom.blurMat.uniforms.uDir.value.set(1, 0);
        renderer.setRenderTarget(bloom.rtB);
        origRender(bloom.quadScene, bloom.quadCam);
        bloom.blurMat.uniforms.t.value = bloom.rtB.texture;
        bloom.blurMat.uniforms.uDir.value.set(0, 1);
        renderer.setRenderTarget(bloom.rtA);
        origRender(bloom.quadScene, bloom.quadCam);
      }
      bloom.quad.material = bloom.compMat;
      bloom.compMat.uniforms.tScene.value = bloom.rtScene.texture;
      bloom.compMat.uniforms.tBloom.value = bloom.rtA.texture;
      renderer.setRenderTarget(null);
      origRender(bloom.quadScene, bloom.quadCam);
    } catch (e) {
      bloomOK = false;
      renderer.setRenderTarget(null);
      origRender(scn, cam);
    }
  };

  /* ---------- apply + react to QUALITY changes ---------- */
  function applyAll() {
    applyShadows(); buildFog(); dressMaterials(); dressCrystals();
    renderer.toneMappingExposure = (Q >= 2 ? 1.10 : (Q === 1 ? 1.06 : 1.02)) * BRIGHT; // v1.4.9 safe brightness floor
  }
  applyAll();
  var dressTimer = 0, frame = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden) return;
    if (typeof gameRunning !== 'undefined' && !gameRunning && !(window.__bwLobby && window.__bwLobby.active) && (now % 200) > 20) return; // menu throttle
    var t = now / 1000;
    sssMats.forEach(function (m) { m.uniforms.uTime.value = t; });
    fogGroup.children.forEach(function (m) {
      if (m.material && m.material.uniforms) m.material.uniforms.uTime.value = t;
    });
    followShadow();
    // void disc + fog follow the active zone (lobby z=500/y=60, match z=0)
    var inMatch = window.__bwRenderZone === 'match';
    voidDisc.position.set(0, inMatch ? -17 : 43, inMatch ? 0 : 500);
    voidDisc.updateMatrix();
    fogGroup.visible = inMatch;
    frame++;
    if (now - dressTimer > 250) {             // quality switch: apply fast
      dressTimer = now;
      var nq = quality();
      if (nq !== Q) { Q = nq; applyAll(); }
      else if (Q >= 1 && frame % 40 === 0) { dressMaterials(); dressCrystals(); }
    }
  }
  requestAnimationFrame(tick);

  window.__bwGraphics = {
    get quality() { return Q; },
    setQuality: function (q) { Q = Math.min(2, Math.max(0, q | 0)); applyAll(); },
    setBrightness: function (v) { BRIGHT = Math.min(1.3, Math.max(0.6, +v || 0.85));
      try { localStorage.setItem('bwBrightness', String(BRIGHT)); } catch (e) {} applyAll(); },
    get brightness() { return BRIGHT; },
    features: 'ACES+sRGB, procedural noise normal/roughness/AO, PCFSoft shadows, ' +
      'fake SSS crystals, cheap static void disc (no water effect), ' +
      'volumetric fog layers/shafts (approx), emissive bloom composite'
  };
})();
