/**
 * Manages Multiplayer Lobby, Room Text Chat (Phase 1), WebRTC Voice Panel (Phase 2),
 * and non-blocking HUD Comms UI (Phase 3).
 */

function formatTime(ts) {
  const d = new Date(ts || Date.now());
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export class CommsUI {
  constructor({ network, voice, onStartMultiplayerMatch, onBackToMainMenu, onRequestRelock }) {
    this.network = network;
    this.voice = voice;
    this.onStartMultiplayerMatch = onStartMultiplayerMatch;
    this.onBackToMainMenu = onBackToMainMenu;
    this.onRequestRelock = onRequestRelock;

    this.chatCollapsed = false;
    this.isTypingChat = false;
    this.unreadCount = 0;
    this.chatMessages = [];
    this.peerStates = new Map(); // id -> { micEnabled, muted, speaking, pttActive }

    this._cacheDom();
    this._bindDomEvents();
    this._bindNetworkEvents();

    this.voice.onPeersUpdated = () => this.renderVoiceAndRoster();
    this.voice.onStatusMessage = (msg) => this._setFeedback(msg, false);
  }

  _cacheDom() {
    this.dom = {
      lobbyOverlay: document.getElementById('multiplayer-lobby'),
      nameInput: document.getElementById('mp-name-input'),
      createBtn: document.getElementById('mp-create-btn'),
      codeInput: document.getElementById('mp-code-input'),
      joinBtn: document.getElementById('mp-join-btn'),
      lobbyFeedback: document.getElementById('mp-feedback'),
      connBadge: document.getElementById('mp-conn-status'),
      setupSection: document.getElementById('mp-setup-section'),
      roomSection: document.getElementById('mp-room-section'),
      roomCodeDisplay: document.getElementById('mp-room-code'),
      copyCodeBtn: document.getElementById('mp-copy-code-btn'),
      lobbyRoster: document.getElementById('mp-lobby-roster'),
      lobbyMicBtn: document.getElementById('mp-lobby-mic-btn'),
      lobbyMuteBtn: document.getElementById('mp-lobby-mute-btn'),
      lobbyPttBtn: document.getElementById('mp-lobby-ptt-btn'),
      lobbyChatList: document.getElementById('mp-lobby-chat-list'),
      lobbyChatInput: document.getElementById('mp-lobby-chat-input'),
      lobbyChatSend: document.getElementById('mp-lobby-chat-send'),
      launchBtn: document.getElementById('mp-launch-btn'),
      waitHostNote: document.getElementById('mp-wait-host-note'),
      leaveBtn: document.getElementById('mp-leave-btn'),
      backBtn: document.getElementById('mp-back-btn'),

      // In-game multiplayer HUD comms
      voicePanel: document.getElementById('voice-panel'),
      hudRoomCode: document.getElementById('hud-room-code'),
      hudConnDot: document.getElementById('hud-conn-dot'),
      hudConnText: document.getElementById('hud-conn-text'),
      hudMicBtn: document.getElementById('hud-mic-btn'),
      hudMuteBtn: document.getElementById('hud-mute-btn'),
      hudPttBtn: document.getElementById('hud-ptt-btn'),
      hudVoiceList: document.getElementById('hud-voice-list'),

      chatPanel: document.getElementById('chat-panel'),
      chatToggleBtn: document.getElementById('chat-toggle-btn'),
      chatUnreadBadge: document.getElementById('chat-unread-badge'),
      chatBody: document.getElementById('chat-body'),
      hudChatList: document.getElementById('hud-chat-messages'),
      hudChatError: document.getElementById('hud-chat-error'),
      hudChatInput: document.getElementById('hud-chat-input'),
      hudChatSend: document.getElementById('hud-chat-send'),
    };

    const savedName = localStorage.getItem('project_strike_3d_callsign');
    if (savedName && this.dom.nameInput) {
      this.dom.nameInput.value = savedName;
    }
  }

  _bindDomEvents() {
    this.dom.nameInput.addEventListener('input', () => {
      localStorage.setItem('project_strike_3d_callsign', this.dom.nameInput.value.trim());
    });

    this.dom.createBtn.addEventListener('click', async () => {
      this._setFeedback('Creating private room...', false);
      try {
        const name = this.getCallsign();
        const room = await this.network.createRoom(name, this._getSelectedDifficulty());
        this._enterRoomView(room);
        this._setFeedback(`Private room ${room.code} ready.`, false);
      } catch (err) {
        this._setFeedback(err.message, true);
      }
    });

    this.dom.joinBtn.addEventListener('click', async () => {
      const code = this.dom.codeInput.value.trim().toUpperCase();
      if (!code) {
        this._setFeedback('Enter a room code to join.', true);
        return;
      }
      this._setFeedback(`Joining room ${code}...`, false);
      try {
        const room = await this.network.joinRoom(code, this.getCallsign());
        this._enterRoomView(room);
        this._setFeedback(`Connected to room ${room.code}.`, false);
      } catch (err) {
        this._setFeedback(err.message, true);
      }
    });

    this.dom.copyCodeBtn.addEventListener('click', async () => {
      const code = this.network.room?.code;
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        this._setFeedback(`Copied room code ${code}.`, false);
      } catch {
        this._setFeedback(`Room code: ${code}`, false);
      }
    });

    this.dom.leaveBtn.addEventListener('click', async () => {
      await this.leaveRoom();
    });

    this.dom.backBtn.addEventListener('click', async () => {
      await this.leaveRoom();
      this.hideLobby();
      this.onBackToMainMenu?.();
    });

    this.dom.launchBtn.addEventListener('click', async () => {
      try {
        await this.network.startMatch(this._getSelectedDifficulty());
      } catch (err) {
        this._setFeedback(err.message, true);
      }
    });

    // Mic, Mute, PTT controls (shared between lobby and HUD)
    const handleMicClick = async () => {
      if (!this.voice.micEnabled) {
        await this.voice.requestMicrophone();
      } else {
        this.voice.disableMicrophone();
      }
      this.renderVoiceAndRoster();
    };
    const handleMuteClick = () => {
      this.voice.toggleMute();
      this.renderVoiceAndRoster();
    };
    const handlePttClick = () => {
      this.voice.setPushToTalk(!this.voice.pttEnabled);
      this.renderVoiceAndRoster();
    };

    this.dom.lobbyMicBtn.addEventListener('click', handleMicClick);
    this.dom.hudMicBtn.addEventListener('click', handleMicClick);
    this.dom.lobbyMuteBtn.addEventListener('click', handleMuteClick);
    this.dom.hudMuteBtn.addEventListener('click', handleMuteClick);
    this.dom.lobbyPttBtn.addEventListener('click', handlePttClick);
    this.dom.hudPttBtn.addEventListener('click', handlePttClick);

    // Chat send handlers
    const submitLobbyChat = () => this._sendChatFromInput(this.dom.lobbyChatInput, this.dom.lobbyFeedback);
    this.dom.lobbyChatSend.addEventListener('click', submitLobbyChat);
    this.dom.lobbyChatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitLobbyChat();
      }
    });

    const submitHudChat = async () => {
      const sent = await this._sendChatFromInput(this.dom.hudChatInput, this.dom.hudChatError);
      if (sent || !this.dom.hudChatInput.value.trim()) {
        this.stopChatTyping(true);
      }
    };
    this.dom.hudChatSend.addEventListener('click', submitHudChat);
    this.dom.hudChatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        submitHudChat();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.stopChatTyping(true);
      }
    });

    this.dom.chatToggleBtn.addEventListener('click', () => {
      this.toggleChatCollapse();
    });
  }

  _bindNetworkEvents() {
    this.network.on('status', (status) => {
      this._updateConnectionStatus(status);
    });

    this.network.on('room:state', (room) => {
      if (!room) return;
      this.renderVoiceAndRoster();
      this._updateHostControls(room);
    });

    this.network.on('room:match-started', (info) => {
      this.hideLobby();
      this.onStartMultiplayerMatch?.(info);
    });

    this.network.on('chat:message', (msg) => {
      this._appendChatMessage(msg);
    });

    this.network.on('voice:peer-state', (state) => {
      if (!state?.id) return;
      this.peerStates.set(state.id, state);
      this.renderVoiceAndRoster();
    });

    this.network.on('room:player-left', ({ id }) => {
      this.peerStates.delete(id);
    });

    this.network.on('error', (msg) => {
      this._setFeedback(msg, true);
    });
  }

  _getSelectedDifficulty() {
    return localStorage.getItem('project_strike_3d_difficulty') || 'normal';
  }

  getCallsign() {
    const val = this.dom.nameInput.value.trim();
    return val.length >= 2 ? val.slice(0, 18) : 'STRIKER-01';
  }

  _setFeedback(msg, isError = false) {
    if (!this.dom.lobbyFeedback) return;
    this.dom.lobbyFeedback.textContent = msg;
    this.dom.lobbyFeedback.classList.toggle('error', isError);
  }

  _updateConnectionStatus(status) {
    const labels = {
      connected: 'CONNECTED',
      connecting: 'CONNECTING...',
      reconnecting: 'RECONNECTING...',
      disconnected: 'OFFLINE',
    };
    const label = labels[status] || 'OFFLINE';
    if (this.dom.connBadge) {
      this.dom.connBadge.textContent = label;
      this.dom.connBadge.className = `conn-pill conn-${status}`;
    }
    if (this.dom.hudConnText) {
      this.dom.hudConnText.textContent = label;
    }
    if (this.dom.hudConnDot) {
      this.dom.hudConnDot.className = `conn-dot conn-${status}`;
    }
  }

  _enterRoomView(room) {
    this.chatMessages = Array.isArray(room.chatHistory) ? room.chatHistory.slice() : [];
    this.unreadCount = 0;
    this.dom.setupSection.classList.add('hidden');
    this.dom.roomSection.classList.remove('hidden');
    this.dom.roomCodeDisplay.textContent = room.code;
    this.dom.hudRoomCode.textContent = room.code;
    this._updateHostControls(room);
    this._renderAllChatMessages();
    this.renderVoiceAndRoster();
  }

  _updateHostControls(room) {
    const isHost = room.hostId === this.network.selfId;
    this.dom.launchBtn.classList.toggle('hidden', !isHost && !room.matchStarted);
    this.dom.launchBtn.textContent = room.matchStarted ? 'ENTER ARENA' : 'LAUNCH MULTIPLAYER';
    this.dom.waitHostNote.classList.toggle('hidden', isHost || room.matchStarted);
  }

  async leaveRoom() {
    this.voice.disableMicrophone();
    this.voice.leaveAll();
    await this.network.leaveRoom();
    this.chatMessages = [];
    this.peerStates.clear();
    this.dom.roomSection.classList.add('hidden');
    this.dom.setupSection.classList.remove('hidden');
    this.setHudCommsVisible(false);
    this._renderAllChatMessages();
  }

  showLobby() {
    this.dom.lobbyOverlay.classList.remove('hidden');
    if (this.network.room) {
      this.dom.setupSection.classList.add('hidden');
      this.dom.roomSection.classList.remove('hidden');
      this.renderVoiceAndRoster();
    } else {
      this.dom.roomSection.classList.add('hidden');
      this.dom.setupSection.classList.remove('hidden');
    }
  }

  hideLobby() {
    this.dom.lobbyOverlay.classList.add('hidden');
  }

  setHudCommsVisible(visible) {
    this.dom.voicePanel.classList.toggle('hidden', !visible);
    this.dom.chatPanel.classList.toggle('hidden', !visible);
  }

  setPointerLockPassThrough(locked) {
    // When pointer lock is active, panels never intercept mouse clicks or aiming
    this.dom.voicePanel.classList.toggle('pointer-passthrough', locked);
    this.dom.chatPanel.classList.toggle('pointer-passthrough', locked && !this.isTypingChat);
  }

  startChatTyping() {
    if (!this.network.room) return;
    if (this.chatCollapsed) {
      this.toggleChatCollapse(false);
    }
    this.isTypingChat = true;
    this.dom.chatPanel.classList.remove('pointer-passthrough');
    this.dom.chatPanel.classList.add('typing');
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    setTimeout(() => this.dom.hudChatInput.focus(), 10);
  }

  stopChatTyping(relock = false) {
    this.isTypingChat = false;
    this.dom.hudChatInput.blur();
    this.dom.chatPanel.classList.remove('typing');
    if (relock) {
      this.onRequestRelock?.();
    }
  }

  toggleChatCollapse(forceState) {
    this.chatCollapsed = typeof forceState === 'boolean' ? forceState : !this.chatCollapsed;
    this.dom.chatBody.classList.toggle('hidden', this.chatCollapsed);
    this.dom.chatToggleBtn.textContent = this.chatCollapsed ? 'EXPAND [C]' : 'HIDE [C]';
    if (!this.chatCollapsed) {
      this.unreadCount = 0;
      this.dom.chatUnreadBadge.classList.add('hidden');
      this.dom.hudChatList.scrollTop = this.dom.hudChatList.scrollHeight;
    }
  }

  async _sendChatFromInput(inputEl, errorEl) {
    const text = inputEl.value.trim();
    if (!text) return false;

    try {
      await this.network.sendChat(text);
      inputEl.value = '';
      if (errorEl) {
        errorEl.textContent = '';
        errorEl.classList.remove('error');
      }
      return true;
    } catch (err) {
      if (errorEl) {
        errorEl.textContent = err.message;
        errorEl.classList.add('error');
        setTimeout(() => {
          if (errorEl.textContent === err.message) {
            errorEl.textContent = '';
            errorEl.classList.remove('error');
          }
        }, 3200);
      }
      return false;
    }
  }

  _appendChatMessage(msg) {
    this.chatMessages.push(msg);
    if (this.chatMessages.length > 60) {
      this.chatMessages.shift();
    }
    this._renderMessageToContainer(this.dom.lobbyChatList, msg);
    this._renderMessageToContainer(this.dom.hudChatList, msg);

    if (this.chatCollapsed && !msg.system && msg.senderId !== this.network.selfId) {
      this.unreadCount += 1;
      this.dom.chatUnreadBadge.textContent = String(this.unreadCount);
      this.dom.chatUnreadBadge.classList.remove('hidden');
    }
  }

  _renderAllChatMessages() {
    this.dom.lobbyChatList.innerHTML = '';
    this.dom.hudChatList.innerHTML = '';
    for (const msg of this.chatMessages) {
      this._renderMessageToContainer(this.dom.lobbyChatList, msg);
      this._renderMessageToContainer(this.dom.hudChatList, msg);
    }
  }

  _renderMessageToContainer(container, msg) {
    if (!container) return;
    const row = document.createElement('div');
    row.className = `chat-msg${msg.system ? ' system' : msg.senderId === this.network.selfId ? ' self' : ''}`;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'chat-time';
    timeSpan.textContent = `[${formatTime(msg.timestamp)}]`;

    const senderSpan = document.createElement('span');
    senderSpan.className = 'chat-sender';
    senderSpan.textContent = msg.system ? 'SYS' : msg.senderName;

    const textSpan = document.createElement('span');
    textSpan.className = 'chat-text';
    textSpan.textContent = msg.text;

    row.append(timeSpan, senderSpan, textSpan);
    container.appendChild(row);
    while (container.children.length > 60) {
      container.removeChild(container.firstChild);
    }
    container.scrollTop = container.scrollHeight;
  }

  renderVoiceAndRoster() {
    // Update Mic / Mute / PTT buttons
    const micBtnText = this.voice.micEnabled ? 'MIC: ON' : 'ENABLE MIC';
    const muteBtnText = this.voice.muted ? 'UNMUTE [M]' : 'MUTE [M]';
    const pttBtnText = this.voice.pttEnabled ? 'PTT [V]: ON' : 'PTT [V]: OFF';

    [this.dom.lobbyMicBtn, this.dom.hudMicBtn].forEach((b) => {
      if (!b) return;
      b.textContent = micBtnText;
      b.classList.toggle('active-on', this.voice.micEnabled);
    });
    [this.dom.lobbyMuteBtn, this.dom.hudMuteBtn].forEach((b) => {
      if (!b) return;
      b.textContent = muteBtnText;
      b.disabled = !this.voice.micEnabled;
      b.classList.toggle('active-muted', this.voice.micEnabled && this.voice.muted);
    });
    [this.dom.lobbyPttBtn, this.dom.hudPttBtn].forEach((b) => {
      if (!b) return;
      b.textContent = pttBtnText;
      b.classList.toggle('active-on', this.voice.pttEnabled);
    });

    const room = this.network.room;
    const players = room?.players || [];
    this._renderRosterList(this.dom.lobbyRoster, players, room?.hostId, true);
    this._renderRosterList(this.dom.hudVoiceList, players, room?.hostId, false);
  }

  _renderRosterList(container, players, hostId, isLobby) {
    if (!container) return;
    container.innerHTML = '';

    for (const p of players) {
      const isSelf = p.id === this.network.selfId;
      const isHost = p.id === hostId;
      const peerState = this.peerStates.get(p.id);

      const micEnabled = isSelf ? this.voice.micEnabled : Boolean(peerState?.micEnabled ?? p.micEnabled);
      const muted = isSelf ? this.voice.muted : Boolean(peerState?.muted ?? p.muted);
      const speaking = isSelf
        ? this.voice.localSpeaking
        : this.voice.isPeerSpeaking(p.id) || Boolean(peerState?.speaking);
      const rtcStatus = isSelf ? 'local' : this.voice.getPeerConnectionStatus(p.id);

      const item = document.createElement('div');
      item.className = `voice-peer${speaking ? ' speaking' : ''}`;

      const topRow = document.createElement('div');
      topRow.className = 'voice-peer-top';

      const nameGroup = document.createElement('div');
      nameGroup.className = 'voice-peer-name-group';

      const speakDot = document.createElement('span');
      speakDot.className = `speak-dot${speaking ? ' active' : ''}`;

      const nameEl = document.createElement('span');
      nameEl.className = 'voice-peer-name';
      nameEl.textContent = `${p.name}${isSelf ? ' (YOU)' : ''}${isHost ? ' ★' : ''}`;

      nameGroup.append(speakDot, nameEl);

      const statusGroup = document.createElement('div');
      statusGroup.className = 'voice-peer-status';

      const micTag = document.createElement('span');
      micTag.className = `mic-badge ${!micEnabled ? 'off' : muted ? 'muted' : 'live'}`;
      micTag.textContent = !micEnabled ? 'MIC OFF' : muted ? 'MUTED' : 'LIVE';
      statusGroup.appendChild(micTag);

      if (!isSelf && isLobby) {
        const rtcTag = document.createElement('span');
        rtcTag.className = 'rtc-badge';
        rtcTag.textContent = rtcStatus.toUpperCase();
        statusGroup.appendChild(rtcTag);
      }

      topRow.append(nameGroup, statusGroup);
      item.appendChild(topRow);

      // Individual volume slider for remote peers
      if (!isSelf) {
        const volRow = document.createElement('div');
        volRow.className = 'voice-vol-row';

        const volLabel = document.createElement('span');
        const currentVol = Math.round(this.voice.getPeerVolume(p.id) * 100);
        volLabel.textContent = `VOL ${currentVol}%`;

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = '0';
        slider.max = '100';
        slider.step = '5';
        slider.value = String(currentVol);
        slider.setAttribute('aria-label', `Volume for ${p.name}`);
        slider.addEventListener('input', (e) => {
          const val = Number(e.target.value);
          this.voice.setPeerVolume(p.id, val / 100);
          volLabel.textContent = `VOL ${val}%`;
        });

        volRow.append(volLabel, slider);
        item.appendChild(volRow);
      }

      container.appendChild(item);
    }
  }
}
