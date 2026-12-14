import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOM_PLAYERS = 8;
const MAX_CHAT_HISTORY = 60;
const MAX_MESSAGE_LENGTH = 240;
const RATE_WINDOW_MS = 4000;
const RATE_MAX_MESSAGES = 5;
const RATE_MIN_INTERVAL_MS = 350;

function sanitizeName(raw) {
  const cleaned = String(raw ?? '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim()
    .slice(0, 18);
  return cleaned.length >= 2 ? cleaned : `STRIKER-${Math.floor(100 + Math.random() * 899)}`;
}

function normalizeRoomCode(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

function generateRoomCode(rooms) {
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return `STR${Date.now().toString(36).slice(-3).toUpperCase()}`;
}

export function createMultiplayerServer({ port = Number(process.env.PORT || 3001) } = {}) {
  const app = express();
  app.use(express.json());

  const rooms = new Map();

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', rooms: rooms.size });
  });

  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
  }

  let server;
  const keyPath = process.env.SSL_KEY_PATH;
  const certPath = process.env.SSL_CERT_PATH;
  if (keyPath && certPath && fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    server = https.createServer(
      {
        key: fs.readFileSync(keyPath),
        cert: fs.readFileSync(certPath),
      },
      app
    );
  } else {
    server = http.createServer(app);
  }

  const io = new SocketIOServer(server, {
    cors: {
      origin: true,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  function serializeRoom(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      difficulty: room.difficulty,
      matchStarted: room.matchStarted,
      players: Array.from(room.players.values()),
      chatHistory: room.chatHistory,
    };
  }

  function getMemberRoom(socket) {
    const code = socket.data.roomCode;
    if (!code) return null;
    const room = rooms.get(code);
    if (!room) return null;
    if (!room.players.has(socket.id) || !socket.rooms.has(code)) return null;
    return room;
  }

  function addSystemMessage(room, text) {
    const msg = {
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      system: true,
      senderId: 'system',
      senderName: 'SYSTEM',
      text,
      timestamp: Date.now(),
    };
    room.chatHistory.push(msg);
    if (room.chatHistory.length > MAX_CHAT_HISTORY) {
      room.chatHistory.shift();
    }
    io.to(room.code).emit('chat:message', msg);
  }

  function leaveCurrentRoom(socket) {
    const room = getMemberRoom(socket);
    if (!room) {
      socket.data.roomCode = null;
      return;
    }

    const leavingPlayer = room.players.get(socket.id);
    room.players.delete(socket.id);
    socket.leave(room.code);
    socket.data.roomCode = null;

    if (room.players.size === 0) {
      rooms.delete(room.code);
      return;
    }

    if (room.hostId === socket.id) {
      const nextHost = room.players.values().next().value;
      room.hostId = nextHost.id;
    }

    io.to(room.code).emit('room:player-left', {
      id: socket.id,
      name: leavingPlayer?.name || 'Player',
    });
    io.to(room.code).emit('room:state', serializeRoom(room));
    addSystemMessage(room, `${leavingPlayer?.name || 'A player'} left the room.`);
  }

  io.on('connection', (socket) => {
    socket.data.roomCode = null;
    socket.data.chatTimestamps = [];
    socket.data.lastChatAt = 0;

    socket.on('room:create', (payload = {}, cb) => {
      try {
        leaveCurrentRoom(socket);

        const playerName = sanitizeName(payload.playerName);
        const difficulty = ['easy', 'normal', 'difficult'].includes(payload.difficulty)
          ? payload.difficulty
          : 'normal';
        const code = generateRoomCode(rooms);

        const playerInfo = {
          id: socket.id,
          name: playerName,
          micEnabled: false,
          muted: false,
          speaking: false,
          pttActive: false,
          position: { x: 0, y: 0, z: 24 },
          yaw: 0,
          pitch: 0,
          health: difficulty === 'easy' ? 150 : 100,
        };

        const room = {
          code,
          hostId: socket.id,
          difficulty,
          matchStarted: false,
          players: new Map([[socket.id, playerInfo]]),
          chatHistory: [],
        };

        rooms.set(code, room);
        socket.join(code);
        socket.data.roomCode = code;

        addSystemMessage(room, `${playerName} created private room ${code}.`);
        cb?.({ ok: true, selfId: socket.id, room: serializeRoom(room) });
      } catch (err) {
        cb?.({ ok: false, error: err?.message || 'Failed to create room.' });
      }
    });

    socket.on('room:join', (payload = {}, cb) => {
      try {
        const code = normalizeRoomCode(payload.roomCode);
        if (!code || code.length < 4) {
          cb?.({ ok: false, error: 'Enter a valid 6-character room code.' });
          return;
        }

        const room = rooms.get(code);
        if (!room) {
          cb?.({ ok: false, error: `Room "${code}" not found.` });
          return;
        }

        if (room.players.size >= MAX_ROOM_PLAYERS && !room.players.has(socket.id)) {
          cb?.({ ok: false, error: 'Room is full.' });
          return;
        }

        leaveCurrentRoom(socket);

        const playerName = sanitizeName(payload.playerName);
        const playerInfo = {
          id: socket.id,
          name: playerName,
          micEnabled: false,
          muted: false,
          speaking: false,
          pttActive: false,
          position: { x: (Math.random() - 0.5) * 6, y: 0, z: 24 },
          yaw: 0,
          pitch: 0,
          health: room.difficulty === 'easy' ? 150 : 100,
        };

        room.players.set(socket.id, playerInfo);
        socket.join(code);
        socket.data.roomCode = code;

        socket.to(code).emit('room:player-joined', playerInfo);
        io.to(code).emit('room:state', serializeRoom(room));
        addSystemMessage(room, `${playerName} joined the room.`);

        cb?.({ ok: true, selfId: socket.id, room: serializeRoom(room) });
      } catch (err) {
        cb?.({ ok: false, error: err?.message || 'Failed to join room.' });
      }
    });

    socket.on('room:leave', (_payload, cb) => {
      leaveCurrentRoom(socket);
      cb?.({ ok: true });
    });

    socket.on('room:start', (payload = {}, cb) => {
      const room = getMemberRoom(socket);
      if (!room) {
        cb?.({ ok: false, error: 'Not in a room.' });
        return;
      }
      if (room.hostId !== socket.id) {
        cb?.({ ok: false, error: 'Only the room host can launch the match.' });
        return;
      }
      if (['easy', 'normal', 'difficult'].includes(payload.difficulty)) {
        room.difficulty = payload.difficulty;
      }
      room.matchStarted = true;
      io.to(room.code).emit('room:match-started', {
        difficulty: room.difficulty,
        hostId: room.hostId,
      });
      addSystemMessage(room, `Match launched on ${room.difficulty.toUpperCase()} difficulty.`);
      cb?.({ ok: true });
    });

    // PHASE 1: Room-isolated Text Chat with length validation & sliding-window rate limit
    socket.on('chat:send', (payload = {}, cb) => {
      const room = getMemberRoom(socket);
      if (!room) {
        cb?.({ ok: false, error: 'Join a room before sending messages.' });
        return;
      }

      const rawText = String(payload.text ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim();
      if (!rawText) {
        cb?.({ ok: false, error: 'Message cannot be empty.' });
        return;
      }
      if (rawText.length > MAX_MESSAGE_LENGTH) {
        cb?.({
          ok: false,
          error: `Message exceeds ${MAX_MESSAGE_LENGTH} characters (${rawText.length}).`,
        });
        return;
      }

      const now = Date.now();
      if (now - socket.data.lastChatAt < RATE_MIN_INTERVAL_MS) {
        cb?.({ ok: false, error: 'Sending too fast. Please wait a moment.' });
        return;
      }

      socket.data.chatTimestamps = socket.data.chatTimestamps.filter(
        (ts) => now - ts < RATE_WINDOW_MS
      );
      if (socket.data.chatTimestamps.length >= RATE_MAX_MESSAGES) {
        cb?.({ ok: false, error: 'Rate limit reached. Wait a few seconds before sending more.' });
        return;
      }

      socket.data.lastChatAt = now;
      socket.data.chatTimestamps.push(now);

      const sender = room.players.get(socket.id);
      const message = {
        id: `msg-${now}-${Math.random().toString(36).slice(2, 7)}`,
        system: false,
        senderId: socket.id,
        senderName: sender?.name || 'Unknown',
        text: rawText,
        timestamp: now,
      };

      room.chatHistory.push(message);
      if (room.chatHistory.length > MAX_CHAT_HISTORY) {
        room.chatHistory.shift();
      }

      io.to(room.code).emit('chat:message', message);
      cb?.({ ok: true, message });
    });

    // PHASE 2: Room-validated Voice State & WebRTC Signaling
    socket.on('voice:state', (payload = {}) => {
      const room = getMemberRoom(socket);
      if (!room) return;
      const player = room.players.get(socket.id);
      if (!player) return;

      if (typeof payload.micEnabled === 'boolean') player.micEnabled = payload.micEnabled;
      if (typeof payload.muted === 'boolean') player.muted = payload.muted;
      if (typeof payload.speaking === 'boolean') player.speaking = payload.speaking;
      if (typeof payload.pttActive === 'boolean') player.pttActive = payload.pttActive;

      socket.to(room.code).emit('voice:peer-state', {
        id: socket.id,
        micEnabled: player.micEnabled,
        muted: player.muted,
        speaking: player.speaking,
        pttActive: player.pttActive,
      });
    });

    socket.on('rtc:offer', (payload = {}) => {
      const room = getMemberRoom(socket);
      if (!room) return;
      const { targetId, sdp } = payload;
      if (!targetId || targetId === socket.id || !room.players.has(targetId)) return;
      io.to(targetId).emit('rtc:offer', { fromId: socket.id, sdp });
    });

    socket.on('rtc:answer', (payload = {}) => {
      const room = getMemberRoom(socket);
      if (!room) return;
      const { targetId, sdp } = payload;
      if (!targetId || targetId === socket.id || !room.players.has(targetId)) return;
      io.to(targetId).emit('rtc:answer', { fromId: socket.id, sdp });
    });

    socket.on('rtc:ice-candidate', (payload = {}) => {
      const room = getMemberRoom(socket);
      if (!room) return;
      const { targetId, candidate } = payload;
      if (!targetId || targetId === socket.id || !room.players.has(targetId)) return;
      io.to(targetId).emit('rtc:ice-candidate', { fromId: socket.id, candidate });
    });

    // Multiplayer Player Transform & Shoot Sync (strictly scoped to room)
    socket.on('player:state', (payload = {}) => {
      const room = getMemberRoom(socket);
      if (!room) return;
      const player = room.players.get(socket.id);
      if (!player) return;

      if (payload.position) {
        player.position = {
          x: Number(payload.position.x) || 0,
          y: Number(payload.position.y) || 0,
          z: Number(payload.position.z) || 0,
        };
      }
      if (typeof payload.yaw === 'number') player.yaw = payload.yaw;
      if (typeof payload.pitch === 'number') player.pitch = payload.pitch;
      if (typeof payload.health === 'number') player.health = payload.health;

      socket.to(room.code).emit('player:state', {
        id: socket.id,
        position: player.position,
        yaw: player.yaw,
        pitch: player.pitch,
        health: player.health,
      });
    });

    socket.on('player:shoot', (payload = {}) => {
      const room = getMemberRoom(socket);
      if (!room) return;
      socket.to(room.code).emit('player:shoot', {
        id: socket.id,
        origin: payload.origin,
        direction: payload.direction,
      });
    });

    socket.on('disconnect', () => {
      leaveCurrentRoom(socket);
    });
  });

  return {
    app,
    server,
    io,
    rooms,
    listen: () =>
      new Promise((resolve) => {
        server.listen(port, () => {
          resolve(server.address());
        });
      }),
    close: () =>
      new Promise((resolve) => {
        io.close(() => server.close(resolve));
      }),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT || 3001);
  const instance = createMultiplayerServer({ port });
  instance.listen().then(() => {
    console.log(`[PROJECT STRIKE 3D] Multiplayer Socket.IO server listening on port ${port}`);
  });
}
