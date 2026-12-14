import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SoundEngine } from './audio.js';
import { Arena } from './arena.js';
import { PlasmaCarbine } from './weapon.js';
import { EffectsManager } from './effects.js';
import { PlayerController } from './player.js';
import { EnemyManager } from './enemy.js';
import { getDifficultyConfig } from './difficulty.js';
import { MultiplayerClient } from './network.js';
import { VoiceChatManager } from './voice.js';
import { RemotePlayersManager } from './remotePlayers.js';
import { CommsUI } from './commsUi.js';

const STORAGE_BEST_KEY = 'project_strike_3d_best_score';
const STORAGE_GFX_KEY = 'project_strike_3d_gfx_quality';
const STORAGE_DIFF_KEY = 'project_strike_3d_difficulty';

/**
 * Main Game orchestrator for PROJECT STRIKE 3D V2.0.
 * Features PBR environment lighting, Boss wave HUD, stereo spatial audio,
 * critical hitmarkers, high-score tracking, and throttled HUD rendering.
 */
export class Game {
  constructor() {
    this.poki = window.PokiSDK || null;
    this.container = document.getElementById('game-container');

    this.state = 'menu'; // 'menu' | 'playing' | 'paused' | 'gameover'
    this.score = 0;
    this.kills = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.bestScore = Number(localStorage.getItem(STORAGE_BEST_KEY) || 0);
    this.gfxQuality = localStorage.getItem(STORAGE_GFX_KEY) === 'balanced' ? 'balanced' : 'high';
    this.difficultyId = localStorage.getItem(STORAGE_DIFF_KEY) || 'normal';
    this.difficulty = getDifficultyConfig(this.difficultyId);
    this.difficultyId = this.difficulty.id;
    this.isMultiplayer = false;

    this.elapsed = 0;
    this.lastTime = performance.now();
    this.hitmarkerTimer = 0;
    this.recoilUiTimer = 0;
    this.damageVignetteTimer = 0;
    this.healVignetteTimer = 0;
    this.waveBannerTimer = 0;
    this.toastTimer = 0;

    // FPS counter state
    this._fpsFrames = 0;
    this._fpsAccum = 0;
    this._currentFps = 60;

    // HUD cache to avoid redundant DOM writes
    this._hudCache = {
      hp: -1,
      ammo: -1,
      reloading: null,
      wave: -1,
      hostiles: -1,
      score: -1,
      kills: -1,
      acc: -1,
      bossVisible: false,
      bossHp: -1,
      bossPhase: -1,
    };

    this._camRight = new THREE.Vector3();
    this._toSound = new THREE.Vector3();

    this._cacheDom();
    this._initThree();
    this._initSystems();
    this._applyGfxQuality();
    this._bindEvents();
    this._syncSettingsUi();
    this._updateHud(true);

    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _cacheDom() {
    this.dom = {
      hud: document.getElementById('hud'),
      healthValue: document.getElementById('health-value'),
      healthBar: document.getElementById('health-bar'),
      statusBadge: document.getElementById('status-badge'),
      waveValue: document.getElementById('wave-value'),
      difficultyBadge: document.getElementById('difficulty-badge'),
      fpsCounter: document.getElementById('fps-counter'),
      enemiesRemaining: document.getElementById('enemies-remaining'),
      bossHud: document.getElementById('boss-hud'),
      bossName: document.getElementById('boss-name'),
      bossPhase: document.getElementById('boss-phase'),
      bossHealthBar: document.getElementById('boss-health-bar'),
      bossHpText: document.getElementById('boss-hp-text'),
      scoreValue: document.getElementById('score-value'),
      killsValue: document.getElementById('kills-value'),
      accuracyValue: document.getElementById('accuracy-value'),
      waveBanner: document.getElementById('wave-banner'),
      waveBannerSub: document.getElementById('wave-banner-sub'),
      waveBannerTitle: document.getElementById('wave-banner-title'),
      combatToast: document.getElementById('combat-toast'),
      crosshair: document.getElementById('crosshair'),
      hitmarker: document.getElementById('hitmarker'),
      ammoCurrent: document.getElementById('ammo-current'),
      ammoMax: document.getElementById('ammo-max'),
      ammoBar: document.getElementById('ammo-bar'),
      reloadPrompt: document.getElementById('reload-prompt'),
      damageVignette: document.getElementById('damage-vignette'),
      healVignette: document.getElementById('heal-vignette'),

      mainMenu: document.getElementById('main-menu'),
      difficultyMenu: document.getElementById('difficulty-menu'),
      pauseMenu: document.getElementById('pause-menu'),
      gameoverMenu: document.getElementById('gameover-menu'),

      menuDiffButtons: Array.from(document.querySelectorAll('[data-diff-select]')),
      diffCards: Array.from(document.querySelectorAll('[data-diff-card]')),
      diffBackBtn: document.getElementById('diff-back-btn'),
      launchMissionBtn: document.getElementById('launch-mission-btn'),

      bestScore: document.getElementById('best-score'),
      sensSlider: document.getElementById('sens-slider'),
      sensDisplay: document.getElementById('sens-display'),
      qualityToggleBtn: document.getElementById('quality-toggle-btn'),
      audioToggleBtn: document.getElementById('audio-toggle-btn'),
      startBtn: document.getElementById('start-btn'),
      mpLobbyBtn: document.getElementById('mp-lobby-btn'),
      pointerNote: document.getElementById('pointer-note'),

      pauseSensSlider: document.getElementById('pause-sens-slider'),
      pauseSensDisplay: document.getElementById('pause-sens-display'),
      pauseQualityBtn: document.getElementById('pause-quality-btn'),
      pauseAudioBtn: document.getElementById('pause-audio-btn'),
      resumeBtn: document.getElementById('resume-btn'),
      pauseRestartBtn: document.getElementById('pause-restart-btn'),
      pauseMenuBtn: document.getElementById('pause-menu-btn'),

      finalScore: document.getElementById('final-score'),
      finalWave: document.getElementById('final-wave'),
      finalKills: document.getElementById('final-kills'),
      finalAccuracy: document.getElementById('final-accuracy'),
      finalDifficulty: document.getElementById('final-difficulty'),
      restartBtn: document.getElementById('restart-btn'),
      gameoverMenuBtn: document.getElementById('gameover-menu-btn'),
    };
  }

  _initThree() {
    this.scene = new THREE.Scene();

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 220);
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    // Generate subtle PBR metallic reflections via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();

    this.container.appendChild(this.renderer.domElement);
  }

