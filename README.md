# PROJECT STRIKE 3D — V2.0 (Multiplayer Voice & Room Chat)

Futuristic First-Person Shooter built with **HTML5, CSS3, JavaScript, Three.js, Vite, Express, Socket.IO, and WebRTC**.

## Features
- **Single-Player & Multiplayer Modes**: Solo Mission (preserving all waves, boss fights, and difficulty scaling) plus Private Room Multiplayer.
- **Difficulty Modes**: `EASY` (150 HP, slower/weaker enemies), `NORMAL` (balanced), and `DIFFICULT` (faster/harder enemies, +50% Boss HP, elite waves).
- **Phase 1 — Private Room Text Chat**:
  - 6-character private room codes (`Socket.IO`).
  - Room-isolated real-time chat with sender names, `[HH:MM]` timestamps, and room chat history.
  - Server-side message length validation (240 chars) and sliding-window rate limiting.
- **Phase 2 — Live WebRTC Peer-to-Peer Voice Chat**:
  - Real microphone capture (`getUserMedia`) activated **only on explicit user permission**.
  - Socket.IO WebRTC signaling (`rtc:offer`, `rtc:answer`, `rtc:ice-candidate`) strictly validated and scoped to room members.
  - Mute/Unmute (`M`), optional Push-to-Talk (`V`), per-player volume sliders, RMS speaking indicator, and connection status.
- **Phase 3 — Non-Blocking Comms HUD**:
  - Voice comms panel + collapsible room chat panel (`C` to collapse/expand, `T` to type) with pointer-lock pass-through so aiming and shooting are never blocked.

## Running Locally (Development)

Run the Socket.IO server and Vite dev server in two terminals:

```powershell
# Terminal 1: Start Socket.IO + Express multiplayer server (port 3001)
npm run server

# Terminal 2: Start Vite frontend dev server (port 5173, proxies /socket.io -> 3001)
npm run dev
```

Open `http://localhost:5173/` in two separate browser tabs/windows to test multiplayer rooms, text chat, and voice chat.

## Production Deployment (HTTPS + TURN)

Browsers require **HTTPS** (`https://`) in production for `navigator.mediaDevices.getUserMedia` microphone access (`http://localhost` is allowed locally for development).

1. **Build & Serve**:
   ```powershell
   npm run build
   npm start
   ```
   Or supply TLS certificates directly to `server/index.js`:
   ```powershell
   $env:SSL_KEY_PATH="C:\path\to\privkey.pem"
   $env:SSL_CERT_PATH="C:\path\to\fullchain.pem"
   npm start
   ```
   (Alternatively, terminate TLS at a reverse proxy such as Nginx, Caddy, or Cloudflare with WebSocket upgrade headers enabled.)

2. **TURN Server Configuration (Cross-Network NAT Traversal)**:
   By default, [src/voice.js](src/voice.js) configures public STUN servers (`stun:stun.l.google.com:19302`, `stun:stun1.l.google.com:19302`). For players behind symmetric NATs or strict corporate firewalls, configure a TURN relay (e.g., `coturn`) via Vite environment variables before building:
   ```env
   VITE_TURN_URL=turn:turn.yourdomain.com:3478
   VITE_TURN_USERNAME=your-turn-user
   VITE_TURN_CREDENTIAL=your-turn-password
   ```
