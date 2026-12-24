# Bed Wars 3D — Project Context & Changelog

> Everything about this game: what it is, how to run it, what was built, what was
> fixed, and what is still open. Last updated: 2026-12-24.

## Quick facts

| | |
|---|---|
| Live site | https://bedwars-3d-bc3l.onrender.com |
| Repo | https://github.com/ANIZXD/bedwars-3d (public, `main`) |
| Local copy | `C:\Users\ay660\bedwars\deploy` |
| Hosting | Render free web service `bedwars-3d` (oregon, `autoDeploy: true`) |
| Source of truth (dev) | `C:\Users\ay660\Downloads\BedWars_Unity6_Project\BedWars_Unity6_Project` |
| Older workspace repo | https://github.com/ANIZXD/bedwars-unity6-project (private, by ANIZXD) |
| Stack | Single-file three.js client (`bedwars_3d.html`) + Node `ws` relay server (`server.js`) |
| Version | 1.0.0 |

The game is entirely client-side three.js; the server only serves the files and
relays WebSocket messages. No GPU is needed server-side. Rooms work on the same
origin as the page, so no extra URL config is needed.

## How to run

```bash
cd C:\Users\ay660\bedwars\deploy   # or the source-of-truth folder
npm install
npm start          # http://localhost:3000   (PORT=3100 npm start works too)
```

- Practice vs Bot (offline) needs no server round-trip.
- Multiplayer: Create Room (host, blue) -> share the 4-digit code -> Join Room
  (red) -> host clicks START MATCH.
- `test_room.html` is a minimal WebSocket room test page (source folder only).
- URL hash `#mobile` / `#pc` forces the UI mode for testing.

## Deploy

`render.yaml` describes the service (node, free, oregon, `npm install` / `npm start`).
A fresh account can deploy with Render -> New -> Blueprint -> pick this repo -> Apply.
Any Node host with WebSocket support works (Railway, Koyeb, Fly.io, VPS).
Static-only hosts (Netlify, Cloudflare Pages, GitHub Pages) load the game but rooms
will not connect; Practice vs Bot still works.

Notes:
- Client connects to `wss://<same host>` over https and `ws://localhost:3000` from `file://`.
- Render free tier sleeps after ~15 min idle; first load takes ~30 s to wake.
- Render auto-deploys on every push to `main` (no API key stored anywhere).

## Controls

**PC**
- WASD move, mouse look, Space jump, Shift sneak, double-tap W (or hold W > 0.75 s)
  sprints. `Ctrl+W` is intentionally not sprint (it closes the tab).
- Left click = attack / break block, right click = place block / use.
- 1-9 select carried hotbar slot, mouse wheel cycles carried items only, `Q` or
  click the selected slot = bare hand.
- `Esc` releases the mouse; a `#lockMouseBtn` overlay appears to re-lock.
- `#btnFullscreen` toggles fullscreen. `#sensSlider` sets look sensitivity
  (0.3x-3x, saved in `localStorage['bwLookSens']`).

**Mobile** (`html.is-mobile`, requires primary touch input: `pointer: coarse`)
- Left joystick moves; push past 0.85 of its radius to sprint.
- Drag on the right-side look pad to look.
- Buttons: SHOP (top-right), JUMP, ATTACK, PLACE, CROUCH, fullscreen icon.
- Hotbar shows carried items; swipe/scroll for the rest, tap to select.
- The right-side panel / scoreboard / camera HUD / controls hint are hidden on mobile.

## What exists in the game (as of d17adcc)

- Three.js voxel Bed Wars map: four team islands (Red/Blue/Green/Yellow), diamond
  islands, and a Main Land with a beacon and four bridges.
- Teams, beds (bed break = no respawn -> final kill), respawn timer, win condition.
- Economy: generators (iron / gold / diamonds / emeralds), resource pickups,
  server-validated currency, shop purchases (blocks, swords, armor, apples,
  TNT, team upgrades: forge / protection / sharpness / haste), and currency drops.
- Shop UI, team upgrade UI, hotbar listing only carried items, held item visuals
  for the local player, the bot, and remote players (knight armor + sword models,
  procedural fallback if a .glb is missing).
- Combat: melee raycast against bot, shopkeeper, beds and remote players
  (recursive, entity-hit-aware), knockback, sword slash combo (3 swings).
- Bot AI in Practice mode (bridge/attack behaviours, held item switches).
- Lobby: create/join rooms with 4-digit codes, live player list, lobby chat,
  host starts the match.
- Settings: look sensitivity slider (PC + mobile), fullscreen, mobile/PC mode
  detection (`pointer: coarse` primary input, never window width).
- HUD cleanup on PC: taskbar-aware `--hud-lift` so hotbar/hint never sit under the
  Windows taskbar; single `controlsHint`; lock-mouse button; slot click + wheel.
- Server-side trust boundary (see below) and static file hardening.

## Security model (server.js, c1875d3)

No admin/role concept exists: privilege is only what the server lets a socket change.

- Identity comes only from `ws.playerId` / `ws.roomCode`.
- `looksPrivileged()` strips admin/role/perm/god/sudo style fields and strikes.
- `SERVER_OWNED` fields (resources, swordTier, armorTier, sharpness, protection,
  forgeLevel, kills) reject any increase; `reconcileInventory()` only allows
  shrink/null (placing/eating is fine, minting is not).
- `RESOURCE_PICKUP` capped at +1 per 80 ms; beds only break for the enemy team and
  the flag flips server-side.
- Action whitelist; 32 KB frames; 400 messages / 5 s; 20 strikes -> close 1008.
- `MAX_CONNECTIONS 300`, `MAX_ROOMS 200`, `MAX_JOIN_FAILS 10` per socket; one room
  per socket; `playerId`/`roomCode` cleared on leave so rejoin works.