  _initSystems() {
    this.sound = new SoundEngine();
    this.arena = new Arena(this.scene);
    this.weapon = new PlasmaCarbine(this.camera);
    this.effects = new EffectsManager(this.scene);
    this.player = new PlayerController(this.camera, this.weapon, this.sound);
    this.enemyManager = new EnemyManager(this.scene, this.arena, this.difficulty);

    this.network = new MultiplayerClient();
    this.voice = new VoiceChatManager(this.network);
    this.remotePlayers = new RemotePlayersManager(this.scene);
    this.comms = new CommsUI({
      network: this.network,
      voice: this.voice,
      onStartMultiplayerMatch: (info) => this.startMultiplayerMatch(info),
      onBackToMainMenu: () => this.returnToMainMenu(),
      onRequestRelock: () => this._requestLock(),
    });

    this.network.on('room:state', (room) => {
      if (this.isMultiplayer && room) {
        this.remotePlayers.syncRoster(room.players || [], this.network.selfId);
      }
    });

    this.network.on('player:state', (state) => {
      if (this.isMultiplayer) {
        this.remotePlayers.updateRemoteState(state);
      }
    });

    this.network.on('player:shoot', ({ origin, direction }) => {
      if (!this.isMultiplayer || !origin || !direction) return;
      const o = new THREE.Vector3(origin.x, origin.y, origin.z);
      const d = new THREE.Vector3(direction.x, direction.y, direction.z).normalize();
      this.effects.spawnProjectile({
        origin: o,
        direction: d,
        speed: 90,
        damage: 0,
        isEnemy: false,
        life: 1.2,
      });
    });

    this.weapon.root.visible = false;
  }

