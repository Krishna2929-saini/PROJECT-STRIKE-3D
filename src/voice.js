/**
 * WebRTC peer-to-peer live voice chat manager for PROJECT STRIKE 3D.
 * - Uses Socket.IO signaling strictly scoped to the current room.
 * - Never activates the microphone without explicit user permission.
 * - Supports mute/unmute, optional Push-to-Talk, per-peer volume, and RMS speaking detection.
 */

export function buildIceServers() {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  // Production TURN server configuration (via Vite env vars) for symmetric NAT / firewalls
  const turnUrl = import.meta.env.VITE_TURN_URL;
  if (turnUrl) {
    const turnEntry = { urls: turnUrl };
    if (import.meta.env.VITE_TURN_USERNAME) {
      turnEntry.username = import.meta.env.VITE_TURN_USERNAME;
    }
    if (import.meta.env.VITE_TURN_CREDENTIAL) {
      turnEntry.credential = import.meta.env.VITE_TURN_CREDENTIAL;
    }
    iceServers.push(turnEntry);
  }
  return iceServers;
}

export class VoiceChatManager {
  constructor(network) {
    this.network = network;
    this.iceServers = buildIceServers();

    this.localStream = null;
    this.localTrack = null;
    this.micPermission = 'prompt'; // 'prompt' | 'granted' | 'denied' | 'unsupported'
    this.micEnabled = false;
    this.muted = false;
    this.pttEnabled = false;
    this.pttPressed = false;
    this.localSpeaking = false;

    this.peers = new Map(); // peerId -> PeerConnectionState
    this.peerVolumes = new Map(); // peerId -> 0..1

    this.audioCtx = null;
    this.localAnalyser = null;
    this._localSource = null;
    this._fftBuf = new Uint8Array(64);
    this._speakingTimer = null;

    this.onPeersUpdated = null;
    this.onStatusMessage = null;

    this._bindSignaling();
  }

  _bindSignaling() {
    this.network.on('rtc:offer', async ({ fromId, sdp }) => {
      await this._handleOffer(fromId, sdp);
    });

    this.network.on('rtc:answer', async ({ fromId, sdp }) => {
      await this._handleAnswer(fromId, sdp);
    });

    this.network.on('rtc:ice-candidate', async ({ fromId, candidate }) => {
      await this._handleIceCandidate(fromId, candidate);
    });

    this.network.on('room:player-joined', (player) => {
      if (player?.id && player.id !== this.network.selfId) {
        this.ensurePeer(player.id);
      }
    });

    this.network.on('room:player-left', ({ id }) => {
      if (id) this.removePeer(id);
    });

    this.network.on('room:state', (room) => {
      if (!room) {
        this.leaveAll();
        return;
      }
      this.syncRoomPeers(room.players || []);
    });
  }

  _ensureAudioContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.audioCtx = new AudioCtx();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  _startSpeakingMonitor() {
    if (this._speakingTimer) return;
    this._speakingTimer = setInterval(() => {
      let changed = false;

      // Local microphone speaking detection
      let nowSpeaking = false;
      if (this.localAnalyser && this.isTransmitting()) {
        this.localAnalyser.getByteFrequencyData(this._fftBuf);
        let sum = 0;
        for (let i = 0; i < this._fftBuf.length; i++) sum += this._fftBuf[i];
        const avg = sum / this._fftBuf.length;
        nowSpeaking = avg > 16;
      }

      if (nowSpeaking !== this.localSpeaking) {
        this.localSpeaking = nowSpeaking;
        this._broadcastVoiceState();
        changed = true;
      }

      // Remote peer speaking detection
      for (const peer of this.peers.values()) {
        let peerSpeaking = false;
        if (peer.analyser && peer.volume > 0.01) {
          peer.analyser.getByteFrequencyData(this._fftBuf);
          let sum = 0;
          for (let i = 0; i < this._fftBuf.length; i++) sum += this._fftBuf[i];
          const avg = sum / this._fftBuf.length;
          peerSpeaking = avg > 14;
        }
        if (peerSpeaking !== peer.speaking) {
          peer.speaking = peerSpeaking;
          changed = true;
        }
      }

      if (changed) {
        this.onPeersUpdated?.();
      }
    }, 95);
  }

  _stopSpeakingMonitor() {
    if (this._speakingTimer) {
      clearInterval(this._speakingTimer);
      this._speakingTimer = null;
    }
  }

