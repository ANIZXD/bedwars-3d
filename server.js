const WebSocket = require('ws');
const http = require('http');
const url = require('url');

// Simple HTTP server to serve the game
const server = http.createServer((req, res) => {
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Serve the game file
    if (req.url === '/' || req.url === '/index.html' || req.url === '/bedwars_3d.html') {
        const fs = require('fs');
        const path = require('path');
        const filePath = path.join(__dirname, 'bedwars_3d.html');
        fs.readFile(filePath, (err, data) => {
            if (err) {
                res.writeHead(404);
                res.end('File not found');
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end(data);
        });
        return;
    }

    // Serve static files
    const fs = require('fs');
    const path = require('path');
    const filePath = path.join(__dirname, req.url);
    fs.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404);
            res.end('File not found');
            return;
        }
        const ext = path.extname(filePath);
        const contentTypes = {
            '.html': 'text/html',
            '.js': 'application/javascript',
            '.css': 'text/css',
            '.json': 'application/json',
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.gif': 'image/gif',
            '.svg': 'image/svg+xml',
            '.ico': 'image/x-icon'
        };
        res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'application/octet-stream' });
        res.end(data);
    });
});

const wss = new WebSocket.Server({ server });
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
    return Math.floor(1000 + Math.random() * 9000).toString();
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
        hp: 100,
        maxHp: 100,
        dead: false,
        respawnTimer: 0,
        bedAlive: true,
        iron: isBlue ? 4 : 0,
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

function handleCreateRoom(ws, data) {
    console.log('handleCreateRoom called with data:', data);
    const playerName = data.playerName || 'Player 1';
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
        createdAt: Date.now()
    };

    const player = createPlayerState(playerId, playerName, 'blue');
    player.ws = ws;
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
        players: Array.from(room.players.values()).map(p => ({
            playerId: p.playerId,
            playerName: p.playerName,
            team: p.team
        }))
    };
    console.log('Sending ROOM_CREATED response:', response);
    sendToPlayer(player, response);

    console.log(`Room created: ${roomCode} by ${playerName} (${playerId})`);
}

function handleJoinRoom(ws, data) {
    const roomCode = data.roomCode;
    const playerName = data.playerName || 'Player 2';
    const room = rooms.get(roomCode);

    if (!room) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Room not found' });
        return;
    }

    if (room.players.size >= 2) {
        sendToPlayer({ ws }, { type: 'ERROR', message: 'Room is full' });
        return;
    }

    // Determine team (opposite of existing player)
    let team = 'red';
    room.players.forEach(p => {
        if (p.team === 'red') team = 'blue';
    });

    const playerId = generatePlayerId();
    const player = createPlayerState(playerId, playerName, team);
    player.ws = ws;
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
        players: Array.from(room.players.values()).map(p => ({
            playerId: p.playerId,
            playerName: p.playerName,
            team: p.team
        })),
        mapTheme: room.mapTheme
    });

    // Notify existing players
    broadcastToRoom(roomCode, {
        type: 'PLAYER_JOINED',
        playerId,
        playerName,
        team
    }, playerId);

    console.log(`Player joined: ${playerName} (${playerId}) to room ${roomCode} as ${team}`);
}