  _applyGfxQuality() {
    const dpr = window.devicePixelRatio || 1;
    const maxDpr = this.gfxQuality === 'high' ? 2 : 1.25;
    this.renderer.setPixelRatio(Math.min(dpr, maxDpr));
    this.arena.setShadowQuality(this.gfxQuality);
    this.scene.environmentIntensity = this.gfxQuality === 'high' ? 0.45 : 0.25;
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._onResize());

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      this.comms.setPointerLockPassThrough(locked);
      if (!locked && this.state === 'playing' && !this.comms.isTypingChat) {
        this.pauseGame();
      }
    });

    document.addEventListener('pointerlockerror', () => {
      if (this.dom.pointerNote) {
        this.dom.pointerNote.textContent =
          'Pointer lock blocked by browser. Click inside the arena view to capture cursor.';
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing') return;
      if (document.pointerLockElement === this.renderer.domElement) {
        this.player.onMouseMove(e.movementX, e.movementY);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (this.comms.isTypingChat) return;

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.state === 'playing') {
          this.pauseGame();
          this._exitLock();
          return;
        } else if (this.state === 'paused') {
          this.resumeGame();
          return;
        }
      }
      if (this.state !== 'playing') return;

      if (this.isMultiplayer) {
        if (e.code === 'KeyT') {
          e.preventDefault();
          this.comms.startChatTyping();
          return;
        }
        if (e.code === 'KeyC') {
          this.comms.toggleChatCollapse();
          return;
        }
        if (e.code === 'KeyM') {
          this.voice.toggleMute();
          this.comms.renderVoiceAndRoster();
          return;
        }
        if (e.code === 'KeyV') {
          this.voice.setPttPressed(true);
        }
      }

      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      this.player.onKeyDown(e.code);
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyV' && this.isMultiplayer) {
        this.voice.setPttPressed(false);
      }
      this.player.onKeyUp(e.code);
    });

    this.renderer.domElement.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (this.state === 'playing') {
        if (document.pointerLockElement !== this.renderer.domElement) {
          this._requestLock();
        }
        this.sound.ensureContext();
        this.player.isFiring = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.player.isFiring = false;
      }
    });

    window.addEventListener('blur', () => {
      this.player.clearInputs();
    });

    this.dom.startBtn.addEventListener('click', () => {
      this.isMultiplayer = false;
      this.openDifficultyMenu();
    });
    this.dom.mpLobbyBtn.addEventListener('click', () => this.openMultiplayerLobby());
    this.dom.diffBackBtn.addEventListener('click', () => this.returnToMainMenu());
    this.dom.launchMissionBtn.addEventListener('click', () => {
      this.isMultiplayer = false;
      this.startNewGame();
    });
    this.dom.resumeBtn.addEventListener('click', () => this.resumeGame());
    this.dom.pauseRestartBtn.addEventListener('click', () => this._restartWithCommercialBreak());
    this.dom.restartBtn.addEventListener('click', () => this._restartWithCommercialBreak());

    this.dom.menuDiffButtons.forEach((btn) => {
      btn.addEventListener('click', () => this.setDifficulty(btn.dataset.diffSelect));
    });
    this.dom.diffCards.forEach((card) => {
      card.addEventListener('click', () => this.setDifficulty(card.dataset.diffCard));
    });

    this.dom.pauseMenuBtn.addEventListener('click', () => this.returnToMainMenu());
    this.dom.gameoverMenuBtn.addEventListener('click', () => this.returnToMainMenu());

    const handleSensChange = (val) => {
      const num = parseFloat(val);
      this.player.setSensitivity(num);
      this._syncSettingsUi();
    };
    this.dom.sensSlider.addEventListener('input', (e) => handleSensChange(e.target.value));
    this.dom.pauseSensSlider.addEventListener('input', (e) => handleSensChange(e.target.value));

    const toggleAudio = () => {
      this.sound.setMuted(!this.sound.isMuted());
      this._syncSettingsUi();
    };
    this.dom.audioToggleBtn.addEventListener('click', toggleAudio);
    this.dom.pauseAudioBtn.addEventListener('click', toggleAudio);

    const toggleQuality = () => {
      this.gfxQuality = this.gfxQuality === 'high' ? 'balanced' : 'high';
      localStorage.setItem(STORAGE_GFX_KEY, this.gfxQuality);
      this._applyGfxQuality();
      this._syncSettingsUi();
    };
    this.dom.qualityToggleBtn.addEventListener('click', toggleQuality);
    this.dom.pauseQualityBtn.addEventListener('click', toggleQuality);
  }

  _syncSettingsUi() {
    const sensText = `${this.player.sensitivity.toFixed(1)}x`;
    this.dom.sensSlider.value = String(this.player.sensitivity);
    this.dom.pauseSensSlider.value = String(this.player.sensitivity);
    this.dom.sensDisplay.textContent = sensText;
    this.dom.pauseSensDisplay.textContent = sensText;

    const audioText = this.sound.isMuted() ? 'AUDIO: OFF' : 'AUDIO: ON';
    this.dom.audioToggleBtn.textContent = audioText;
    this.dom.pauseAudioBtn.textContent = audioText;

    const gfxText = this.gfxQuality === 'high' ? 'GFX: HIGH' : 'GFX: BALANCED';
    this.dom.qualityToggleBtn.textContent = gfxText;
    this.dom.pauseQualityBtn.textContent = gfxText;

    this.dom.bestScore.textContent = String(this.bestScore);

    this.dom.menuDiffButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.diffSelect === this.difficultyId);
    });
    this.dom.diffCards.forEach((card) => {
      card.classList.toggle('active', card.dataset.diffCard === this.difficultyId);
    });
    if (this.dom.difficultyBadge) {
      this.dom.difficultyBadge.textContent = this.difficulty.label;
      this.dom.difficultyBadge.className = `diff-pill diff-${this.difficulty.id}`;
    }
  }

  setDifficulty(id) {
    this.difficulty = getDifficultyConfig(id);
    this.difficultyId = this.difficulty.id;
    localStorage.setItem(STORAGE_DIFF_KEY, this.difficultyId);
    this.enemyManager.setDifficulty(this.difficulty);
    this._syncSettingsUi();
  }

  openDifficultyMenu() {
    this.state = 'difficulty';
    this._syncSettingsUi();
    this._setOverlays({ difficulty: true });
  }

  openMultiplayerLobby() {
    this.state = 'lobby';
    this._setOverlays({});
    this.comms.showLobby();
  }

  startMultiplayerMatch(info = {}) {
    if (info.difficulty) {
      this.setDifficulty(info.difficulty);
    }
    this.isMultiplayer = true;
    this.startNewGame();
    if (this.network.room) {
      this.remotePlayers.syncRoster(this.network.room.players || [], this.network.selfId);
    }
  }

  _computeStereoPan(worldPos) {
    if (!worldPos) return 0;
    this._camRight.set(Math.cos(this.player.yaw), 0, -Math.sin(this.player.yaw));
    this._toSound.subVectors(worldPos, this.camera.position);
    const dist = this._toSound.length();
    if (dist < 0.5) return 0;
    this._toSound.divideScalar(dist);
    return THREE.MathUtils.clamp(this._toSound.dot(this._camRight), -0.9, 0.9);
  }

  _requestLock() {
    try {
      const req = this.renderer.domElement.requestPointerLock?.();
      if (req && typeof req.catch === 'function') {
        req.catch(() => { });
      }
    } catch {
      // Ignore pointer lock rejection
    }
  }

  _exitLock() {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  async _restartWithCommercialBreak() {
    // Ads are requested only after the player chooses to restart at a natural break.
    if (this.poki && typeof this.poki.commercialBreak === 'function') {
      if (typeof this.poki.gameplayStop === 'function') this.poki.gameplayStop();
      this.sound.stopAmbient();
      try {
        await this.poki.commercialBreak();
      } catch (error) {
        console.warn('Poki commercial break failed; continuing game:', error);
      }
    }
    this.startNewGame();
  }

  startNewGame() {
    if (this.poki && typeof this.poki.gameplayStart === 'function') this.poki.gameplayStart();
    this.sound.ensureContext();
    this.sound.startAmbient();
    this.score = 0;
    this.kills = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;

    this.effects.clear();
    this.enemyManager.clear();
    this.enemyManager.setDifficulty(this.difficulty);
    this.arena.resetPickups();
    this.player.reset(this.difficulty.playerMaxHealth);
    this.weapon.root.visible = true;
    this._syncSettingsUi();

    this.enemyManager.spawnWave(1, this.player.position, (boss) => this._onBossSpawn(boss));
    this._showWaveBanner(1, false);
    this.sound.playWaveStart();

    this.state = 'playing';
    this.comms.setHudCommsVisible(this.isMultiplayer);
    if (this.isMultiplayer) {
      this.comms.renderVoiceAndRoster();
    }
    this._setOverlays({ hud: true });
    this._updateHud(true);
    this._requestLock();
  }

  resumeGame() {

    if (this.state !== 'paused') return;
    this.sound.ensureContext();
    this.sound.startAmbient();
    this.state = 'playing';
    if (this.poki && typeof this.poki.gameplayStart === 'function') this.poki.gameplayStart();
    this._setOverlays({ hud: true });
    this._requestLock();
  }

  pauseGame() {
    if (this.poki && typeof this.poki.gameplayStop === 'function') this.poki.gameplayStop();
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.sound.stopAmbient();
    this.player.clearInputs();
    this._setOverlays({ hud: true, pause: true });
  }

  async returnToMainMenu() {
    if (this.poki && typeof this.poki.gameplayStop === 'function') this.poki.gameplayStop();
    this._exitLock();
    this.sound.stopAmbient();
    this.state = 'menu';
    this.player.clearInputs();
    this.weapon.root.visible = false;
    this.effects.clear();
    this.enemyManager.clear();
    this.remotePlayers.clear();
    if (this.isMultiplayer) {
      await this.comms.leaveRoom();
      this.isMultiplayer = false;
    }
    this.comms.hideLobby();
    this.comms.setHudCommsVisible(false);
    this._syncSettingsUi();
    this._setOverlays({ main: true });
  }

  _triggerGameOver() {
    if (this.poki && typeof this.poki.gameplayStop === 'function') this.poki.gameplayStop();
    this._exitLock();
    this.sound.stopAmbient();
    this.state = 'gameover';
    this.weapon.root.visible = false;

    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      localStorage.setItem(STORAGE_BEST_KEY, String(this.bestScore));
    }

    const acc = this.shotsFired > 0 ? Math.round((this.shotsHit / this.shotsFired) * 100) : 0;
    this.dom.finalScore.textContent = String(this.score);
    this.dom.finalWave.textContent = String(this.enemyManager.wave);
    this.dom.finalKills.textContent = String(this.kills);
    this.dom.finalAccuracy.textContent = `${acc}%`;
    this.dom.finalDifficulty.textContent = this.difficulty.label;

    this._setOverlays({ gameover: true });
  }

  _setOverlays({ hud = false, main = false, difficulty = false, pause = false, gameover = false }) {
    this.dom.hud.classList.toggle('hidden', !hud);
    this.dom.mainMenu.classList.toggle('hidden', !main);
    this.dom.difficultyMenu.classList.toggle('hidden', !difficulty);
    this.dom.pauseMenu.classList.toggle('hidden', !pause);
    this.dom.gameoverMenu.classList.toggle('hidden', !gameover);
  }

  _showWaveBanner(waveNumber, isBoss = false) {
    this.dom.waveBanner.classList.toggle('boss-alert', isBoss);
    this.dom.waveBannerSub.textContent = isBoss ? 'WARNING // APEX THREAT DETECTED' : 'INCOMING THREAT';
    this.dom.waveBannerTitle.textContent = isBoss ? `BOSS WAVE ${waveNumber}` : `WAVE ${waveNumber}`;
    this.dom.waveBanner.classList.remove('hidden');
    this.waveBannerTimer = isBoss ? 3.2 : 2.3;
  }

  _showToast(message, duration = 1.6) {
    this.dom.combatToast.textContent = message;
    this.dom.combatToast.classList.remove('hidden');
    this.toastTimer = duration;
  }

  _onBossSpawn(boss) {
    this.sound.playBossSpawn();
    this._showToast(`BOSS DETECTED: ${boss.displayName}`, 2.5);
  }

  _onResize() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  _updateHud(force = false) {
    const c = this._hudCache;
    const hp = Math.ceil(this.player.health);
    if (force || c.hp !== hp) {
      c.hp = hp;
      const hpPct = (this.player.health / this.player.maxHealth) * 100;
      this.dom.healthValue.textContent = String(hp);
      this.dom.healthBar.style.width = `${hpPct}%`;
      this.dom.healthBar.classList.toggle('low', hp <= 30);

      if (hp <= 30) {
        this.dom.statusBadge.textContent = 'CRITICAL INTEGRITY';
        this.dom.statusBadge.classList.add('critical');
      } else {
        this.dom.statusBadge.textContent = 'SYSTEMS NOMINAL';
        this.dom.statusBadge.classList.remove('critical');
      }
    }

    if (force || c.ammo !== this.player.ammo) {
      c.ammo = this.player.ammo;
      this.dom.ammoCurrent.textContent = String(this.player.ammo);
      this.dom.ammoMax.textContent = String(this.player.maxAmmo);
      this.dom.ammoBar.style.width = `${(this.player.ammo / this.player.maxAmmo) * 100}%`;
    }

    if (force || c.reloading !== this.player.reloading) {
      c.reloading = this.player.reloading;
      this.dom.reloadPrompt.classList.toggle('hidden', !this.player.reloading);
    }

    if (force || c.wave !== this.enemyManager.wave) {
      c.wave = this.enemyManager.wave;
      this.dom.waveValue.textContent = String(this.enemyManager.wave);
    }

    const hostiles = this.enemyManager.enemies.length;
    if (force || c.hostiles !== hostiles) {
      c.hostiles = hostiles;
      this.dom.enemiesRemaining.textContent = `HOSTILES: ${hostiles}`;
    }

    if (force || c.score !== this.score) {
      c.score = this.score;
      this.dom.scoreValue.textContent = String(this.score);
    }

    if (force || c.kills !== this.kills) {
      c.kills = this.kills;
      this.dom.killsValue.textContent = String(this.kills);
    }

    const acc =
      this.shotsFired > 0 ? Math.round((this.shotsHit / this.shotsFired) * 100) : 100;
    if (force || c.acc !== acc) {
      c.acc = acc;
      this.dom.accuracyValue.textContent = `${acc}%`;
    }

    // Boss HUD bar updates
    const boss = this.enemyManager.getActiveBoss();
    const showBoss = Boolean(boss);
    if (force || c.bossVisible !== showBoss) {
      c.bossVisible = showBoss;
      this.dom.bossHud.classList.toggle('hidden', !showBoss);
    }
    if (boss) {
      const bHp = Math.max(0, Math.ceil(boss.health));
      if (force || c.bossHp !== bHp || c.bossPhase !== boss.phase) {
        c.bossHp = bHp;
        c.bossPhase = boss.phase;
        this.dom.bossName.textContent = boss.displayName;
        this.dom.bossPhase.textContent = boss.phase === 2 ? 'PHASE II // OVERDRIVE' : 'PHASE I';
        this.dom.bossHealthBar.style.width = `${(bHp / boss.maxHealth) * 100}%`;
        this.dom.bossHpText.textContent = `${bHp} / ${boss.maxHealth}`;
      }
    }
  }

  _updateTimers(dt) {
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) {
        this.dom.hitmarker.classList.remove('active', 'crit');
      }
    }

    if (this.recoilUiTimer > 0) {
      this.recoilUiTimer -= dt;
      if (this.recoilUiTimer <= 0) {
        this.dom.crosshair.classList.remove('recoil');
      }
    }

    if (this.damageVignetteTimer > 0) {
      this.damageVignetteTimer -= dt;
      this.dom.damageVignette.style.opacity = String(
        Math.max(0, this.damageVignetteTimer / 0.35)
      );
    }

    if (this.healVignetteTimer > 0) {
      this.healVignetteTimer -= dt;
      this.dom.healVignette.style.opacity = String(
        Math.max(0, this.healVignetteTimer / 0.35)
      );
    }

    if (this.waveBannerTimer > 0) {
      this.waveBannerTimer -= dt;
      if (this.waveBannerTimer <= 0) {
        this.dom.waveBanner.classList.add('hidden');
      }
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.dom.combatToast.classList.add('hidden');
      }
    }
  }

  _loop(now) {
    requestAnimationFrame(this._loop);

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
    this.elapsed += dt;

    // Update FPS meter every 0.5s
    this._fpsFrames += 1;
    this._fpsAccum += rawDt;
    if (this._fpsAccum >= 0.5) {
      this._currentFps = Math.round(this._fpsFrames / this._fpsAccum);
      this.dom.fpsCounter.textContent = `${this._currentFps} FPS`;
      this._fpsFrames = 0;
      this._fpsAccum = 0;
    }

    if (this.state === 'menu' || this.state === 'difficulty' || this.state === 'lobby') {
      const angle = this.elapsed * 0.16;
      const radius = 26;
      this.camera.position.set(
        Math.cos(angle) * radius,
        10.5 + Math.sin(this.elapsed * 0.4) * 1.2,
        Math.sin(angle) * radius
      );
      this.camera.lookAt(0, 3.2, 0);
      this.arena.update(dt, this.elapsed, null, null);
    } else if (this.state === 'playing') {
      this.player.update(dt, {
        arena: this.arena,
        effects: this.effects,
        enemies: this.enemyManager.enemies,
        onShotFired: () => {
          this.shotsFired += 1;
          this.dom.crosshair.classList.add('recoil');
          this.recoilUiTimer = 0.09;
          if (this.isMultiplayer) {
            const muzzle = this.weapon.getMuzzleWorldPosition();
            const dir = this.camera.getWorldDirection(new THREE.Vector3());
            this.network.sendPlayerShoot(muzzle, dir);
          }
        },
      });

      if (this.isMultiplayer) {
        this.network.sendPlayerState(
          this.player.position,
          this.player.yaw,
          this.player.pitch,
          this.player.health
        );
        this.remotePlayers.update(dt);
      }

      this.arena.update(
        dt,
        this.elapsed,
        this.player,
        () => {
          const healHp = this.difficulty.pickupHealHealth;
          const healAmmo = this.difficulty.pickupHealAmmo;
          this.player.heal(healHp, healAmmo);
          this.sound.playPickup();
          this.healVignetteTimer = 0.35;
          this._showToast(`REPAIR CELL +${healHp} HP / +${healAmmo} AMMO`, 1.4);
        },
        this.difficulty.pickupCooldown
      );

      this.enemyManager.update(dt, {
        player: this.player,
        effects: this.effects,
        cameraPos: this.camera.position,
        onEnemyFire: (enemy) => {
          const pan = this._computeStereoPan(enemy.position);
          if (enemy.isBoss) this.sound.playBossFire(pan);
          else this.sound.playEnemyFire(pan);
        },
        onBossPhase2: () => {
          this.sound.playBossRage();
          this._showToast('OMEGA-9 TITAN: PHASE II OVERDRIVE!', 2.4);
        },
        onBossSpawn: (boss) => this._onBossSpawn(boss),
        onWaveStart: (wave) => {
          const isBossWave = wave % 3 === 0;
          this._showWaveBanner(wave, isBossWave);
          if (!isBossWave) this.sound.playWaveStart();
          this.score += Math.round(150 * this.difficulty.scoreMult);
        },
      });

      this.effects.update(dt, {
        arena: this.arena,
        enemies: this.enemyManager.enemies,
        player: this.player,
        onEnemyHit: (enemy, damage, hitPoint, dir, isCrit) => {
          this.shotsHit += 1;
          this.score += Math.round((isCrit ? 25 : 15) * this.difficulty.scoreMult);
          const killed = enemy.takeDamage(damage, dir);
          const pan = this._computeStereoPan(hitPoint);
          this.sound.playImpact(true, pan);
          this.sound.playHitmarker(killed, isCrit);

          this.dom.hitmarker.classList.add('active');
          this.dom.hitmarker.classList.toggle('crit', isCrit);
          this.hitmarkerTimer = isCrit ? 0.16 : 0.12;

          if (killed) {
            this.kills += 1;
            this.score += enemy.scoreValue;
            this.effects.spawnExplosion(enemy.getCenterPosition(), enemy.accentColor, enemy.isBoss);
            this.sound.playExplosion(pan, enemy.isBoss);

            if (enemy.isBoss) {
              this.player.heal(35, this.player.maxAmmo);
              this.healVignetteTimer = 0.45;
              this._showToast(`${enemy.displayName} NEUTRALIZED! +${enemy.scoreValue}`, 2.8);
            }
          }
        },
        onPlayerHit: (damage) => {
          const hit = this.player.takeDamage(damage);
          if (hit) {
            this.damageVignetteTimer = 0.35;
            if (!this.player.alive) {
              this._triggerGameOver();
            }
          }
        },
        onWorldHit: (_isEnemy, hitPoint) => {
          this.sound.playImpact(false, this._computeStereoPan(hitPoint));
        },
      });

      this._updateTimers(dt);
      this._updateHud();
    }

    this.renderer.render(this.scene, this.camera);
  }
}
