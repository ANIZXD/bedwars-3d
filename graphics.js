/* Bed Wars 3D v1.1.0 — graphics keywords layer, QUALITY-gated.
   Low:      ACES tonemap + sRGB, procedural noise normal/roughness (cheap),
             caustics water shader (no reflection RT), no shadows/bloom/fog layers.
   Balanced: + soft shadows 1024, fake-SSS crystals, 3 volumetric fog layers,
             light bloom (half-res), water fresnel+caustics.  [Low is default v1.4]
   High:     + shadows 2048, planar-reflection render target on void-sea,
             6 fog layers + light shafts, stronger bloom.
   Honest labels: SSS and volumetrics are approximations (wrap-lighting rim
   shader; layered translucent planes/cones), bloom is a custom threshold+
   blur composite in the spirit of UnrealBloomPass (examples modules aren't
   bundled). All textures procedural canvas fbm noise. */
(function () {
  'use strict';
  if (typeof THREE === 'undefined' || typeof scene === 'undefined' || typeof renderer === 'undefined') return;

  function quality() {
    try { return Math.min(2, Math.max(0, parseInt(localStorage.getItem('bwQuality') || '0', 10) || 0)); }
    catch (e) { return 0; }
  }
  var Q = quality();

  /* ---------- ACES filmic tone mapping + sRGB output ---------- */
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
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
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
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
        m.normalScale = new THREE.Vector2(0.32, 0.32);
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
  function applyShadows() {
    var on = Q >= 1;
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

  /* ---------- void-sea water: fresnel + caustics + planar reflection (High) ---------- */
  var WATER_Y = -17;
  var reflRT = null, reflCam = new THREE.PerspectiveCamera(), frame = 0;
  var waterUniforms = {
    uTime: { value: 0 },
    uDeep: { value: new THREE.Color(0x06203f) },
    uShallow: { value: new THREE.Color(0x1c5f9e) },
    uSky: { value: new THREE.Color(0x7fb2e8) },
    uRefl: { value: null },
    uReflAmt: { value: 0 },
    uTexMatrix: { value: new THREE.Matrix4() }
  };
  var water = new THREE.Mesh(
    new THREE.PlaneGeometry(760, 760),
    new THREE.ShaderMaterial({
      uniforms: waterUniforms, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vW; varying vec4 vProj; uniform mat4 uTexMatrix;' +
        'void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz;' +
        ' vProj = uTexMatrix * vec4(position,1.0);' +
        ' gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader:
        'uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky;' +
        'uniform sampler2D uRefl; uniform float uReflAmt;' +
        'varying vec3 vW; varying vec4 vProj;' +
        'float caustic(vec2 p, float t){' +
        ' vec2 q = p; float c = 0.0; float inten = 0.005;' +
        ' for (int n = 0; n < 4; n++) { float tt = t * (1.0 - (3.5 / float(n+1)));' +
        '  q = p + vec2(cos(tt - q.x) + sin(tt + q.y), sin(tt - q.y) + cos(tt + q.x));' +
        '  c += 1.0 / length(vec2(p.x / (sin(q.x+tt)/inten), p.y / (cos(q.y+tt)/inten))); }' +
        ' c /= 4.0; c = 1.17 - pow(c, 1.4); return min(pow(abs(c), 7.0), 1.1); }' +
        'void main(){ vec3 V = normalize(cameraPosition - vW);' +
        ' float fres = pow(1.0 - max(V.y, 0.0), 3.0);' +                    // fresnel rim
        ' vec2 p = vW.xz * 0.055;' +
        ' float ca = caustic(p, uTime * 0.55) + 0.6 * caustic(p * 1.7 + 3.1, uTime * 0.4);' +
        ' vec3 col = mix(uDeep, uShallow, 0.35 + 0.4 * fres);' +
        ' col += vec3(0.65, 0.85, 1.0) * ca * 0.16;' +                       // caustics sparkle
        ' col = mix(col, uSky, fres * 0.55);' +
        ' if (uReflAmt > 0.01) { vec2 uv = vProj.xy / max(vProj.w, 0.001);' +
        '  vec3 refl = texture2D(uRefl, uv).rgb;' +
        '  col = mix(col, refl, uReflAmt * (0.35 + 0.6 * fres)); }' +       // planar reflection
        ' float dist = length(cameraPosition - vW);' +
        ' float alpha = mix(0.92, 0.35, smoothstep(60.0, 340.0, dist));' +
        ' gl_FragColor = vec4(col, alpha); }'
    }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  water.renderOrder = -1;
  scene.add(water);

  var _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y);
  var _clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y)];
  function renderReflection() {
    if (Q < 2) { waterUniforms.uReflAmt.value = 0; return; }
    if (!reflRT) {
      reflRT = new THREE.WebGLRenderTarget(512, 512);
      waterUniforms.uRefl.value = reflRT.texture;
    }
    waterUniforms.uReflAmt.value = 0.85;
    // mirror camera across water plane (planar reflection)
    reflCam.fov = camera.fov; reflCam.aspect = camera.aspect;
    reflCam.near = camera.near; reflCam.far = camera.far;
    reflCam.position.set(camera.position.x, 2 * WATER_Y - camera.position.y, camera.position.z);
    var look = new THREE.Vector3();
    camera.getWorldDirection(look);
    look.y *= -1;
    reflCam.up.set(0, -1, 0);
    reflCam.lookAt(reflCam.position.clone().add(look));
    reflCam.updateMatrixWorld(); reflCam.updateProjectionMatrix();
    // projective texture matrix
    var m = waterUniforms.uTexMatrix.value;
    m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    m.multiply(reflCam.projectionMatrix);
    m.multiply(reflCam.matrixWorldInverse);
    m.multiply(water.matrixWorld);
    water.visible = false;
    renderer.clippingPlanes = _clip;                  // clip below-plane geometry
    var prevRT = renderer.getRenderTarget();
    renderer.setRenderTarget(reflRT);
    renderer.render(scene, reflCam);
    renderer.setRenderTarget(prevRT);
    renderer.clippingPlanes = [];
    water.visible = true;
  }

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
      [[0.5, 6, 0.5], [0.5, 66, 220.5], [-75, 5, 0.5], [75, 5, 0.5]].forEach(function (p) {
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
      uniforms: { t: { value: null }, uThresh: { value: 0.85 } },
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
      if (!bloom || bloom.rtScene.width !== renderer.domElement.width) bloom = makeBloom();
      bloom.compMat.uniforms.uStrength.value = Q >= 2 ? 0.85 : 0.5;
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
    renderer.toneMappingExposure = Q >= 2 ? 1.22 : 1.15;
  }
  applyAll();
  var dressTimer = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden) return;
    if (typeof gameRunning !== 'undefined' && !gameRunning && !(window.__bwLobby && window.__bwLobby.active) && (now % 200) > 20) return; // menu throttle
    var t = now / 1000;
    waterUniforms.uTime.value = t;
    sssMats.forEach(function (m) { m.uniforms.uTime.value = t; });
    fogGroup.children.forEach(function (m) {
      if (m.material && m.material.uniforms) m.material.uniforms.uTime.value = t;
    });
    followShadow();
    frame++;
    if (frame % 2 === 0) { try { renderReflection(); } catch (e) { waterUniforms.uReflAmt.value = 0; } }
    if (now - dressTimer > 10000) {           // new meshes (map regen, skins)
      dressTimer = now;
      var nq = quality();
      if (nq !== Q) { Q = nq; applyAll(); }
      else if (Q >= 1) { dressMaterials(); dressCrystals(); } // Low: no periodic scene traverses
    }
  }
  requestAnimationFrame(tick);

  window.__bwGraphics = {
    get quality() { return Q; },
    features: 'ACES+sRGB, procedural noise normal/roughness/AO, PCFSoft shadows, ' +
      'fake SSS crystals, fresnel+caustics void-sea, planar reflection (High), ' +
      'volumetric fog layers/shafts (approx), emissive bloom composite'
  };
})();
