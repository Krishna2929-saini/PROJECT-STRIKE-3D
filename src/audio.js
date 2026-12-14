/**
 * Procedural Web Audio synthesizer for PROJECT STRIKE 3D V2.0.
 * Features master dynamics compression, 3D stereo panning, layered plasma SFX,
 * boss alarms, and subtle cyber-arena ambience.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.muted = false;
    this.noiseBuffer = null;
    this.ambientOsc = null;
    this.ambientGain = null;
  }

  ensureContext() {
    if (this.muted) return false;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.18;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.5;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  _createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 1.2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _connectPanned(node, pan = 0) {
    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.02) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.95, Math.min(0.95, pan));
      node.connect(panner);
      panner.connect(this.compressor);
    } else {
      node.connect(this.compressor);
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.02);
    }
    if (muted) {
      this.stopAmbient();
    }
  }

  isMuted() {
    return this.muted;
  }

  startAmbient() {
    if (!this.ensureContext() || this.ambientOsc) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(52, now);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(140, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.8);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);

    this.ambientOsc = osc;
    this.ambientGain = gain;
  }

  stopAmbient() {
    if (this.ambientOsc && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        this.ambientGain.gain.setTargetAtTime(0.0001, now, 0.1);
        this.ambientOsc.stop(now + 0.25);
      } catch {
        // Ignore already stopped oscillator
      }
      this.ambientOsc = null;
      this.ambientGain = null;
    }
  }

  playShoot() {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;

    // Layer 1: High-energy plasma sweep
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(145, now + 0.14);

    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(4200, now);
    filter.frequency.exponentialRampToValueAtTime(380, now + 0.14);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.16);

    // Layer 2: Sub-kick thump
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(190, now);
    sub.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    subGain.gain.setValueAtTime(0.26, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    sub.connect(subGain);
    subGain.connect(this.compressor);
    sub.start(now);
    sub.stop(now + 0.11);

    // Layer 3: Crisp mechanical bolt snap
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const nFilter = this.ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(2400, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.16, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    noise.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(this.compressor);
    noise.start(now);
    noise.stop(now + 0.065);
  }

  playEmptyClick() {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.035);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  playReload() {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;

    // 1. Eject latch
    const osc1 = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(460, now);
    osc1.frequency.exponentialRampToValueAtTime(190, now + 0.09);
    g1.gain.setValueAtTime(0.18, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc1.connect(g1);
    g1.connect(this.compressor);
    osc1.start(now);
    osc1.stop(now + 0.11);

    // 2. Plasma capacitor recharge whine
    const osc2 = this.ctx.createOscillator();
    const g2 = this.ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(220, now + 0.18);
    osc2.frequency.exponentialRampToValueAtTime(880, now + 0.85);
    g2.gain.setValueAtTime(0.001, now + 0.18);
    g2.gain.linearRampToValueAtTime(0.14, now + 0.45);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
    osc2.connect(g2);
    g2.connect(this.compressor);
    osc2.start(now + 0.18);
    osc2.stop(now + 0.9);

    // 3. Magnetic lock-in click
    const osc3 = this.ctx.createOscillator();
    const g3 = this.ctx.createGain();
    osc3.type = 'square';
    osc3.frequency.setValueAtTime(720, now + 0.92);
    osc3.frequency.exponentialRampToValueAtTime(1120, now + 0.98);
    g3.gain.setValueAtTime(0.14, now + 0.92);
    g3.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    osc3.connect(g3);
    g3.connect(this.compressor);
    osc3.start(now + 0.92);
    osc3.stop(now + 1.02);
  }

  playImpact(isEnemy = false, pan = 0) {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isEnemy ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isEnemy ? 680 : 360, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.085);
    gain.gain.setValueAtTime(isEnemy ? 0.16 : 0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    this._connectPanned(gain, pan);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playHitmarker(isKill = false, isCrit = false) {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const freqs = isKill ? [1080, 1560] : isCrit ? [1420] : [920];
    freqs.forEach((f, idx) => {
      const start = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isCrit ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, start);
      gain.gain.setValueAtTime(isCrit ? 0.22 : 0.17, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.06);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(start);
      osc.stop(start + 0.065);
    });
  }

  playEnemyFire(pan = 0) {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.12);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    this._connectPanned(gain, pan);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playBossFire(pan = 0) {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.22);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    this._connectPanned(gain, pan);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playPlayerHit() {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(44, now + 0.24);
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playExplosion(pan = 0, isBoss = false) {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const dur = isBoss ? 0.85 : 0.38;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isBoss ? 115 : 145, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + dur);
    gain.gain.setValueAtTime(isBoss ? 0.5 : 0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.04);
    osc.connect(gain);
    this._connectPanned(gain, pan);
    osc.start(now);
    osc.stop(now + dur + 0.06);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isBoss ? 1900 : 1500, now);
    filter.frequency.exponentialRampToValueAtTime(110, now + dur);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(isBoss ? 0.38 : 0.26, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.04);

    noise.connect(filter);
    filter.connect(nGain);
    this._connectPanned(nGain, pan);
    noise.start(now);
    noise.stop(now + dur + 0.06);
  }

  playJump() {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.12);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playPickup() {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const start = now + i * 0.05;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.13, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  }

  playWaveStart() {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    [220, 330, 440].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.07);
      gain.gain.setValueAtTime(0.12, now + i * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.42);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.45);
    });
  }

  playBossSpawn() {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    // Deep dread horn + warning pulse
    [0, 0.34].forEach((offset) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(110, now + offset);
      osc.frequency.linearRampToValueAtTime(82, now + offset + 0.28);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, now + offset);

      gain.gain.setValueAtTime(0.24, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.3);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor);
      osc.start(now + offset);
      osc.stop(now + offset + 0.32);
    });
  }

  playBossRage() {
    if (!this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.55);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.62);
  }
}