function handlePlayerUpdate(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    // Update player state from client (authoritative for position)
    if (data.pos) player.pos = data.pos;
    if (data.vel) player.vel = data.vel;
    if (data.yaw !== undefined) player.yaw = data.yaw;
    if (data.pitch !== undefined) player.pitch = data.pitch;
    if (data.onGround !== undefined) player.onGround = data.onGround;
    if (data.hp !== undefined) player.hp = data.hp;
    if (data.dead !== undefined) player.dead = data.dead;
    if (data.bedAlive !== undefined) player.bedAlive = data.bedAlive;
    if (data.inventory) player.inventory = data.inventory;
    if (data.selectedSlot !== undefined) player.selectedSlot = data.selectedSlot;
    if (data.swingTimer !== undefined) player.swingTimer = data.swingTimer;
    if (data.placeTimer !== undefined) player.placeTimer = data.placeTimer;
    if (data.hitRecoil !== undefined) player.hitRecoil = data.hitRecoil;
    if (data.iron !== undefined) player.iron = data.iron;
    if (data.gold !== undefined) player.gold = data.gold;
    if (data.diamond !== undefined) player.diamond = data.diamond;
    if (data.emerald !== undefined) player.emerald = data.emerald;
    if (data.kills !== undefined) player.kills = data.kills;
    if (data.finalKills !== undefined) player.finalKills = data.finalKills;
    if (data.swordTier !== undefined) player.swordTier = data.swordTier;
    if (data.armorTier !== undefined) player.armorTier = data.armorTier;
    if (data.sharpness !== undefined) player.sharpness = data.sharpness;
    if (data.protection !== undefined) player.protection = data.protection;
    if (data.forgeLevel !== undefined) player.forgeLevel = data.forgeLevel;

    // Broadcast to other players in room
    broadcastToRoom(roomCode, {
        type: 'PLAYER_UPDATE',
        playerId,
        playerState: {
            pos: player.pos,
            vel: player.vel,
            yaw: player.yaw,
            pitch: player.pitch,
            onGround: player.onGround,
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
            inventory: player.inventory,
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

    // RESOURCE_PICKUP: credit the player and sync resources to everyone (including self)
    if (data.actionType === 'RESOURCE_PICKUP') {
        const resourceType = data.data?.resourceType;
        const amount = data.data?.amount || 1;
        if (resourceType && ['iron', 'gold', 'diamond', 'emerald'].includes(resourceType)) {
            player[resourceType] = (player[resourceType] || 0) + amount;
            broadcastToRoom(roomCode, {
                type: 'RESOURCE_UPDATE',
                playerId,
                resourceType,
                newAmount: player[resourceType],
                amount,
                pickup: true
            });
        }
        return;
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

    // For other GAME_ACTION types (ATTACK, PLACE_BLOCK, BREAK_BLOCK, BED_DESTROYED, etc.),
    // wrap in GAME_ACTION and broadcast to other players
    broadcastToRoom(roomCode, {
        type: 'GAME_ACTION',
        actionType: data.actionType,
        playerId,
        data: data.data
    }, playerId);
}

function handleStartGame(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    const room = rooms.get(roomCode);
    if (!room) return;

    // Only host can start
    const hostId = Array.from(room.players.keys())[0];
    if (playerId !== hostId) return;

    room.gameState.phase = 'countdown';
    room.gameState.timeRemaining = 5;

    broadcastToRoom(roomCode, {
        type: 'GAME_STARTING',
        mapTheme: room.mapTheme,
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
                mapTheme: room.mapTheme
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

    broadcastToRoom(roomCode, {
        type: 'CHAT_MESSAGE',
        playerId,
        playerName: player.playerName,
        team: player.team,
        message: data.message
    });
}

function handleLeaveRoom(ws, data) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    if (!roomCode || !playerId) return;

    const room = rooms.get(roomCode);
    if (!room) return;

    room.players.delete(playerId);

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
    }
}

function handleDisconnect(ws) {
    const roomCode = ws.roomCode;
    const playerId = ws.playerId;
    if (!roomCode || !playerId) return;

    const room = rooms.get(roomCode);
    if (!room) return;

    room.players.delete(playerId);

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
    }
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
        'stone_sword': { cost: 10, resource: 'iron', type: 'weapon', tier: 2 },
        'iron_sword': { cost: 7, resource: 'gold', type: 'weapon', tier: 3 },
        'dia_sword': { cost: 4, resource: 'emerald', type: 'weapon', tier: 4 },
        'chain_armor': { cost: 40, resource: 'iron', type: 'armor', tier: 1 },
        'iron_armor': { cost: 12, resource: 'gold', type: 'armor', tier: 2 },
        'dia_armor': { cost: 6, resource: 'emerald', type: 'armor', tier: 3 },
        'shears': { cost: 20, resource: 'iron', type: 'tool', toolType: 'shears' },
        'wood_pick': { cost: 10, resource: 'iron', type: 'tool', toolType: 'pickaxe', tier: 1 },
        'iron_pick': { cost: 20, resource: 'iron', type: 'tool', toolType: 'pickaxe', tier: 2 },
        'gapple': { cost: 3, resource: 'gold', type: 'consume', count: 1 }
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
        case 'tool':
            for (let i = 0; i < player.inventory.length; i++) {
                if (!player.inventory[i]) {
                    player.inventory[i] = { name: itemId, type: 'tool', toolType: item.toolType, tier: item.tier || 1, count: 1 };
                    break;
                }
            }
            break;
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
        'haste': { cost: 2, resource: 'diamond', prop: 'hasteLevel', max: 3 }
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
    if (inventory) player.inventory = inventory;
    if (selectedSlot !== undefined) player.selectedSlot = selectedSlot;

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
        player.dead = true;
        player.respawnTimer = 5; // 5 second respawn

        // Check if bed is alive for respawn
        const canRespawn = player.team === 'blue' ? room.gameState.blueBedAlive : room.gameState.redBedAlive;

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

    const { targetId, force, direction } = data.data || {};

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
    console.log('New connection from:', req.socket.remoteAddress);

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            console.log('Received message:', data.type, data);

            switch (data.type) {
                case 'CREATE_ROOM':
                    console.log('Handling CREATE_ROOM');
                    handleCreateRoom(ws, data);
                    break;
                case 'JOIN_ROOM':
                    console.log('Handling JOIN_ROOM');
                    handleJoinRoom(ws, data);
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
                    // Respond with PONG
                    ws.send(JSON.stringify({ type: 'PONG' }));
                    break;
                case 'LEAVE_ROOM':
                    handleLeaveRoom(ws, data);
                    break;
                default:
                    console.log('Unknown message type:', data.type);
            }
        } catch (err) {
            console.error('Error handling message:', err);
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