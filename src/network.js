import { io } from 'socket.io-client';

/**
 * Socket.IO client wrapper for room management, room-isolated text chat,
 * WebRTC signaling, and multiplayer arena synchronization.
 */
export class MultiplayerClient {
  constructor() {
    const serverUrl = import.meta.env.VITE_MULTIPLAYER_URL || undefined;
    this.socket = io(serverUrl, {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });

    this.selfId = null;
    this.room = null;
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'reconnecting'
    this.handlers = new Map();
    this._lastStateSentAt = 0;

    this._bindSocketEvents();
  }

  on(event, fn) {
    if (!this.handlers.has(event)) {
      this.handlers.set(event, new Set());
    }
    this.handlers.get(event).add(fn);
    return () => this.handlers.get(event)?.delete(fn);
  }

  _emitLocal(event, payload) {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const fn of set) fn(payload);
  }

  _setStatus(status) {
    this.status = status;
    this._emitLocal('status', status);
  }

  _bindSocketEvents() {
    this.socket.on('connect', () => {
      this.selfId = this.socket.id;
      this._setStatus('connected');
    });

    this.socket.on('disconnect', () => {
      this._setStatus('disconnected');
    });

    this.socket.io.on('reconnect_attempt', () => {
      this._setStatus('reconnecting');
    });

    this.socket.io.on('reconnect', () => {
      this.selfId = this.socket.id;
      this._setStatus('connected');
      this._emitLocal('reconnected');
    });

    this.socket.on('connect_error', (err) => {
      this._setStatus('disconnected');
      this._emitLocal('error', err?.message || 'Unable to reach multiplayer server.');
    });

    this.socket.on('room:state', (room) => {
      this.room = room;
      this._emitLocal('room:state', room);
    });

    this.socket.on('room:player-joined', (player) => {
      this._emitLocal('room:player-joined', player);
    });

    this.socket.on('room:player-left', (info) => {
      this._emitLocal('room:player-left', info);
    });

    this.socket.on('room:match-started', (info) => {
      if (this.room) this.room.matchStarted = true;
      this._emitLocal('room:match-started', info);
    });

    this.socket.on('chat:message', (msg) => {
      this._emitLocal('chat:message', msg);
    });

    this.socket.on('voice:peer-state', (state) => {
      this._emitLocal('voice:peer-state', state);
    });

    this.socket.on('rtc:offer', (data) => {
      this._emitLocal('rtc:offer', data);
    });

    this.socket.on('rtc:answer', (data) => {
      this._emitLocal('rtc:answer', data);
    });

    this.socket.on('rtc:ice-candidate', (data) => {
      this._emitLocal('rtc:ice-candidate', data);
    });

    this.socket.on('player:state', (state) => {
      this._emitLocal('player:state', state);
    });

    this.socket.on('player:shoot', (shot) => {
      this._emitLocal('player:shoot', shot);
    });
  }

  connect() {
    if (this.socket.connected) {
      this.selfId = this.socket.id;
      return Promise.resolve();
    }
    this._setStatus('connecting');
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup();
        this._setStatus('disconnected');
        reject(new Error('Multiplayer server connection timed out. Make sure the server is running.'));
      }, 5000);

      const onConnect = () => {
        cleanup();
        this.selfId = this.socket.id;
        resolve();
      };
      const onError = (err) => {
        cleanup();
        reject(new Error(err?.message || 'Could not connect to multiplayer server.'));
      };
      const cleanup = () => {
        clearTimeout(timeout);
        this.socket.off('connect', onConnect);
        this.socket.off('connect_error', onError);
      };

      this.socket.once('connect', onConnect);
      this.socket.once('connect_error', onError);
      this.socket.connect();
    });
  }

  async createRoom(playerName, difficulty) {
    await this.connect();
    return new Promise((resolve, reject) => {
      this.socket.emit('room:create', { playerName, difficulty }, (res) => {
        if (res?.ok) {
          this.selfId = res.selfId;
          this.room = res.room;
          resolve(res.room);
        } else {
          reject(new Error(res?.error || 'Failed to create room.'));
        }
      });
    });
  }

  async joinRoom(roomCode, playerName) {
    await this.connect();
    return new Promise((resolve, reject) => {
      this.socket.emit('room:join', { roomCode, playerName }, (res) => {
        if (res?.ok) {
          this.selfId = res.selfId;
          this.room = res.room;
          resolve(res.room);
        } else {
          reject(new Error(res?.error || 'Failed to join room.'));
        }
      });
    });
  }

  leaveRoom() {
    if (!this.socket.connected) {
      this.room = null;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.socket.emit('room:leave', {}, () => {
        this.room = null;
        resolve();
      });
    });
  }

  startMatch(difficulty) {
    return new Promise((resolve, reject) => {
      this.socket.emit('room:start', { difficulty }, (res) => {
        if (res?.ok) resolve();
        else reject(new Error(res?.error || 'Failed to launch multiplayer match.'));
      });
    });
  }

  sendChat(text) {
    return new Promise((resolve, reject) => {
      if (!this.socket.connected || !this.room) {
        reject(new Error('Not connected to a room.'));
        return;
      }
      this.socket.emit('chat:send', { text }, (res) => {
        if (res?.ok) resolve(res.message);
        else reject(new Error(res?.error || 'Message failed to send.'));
      });
    });
  }

  sendVoiceState(state) {
    if (!this.socket.connected || !this.room) return;
    this.socket.emit('voice:state', state);
  }

  sendRtcOffer(targetId, sdp) {
    if (!this.socket.connected || !this.room) return;
    this.socket.emit('rtc:offer', { targetId, sdp });
  }

  sendRtcAnswer(targetId, sdp) {
    if (!this.socket.connected || !this.room) return;
    this.socket.emit('rtc:answer', { targetId, sdp });
  }

  sendRtcIceCandidate(targetId, candidate) {
    if (!this.socket.connected || !this.room) return;
    this.socket.emit('rtc:ice-candidate', { targetId, candidate });
  }

  sendPlayerState(position, yaw, pitch, health) {
    if (!this.socket.connected || !this.room) return;
    const now = performance.now();
    if (now - this._lastStateSentAt < 50) return; // 20 Hz sync cap
    this._lastStateSentAt = now;
    this.socket.emit('player:state', {
      position: { x: position.x, y: position.y, z: position.z },
      yaw,
      pitch,
      health,
    });
  }

  sendPlayerShoot(origin, direction) {
    if (!this.socket.connected || !this.room) return;
    this.socket.emit('player:shoot', {
      origin: { x: origin.x, y: origin.y, z: origin.z },
      direction: { x: direction.x, y: direction.y, z: direction.z },
    });
  }
}