  isTransmitting() {
    return Boolean(this.localTrack) && this.micEnabled && !this.muted && (!this.pttEnabled || this.pttPressed);
  }

  _applyTrackEnabled() {
    if (this.localTrack) {
      this.localTrack.enabled = this.isTransmitting();
    }
    this._broadcastVoiceState();
    this.onPeersUpdated?.();
  }

  _broadcastVoiceState() {
    this.network.sendVoiceState({
      micEnabled: this.micEnabled,
      muted: this.muted,
      speaking: this.localSpeaking,
      pttActive: this.pttEnabled && this.pttPressed,
    });
  }

  /**
   * Explicitly requests microphone permission ONLY on user action.
   */
  async requestMicrophone() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.micPermission = 'unsupported';
      this.onStatusMessage?.('Microphone API unavailable (requires HTTPS or localhost).');
      this.onPeersUpdated?.();
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      this.localStream = stream;
      this.localTrack = stream.getAudioTracks()[0] || null;
      this.micPermission = 'granted';
      this.micEnabled = true;
      this.muted = false;

      const ctx = this._ensureAudioContext();
      if (ctx && stream) {
        this._localSource = ctx.createMediaStreamSource(stream);
        this.localAnalyser = ctx.createAnalyser();
        this.localAnalyser.fftSize = 128;
        this._localSource.connect(this.localAnalyser);
      }

      // Attach local audio track to existing peers (triggers renegotiation)
      for (const peer of this.peers.values()) {
        this._attachLocalTrackToPeer(peer);
      }

