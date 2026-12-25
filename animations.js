/* Bed Wars 3D — procedural character animation engine (v1.2.0).
   One pose() drives player, bot, remote players and lobby displays:
   idle breathing, walk/run swing+bob+lean, jump/fall, 3-swing slash combo,
   block place/break arm, hurt flinch, death fall, respawn rise, emotes
   (Z wave / X dance / C sit / G victory), shopkeeper idle+bob+bow.
   Smooth easing everywhere; no per-frame allocations in the hot path. */
(function () {
  'use strict';
  var clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var lerp = function (a, b, k) { return a + (b - a) * k; };
  var easeOut = function (p) { return 1 - Math.pow(1 - p, 3); };
  var easeInOut = function (p) { return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; };
  var backOut = function (p) { var c = 1.70158; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };

  var EMOTES = { wave: 1.6, dance: 3.2, sit: 3.0, victory: 2.6 };
  var emote = { kind: null, t0: 0 };

  function baseOf(model) {
    var g = model.group;
    if (!g.userData.__animBase) {
      g.userData.__animBase = {
        torsoY: model.torso ? model.torso.position.y : 0.86,
        headY: model.head ? model.head.position.y : 1.47,
        armY: model.leftArm ? model.leftArm.position.y : 1.14,
        legY: model.leftLeg ? model.leftLeg.position.y : 0.52,
        phase: Math.random() * 6.28, blend: 0
      };
    }
    return g.userData.__animBase;
  }

  /* st: {t, speed, sprint, onGround, velY, sneak, swingP(-1=none), combo,
          blocking, action('place'|'break'|null), actionP, hurt(0..1),
          deadP(-1=alive), riseP(-1=none), emote, emoteP} */
  function pose(model, st, dt) {
    if (!model || !model.group) return;
    dt = clamp(dt || 0.016, 0.001, 0.05);
    var b = baseOf(model), t = st.t || 0;
    var speed = st.speed || 0;
    var moving = speed > 0.4 && st.onGround !== false;
    // Limb phase from distance travelled, not wall-clock: at real walk
    // 4.317 b/s this is ~8.2 rad/s, sprint 6.0 ~11.4 (old fixed 13.5 x
    // speed-scale flailed at ~19 rad/s sprinting).
    if (moving) b.phase += dt * speed * 1.75; // calmer stride cadence
    b.blend = lerp(b.blend, moving ? 1 : 0, 1 - Math.exp(-dt * 7)); // smoother walk start/stop
    var ph = b.phase, bl = b.blend;
    var strafe = clamp(st.strafe || 0, -1, 1), fwd = clamp(st.forward == null ? 1 : st.forward, -1, 1);
    var sideAmt = Math.abs(strafe) * (1 - Math.abs(fwd)); // pure A/D
    var amp = (st.sprint ? 0.85 : 0.62) * bl * (fwd < -0.1 ? 0.55 : 1) * (1 - sideAmt * 0.55);

    // targets: [lArmX,lArmZ, rArmX,rArmZ, lLegX, rLegX, torsoX,torsoY, headX,headY, bobY]
    var sw = Math.sin(ph), sw2 = Math.sin(ph + Math.PI);
    var T = [
      sw2 * amp, 0.06,                 // left arm (opposite left leg)
      sw * amp * 0.55 - 0.32 * bl, -0.10, // right arm: holding pose, smaller swing so sword reads clearly
      sw * amp,                        // left leg
      sw2 * amp,                       // right leg
      (st.sprint && moving ? 0.22 : moving ? 0.08 : 0) + (st.sneak ? 0.38 : 0),
      Math.sin(ph) * 0.10 * bl + strafe * 0.22 * bl, // torso counter-rotation + lean into strafe
      st.sneak ? 0.18 : 0, Math.sin(t * 0.7 + b.phase * 0.01) * 0.05 * (1 - bl),
      Math.abs(Math.cos(ph)) * (st.sprint ? 0.075 : 0.05) * bl  // bob
    ];
    // idle breathing + gentle arm sway / head look-around
    if (!moving && st.onGround !== false) {
      var br = Math.sin(t * 2.1 + b.phase);
      T[10] += br * 0.012;
      T[0] += br * 0.035; T[2] -= br * 0.035;
      T[1] += 0.02 + br * 0.015; T[3] -= 0.02 + br * 0.015;
      T[6] += br * 0.02;
      T[9] = Math.sin(t * 0.55 + b.phase) * 0.08; // calm idle head (was hard to read in 3P)
      T[2] = -0.38; T[3] = -0.10; // idle holding pose: forearm forward, sword up
      T[8] = Math.sin(t * 0.9 + b.phase) * 0.05;
    }
    // jump / fall
    if (st.onGround === false) {
      var up = clamp((st.velY || 0) / 7, -1, 1);
      T[0] = -1.15 - up * 0.35; T[2] = -1.15 - up * 0.35; // arms FORWARD/up in jump (never back)
      T[1] = 0.55 + (up < 0 ? -up * 0.45 : 0); T[3] = -T[1]; // falling: arms spread for balance
      T[4] = -0.45 + up * 0.25; T[5] = 0.35 - up * 0.2;   // scissor legs
      T[6] = -0.06 - up * 0.1; T[10] = 0;
    }
    if (st.sneak && st.onGround !== false) { T[4] += 0.25; T[5] -= 0.25; T[10] -= 0.14; }

    // block place / break arm (repeated chop while mining)
    if (st.action === 'eat') { // golden apple: hand to mouth, munch bob
      var ep2 = Math.abs(Math.sin(t * 9));
      T[2] = -2.15 + ep2 * 0.22; T[3] = 0.35; T[8] = 0.22 + ep2 * 0.1; T[6] += 0.08;
    } else if (st.action) {
      var ap = st.action === 'break'
        ? Math.abs(Math.sin(t * 11))                       // mining chop loop
        : Math.sin(clamp(st.actionP || 0, 0, 1) * Math.PI); // place push
      T[2] = -0.55 - ap * 0.95; T[3] = -0.15 * ap;
      T[6] += ap * 0.14; T[7] += ap * 0.18;
    }
    // blocking guard
    if (st.blocking) { T[2] = -1.05; T[3] = 0.62; T[7] = -0.28; T[6] += 0.1; }
    // slash combo: 0 diag R→L, 1 diag L→R, 2 overhead spin (crit)
    var direct = false;
    if (st.swingP != null && st.swingP >= 0) {
      var p = clamp(st.swingP, 0, 1), arc = Math.sin(easeInOut(p) * Math.PI);
      direct = true;
      if (st.combo === 1)      { T[2] = -2.0 * arc; T[3] = 0.85 * arc;  T[7] = -0.55 * arc; }
      else if (st.combo === 2) { T[2] = -2.7 * arc; T[3] = -0.1 * arc;  T[7] = Math.sin(p * Math.PI * 2) * 0.7; T[6] += 0.3 * arc; T[10] += arc * 0.06; }
      else                     { T[2] = -2.0 * arc; T[3] = -0.8 * arc;  T[7] = 0.55 * arc; }
      T[0] = 0.5 * arc; T[1] = 0.35 * arc;                // off-arm counterbalance
      T[8] = 0.12 * arc;
    }
    // hurt flinch: snap back + arms flail, decays with st.hurt
    if (st.hurt > 0) {
      var h = clamp(st.hurt, 0, 1);
      T[6] -= 0.34 * h; T[8] -= 0.3 * h;
      T[0] -= 0.8 * h; T[2] -= 0.8 * h; T[1] += 0.5 * h; T[3] -= 0.5 * h;
      direct = true;
    }
    // emotes
    if (st.emote && st.emoteP != null && st.emoteP < 1) {
      var ep = clamp(st.emoteP, 0, 1), env = Math.sin(Math.min(1, ep * 1.15) * Math.PI);
      direct = true;
      if (st.emote === 'wave') {
        T[2] = -2.75 * env; T[3] = (-0.25 + Math.sin(t * 13) * 0.45) * env;
        T[9] = 0.18 * env; T[10] += Math.abs(Math.sin(t * 6.5)) * 0.03 * env;
      } else if (st.emote === 'dance') {
        var d = t * 7;
        T[0] = Math.sin(d) * 1.5; T[2] = Math.sin(d + Math.PI) * 1.5;
        T[1] = 0.5 + Math.cos(d) * 0.4; T[3] = -0.5 - Math.cos(d) * 0.4;
        T[4] = Math.sin(d) * 0.45; T[5] = Math.sin(d + Math.PI) * 0.45;
        T[7] = Math.sin(d * 0.5) * 0.45; T[10] = Math.abs(Math.sin(d)) * 0.11;
        T[9] = Math.sin(d * 0.5) * 0.3;
      } else if (st.emote === 'sit') {
        var sp2 = easeInOut(Math.min(1, ep * 3)) * (ep > 0.85 ? 1 - (ep - 0.85) / 0.15 : 1);
        T[4] = -1.45 * sp2; T[5] = -1.45 * sp2;           // legs forward
        T[0] = -0.35 * sp2; T[2] = -0.35 * sp2;           // hands on knees
        T[10] = -0.52 * sp2; T[6] = 0.12 * sp2;
      } else if (st.emote === 'victory') {
        var vp = backOut(Math.min(1, ep * 2.2));
        T[0] = -2.9 * vp; T[2] = -2.9 * vp;              // both arms up
        T[1] = 0.35 * vp; T[3] = -0.35 * vp;
        T[10] = Math.abs(Math.sin(ep * Math.PI * 3)) * 0.22 * env; // triple hop
        T[8] = -0.18 * vp; T[4] = 0.15 * env; T[5] = -0.15 * env;
      }
    }

    // apply with smoothing (attacks/flinch/emotes snap, locomotion glides)
    var k = direct ? 1 - Math.exp(-dt * 26) : 1 - Math.exp(-dt * 13); // v1.5.1 eased attack/flinch, no snap
    function rot(obj, axis, target) {
      // v1.7.4 (Aniz screenshot): character front is -Z, so a limb pointing
      // down (-Y) swings FORWARD with positive rotation.x. Pose targets above
      // were authored negative=forward, which put the sword arm BEHIND the
      // back. Negate X here so idle/walk/jump/swing all go forward.
      if (axis === 'x') target = -target;
      if (obj) obj.rotation[axis] = lerp(obj.rotation[axis], target, k);
    }
    rot(model.leftArm, 'x', T[0]);  rot(model.leftArm, 'z', T[1]);
    rot(model.rightArm, 'x', T[2]); rot(model.rightArm, 'z', T[3]);
    rot(model.leftLeg, 'x', T[4]);  rot(model.rightLeg, 'x', T[5]);
    rot(model.leftLeg, 'z', sideAmt * Math.max(0, sw) * 0.5 * Math.sign(strafe || 1));
    rot(model.rightLeg, 'z', sideAmt * Math.max(0, sw2) * 0.5 * Math.sign(strafe || 1));
    rot(model.torso, 'x', T[6]);    rot(model.torso, 'y', T[7]);
    rot(model.head, 'x', T[8]);     rot(model.head, 'y', T[9]);
    var bob = T[10];
    if (model.torso) model.torso.position.y = b.torsoY + bob;
    if (model.head) model.head.position.y = b.headY + bob - (st.sneak ? 0.1 : 0);
    if (model.leftArm) model.leftArm.position.y = b.armY + bob;
    if (model.rightArm) model.rightArm.position.y = b.armY + bob;

    // death fall (rotate about feet) + respawn rise (unfold + squash pop)
    var g = model.group;
    if (st.deadP != null && st.deadP >= 0) {
      var dp = easeOut(clamp(st.deadP, 0, 1));
      g.rotation.x = -Math.PI / 2 * dp;
      g.rotation.z = 0.12 * dp;
      if (model.leftArm) model.leftArm.rotation.z = 1.1 * dp;
      if (model.rightArm) model.rightArm.rotation.z = -1.1 * dp;
    } else if (st.riseP != null && st.riseP >= 0 && st.riseP < 1) {
      var rp = clamp(st.riseP, 0, 1);
      g.rotation.x = -0.7 * (1 - easeOut(rp));
      g.rotation.z = 0;
      var sq = 1 + Math.sin(rp * Math.PI) * 0.08;
      g.scale.set(2 - sq > 1.08 ? 1 : 1 / sq, sq, 1 / sq);
      if (rp > 0.92) g.scale.set(1, 1, 1);
    } else {
      g.rotation.x = lerp(g.rotation.x, 0, 1 - Math.exp(-dt * 12));
      g.rotation.z = lerp(g.rotation.z, 0, 1 - Math.exp(-dt * 12));
      if (g.scale.y !== 1) g.scale.set(1, 1, 1);
    }
  }

  /* shopkeeper: robe NPC — breathing sway, emblem spin, bow when player near */
  function poseShopkeeper(group, t, bowAmt) {
    if (!group) return;
    var u = group.userData;
    if (u.__baseY == null) u.__baseY = group.position.y;
    group.position.y = u.__baseY + Math.sin(t * 1.8) * 0.035;
    group.rotation.z = Math.sin(t * 1.3) * 0.02;
    group.rotation.x = (bowAmt || 0) * 0.38 + Math.sin(t * 1.8) * 0.015;
    if (u.emblem) { u.emblem.rotation.y = t * 2.4; u.emblem.position.y = 1.24 + Math.sin(t * 2.6) * 0.04; }
  }

  function startEmote(kind) {
    if (!EMOTES[kind]) return false;
    emote.kind = kind; emote.t0 = performance.now() / 1000;
    return true;
  }
  function currentEmote(now) {
    if (!emote.kind) return null;
    var p = (now - emote.t0) / EMOTES[emote.kind];
    if (p >= 1) { emote.kind = null; return null; }
    return { kind: emote.kind, p: p };
  }

  document.addEventListener('keydown', function (e) {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    var map = { KeyZ: 'wave', KeyX: 'dance', KeyC: 'sit', KeyG: 'victory' };
    var kind = map[e.code];
    if (!kind) return;
    var inLobby = window.__bwLobby && window.__bwLobby.active;
    var inGame = typeof gameRunning !== 'undefined' && gameRunning;
    if (!inLobby && !inGame) return;
    if (startEmote(kind) && typeof showToast === 'function')
      showToast('🎭 Emote: ' + kind + '  (Z wave · X dance · C sit · G victory)');
  });

  /* per-frame: remote players (from synced state) + shopkeeper */
  var last = performance.now();
  function tick(now) {
    requestAnimationFrame(tick);
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    var t = now / 1000;
    try {
      if (typeof remotePlayers !== 'undefined') {
        remotePlayers.forEach(function (rp) {
          if (!rp.steveMesh || !rp.__anim) return;
          var a = rp.__anim;
          a.swingP = a.swingTimer > 0 ? 1 - a.swingTimer / 0.24 : -1;
          if (a.swingTimer > 0) a.swingTimer -= dt;
          if (a.hurt > 0) a.hurt = Math.max(0, a.hurt - dt * 5);
          if (a.deadP >= 0 && a.deadP < 1) a.deadP = Math.min(1, a.deadP + dt * 2.2);
          pose(rp.steveMesh, {
            t: t, speed: a.speed, sprint: a.speed > 5, onGround: a.onGround,
            velY: a.velY, sneak: a.sneak, swingP: a.swingP, combo: a.combo,
            blocking: a.blocking, action: a.action, actionP: a.actionP,
            hurt: a.hurt, deadP: a.dead ? a.deadP : -1,
            emote: a.emote, emoteP: a.emoteP
          }, dt);
        });
      }
      if (typeof shopkeeperMesh !== 'undefined' && shopkeeperMesh) {
        var bow = 0;
        if (typeof player !== 'undefined' && player.pos) {
          var dx = player.pos.x - shopkeeperMesh.position.x;
          var dz = player.pos.z - shopkeeperMesh.position.z;
          var d2 = dx * dx + dz * dz;
          bow = d2 < 9 ? (1 - Math.sqrt(d2) / 3) : 0;
          if (typeof shopOpen !== 'undefined' && shopOpen) bow = Math.max(bow, 0.8);
        }
        poseShopkeeper(shopkeeperMesh, t, bow);
      }
    } catch (err) { /* never break the game loop for cosmetics */ }
  }
  requestAnimationFrame(tick);

  window.__anim = {
    pose: pose, poseShopkeeper: poseShopkeeper,
    startEmote: startEmote, currentEmote: currentEmote,
    EMOTES: EMOTES, version: '1.2.0'
  };
})();
