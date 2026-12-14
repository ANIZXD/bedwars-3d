# Bed Wars 3D

Multiplayer voxel Bed Wars. The game is entirely client-side three.js; the Node
server only serves the files and relays WebSocket messages between players, so
no GPU is needed anywhere.

## Run locally

```bash
npm install
npm start          # http://localhost:3000
```

`PORT` is honoured: `PORT=3100 npm start`.

## Deploy (Render, free tier)

1. Push this folder to a GitHub repo.
2. Render → **New → Web Service** → pick the repo.
3. Runtime **Node**, Build `npm install`, Start `npm start`.
4. Deploy. The public URL serves the game and its WebSocket on the same origin,
   so rooms work without extra config.

Any Node host with WebSocket support works the same way (Railway, Koyeb, Fly.io,
a VPS). Static-only hosts (Netlify, Cloudflare Pages, GitHub Pages) will load the
game but rooms will not connect — Practice vs Bot still works.

## Notes

- The client connects to `wss://<same host>` when the page is served over https,
  and `ws://localhost:3000` when opened from `file://`.
- Free Render instances sleep after ~15 min idle; the first load takes ~30 s to
  wake.