      this._applyTrackEnabled();
      this._startSpeakingMonitor();
      this.onStatusMessage?.('Microphone active.');
      return true;
    } catch (err) {
      this.micPermission = err?.name === 'NotAllowedError' ? 'denied' : 'unsupported';
      this.micEnabled = false;
      this.onStatusMessage?.(
        this.micPermission === 'denied'
          ? 'Microphone permission denied. Voice stays listen-only.'
          : `Microphone error: ${err?.message || 'Unable to access mic'}`
      );
      this.onPeersUpdated?.();
      return false;
    }
  }

  disableMicrophone() {
    if (this.localStream) {
      for (const t of this.localStream.getTracks()) t.stop();
    }
    this.localStream = null;
    this.localTrack = null;
    this.micEnabled = false;
    this.localSpeaking = false;
    this._localSource = null;
    this.localAnalyser = null;

    for (const peer of this.peers.values()) {
      const senders = peer.pc.getSenders();
      for (const s of senders) {
        if (s.track && s.track.kind === 'audio') {
          try {
            peer.pc.removeTrack(s);
          } catch {
            // Ignore removeTrack failures during teardown
          }
        }
      }
    }

    this._broadcastVoiceState();
    this.onPeersUpdated?.();
  }

  toggleMute() {
    if (!this.micEnabled) return false;
    this.muted = !this.muted;
    this._applyTrackEnabled();
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyTrackEnabled();
  }

  setPushToTalk(enabled) {
    this.pttEnabled = Boolean(enabled);
    if (!this.pttEnabled) this.pttPressed = false;
    this._applyTrackEnabled();
  }

  setPttPressed(pressed) {
    if (!this.pttEnabled || !this.micEnabled) return;
    if (this.pttPressed === Boolean(pressed)) return;
    this.pttPressed = Boolean(pressed);
    this._applyTrackEnabled();
  }

  getPeerVolume(peerId) {
    return this.peerVolumes.has(peerId) ? this.peerVolumes.get(peerId) : 1.0;
  }

  setPeerVolume(peerId, volume) {
    const clamped = Math.max(0, Math.min(1, Number(volume)));
    this.peerVolumes.set(peerId, clamped);
    const peer = this.peers.get(peerId);
    if (peer) {
      peer.volume = clamped;
      if (peer.audioEl) {
        peer.audioEl.volume = clamped;
      }
    }
  }

  syncRoomPeers(players) {
    const selfId = this.network.selfId;
    const activeIds = new Set();

    for (const p of players) {
      if (!p?.id || p.id === selfId) continue;
      activeIds.add(p.id);
      this.ensurePeer(p.id);
    }

    for (const existingId of Array.from(this.peers.keys())) {
      if (!activeIds.has(existingId)) {
        this.removePeer(existingId);
      }
    }
    this._startSpeakingMonitor();
  }

  ensurePeer(peerId) {
    if (!peerId || peerId === this.network.selfId) return null;
    if (this.peers.has(peerId)) return this.peers.get(peerId);

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.volume = this.getPeerVolume(peerId);

    const peer = {
      id: peerId,
      pc,
      audioEl,
      stream: null,
      analyser: null,
      volume: this.getPeerVolume(peerId),
      speaking: false,
      makingOffer: false,
      ignoreOffer: false,
      polite: String(this.network.selfId || '') < String(peerId),
      connectionState: 'new',
    };
    this.peers.set(peerId, peer);

    // Always allow receiving remote audio even if local mic is not yet enabled
    if (this.localTrack && this.localStream) {
      pc.addTrack(this.localTrack, this.localStream);
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        this.network.sendRtcOffer(peerId, pc.localDescription);
      } catch {
        // Ignore negotiation errors when peer closes
      } finally {
        peer.makingOffer = false;
      }
    };

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        this.network.sendRtcIceCandidate(peerId, candidate);
      }
    };

    pc.onconnectionstatechange = () => {
      peer.connectionState = pc.connectionState;
      if (pc.connectionState === 'failed') {
        pc.restartIce?.();
      }
      this.onPeersUpdated?.();
    };

    pc.ontrack = ({ track, streams }) => {
      const stream = streams?.[0] || new MediaStream([track]);
      peer.stream = stream;
      peer.audioEl.srcObject = stream;
      peer.audioEl.volume = peer.volume;
      peer.audioEl.play?.().catch(() => {});

      const ctx = this._ensureAudioContext();
      if (ctx) {
        try {
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          src.connect(analyser);
          peer.analyser = analyser;
        } catch {
          // Ignore analyser setup failures in headless browsers
        }
      }
      this.onPeersUpdated?.();
    };

    this.onPeersUpdated?.();
    return peer;
  }

  _attachLocalTrackToPeer(peer) {
    if (!this.localTrack || !this.localStream) return;
    const senders = peer.pc.getSenders();
    const audioSender = senders.find((s) => s.track?.kind === 'audio');
    if (audioSender) {
      audioSender.replaceTrack(this.localTrack).catch(() => {});
      return;
    }

    const recvTransceiver = peer.pc
      .getTransceivers()
      .find((t) => t.receiver?.track?.kind === 'audio');
    if (recvTransceiver && recvTransceiver.sender) {
      recvTransceiver.direction = 'sendrecv';
      recvTransceiver.sender.replaceTrack(this.localTrack).catch(() => {});
    } else {
      peer.pc.addTrack(this.localTrack, this.localStream);
    }
  }

  async _handleOffer(fromId, sdp) {
    const peer = this.ensurePeer(fromId);
    if (!peer || !sdp) return;

    try {
      const offerCollision =
        sdp.type === 'offer' &&
        (peer.makingOffer || peer.pc.signalingState !== 'stable');
      peer.ignoreOffer = !peer.polite && offerCollision;
      if (peer.ignoreOffer) return;

      await peer.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      if (this.localTrack && this.localStream) {
        this._attachLocalTrackToPeer(peer);
      }
      await peer.pc.setLocalDescription();
      this.network.sendRtcAnswer(fromId, peer.pc.localDescription);
    } catch {
      // Ignore transient signaling race
    }
  }

  async _handleAnswer(fromId, sdp) {
    const peer = this.peers.get(fromId);
    if (!peer || !sdp) return;
    try {
      if (peer.pc.signalingState !== 'stable') {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      }
    } catch {
      // Ignore stale answer
    }
  }

  async _handleIceCandidate(fromId, candidate) {
    const peer = this.peers.get(fromId);
    if (!peer || !candidate) return;
    try {
      await peer.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore candidates arriving before remote description
    }
  }

  removePeer(peerId) {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    try {
      peer.pc.close();
      peer.audioEl.srcObject = null;
      peer.audioEl.remove();
    } catch {
      // Ignore cleanup errors
    }
    this.peers.delete(peerId);
    this.onPeersUpdated?.();
  }

  getPeerConnectionStatus(peerId) {
    return this.peers.get(peerId)?.connectionState || 'idle';
  }

  isPeerSpeaking(peerId) {
    return Boolean(this.peers.get(peerId)?.speaking);
  }

  leaveAll() {
    for (const id of Array.from(this.peers.keys())) {
      this.removePeer(id);
    }
    this._stopSpeakingMonitor();
    this.onPeersUpdated?.();
  }
}
