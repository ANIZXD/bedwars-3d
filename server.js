let WebSocket;
try { WebSocket = require('ws'); } catch (_) { WebSocket = require('../vendor/ws'); } // vendored so the app zip runs with zero install
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------------------------------------------------------------------------
// Security model (v1.7.2: admin-only fly; v1.7.1: mandatory accounts)
//
// CREATE/JOIN/REJOIN require a Bed Wars account JWT, verified server-side
// against the hosted backend profile endpoint (brief cache). The room
// display name is the verified profile username — client-sent names are
// ignored, so impersonation is refused. The ONLY admin power is fly
// (v1.7.2, Aniz checking/testing), granted solely by profile.isAdmin from
// the backend (ADMIN_USERNAMES env / is_admin row); client-sent admin or
// flying claims from non-admins are rejected below.
// The rules enforced below:
//
//   1. Identity comes from ws.playerId / ws.roomCode only. A client-supplied
//      playerId or roomCode is never trusted (it would let you act as someone
//      else in another room).
//   2. Worth is server-owned: iron/gold/diamond/emerald, swordTier, armorTier,
//      sharpness, protection, forgeLevel, inventory and kills are only written
//      by resource pickups, shop purchases and team upgrades — all of which the
//      server prices itself. PLAYER_UPDATE may not raise any of them.
//   3. Anything that looks like a privilege field (admin / role / perms / op /
//      godmode / isAdmin / permissions ...) is stripped from every inbound
//      message and counted as an attempt.
//   4. Connections are rate limited, frames are size-capped, join attempts are
//      capped (room codes are 4 digits), and rooms/connections are capped.
//
// So "extra level of perms" is unobtainable: the worst a modified client can do
// is move its own avatar and claim its own hp, which the server clamps.
// ---------------------------------------------------------------------------

const MAX_FRAME_BYTES = 32 * 1024;   // one JSON message
const MAX_CONNECTIONS = 300;
const MAX_ROOMS = 200;
const MAX_JOIN_FAILS = 10;           // per connection, then joins are ignored
const MSG_WINDOW_MS = 5000;
const MAX_MSGS_PER_WINDOW = 400;     // ~80/s; the real client sends ~20/s
const MAX_STRIKES = 20;              // cheat attempts before the socket closes
const CHAT_MIN_INTERVAL_MS = 700;
const CHAT_MAX_LEN = 180;
const NAME_MAX_LEN = 24;

const PRIVILEGE_KEYS = ['admin', 'isadmin', 'is_admin', 'role', 'roles', 'perm', 'perms',
    'permission', 'permissions', 'op', 'isop', 'sudo', 'god', 'godmode', 'god_mode',
    'superuser', 'staff', 'mod', 'moderator', 'privileged'];

const PUBLIC_EXT = new Set(['.html', '.js', '.css', '.png', '.jpg', '.jpeg', '.gif',
    '.svg', '.ico', '.glb', '.gltf', '.bin', '.wasm', '.woff2', '.mp3', '.ogg', '.wav',
    '.json']); // .json = PWA manifest.json only in practice; package.json stays DENY_NAMES

// `.js` has to be servable for three.min.js / GLTFLoader.js, so the server's
// own source and metadata are blocked by name.
const DENY_NAMES = new Set(['server.js', 'package.json', 'package-lock.json',
    'render.yaml', 'readme.md', 'license', 'procfile']);

const CONTENT_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.bin': 'application/octet-stream',
    '.wasm': 'application/wasm',
    '.woff2': 'font/woff2',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.json': 'application/json; charset=utf-8'
};

// Resolve a request path to a file inside this folder, or null. Blocks `../`
// escapes, dotfiles, node_modules and anything that is not a game asset — the
// old code served whatever path the client asked for, including server.js.
function resolvePublicPath(reqUrl) {
    let raw;
    try {
        raw = decodeURIComponent(String(reqUrl).split('?')[0].split('#')[0]);
    } catch (_) {
        return null; // malformed percent-encoding
    }
    if (raw.includes('\0')) return null;
    const full = path.normalize(path.join(__dirname, raw));
    const root = path.normalize(__dirname + path.sep);
    if (!full.startsWith(root)) return null;
    const rel = path.relative(__dirname, full);
    if (!rel || rel.split(path.sep).some((seg) => seg.startsWith('.') || seg === 'node_modules')) return null;
    if (DENY_NAMES.has(path.basename(full).toLowerCase())) return null;
    if (!PUBLIC_EXT.has(path.extname(full).toLowerCase())) return null;
    return full;
}

function sendFile(res, filePath) {
    fs.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('File not found');
            return;
        }
        const base = path.basename(filePath).toLowerCase();
        const headers = {
            'Content-Type': base === 'manifest.json'
                ? 'application/manifest+json; charset=utf-8'
                : (CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream'),
            'X-Content-Type-Options': 'nosniff'
        };
        // PWA shell files must revalidate every load, or players can be
        // pinned to an old build by the service worker / HTTP cache.
        if (base === 'sw.js' || base === 'manifest.json' || base.endsWith('.html')) {
            headers['Cache-Control'] = 'no-cache';
        }
        if (base === 'sw.js') headers['Service-Worker-Allowed'] = '/';
        res.writeHead(200, headers);
        res.end(data);
    });
}

// Simple HTTP server to serve the game
const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain' });
        res.end('Method not allowed');
        return;
    }

    if (req.url === '/' || req.url === '/index.html') {
        sendFile(res, path.join(__dirname, 'bedwars_3d.html'));
        return;
    }

    const filePath = resolvePublicPath(req.url);
    if (!filePath) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('File not found');
        return;
    }
    sendFile(res, filePath);
});

const wss = new WebSocket.Server({ server, maxPayload: MAX_FRAME_BYTES, perMessageDeflate: { threshold: 256 } }); // v1.7.5 compress state frames
// The EADDRINUSE error surfaces on the WebSocketServer instance, so it must
// be handled here too or Node treats it as an unhandled 'error' event and crashes.
wss.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`\n=== BedWars server ===`);
        console.error(`Port ${err.port} is already in use — a BedWars server is likely already running.`);
        console.error(`Open http://localhost:${err.port}/ in your browser (the existing server will serve it).`);
        process.exit(1);
    }
    console.error('WebSocket server error:', err);
    process.exit(1);
});

// Game state
const rooms = new Map();

// Room structure:
// {
//   code: string,
//   players: Map<playerId, PlayerState>,
//   gameState: {
//     phase: 'lobby' | 'countdown' | 'active' | 'ended',
//     blueBedAlive: boolean,
//     redBedAlive: boolean,
//     generators: Array<GeneratorState>,
//     resourceDrops: Array<ResourceDropState>,
//     timeRemaining: number
//   },
//   mapTheme: string
// }

function generateRoomCode() {
    // Four digits, but never an existing room: a collision used to silently
    // replace the other room's entry in the map.
    let code;
    do {
        code = Math.floor(1000 + Math.random() * 9000).toString();
    } while (rooms.has(code));
    return code;
}

// --- input hygiene ---------------------------------------------------------

