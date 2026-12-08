# Hand Kirkat

A real-time multiplayer and Solo vs Smart AI **Hand Cricket (Head-Tail Cricket)** web game with a minimal dark UI.

## Features
- **Classic 1–6 + Power 10 & 20 Throws** (toggleable)
- **Configurable Wickets** (`1`, `2`, `3`, `5`, `10`) and optional **Shot Clock** (`Off`, `10s`, `15s`)
- **Head (Odd) / Tail (Even) Finger Toss** & Bat/Bowl choice
- **Multiplayer with Invite Links** (`?room=CODE`)
  - Uses **Socket.IO** when running locally or self-hosted via `npm start`
  - Automatically falls back to **PeerJS WebRTC** peer-to-peer rooms when deployed statically on **Vercel**
- **Quick Solo vs Smart AI** with pattern-tracking opponent
- **Keyboard Shortcuts**: `1`–`6` for 1–6, `7` or `0` for `10`, `8` for `20`, `H`/`T` for toss

## Local Development

```bash
npm install
npm start
```

Open `http://localhost:3000`.

Run unit tests:

```bash
npm test
```

## Deploying to Vercel

This repository is configured via `vercel.json` to deploy `public/` cleanly as a static app with zero build step, using WebRTC (PeerJS) for live multiplayer rooms and invite links.