- Chat sanitised + 700 ms + 180 chars; names <= 24 chars; room codes collision-safe.
- `PLAYER_UPDATE` carries `playerName` and `team` so remote labels are correct.
- Static serving blocks `../`, dotfiles, `node_modules`, non-asset extensions and
  `DENY_NAMES` (`server.js`, `package.json`, `render.yaml`, readme) with `nosniff`.
- Client escapes player names and chat before rendering (`escapeHtml()`).

## Changelog (git history, newest first)

| Commit | Date | What |
|---|---|---|
| `d17adcc` | 2026-12-15 | Mobile: hotbar taps in landscape (`lookPad` no longer covers the hotbar), all 5 carried slots visible, fullscreen button; PC: wheel cycles carried items only |
| `c1875d3` | 2026-12-15 | Fix melee raycast, ghost players on leave, XSS in names/chat; add server trust boundary + static hardening |
| `40257bc` | 2026-12-15 | Knight facing fix (yaw + PI), other players' held items, hotbar only shows carried items, `Q` = bare hand, shared held-item builder |
| `751b100` | 2026-12-15 | Mobile PLACE + CROUCH buttons, touchcancel releases held input, block place cooldown |
| `079daf0` | 2026-12-15 | PC HUD: `--hud-lift` above taskbar, `controlsHint` duplicate id fixed, hotbar slot clicks, lock-mouse button, larger shop close on mobile |
| `a85f801` | 2026-12-15 | PC stays PC on touchscreen laptops (`pointer: coarse` check, width test removed) |
| `65a4bb4` | 2026-12-14 | Multiplayer shop purchases actually dispatch to handlers; lobby chat moved above player list so the input is visible |
| `20bf802` | 2026-12-14 | PC/mobile UI separation scoped to `html.is-mobile`; walk/sprint resolved once per frame; sprint on hold W > 0.75 s; sensitivity multiplier; joystick radius from real element size |
| `17d3536` | 2026-12-14 | Mobile UI: scrollable hub, hide scoreboard/camera HUD/hint, SHOP pill top-right, ATTACK+JUMP right, 4 visible hotbar slots, auto-sprint at joystick rim |
| `4964e86` | 2026-12-14 | Multiplayer currency pickup + lobby chat fixes (ws handler recursion, pickup validation, hub layout) |
| `5e2ad27` | 2026-12-14 | Restore currency drop cap, camera sensitivity slider, ship knight/sword models |
| `f328aa4` | 2026-12-14 | Sprint on double-tap W instead of Ctrl (Ctrl+W closes tab) |
| `5d1a32d` | 2026-12-14 | Add `render.yaml` blueprint + one-click deploy docs |
| `b4bc098` | 2026-12-14 | Initial Bed Wars 3D: three.js voxel multiplayer game + ws server |

### Earlier history (workspace prototype, pre-deploy)

- A Unity project + HTML prototype lived in `Downloads\BedWars_Unity6_Project`
  (pushed to the private `bedwars-unity6-project` repo on 2026-11-27) and a
  separate beds/teams prototype existed in an older workspace. The canonical
  playable web game is this repo.
- The client was once a single large HTML file with three inline scripts; a
  missing `if (walkSpeed > 0.1) {` line caused a parse error that killed the whole
  game (fixed 2026-12-14). `favicon.ico` returns 404 (cosmetic, unfixed).
- Live-share via Tailscale/Cloudflare quick tunnel was tried and abandoned
  (flaky on phone hotspot); Render hosting replaced it.

## Verification done

- `npm test` / `npm run test:quick` harness in the source folder (`test/verify-load.js`,
  `test/room.html`) - syntax + assets + real-browser checks; 16/16 passed.
- Adversarial server suite: static blocks all return 404 while `/` and
  `/three.min.js` are 200; forged `amount: 5000` pickup lands as +1; unaffordable
  purchases refused; re-room needs `LEAVE_ROOM`; 600-message flood closes the
  socket; chat XSS arrives as plain text; legit socket survives all checks.
- Real-page traffic + mirror client produced zero false-positive strikes.
- Live checks after deploy: client HTML byte-identical to local (`sha256`
  compared), `wss://` opens, room create + lobby render, room join, shop purchase,
  pickup, mobile PLACE/CROUCH, fullscreen button hit-test, sensitivity numbers,
  hotbar fits at 1920x1080 through 800x600, mobile 390x844 and 844x390
  (`elementFromPoint` on every control, zero overlaps).

## Known limits / not done

- Pointer-lock and fullscreen activation cannot be exercised in headless Chrome;
  they were verified by hit-test + code path only - confirm on real hardware.
- Mobile has no bed-break hint; the blue spawn beacon beam sits ~4 m in front of
  the blue spawn camera (map decoration, not a bug).
- `favicon.ico` 404.
- No server-side persistence (rooms and matches are in-memory; server restart ends
  them).
- `#lockMouseBtn` poll is 500 ms; on some setups pointer lock may still require a
  click on the canvas.
- Free Render instance sleeps after ~15 min idle.

## File map (this repo)

```
bedwars_3d.html     the whole game client (three.js, UI, networking, models)
server.js           HTTP static server + WebSocket relay, rooms, game state, security
three.min.js        three.js library
GLTFLoader.js       three.js GLTF loader (knight armor / swords)
knight_armor.glb    knight character model (falls back to box if missing)
knight_sword.glb    knight sword model
sabre_sword.glb     sabre sword model
wood_sword.glb      wood sword model
package.json        deps: ws only; start script
render.yaml         Render blueprint (free, oregon, autoDeploy)
README.md           short run/deploy notes
CONTEXT.md          this file
```
