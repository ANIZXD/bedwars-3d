# Bed Wars 3D — Desktop App

Copyright © 2026 Aniz (ANIZXD). All rights reserved.

Voxel Bed Wars: protect your bed, break theirs. Practice vs Bot offline,
or multiplayer rooms with 4-digit codes.

## Play (Windows)

1. Extract the zip into a fresh folder.
2. Double-click **`start-app.cmd`**.
   - First run ever downloads the shared app engine (Electron) once —
     Grab and ClipIt reuse the same copy, so if you already have either,
     Bed Wars opens instantly with no download.
   - The game opens in its own app window. No browser tab.
3. `start-browser.cmd` is a fallback that runs it in your browser instead.

## Modes

- **Practice vs Bot** — offline, no server needed.
- **Multiplayer rooms** — host gets a 4-digit code, friend joins, host starts.
  - Rooms always use the **Online** server (Render:
    https://bedwars-3d-bc3l.onrender.com — free tier may take ~30s to wake)
    so the same code always means the same match, whether your friend is
    in the app or on the website. The app switches automatically.
  - Switch with the 🌐/🏠 button or press **H** for help.

## v1.6.0 — player accounts (2026-12-25)

- Optional username+password account (hub ACCOUNT card): coins, owned/
  equipped skins, wins/games, kills/deaths, final kills, XP + level are
  saved on the hosted backend (aniz-backends `/bedwars/*`, Supabase
  tables `bedwars_*`) and load on any device. Guest play unchanged —
  local coins/skins, no account needed, works if backend is down.
- Security: scrypt password hashes, JWT + revocable server session,
  login lockout, rate limits, username unique case-insensitively.
  Skin prices and match rewards are computed server-side (capped,
  idempotent per match) — the client never names its own payout.
- Deploy needs: aniz-backends redeploy with `src/bedwars.mjs` +
  run `sql/004_bedwars.sql` once in Supabase. Until then accounts
  return 503 and the game stays in guest mode.

## v1.5.3 — same room = same game (2026-12-25)

- ROOT CAUSE (Aniz: "even if we start in same room we wont be in same
  game"): the red seat started with iron 0 on the server while the client
  sets iron 4 for both teams, so every position update counted as a cheat
  strike and the server closed red's socket after 20 updates (~1s into the
  match). The auto-reconnect then landed in no room while the client still
  showed the match — two separate games.
- Both teams start iron 4; server-owned fields reported by the client
  (resources/kills/inventory names) are ignored silently, never punished.
- Seat reclaim: a dropped socket holds your seat 90s; reconnect rejoins
  the same room/team/match (rejoin token), replays countdown/match start
  and syncs blocks placed while you were gone.
- BLOCK_SYNC + UTILITY_USE client handlers wired (were dropped);
  remote player team fixed (was "(undefined)"); PLAYER_JOINED no longer
  corrupts the lobby roster; in-room errors no longer kick you to the hub;
  double create/join clicks are safe; joining a started match is refused
  with a clear message; host start requires both players connected.

## v1.5.2 — sword 1 click = 1 swing/hit, knight = lobby skin (2026-12-25)

- Sword (all melee): 1 click = 1 swing/hit. Holding M1 no longer
  auto-swings; each swing needs a fresh click/tap. You CAN hit during
  cooldown, but not spam-fast: clicks inside the minimum swing interval
  (sword 0.27s, axe 0.41s, spear 0.38s, shears 0.22s) do not swing.
  Damage scales with the cooldown bar: partial bar = less damage
  (Wood Sword 40: min-interval hit ~17, half bar 19, 3/4 bar 28,
  near-full 39), FULL bar = CRITICAL 1.5x (Wood Sword 60). An air swing
  still counts and resets the bar/interval. Bow still needs a full bar
  to start drawing.
- Hold-to-mine is kept for tools only: shears/axe/pickaxe still chain
  block-to-block while held if the original press started mining; that
  chain deals no entity damage and produces no swing. Sword/empty-hand
  mining needs a new click per block. Mobile attack: one tap = one swing.
- Knight: the original knight GLB (single static mesh, no rig/animations,
  exported backwards) is removed from Iron armour — Iron is now the
  normal animated steel armour set in matches (shop preview too). The
  knight is the 'Original Knight' lobby skin (🪙1000, like Royal Knight):
  static turntable preview on its skin-shop pedestal and equippable in
  the lobby (rotated 180° so its front faces front); in a match it falls
  back to the base avatar, so no unanimated model in gameplay.

## v1.5.1 — cooldown hard-gate, held viewmodel 0.68, Roblox-clean character, Bridge Egg 3-wide team wool, heal after 10s out of combat (Heal Pool 5s at base, Golden Apple instant), fall safe ≤8 blocks height-based, bot anim smoothing, bow FOV zoom+model, arrow tip forward, spear blade+stick/pickup, 27-slot inventory (`/Tab, Q drop, click swap), axe model, TNT place/fuse/explosion fixed, multiplayer block-state sync (server BLOCK_SYNC), death/void failsafe + respawn — cooldown + held item + character (2026-12-25)

- Hard attack cooldown gate all weapons/tools/bow: spam clicks do nothing while bar refills, weak-hit damage scale capped, full damage only charged, hold M1 loops at cooldown rate, bar always visible in match (green when charged). Mining re-click keeps progress.
- 1P held-item viewmodel bigger/closer (0.55 scale), depth-test off + renderOrder so it is always visible lower-right for every item.
- Default character: clean blocky Roblox proportions, red messy hair, backwards black cap, grey/red eyes, smile, black jacket with team-colour shoulders, clean hands.

## v1.5.0 — 1.4.9 fixes promoted (2026-12-25)

- Version bump to 1.5.0, carrying the v1.4.9 fix round: HELD_POSE TDZ
  abort fixed (dead CREATE/JOIN, `--ms` ping, black canvas, frozen timer),
  public host always Online (`wss://bedwars-3d-bc3l.onrender.com`, stored
  local ignored), ping immediate + every 2s with server echo, exclusive
  hub/create/join views with offline connecting/waking feedback, brightness
  safe floor, camera at spawn + deadline countdown with failsafe GO,
  timer on real dt, spawn yaw faces enemy.

## v1.4.1 — no lobby sword, blocky knight sword, water effect removed (FPS), stable grass

## v1.4.0 — Mature character, smarter bot, utility items, FPS

- Character redesigned mature (taller, smaller head, coat, sharp face);
  knight armour/sword models unchanged. Held items visible 1st/3rd person
  and in enemy hands; **V** switches camera (no F5).
- Bot AI state machine: gathers, shops, bridges straight, defends/attacks
  bed, strafes, retreats/heals, telegraphed swings you can dodge, hit
  direction arc, fireballs at range. Difficulty scales over time.
- Generator drops magnet to you with +1 popup + sound; hologram labels.
- Block breaking: crack stages, chip particles, hit sounds, shake.
- Shop: right-click the shopkeeper (or E near him). Every item always
  visible, greyed with price when you can't afford it. New utility: TNT,
  fireball, ender pearl, jump/speed potions, bridge egg, water bucket,
  sponge, pop-up tower, bow + arrows, crossbow, spear, knockback stick.
  More blocks (glass, ladder), diamond tools, tiered team upgrades.
- Performance: Low quality default, menu throttled ~15fps, hidden tab
  paused, adaptive resolution. HUD compact bottom-centre hotbar.

## Equipment tiers (shop)

Armour is equipment worn over your character — the base character never changes:

| Tier | Armour | Visual |
|---|---|---|
| 0 | None | base character |
| 1 | Chainmail (40 iron) | procedural grey set |
| 2 | Iron (12 gold) | procedural dark set |
| 3 | Diamond Knight Armour (6 emerald) | **Aniz's textured knight armour** overlay, team-coloured cloth/gems |

| Tier | Sword | Visual |
|---|---|---|
| 1 | Wood (start) | wood sword model |
| 2 | Stone (10 iron) | sabre model |
| 3 | Iron (7 gold) | knight sword model |
| 4 | Knight Sword T3 (4 emerald) | **Aniz's original knight-sword-t3** model |

## Controls

WASD move · Space jump · Shift sneak · double-tap W sprint · left click
attack/break · right click place · 1–9/wheel hotbar · Q bare hand ·
E/B shop · V camera · F6 render distance · H help. Mobile touch controls
(joystick + buttons) work in the web version.

## Graphics

QUALITY button (top-left) cycles Low/Balanced/High pixel ratio and is saved.
FPS counter next to it. Instanced block rendering keeps it light on
low-spec laptops.

## Develop

```bash
npm start        # game server on :3000 (PORT=8793 for app parity)
npm run check    # static package checks
npm test         # server + websocket room smoke tests
build-app.cmd    # Windows NSIS installer (developer only)
```

Web version: same `game/` folder deploys to Render (`server.js` + `ws`).
The app zip vendors `ws` (MIT, see `vendor/ws/LICENSE`) so the bundled
server runs with zero install.

## v1.3.0 — Game-feel + QoL revamp

- **Movement**: coyote time, jump buffering, variable jump height
  (release Space = short hop), heavier fall gravity, landing squash +
  dust, step assist (walk up 1-block ledges), strafe camera lean,
  sprint FOV kick from your FOV setting, hold-right-click bridging with
  a translucent grid-snap place preview.
- **Combat feedback**: hitmarkers (hit / crit / kill variants), floating
  damage numbers, combo-scaled knockback, enemy hit flash + particles,
  pitch-varied swing/hit sounds, kill banner + kill feed, final-kill
  burst + victory emote, bed-break announcement banner.
- **Health**: smooth HUD bar with delayed ghost damage bar, overhead
  enemy name + team-colour health bars, low-HP red vignette + heartbeat.
- **QoL**: settings panel (sensitivity, FOV, volume, quality, shake /
  head-bob / damage-number / minimap toggles, crosshair style, mobile
  button size + opacity), pause menu with keybind list, compass with
  objective markers (mid / diamond / beds), minimap, team status panel,
  FPS + ping chip, respawn countdown UI, quick-chat buttons, shop
  can't-afford shake + error buzz. Settings persist in localStorage.

## v1.2.0 — Animation pass

- **Procedural animation engine** (`game/animations.js`) drives player, bot,
  remote players and lobby skin displays: idle breathing + look-around,
  walk/run limb swing with bob, lean and torso counter-rotation, sneak
  crouch, jump/fall poses, 3-swing slash combo (diagonal, backhand,
  overhead crit spin) with sword trails, block guard, place push, mining
  chop loop, hurt flinch + knockback, death fall, respawn rise with
  squash pop. All eased — no snap-to-zero limbs.
- **Emotes**: `Z` wave · `X` dance · `C` sit · `G` victory (also auto on
  match win). Synced in multiplayer along with swing combo, blocking,
  sneaking and place state.
- Shopkeeper breathes, sways, spins its emerald emblem and bows when you
  come near / open the shop. Skin displays are full turntables that wave;
  portal veils shimmer; countdown numbers scale-pulse; bed hologram and
  generator gems keep spinning/bobbing.
- Animation contact sheets (frame strips) in `previews/anim-*.png`,
  rendered by `scripts/render-animations.mjs`.

## v1.1.1 — Axe tools + item/UI previews

- **Axes added**: Wood Axe (10 iron) and Iron Axe (20 iron) in the shop
  Tools tab — smooth bevelled held models, shop icons, server-validated
  purchases. Tool breaking speeds now differ: axe chops wood, pickaxe
  mines stone-like blocks, shears shred wool; higher tiers + Haste stack.
  Buying a better tool replaces the old one of the same type.
- Preview photos of every item and UI surface in `previews/`.

## v1.1.0 — Lobby Island + visual overhaul

- **Lobby Island is the first map**: hub menu orbits it; **ENTER LOBBY
  ISLAND** walks you in — mode portals (Practice / Create / Join), skin
  shop (6 skins, coins in localStorage, win = +100), knight showcase,
  how-to + stats boards, parkour. Portal → teleport to match spawn →
  **5-second countdown** (frozen) → GO. Practice and multiplayer both.
- **New match map dressing**: round shaped islands with tapered undersides,
  keep walls with team banners, shop stall, generator forge, upgrade
  totems, diamond crystal shrines, emerald temple mid, floating rocks.
  Gameplay coordinates unchanged.
- **Smoother models**: rounded character (shoulder/hip pivots, armour
  tiers 1–2 smooth sets, tier 3 = knight armour), shopkeeper, held items,
  resource drops; bed is a Blender-built GLB (`scripts/blender_models.py`,
  bevel + subdivision + smooth shading) with procedural fallback.
- **Graphics (QUALITY-gated, default Balanced)**: ACES filmic tone mapping
  + sRGB, procedural-noise normal/roughness/AO maps, soft directional
  shadows, fake-SSS crystal shader, fresnel + caustics void-sea (planar
  reflection render target on High), volumetric fog layers + light shafts
  (approximation), emissive bloom composite (Balanced light / High strong).
  Low turns shadows/bloom/reflection/fog layers off for weak laptops.
- Preview photos in `previews/` (lobby, skin shop, portals, map, models).