function num(v, min, max, fallback = 0) {
    return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

// Names and chat end up in other players' HTML, so strip the characters that
// let one player rewrite another player's page.
function cleanText(v, maxLen) {
    if (typeof v !== 'string') return '';
    return v.replace(/[\u0000-\u001f\u007f<>`]/g, '').trim().slice(0, maxLen);
}

function looksPrivileged(obj) {
    if (!obj || typeof obj !== 'object') return false;
    return Object.keys(obj).some((k) => PRIVILEGE_KEYS.includes(k.toLowerCase()));
}

function strike(ws, why) {
    if (ws.closing) return;                       // close already requested
    ws.strikes = (ws.strikes || 0) + 1;
    if (ws.strikes >= MAX_STRIKES) {
        ws.closing = true;
        console.warn(`Closing socket ${ws.playerId || 'anon'} after ${ws.strikes} attempts: ${why}`);
        try { ws.close(1008, 'Policy violation'); } catch (_) { /* already gone */ }
        return;
    }
    // Log the reason once per strike, not the client's payload.
    console.warn(`Strike ${ws.strikes}/${MAX_STRIKES} from ${ws.playerId || 'anon'}: ${why}`);
}

const VALID_SLOT_TYPES = new Set(['weapon', 'block', 'tool', 'consume', 'armor', 'upgrade']);

// A client may shrink or empty its own stacks (placing a block, eating an
// apple) but may never create an item or raise a count: those come from
// purchases, which the server prices itself.
function reconcileInventory(current, incoming) {
    const next = Array.isArray(current) ? current.slice() : new Array(9).fill(null);
    while (next.length < 9) next.push(null);
    if (!Array.isArray(incoming)) return { next, minted: false };

    let minted = false;
    for (let i = 0; i < 9; i++) {
        const item = incoming[i];
        const have = next[i];
        if (!item) {
            next[i] = null;                       // dropping a stack is fine
            continue;
        }
        if (typeof item !== 'object') { minted = true; continue; }
        if (!have) { minted = true; continue; }   // new item from nowhere
        if (item.name !== have.name || item.type !== have.type) { minted = true; continue; }
        if (!VALID_SLOT_TYPES.has(have.type)) { minted = true; continue; }
        const count = num(item.count, 0, have.count, have.count);
        next[i] = count > 0 ? { ...have, count } : null;
    }
    return { next, minted };
}

// Map of client-supplied counters the server owns. Any increase is a cheat
// attempt: the value comes back from a purchase or pickup broadcast instead.
const SERVER_OWNED = ['iron', 'gold', 'diamond', 'emerald', 'swordTier', 'armorTier',
    'sharpness', 'protection', 'forgeLevel', 'kills', 'finalKills'];

function applyPlayerUpdate(player, data, ws) {
    // v1.7.2 admin fly: ONLY a server-verified admin (profile.isAdmin at
    // CREATE/JOIN/REJOIN) may fly. A non-admin claiming flying is a cheat
    // attempt; sustained hover/rise without falling is rejected too, so a
    // patched client cannot fly silently. Legit jumps/pearls/TNT launches
    // always come back down (vel.y turns strongly negative), so the hover
    // window below never triggers for them.
    const admin = player.isAdmin === true;
    player.flying = admin && data.flying === true;
    if (!admin && data.flying === true) {
        const nowMs = Date.now();
        if (nowMs - (player.__flyStrikeAt || 0) > 1000) {
            player.__flyStrikeAt = nowMs;
            strike(ws, 'non-admin claimed fly');
        }
        data = { ...data, flying: false };
    }
    // Position/orientation are the client's to report (this game has no server
    // physics), but must be finite numbers or one client can break everyone's
    // rendering with NaN/Infinity.
    if (data.pos && typeof data.pos === 'object') {
        player.pos = {
            x: num(data.pos.x, -1e4, 1e4),
            y: num(data.pos.y, -1e4, 1e4),
            z: num(data.pos.z, -1e4, 1e4)
        };
    }
    if (data.vel && typeof data.vel === 'object') {
        // Non-admin velocity caps: jump potion peaks ~13.5 up, sprint+speed
        // ~8.7 across (knockback headroom included). Admin fly: 14/8.
        player.vel = {
            x: num(data.vel.x, -200, 200),
            y: num(data.vel.y, -200, 200),
            z: num(data.vel.z, -200, 200)
        };
        if (!admin) {
            player.vel.y = Math.min(player.vel.y, 14);
            const hs = Math.hypot(player.vel.x, player.vel.z);
            if (hs > 25) {
                player.vel.x *= 25 / hs; player.vel.z *= 25 / hs;
            }
        }
    }
    if (!admin) {
        // Sustained-hover rejection: airborne, not falling, well above the
        // last grounded height, for >2s = fly cheat (patched client).
        const nowMs = Date.now();
        if (data.onGround) {
            player.__groundY = player.pos.y;
            player.__hoverSince = 0;
        } else if (player.vel.y > -1.5 &&
            player.pos.y > (player.__groundY ?? player.pos.y) + 2.5) {
            if (!player.__hoverSince) player.__hoverSince = nowMs;
            else if (nowMs - player.__hoverSince > 2000 &&
                nowMs - (player.__flyStrikeAt || 0) > 1000) {
                player.__flyStrikeAt = nowMs;
                strike(ws, 'non-admin fly movement (sustained hover)');
            }
        } else {
            player.__hoverSince = 0;
        }
    }
    if (data.yaw !== undefined) player.yaw = num(data.yaw, -1e4, 1e4, player.yaw);
    if (data.pitch !== undefined) player.pitch = num(data.pitch, -Math.PI, Math.PI, player.pitch);
    if (data.onGround !== undefined) player.onGround = !!data.onGround;
    // hp is self-reported (no server combat sim) but bounded, so a client
    // cannot advertise immortality or a negative value.
    if (data.hp !== undefined) player.hp = num(data.hp, 0, player.maxHp, player.hp);
    if (data.dead !== undefined) { player.dead = !!data.dead; if (!player.dead) player.respawnGranted = false; } // respawned: grant consumed
    if (data.selectedSlot !== undefined) {
        const slot = num(data.selectedSlot, -1, 8, player.selectedSlot);
        player.selectedSlot = Math.trunc(slot);
    }
    if (data.swingTimer !== undefined) player.swingTimer = num(data.swingTimer, 0, 2, 0);
    if (data.placeTimer !== undefined) player.placeTimer = num(data.placeTimer, 0, 2, 0);
    if (data.hitRecoil !== undefined) player.hitRecoil = num(data.hitRecoil, 0, 2, 0);

    // v1.5.3: server-owned fields reported by the client are IGNORED, never
    // punished. The client legitimately desyncs here (starter iron, local
    // kill counter, shop item display names vs server ids); striking those
    // closed the socket after 20 position updates and split the match.
    // Server values only change via pickups/purchases/upgrades above.
    if (data.inventory !== undefined) {
        const { next } = reconcileInventory(player.inventory, data.inventory);
        player.inventory = next;
    }
}

function generateRejoinToken() {
    return 'rt_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
}
function rosterOf(room) {
    return Array.from(room.players.values()).map(p => ({
        playerId: p.playerId, playerName: p.playerName, team: p.team,
        connected: !!(p.ws && p.ws.readyState === WebSocket.OPEN)
    }));
}
function sendBlockSync(player, room) {
    if (room.blocks && room.blocks.size) sendToPlayer(player, { type: 'BLOCK_SYNC', blocks: Array.from(room.blocks.entries()).map(([k, blockType]) => { const [gx, gy, gz] = k.split(',').map(Number); return { gx, gy, gz, blockType }; }) });
}
function generatePlayerId() {
    return 'p_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
}

function createPlayerState(playerId, playerName, team) {
    const isBlue = team === 'blue';
    return {
        playerId,
        playerName,
        team,
        pos: { x: isBlue ? 0.5 : 0.5, y: 1.0, z: isBlue ? 60.5 : -60.5 },
        vel: { x: 0, y: 0, z: 0 },
        yaw: isBlue ? Math.PI : 0,
        pitch: 0,
        onGround: true,
        hp: 200, // v1.4.7 max HP 200
        maxHp: 200,
        dead: false,
        respawnTimer: 0,
        respawnGranted: false, // v1.7.6 respawn decided at death; bed break mid-timer cannot cancel it
        bedAlive: true,
        iron: 4, // v1.5.3: BOTH teams start 4 (client sets 4; red=0 made every PLAYER_UPDATE a 'cheat' strike -> socket closed ~1s into match, red alone in a separate game)
        gold: 0,
        diamond: 0,
        emerald: 0,
        kills: 0,
        finalKills: 0,
        swordTier: 1,
        armorTier: 0,
        sharpness: 0,
        protection: 0,
        forgeLevel: 0,
        selectedSlot: 0,
        inventory: [
            { name: 'Wood Sword', type: 'weapon', tier: 1, count: 1 },
            { name: 'Wool', type: 'block', blockType: isBlue ? 6 : 7, count: 32 },
            { name: 'Pickaxe', type: 'tool', toolType: 'pickaxe', tier: 1, count: 1 },
            { name: 'Shears', type: 'tool', toolType: 'shears', tier: 1, count: 1 },
            { name: 'G-Apple', type: 'consume', count: 1 },
            null, null, null, null
        ],
        swingTimer: 0,
        placeTimer: 0,
        hitRecoil: 0
    };
}

function broadcastToRoom(roomCode, message, excludePlayerId = null) {
    const room = rooms.get(roomCode);
    if (!room) return;

    const data = JSON.stringify(message);
    room.players.forEach((player, playerId) => {
        if (playerId !== excludePlayerId && player.ws && player.ws.readyState === WebSocket.OPEN) {
            player.ws.send(data);
        }
    });
}

function sendToPlayer(player, message) {
    if (player.ws && player.ws.readyState === WebSocket.OPEN) {
        player.ws.send(JSON.stringify(message));
    }
}

const ACCOUNT_API = (process.env.BW_ACCOUNT_API_URL ||
    'https://aniz-backends.onrender.com/bedwars').replace(/\/+$/, '');
const authCache = new Map(); // sha256(token) -> {username, isAdmin, expiresAt}
async function verifyAccount(authToken) {
    if (typeof authToken !== 'string' || authToken.length < 10 ||
        authToken.length > 4096) return null;
    const key = crypto.createHash('sha256').update(authToken).digest('hex');
    const hit = authCache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit;
    let username = null, isAdmin = false;
    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 65000); // backend wake
        try {
            const res = await fetch(ACCOUNT_API + '/api/profile', {
                headers: { Authorization: 'Bearer ' + authToken },
                signal: ctrl.signal
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.ok && data.profile &&
                typeof data.profile.username === 'string') {
                username = cleanText(data.profile.username, NAME_MAX_LEN);
                isAdmin = data.profile.isAdmin === true;
            }
        } finally { clearTimeout(timer); }
    } catch (_) { username = null; }
    if (!username) return null;
    const identity = { username, isAdmin };
    if (authCache.size > 1000) authCache.clear();
    authCache.set(key, { ...identity, expiresAt: Date.now() + 60000 });
    return identity;
}
function authRefused(ws) {
    sendToPlayer({ ws }, { type: 'ERROR', code: 'AUTH_REQUIRED',
        message: 'Log in with your Bed Wars account to play multiplayer.' });
}

async function handleCreateRoom(ws, data) {
    if (ws.playerId) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Already in a room' });
        return;
    }
    if (rooms.size >= MAX_ROOMS) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Server is full, try again shortly' });
        return;
    }
    const identity = await verifyAccount(data.authToken);
    if (!identity) { authRefused(ws); return; }
    const playerName = identity.username;
    if (ws.playerId) { // re-check after the await (double-submit race)
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Already in a room' });
        return;
    }
    const roomCode = generateRoomCode();
    const playerId = generatePlayerId();

    const room = {
        code: roomCode,
        players: new Map(),
        gameState: {
            phase: 'lobby',
            blueBedAlive: true,
            redBedAlive: true,
            generators: [],
            resourceDrops: [],
            timeRemaining: 0
        },
        mapTheme: data.mapTheme || 'amazon',
        public: false, // friend room: code-only, never matchmade into
        createdAt: Date.now()
    };

    const player = createPlayerState(playerId, playerName, 'blue');
    player.ws = ws;
    player.rejoinToken = generateRejoinToken();
    player.accountUsername = playerName;
    player.isAdmin = identity.isAdmin === true; // v1.7.2 admin fly
    room.players.set(playerId, player);
    rooms.set(roomCode, room);

    // Assign player to room
    ws.playerId = playerId;
    ws.roomCode = roomCode;

    const response = {
        type: 'ROOM_CREATED',
        roomCode,
        playerId,
        playerName,
        team: 'blue',
        rejoinToken: player.rejoinToken,
        phase: room.gameState.phase,
        players: rosterOf(room)
    };
    console.log('Sending ROOM_CREATED response:', response);
    sendToPlayer(player, response);

    console.log(`Room created: ${roomCode} by ${playerName} (${playerId})`);
}

async function handleJoinRoom(ws, data) {
    // Room codes are only 4 digits, so the only real defence is refusing to
    // let one connection spray guesses.
    ws.joinFails = ws.joinFails || 0;
    if (ws.joinFails >= MAX_JOIN_FAILS) {
        ws.joinBlocked = true;
    }
    if (ws.joinBlocked) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Too many join attempts' });
        strike(ws, 'join attempts exceeded');
        return;
    }

    const identity = await verifyAccount(data.authToken);
    if (!identity) { authRefused(ws); return; }
    const playerName = identity.username;
    const roomCode = cleanText(String(data.roomCode || ''), 8).toUpperCase();
    const room = rooms.get(roomCode);

    if (!room) {
        ws.joinFails++;
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Room not found' });
        return;
    }

    if (room.players.size >= 2) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Room is full' });
        return;
    }
    if (room.gameState.phase === 'countdown' || room.gameState.phase === 'active') {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Match already started in that room' });
        return;
    }

    // A second join from a connection that already sits in a room would clone
    // its identity into two seats.
    if (ws.playerId) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Already in a room' });
        return;
    }

    for (const p of room.players.values()) {
        if (p.accountUsername &&
            p.accountUsername.toLowerCase() === playerName.toLowerCase()) {
            sendToPlayer({ ws }, { type: 'ERROR',
                message: 'That account is already in this room' });
            return;
        }
    }
    // Determine team (opposite of existing player)
    let team = 'red';
    room.players.forEach(p => {
        if (p.team === 'red') team = 'blue';
    });

    const playerId = generatePlayerId();
    const player = createPlayerState(playerId, playerName, team);
    player.ws = ws;
    player.rejoinToken = generateRejoinToken();
    player.accountUsername = playerName;
    player.isAdmin = identity.isAdmin === true; // v1.7.2 admin fly
    room.players.set(playerId, player);

    ws.playerId = playerId;
    ws.roomCode = roomCode;

    // Notify the new player
    sendToPlayer(player, {
        type: 'ROOM_JOINED',
        roomCode,
        playerId,
        playerName,
        team,
        rejoinToken: player.rejoinToken,
        phase: room.gameState.phase,
        players: rosterOf(room),
        mapTheme: room.mapTheme
    });

    sendBlockSync(player, room);
    // Notify existing players
    broadcastToRoom(roomCode, {
        type: 'PLAYER_JOINED',
        playerId,
        playerName,
        team
    }, playerId);

    console.log(`Player joined: ${playerName} (${playerId}) to room ${roomCode} as ${team}`);
}

/* QUICK PLAY matchmaking (Aniz 2026-12-28): join the oldest open PUBLIC
   room waiting for a second player; if none, create a public room and
   wait. Private/friend rooms (CREATE_ROOM) are never matchmade into.
   When a public room fills, the match auto-starts (no host button) —
   with few players online the client offers Play vs Bots after a wait,
   which cancels the queue via LEAVE_ROOM. */
async function handleQuickPlay(ws, data) {
    if (ws.playerId) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Already in a room' });
        return;
    }
    const identity = await verifyAccount(data.authToken);
    if (!identity) { authRefused(ws); return; }
    if (ws.playerId) { // re-check after the await (double-submit race)
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Already in a room' });
        return;
    }
    const playerName = identity.username;
    // Oldest waiting public room first (fair queue), host still connected,
    // and never seat the same account twice.
    let target = null;
    for (const room of rooms.values()) {
        if (!room.public || room.gameState.phase !== 'lobby' || room.players.size !== 1) continue;
        const host = Array.from(room.players.values())[0];
        if (!host.ws || host.ws.readyState !== WebSocket.OPEN) continue;
        if (host.accountUsername &&
            host.accountUsername.toLowerCase() === playerName.toLowerCase()) continue;
        if (!target || room.createdAt < target.createdAt) target = room;
    }
    const playerId = generatePlayerId();
    if (target) {
        const player = createPlayerState(playerId, playerName, 'red');
        player.ws = ws;
        player.rejoinToken = generateRejoinToken();
        player.accountUsername = playerName;
        player.isAdmin = identity.isAdmin === true;
        target.players.set(playerId, player);
        ws.playerId = playerId;
        ws.roomCode = target.code;
        sendToPlayer(player, {
            type: 'ROOM_JOINED', roomCode: target.code, playerId, playerName,
            team: 'red', rejoinToken: player.rejoinToken,
            phase: target.gameState.phase, players: rosterOf(target),
            mapTheme: target.mapTheme, public: true, matched: true
        });
        sendBlockSync(player, target);
        broadcastToRoom(target.code, {
            type: 'PLAYER_JOINED', playerId, playerName, team: 'red'
        }, playerId);
        broadcastToRoom(target.code, {
            type: 'QUEUE_MATCHED', roomCode: target.code, players: rosterOf(target)
        });
        console.log(`QuickPlay matched: ${playerName} joined public room ${target.code}`);
        // Auto-start shortly so both clients see "matched" first. Host
        // socket drives handleStartGame's host check; if either side
        // leaves meanwhile, its own guards stop the start.
        const host = Array.from(target.players.values())[0];
        setTimeout(() => {
            const room = rooms.get(target.code);
            if (room && room.public && room.gameState.phase === 'lobby' &&
                room.players.size === 2 && host.ws) {
                handleStartGame(host.ws, {});
            }
        }, 1500);
        return;
    }
    if (rooms.size >= MAX_ROOMS) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Server is full, try again shortly' });
        return;
    }
    const roomCode = generateRoomCode();
    const room = {
        code: roomCode,
        players: new Map(),
        gameState: {
            phase: 'lobby', blueBedAlive: true, redBedAlive: true,
            generators: [], resourceDrops: [], timeRemaining: 0
        },
        mapTheme: data.mapTheme || 'amazon',
        public: true,
        createdAt: Date.now()
    };
    const player = createPlayerState(playerId, playerName, 'blue');
    player.ws = ws;
    player.rejoinToken = generateRejoinToken();
    player.accountUsername = playerName;
    player.isAdmin = identity.isAdmin === true;
    room.players.set(playerId, player);
    rooms.set(roomCode, room);
    ws.playerId = playerId;
    ws.roomCode = roomCode;
    sendToPlayer(player, {
        type: 'ROOM_CREATED', roomCode, playerId, playerName, team: 'blue',
        rejoinToken: player.rejoinToken, phase: room.gameState.phase,
        players: rosterOf(room), public: true, matched: false
    });
    console.log(`QuickPlay waiting: ${playerName} created public room ${roomCode}`);
}

function handlePlayerUpdate(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    applyPlayerUpdate(player, data, ws);

    // v1.7.5 ping: idle dedupe — unchanged state rebroadcasts at 2Hz heartbeat, not 20Hz
    const r3 = (v) => Math.round((+v || 0) * 1000) / 1000;
    const heldItem = Array.isArray(player.inventory) ? (player.inventory[player.selectedSlot] || null) : null;
    const sig = [r3(player.pos&&player.pos.x),r3(player.pos&&player.pos.y),r3(player.pos&&player.pos.z),r3(player.yaw),player.hp,player.dead,heldItem,player.armorTier].join('|');
    const nowB = Date.now();
    const active = (player.swingTimer>0)||(player.placeTimer>0)||(player.hitRecoil>0);
    if (!active && player._lastSig === sig && nowB - (player._lastBcast||0) < 500) return;
    player._lastSig = sig; player._lastBcast = nowB;

    // Broadcast to other players in room
    broadcastToRoom(roomCode, {
        type: 'PLAYER_UPDATE',
        playerId,
        playerName: player.playerName,
        team: player.team,
        playerState: {
            team: player.team, // v1.5.3: client read playerState.team (was undefined -> '(undefined)' + wrong colour)
            pos: player.pos ? { x: r3(player.pos.x), y: r3(player.pos.y), z: r3(player.pos.z) } : player.pos,
            vel: player.vel ? { x: r3(player.vel.x), y: r3(player.vel.y), z: r3(player.vel.z) } : player.vel,
            yaw: r3(player.yaw),
            pitch: r3(player.pitch),
            onGround: player.onGround,
            flying: player.flying === true,
            hp: player.hp,
            dead: player.dead,
            bedAlive: player.bedAlive,
            iron: player.iron,
            gold: player.gold,
            diamond: player.diamond,
            emerald: player.emerald,
            kills: player.kills,
            finalKills: player.finalKills,
            swordTier: player.swordTier,
            armorTier: player.armorTier,
            sharpness: player.sharpness,
            protection: player.protection,
            forgeLevel: player.forgeLevel,
            selectedSlot: player.selectedSlot,
            heldItem, // v1.7.5 full inventory was ~half the frame; remote only renders held item
            swingTimer: player.swingTimer,
            placeTimer: player.placeTimer,
            hitRecoil: player.hitRecoil
        }
    }, playerId);
}

function handleGameAction(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    // RESOURCE_PICKUP: credit the player and sync resources to everyone (including self).
    // The client owns its drop meshes, so the amount cannot be verified — it is
    // clamped to one unit and rate limited, otherwise a single forged message
    // could mint thousands of emeralds (or 1e9 iron) for free.
    if (data.actionType === 'UTILITY_USE') {
        const allowed = ['tnt','fireball','pearl','jump_potion','speed_potion','bridge_egg','water_bucket','sponge','popup_tower','bow','crossbow','explode'];
        const util = data.data && data.data.util;
        if (!allowed.includes(util)) return;
        const nowU = Date.now();
        if (player.lastUtil && nowU - player.lastUtil < 350) return;
        player.lastUtil = nowU;
        broadcastToRoom(roomCode, { type: 'UTILITY_USE', playerId, util }, playerId);
        return;
    }
    if (data.actionType === 'RESOURCE_PICKUP') {
        const resourceType = data.data && data.data.resourceType;
        if (!['iron', 'gold', 'diamond', 'emerald'].includes(resourceType)) return;
        const now = Date.now();
        if (now - (player.lastPickupAt || 0) < 80) return;
        player.lastPickupAt = now;
        if (data.data.amount > 1) strike(ws, `tried to pick up ${data.data.amount} ${resourceType}`);

        player[resourceType] = (player[resourceType] || 0) + 1;
        broadcastToRoom(roomCode, {
            type: 'RESOURCE_UPDATE',
            playerId,
            resourceType,
            newAmount: player[resourceType],
            amount: 1,
            pickup: true
        });
        return;
    }

    // BED_DESTROYED: only the enemy bed can be reported, and the server decides
    // which flag that flips. Previously beds never broke server-side, so the
    // final-kill path could never run.
    if (data.actionType === 'BED_DESTROYED') {
        const enemyTeam = player.team === 'blue' ? 'red' : 'blue';
        const target = data.data && data.data.team;
        if (target !== enemyTeam) {
            strike(ws, `tried to report bed ${target} destroyed`);
            return;
        }
        if (enemyTeam === 'blue') room.gameState.blueBedAlive = false;
        else room.gameState.redBedAlive = false;
    }

    // These action types have dedicated handlers. The client sends them wrapped in
    // GAME_ACTION, so route them here instead of dropping them.
    const bareHandlers = {
        SHOP_PURCHASE: handleShopPurchase,
        TEAM_UPGRADE: handleTeamUpgrade,
        INVENTORY_UPDATE: handleInventoryUpdate,
        PLAYER_DEATH: handlePlayerDeath,
        KNOCKBACK: handleKnockback
    };
    const bare = bareHandlers[data.actionType];
    if (bare) {
        bare(ws, data);
        return;
    }

    // Everything else is relayed for visual sync only. Whitelisted, because the
    // old code forwarded any actionType and any payload a client invented.
    const RELAYED = ['ATTACK', 'PLACE_BLOCK', 'BREAK_BLOCK', 'BED_DESTROYED'];
    if (!RELAYED.includes(data.actionType)) {
        strike(ws, `unknown action ${String(data.actionType).slice(0, 24)}`);
        return;
    }

    // v1.5.1 block-state sync: server remembers every placed/broken block so
    // towers are visible to both clients (incl. late sync after GAME_START).
    if (!room.blocks) room.blocks = new Map();
    if ((data.actionType === 'PLACE_BLOCK' || data.actionType === 'BREAK_BLOCK') && data.data) {
        const k = `${data.data.gx},${data.data.gy},${data.data.gz}`;
        if (data.actionType === 'PLACE_BLOCK') room.blocks.set(k, data.data.blockType);
        else room.blocks.delete(k);
    }
    broadcastToRoom(roomCode, {
        type: 'GAME_ACTION',
        actionType: data.actionType,
        playerId,
        data: data.data
    }, playerId);
}

function player0(room, id) { return room.players.get(id) || { ws: null }; }
function handleStartGame(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    // Only host can start, and never solo: a 1-player start left the host
    // alone in the match while the friend was still in the lobby.
    const hostId = Array.from(room.players.keys())[0];
    if (playerId !== hostId) {
        // v1.7.3 host-only START portal: server validates, guest told why.
        sendToPlayer(player0(room, playerId), { type: 'ERROR', code: 'HOST_ONLY',
            message: 'Only the host can start the match (gold START portal).' });
        return;
    }
    const connectedCount = Array.from(room.players.values())
        .filter(p => p.ws && p.ws.readyState === WebSocket.OPEN).length;
    if (room.players.size < 2 || connectedCount < 2) {
        sendToPlayer(player0(room, playerId), { type: 'ERROR', message: 'Waiting for opponent to join' });
        return;
    }
    if (room.gameState.phase === 'countdown' || room.gameState.phase === 'active') return;

    // v1.7.3 REMATCH: restarting an ended room resets beds/blocks and
    // every seat to starter state (identity/ws/rejoin/admin preserved),
    // so the same room can play again instead of a half-dead match.
    if (room.gameState.phase === 'ended') {
        room.gameState.blueBedAlive = true;
        room.gameState.redBedAlive = true;
        room.gameState.resourceDrops = [];
        if (room.blocks) room.blocks.clear();
        for (const p of room.players.values()) {
            const fresh = createPlayerState(p.playerId, p.playerName, p.team);
            const keep = { ws: p.ws, rejoinToken: p.rejoinToken,
                accountUsername: p.accountUsername, isAdmin: p.isAdmin,
                disconnectedAt: p.disconnectedAt };
            Object.assign(p, fresh, keep);
        }
    }

    cancelAutoWin(room);
    room.gameState.phase = 'countdown';
    room.gameState.timeRemaining = 5;
    room.gameState.countdownEndsAt = Date.now() + 5000;

    broadcastToRoom(roomCode, {
        type: 'GAME_STARTING',
        roomCode,
        mapTheme: room.mapTheme,
        players: rosterOf(room),
        timeRemaining: 5
    });

    // Countdown
    let countdown = 5;
    const countdownInterval = setInterval(() => {
        countdown--;
        if (countdown <= 0) {
            clearInterval(countdownInterval);
            room.gameState.phase = 'active';

            broadcastToRoom(roomCode, {
                type: 'GAME_STARTED',
                roomCode,
                mapTheme: room.mapTheme,
                players: rosterOf(room)
            });
        } else {
            broadcastToRoom(roomCode, {
                type: 'COUNTDOWN_TICK',
                timeRemaining: countdown
            });
        }
    }, 1000);
}

function handleChatMessage(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    const now = Date.now();
    if (now - (player.lastChatAt || 0) < CHAT_MIN_INTERVAL_MS) return;
    player.lastChatAt = now;

    const message = cleanText(data.message, CHAT_MAX_LEN);
    if (!message) return;

    broadcastToRoom(roomCode, {
        type: 'CHAT_MESSAGE',
        playerId,
        playerName: player.playerName,
        team: player.team,
        message
    });
}

// v1.8.1 AUTO-WIN: opponent leaves/disconnects mid-match -> remaining
// player waits 7s (rejoin cancels), then wins automatically.
const AUTO_WIN_MS = 7000;
function scheduleAutoWin(roomCode, leftPlayerId) {
    const room = rooms.get(roomCode);
    if (!room) return;
    if (room.gameState.phase !== 'active' && room.gameState.phase !== 'countdown') return;
    const remaining = Array.from(room.players.values())
        .filter(p => p.playerId !== leftPlayerId && p.ws && p.ws.readyState === WebSocket.OPEN);
    if (remaining.length !== 1) return;
    const winner = remaining[0];
    clearTimeout(room.__autoWinTimer);
    broadcastToRoom(roomCode, { type: 'AUTO_WIN_COUNTDOWN', seconds: AUTO_WIN_MS / 1000,
        winner: winner.team, leftPlayerId });
    room.__autoWinTimer = setTimeout(() => {
        const r = rooms.get(roomCode);
        if (!r || r.gameState.phase === 'ended') return;
        const still = Array.from(r.players.values())
            .filter(p => p.ws && p.ws.readyState === WebSocket.OPEN);
        // opponent rejoined (2 connected again) -> no auto-win
        if (still.length !== 1 || still[0].playerId !== winner.playerId) return;
        r.gameState.phase = 'ended';
        broadcastToRoom(roomCode, { type: 'MATCH_ENDED', winner: winner.team,
            autoWin: true, reason: 'opponent_left', leftPlayerId });
        console.log(`Auto-win: ${winner.playerName} (${winner.team}) in room ${roomCode}`);
    }, AUTO_WIN_MS);
    if (room.__autoWinTimer.unref) room.__autoWinTimer.unref();
}
function cancelAutoWin(room) { if (room) clearTimeout(room.__autoWinTimer); }

function handleLeaveRoom(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    if (!roomCode || !playerId) return;

    const room = rooms.get(roomCode);
    if (!room) return;

    const wasPhase = room.gameState.phase;
    room.players.delete(playerId);
    // Identity lives on the socket, not in messages, so clear it or the player
    // could never join a second room on the same connection.
    ws.playerId = null;
    ws.roomCode = null;

    broadcastToRoom(roomCode, {
        type: 'PLAYER_LEFT',
        playerId
    });

    // Clean up empty rooms
    if (room.players.size === 0) {
        rooms.delete(roomCode);
        console.log(`Room ${roomCode} deleted (empty)`);
    } else {
        console.log(`Player ${playerId} left room ${roomCode}`);
        if (wasPhase === 'active' || wasPhase === 'countdown') scheduleAutoWin(roomCode, playerId);
    }
}

const REJOIN_GRACE_MS = 90000;
function cleanupSeat(roomCode, playerId) {
    const room = rooms.get(roomCode);
    if (!room) return;
    const player = room.players.get(playerId);
    if (!player || (player.ws && player.ws.readyState === WebSocket.OPEN)) return;
    room.players.delete(playerId);
    broadcastToRoom(roomCode, { type: 'PLAYER_LEFT', playerId });
    if (room.players.size === 0) {
        rooms.delete(roomCode);
        console.log(`Room ${roomCode} deleted (empty)`);
    }
}
function handleDisconnect(ws) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    if (!roomCode || !playerId) return;
    const room = rooms.get(roomCode);
    if (!room) return;
    const player = room.players.get(playerId);
    if (!player || player.ws !== ws) return; // already rebound to a newer socket
    // v1.5.3: keep the seat for a grace window. A dropped socket used to
    // delete the player instantly; the client auto-reconnected into NO room
    // while still showing the match -> two separate games.
    player.ws = null;
    player.disconnectedAt = Date.now();
    const inMatch = room.gameState.phase === 'active' || room.gameState.phase === 'countdown';
    broadcastToRoom(roomCode, { type: 'PLAYER_DISCONNECTED', playerId, playerName: player.playerName, team: player.team,
        autoWinInSec: inMatch ? AUTO_WIN_MS / 1000 : undefined });
    if (inMatch) scheduleAutoWin(roomCode, playerId);
    console.log(`Player ${playerId} disconnected from room ${roomCode} (seat held ${REJOIN_GRACE_MS / 1000}s)`);
    clearTimeout(player.__graceTimer);
    player.__graceTimer = setTimeout(() => cleanupSeat(roomCode, playerId), REJOIN_GRACE_MS);
    if (player.__graceTimer.unref) player.__graceTimer.unref();
}

async function handleRejoinRoom(ws, data) {
    if (ws.playerId) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Already in a room' });
        return;
    }
    const roomCode = cleanText(String(data.roomCode || ''), 8);
    const room = rooms.get(roomCode);
    const player = room && data.playerId ? room.players.get(String(data.playerId)) : null;
    if (!room || !player || !player.rejoinToken || data.rejoinToken !== player.rejoinToken) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Room expired — create or join a new room', code: 'ROOM_EXPIRED' });
        return;
    }
    const identity = await verifyAccount(data.authToken);
    if (!identity || !player.accountUsername ||
        identity.username.toLowerCase() !== player.accountUsername.toLowerCase()) {
        authRefused(ws); return;
    }
    player.isAdmin = identity.isAdmin === true; // refresh admin fly flag
    cancelAutoWin(room); // rejoined in time: no auto-win
    clearTimeout(player.__graceTimer);
    if (player.ws && player.ws !== ws && player.ws.readyState === WebSocket.OPEN) {
        try { player.ws.close(1000, 'Rejoined elsewhere'); } catch (_) {}
    }
    player.ws = ws;
    player.disconnectedAt = null;
    ws.playerId = player.playerId;
    ws.roomCode = roomCode;
    const hostId = Array.from(room.players.keys())[0];
    sendToPlayer(player, {
        type: 'ROOM_REJOINED',
        roomCode,
        playerId: player.playerId,
        playerName: player.playerName,
        team: player.team,
        isHost: player.playerId === hostId,
        rejoinToken: player.rejoinToken,
        phase: room.gameState.phase,
        mapTheme: room.mapTheme,
        players: rosterOf(room)
    });
    sendBlockSync(player, room);
    broadcastToRoom(roomCode, {
        type: 'PLAYER_JOINED', playerId: player.playerId,
        playerName: player.playerName, team: player.team, rejoined: true
    }, player.playerId);
    // Replay the start so a reconnect during countdown/match lands in the
    // SAME match instead of a lobby while the opponent plays alone.
    if (room.gameState.phase === 'countdown') {
        const remain = Math.max(1, Math.ceil(((room.gameState.countdownEndsAt || Date.now()) - Date.now()) / 1000));
        sendToPlayer(player, { type: 'GAME_STARTING', roomCode, mapTheme: room.mapTheme, players: rosterOf(room), timeRemaining: remain });
    } else if (room.gameState.phase === 'active') {
        sendToPlayer(player, { type: 'GAME_STARTED', roomCode, mapTheme: room.mapTheme, players: rosterOf(room) });
    }
    console.log(`Player rejoined: ${player.playerName} (${player.playerId}) room ${roomCode} phase ${room.gameState.phase}`);
}

// Resource pickup handling
function handleResourcePickup(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    const { resourceType } = data.data || {};
    // Clients own the drop meshes and generate their own drops, so there is no
    // server-side drop list to match against.
    if (!['iron', 'gold', 'diamond', 'emerald'].includes(resourceType)) return;
    // One unit per pickup, rate-limited so a stuck pickup loop cannot mint resources.
    const now = Date.now();
    if (now - (player.lastPickupAt || 0) < 80) return;
    player.lastPickupAt = now;

    player[resourceType] = (player[resourceType] || 0) + 1;

    // Broadcast resource update to all players in room
    broadcastToRoom(roomCode, {
        type: 'RESOURCE_UPDATE',
        playerId,
        resourceType,
        newAmount: player[resourceType],
        pickup: true
    });
}

// Shop purchase handling
function handleShopPurchase(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    const { itemId } = data.data || {};
    // Define shop prices (matching client)
    const shopPrices = {
        'wool': { cost: 4, resource: 'iron', type: 'block', blockType: 6, count: 16 },
        'wood': { cost: 12, resource: 'iron', type: 'block', blockType: 5, count: 12 },
        'endstone': { cost: 24, resource: 'iron', type: 'block', blockType: 8, count: 8 },
        'obsidian': { cost: 4, resource: 'emerald', type: 'block', blockType: 9, count: 4 },
        'wood_sword': { cost: 0, resource: 'iron', type: 'weapon', tier: 1 },
        'stone_sword': { cost: 10, resource: 'iron', type: 'weapon', tier: 2 },
        'iron_sword': { cost: 7, resource: 'gold', type: 'weapon', tier: 3 },
        'dia_sword': { cost: 4, resource: 'emerald', type: 'weapon', tier: 4 },
        'chain_armor': { cost: 40, resource: 'iron', type: 'armor', tier: 1 },
        'iron_armor': { cost: 12, resource: 'gold', type: 'armor', tier: 2 },
        'dia_armor': { cost: 6, resource: 'emerald', type: 'armor', tier: 3 },
        'shovel': { cost: 10, resource: 'iron', type: 'tool', toolType: 'shovel', tier: 1 },
        'shears': { cost: 20, resource: 'iron', type: 'tool', toolType: 'shears' },
        'wood_pick': { cost: 10, resource: 'iron', type: 'tool', toolType: 'pickaxe', tier: 1 },
        'iron_pick': { cost: 20, resource: 'iron', type: 'tool', toolType: 'pickaxe', tier: 2, name: 'Iron Pickaxe' },
        'wood_axe': { cost: 10, resource: 'iron', type: 'tool', toolType: 'axe', tier: 1, name: 'Wood Axe' },
        'iron_axe': { cost: 20, resource: 'iron', type: 'tool', toolType: 'axe', tier: 2, name: 'Iron Axe' },
        'gapple': { cost: 3, resource: 'gold', type: 'consume', count: 1 },
        'glass': { cost: 12, resource: 'iron', type: 'block', blockType: 13, count: 8 },
        'ladder': { cost: 8, resource: 'iron', type: 'block', blockType: 14, count: 8 },
        'dia_pick': { cost: 3, resource: 'gold', type: 'tool', toolType: 'pickaxe', tier: 3, name: 'Diamond Pickaxe' },
        'dia_axe': { cost: 3, resource: 'gold', type: 'tool', toolType: 'axe', tier: 3, name: 'Diamond Axe' },
        'bow': { cost: 12, resource: 'gold', type: 'utility', util: 'bow', name: 'Bow' },
        'arrows': { cost: 2, resource: 'gold', type: 'utility', util: 'arrows', name: 'Arrows', count: 8 },
        'crossbow': { cost: 6, resource: 'emerald', type: 'utility', util: 'crossbow', name: 'Crossbow' },
        'spear': { cost: 6, resource: 'gold', type: 'utility', util: 'spear', name: 'Spear' },
        'kb_stick': { cost: 5, resource: 'gold', type: 'utility', util: 'kb_stick', name: 'KB Stick' },
        'tnt': { cost: 4, resource: 'gold', type: 'utility', util: 'tnt', name: 'TNT' },
        'fireball': { cost: 40, resource: 'iron', type: 'utility', util: 'fireball', name: 'Fireball' },
        'pearl': { cost: 4, resource: 'emerald', type: 'utility', util: 'pearl', name: 'Pearl' },
        'jump_potion': { cost: 1, resource: 'emerald', type: 'utility', util: 'jump_potion', name: 'Jump Pot' },
        'speed_potion': { cost: 1, resource: 'emerald', type: 'utility', util: 'speed_potion', name: 'Speed Pot' },
        'bridge_egg': { cost: 2, resource: 'emerald', type: 'utility', util: 'bridge_egg', name: 'Bridge Egg' },
        'water_bucket': { cost: 6, resource: 'gold', type: 'utility', util: 'water_bucket', name: 'Water' },
        'sponge': { cost: 6, resource: 'gold', type: 'utility', util: 'sponge', name: 'Sponge' },
        'popup_tower': { cost: 24, resource: 'iron', type: 'utility', util: 'popup_tower', name: 'Tower' }
    };

    const item = shopPrices[itemId];
    if (!item) return;

    const playerResource = player[item.resource] || 0;
    if (playerResource < item.cost) {
        sendToPlayer(player, { type: 'ERROR', message: `Need ${item.cost} ${item.resource.toUpperCase()}!` });
        return;
    }

    // Deduct cost
    player[item.resource] -= item.cost;

    // Apply purchase
    switch (item.type) {
        case 'weapon':
            player.swordTier = item.tier;
            player.inventory[0] = { name: itemId, type: 'weapon', tier: item.tier, count: 1 };
            break;
        case 'armor':
            if (item.tier > player.armorTier) player.armorTier = item.tier;
            break;
        case 'block':
            // Add to inventory
            let stacked = false;
            for (let slot of player.inventory) {
                if (slot && slot.type === 'block' && slot.blockType === item.blockType) {
                    slot.count += item.count;
                    stacked = true;
                    break;
                }
            }
            if (!stacked) {
                for (let i = 0; i < player.inventory.length; i++) {
                    if (!player.inventory[i]) {
                        player.inventory[i] = { name: itemId, type: 'block', blockType: item.blockType, count: item.count };
                        break;
                    }
                }
            }
            break;
        case 'tool': {
            const toolSlot = { name: item.name || itemId, type: 'tool', toolType: item.toolType, tier: item.tier || 1, count: 1 };
            let placedTool = false;
            for (let i = 0; i < player.inventory.length; i++) {
                const sl = player.inventory[i];
                if (sl && sl.type === 'tool' && sl.toolType === item.toolType) {
                    player.inventory[i] = toolSlot; placedTool = true; break;
                }
            }
            if (!placedTool) for (let i = 0; i < player.inventory.length; i++) {
                if (!player.inventory[i]) { player.inventory[i] = toolSlot; break; }
            }
            break;
        }
        case 'consume':
            for (let i = 0; i < player.inventory.length; i++) {
                if (!player.inventory[i]) {
                    player.inventory[i] = { name: 'G-Apple', type: 'consume', count: 1 };
                    break;
                } else if (player.inventory[i].name === 'G-Apple') {
                    player.inventory[i].count += 1;
                    break;
                }
            }
            break;
    }

    // Broadcast updated state
    broadcastToRoom(roomCode, {
        type: 'PURCHASE_CONFIRMED',
        playerId,
        itemId,
        resources: { [item.resource]: player[item.resource] },
        inventory: player.inventory,
        swordTier: player.swordTier,
        armorTier: player.armorTier
    });
}

// Team upgrade handling
function handleTeamUpgrade(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    const { upgradeType } = data.data || {};
    const upgradeCosts = {
        'forge': { cost: 2, resource: 'diamond', prop: 'forgeLevel', max: 3 },
        'protection': { cost: 2, resource: 'diamond', prop: 'protection', max: 3 },
        'sharpness': { cost: 4, resource: 'diamond', prop: 'sharpness', max: 3 },
        'haste': { cost: 2, resource: 'diamond', prop: 'hasteLevel', max: 3 },
        'heal_pool': { cost: 3, resource: 'diamond', prop: 'healPool', max: 3 }
    };

    const upgrade = upgradeCosts[upgradeType];
    if (!upgrade) return;

    const playerResource = player[upgrade.resource] || 0;
    const currentLevel = player[upgrade.prop] || 0;
    if (currentLevel >= upgrade.max) {
        sendToPlayer(player, { type: 'ERROR', message: 'Max level reached!' });
        return;
    }
    if (playerResource < upgrade.cost) {
        sendToPlayer(player, { type: 'ERROR', message: `Need ${upgrade.cost} ${upgrade.resource.toUpperCase()}!` });
        return;
    }

    player[upgrade.resource] -= upgrade.cost;
    player[upgrade.prop] = currentLevel + 1;

    broadcastToRoom(roomCode, {
        type: 'TEAM_UPGRADE_CONFIRMED',
        playerId,
        upgradeType,
        newLevel: player[upgrade.prop],
        resources: { [upgrade.resource]: player[upgrade.resource] }
    });
}

// Inventory update handling
function handleInventoryUpdate(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    const { inventory, selectedSlot } = data.data || {};
    if (inventory !== undefined) {
        const { next } = reconcileInventory(player.inventory, inventory);
        player.inventory = next; // desync ignored silently (v1.5.3, see above)
    }
    if (selectedSlot !== undefined) {
        player.selectedSlot = Math.trunc(num(selectedSlot, -1, 8, player.selectedSlot));
    }

    broadcastToRoom(roomCode, {
        type: 'INVENTORY_SYNC',
        playerId,
        inventory: player.inventory,
        selectedSlot: player.selectedSlot
    }, playerId);
}

// Player death handling
function handlePlayerDeath(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    const { victimId, killerId, isFinalKill } = data.data || {};

    if (victimId === playerId) {
        // v1.7.6 duplicate death report must not revoke a granted respawn
        // (bed may have broken since the real death). Grant is cleared
        // when the client syncs dead=false after respawning.
        if (player.dead && player.respawnGranted) return;
        // v1.4.4 Bed Wars death rule: lose inventory + resources + sword tier,
        // respawn with starter Wood Sword only. Armour/upgrades kept.
        player.inventory = [{ name: 'Wood Sword', type: 'weapon', tier: 1, count: 1 },
            null, null, null, null, null, null, null, null];
        player.swordTier = 1;
        player.iron = 0; player.gold = 0; player.diamond = 0; player.emerald = 0;
        player.selectedSlot = 0;
        player.dead = true;
        player.respawnTimer = 5; // 5 second respawn

        // v1.7.6: respawn decided at the moment of death. A bed broken
        // during the respawn timer does NOT cancel this respawn (player
        // returns one last time); the next death, bed gone, is final.
        const canRespawn = player.team === 'blue' ? room.gameState.blueBedAlive : room.gameState.redBedAlive;
        player.respawnGranted = canRespawn;

        if (!canRespawn) {
            // Final kill
            room.gameState.phase = 'ended';
            const winner = player.team === 'blue' ? 'red' : 'blue';

            broadcastToRoom(roomCode, {
                type: 'MATCH_ENDED',
                winner,
                finalKill: true,
                victimId,
                killerId
            });
        } else {
            broadcastToRoom(roomCode, {
                type: 'PLAYER_DIED',
                victimId,
                killerId,
                isFinalKill: false,
                respawnGranted: true,
                respawnTimer: player.respawnTimer
            });
        }
    }
}

// Knockback handling
function handleKnockback(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const { targetId, direction } = data.data || {};
    // Force is cosmetic (each client applies its own knockback), but a forged
    // huge value should not be relayed as-is.
    const force = num(data.data && data.data.force, 0, 60, 0);
    if (!room.players.has(targetId)) return;

    // Broadcast knockback to target and others for visual sync
    broadcastToRoom(roomCode, {
        type: 'KNOCKBACK_APPLIED',
        targetId,
        force,
        direction,
        sourceId: playerId
    }, playerId);
}

wss.on('connection', (ws, req) => {
    try { ws._socket && ws._socket.setNoDelay(true); } catch (e) {} // v1.7.5 no Nagle delay on small frames
    console.log('New connection from:', req.socket.remoteAddress);

    if (wss.clients.size > MAX_CONNECTIONS) {
        try { ws.close(1013, 'Server full'); } catch (_) { /* nothing to do */ }
        return;
    }

    ws.strikes = 0;
    ws.msgCount = 0;
    ws.msgWindow = Date.now();

    ws.on('message', (message) => {
        if (ws.readyState !== WebSocket.OPEN) return; // close() is already in flight
        // Flood guard: a real client sends ~20 updates/s, so 80/s is generous
        // while a spam loop gets cut off instead of pinning the event loop.
        const now = Date.now();
        if (now - ws.msgWindow > MSG_WINDOW_MS) {
            ws.msgWindow = now;
            ws.msgCount = 0;
        }
        if (++ws.msgCount > MAX_MSGS_PER_WINDOW) {
            strike(ws, 'message flood');
            return;
        }

        let data;
        try {
            data = JSON.parse(message);
        } catch (_) {
            strike(ws, 'invalid JSON');
            return;
        }
        if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.type !== 'string') {
            strike(ws, 'malformed message');
            return;
        }

        // No privilege fields exist anywhere in this protocol; drop and count
        // anything that tries to introduce one (top level or inside data).
        if (looksPrivileged(data) || looksPrivileged(data.data)) {
            strike(ws, 'privilege field in message');
            return;
        }

        try {
            switch (data.type) {
                case 'CREATE_ROOM':
                    handleCreateRoom(ws, data).catch(err => console.error('Error handling message:', err && err.message));
                    break;
                case 'JOIN_ROOM':
                    handleJoinRoom(ws, data).catch(err => console.error('Error handling message:', err && err.message));
                    break;
                case 'QUICK_PLAY':
                    handleQuickPlay(ws, data).catch(err => console.error('Error handling message:', err && err.message));
                    break;
                case 'REJOIN_ROOM':
                    handleRejoinRoom(ws, data).catch(err => console.error('Error handling message:', err && err.message));
                    break;
                case 'PLAYER_UPDATE':
                    handlePlayerUpdate(ws, data);
                    break;
                case 'GAME_ACTION':
                    handleGameAction(ws, data);
                    break;
                case 'START_GAME':
                    handleStartGame(ws, data);
                    break;
                case 'CHAT':
                    handleChatMessage(ws, data);
                    break;
                case 'RESOURCE_PICKUP':
                    handleResourcePickup(ws, data);
                    break;
                case 'SHOP_PURCHASE':
                    handleShopPurchase(ws, data);
                    break;
                case 'TEAM_UPGRADE':
                    handleTeamUpgrade(ws, data);
                    break;
                case 'INVENTORY_UPDATE':
                    handleInventoryUpdate(ws, data);
                    break;
                case 'PLAYER_DEATH':
                    handlePlayerDeath(ws, data);
                    break;
                case 'KNOCKBACK':
                    handleKnockback(ws, data);
                    break;
                case 'PING':
                    ws.send(JSON.stringify({ type: 'PONG', t: typeof data.t === 'number' ? data.t : null })); // echo client stamp for ping
                    break;
                case 'LEAVE_ROOM':
                    handleLeaveRoom(ws, data);
                    break;
                default:
                    // Unknown types are ignored, not logged with their payload:
                    // logging client-controlled objects fills the log on abuse.
                    break;
            }
        } catch (err) {
            console.error('Error handling message:', err && err.message);
        }
    });

    ws.on('close', () => {
        handleDisconnect(ws);
    });

    ws.on('error', (err) => {
        console.error('WebSocket error:', err);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`WebSocket server ready for connections`);
});

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`\n=== BedWars server ===`);
        console.error(`Port ${PORT} is already in use — a BedWars server is likely already running.`);
        console.error(`Open http://localhost:${PORT}/ in your browser (the existing server will serve it).`);
        console.error(`If you want to start a fresh one, close the other "BedWars Server" window first.`);
        process.exit(1);
    }
    if (err.code === 'EACCES') {
        console.error(`Permission denied using port ${PORT}. Try a different port: PORT=4000 node server.js`);
        process.exit(1);
    }
    console.error('Server error:', err);
    process.exit(1);
});