# Bed Wars 3D

Multiplayer voxel Bed Wars. The game is entirely client-side three.js; the Node
server only serves the files and relays WebSocket messages between players, so
no GPU is needed anywhere.

See [CONTEXT.md](CONTEXT.md) for the full project context, controls and changelog.

## Run locally

```bash
npm install
npm start          # http://localhost:3000
```

`PORT` is honoured: `PORT=3100 npm start`.

## Deploy (Render, free tier)

`render.yaml` describes the service, so it is one click:

1. Render → **New → Blueprint** → pick this repo → **Apply**.

Without the blueprint: **New → Web Service**, Runtime **Node**, Build `npm install`,
Start `npm start`. Either way the public URL serves the game and its WebSocket on
the same origin, so rooms work without extra config.

Any Node host with WebSocket support works the same way (Railway, Koyeb, Fly.io,
a VPS). Static-only hosts (Netlify, Cloudflare Pages, GitHub Pages) will load the
game but rooms will not connect — Practice vs Bot still works.

## Notes

- The client connects to `wss://<same host>` when the page is served over https,
  and `ws://localhost:3000` when opened from `file://`.
- Free Render instances sleep after ~15 min idle; the first load takes ~30 s to
  wake.
