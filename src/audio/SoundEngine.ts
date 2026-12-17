export type BgmMood = 'normal' | 'excited';

// Cheerful 32-step (16th-note) arcade pop patterns
// C major (120 ms / step ≈ 125 BPM): C -> G -> Am -> Em -> F -> C -> Dm -> G
const NORMAL_MELODY: (number | null)[] = [
  523.25, null, 659.25, 783.99, 1046.5, null, 783.99, 659.25,
  587.33, null, 783.99, 987.77, 783.99, null, 659.25, 587.33,
  523.25, 659.25, 880.0, null, 783.99, 659.25, 698.46, 659.25,
  587.33, 659.25, 698.46, 783.99, 880.0, 987.77, 1046.5, null,
];

const NORMAL_BASS: (number | null)[] = [
  130.81, null, 261.63, null, 196.0, null, 293.66, null,
  220.0, null, 329.63, null, 164.81, null, 246.94, null,
  174.61, null, 261.63, null, 130.81, null, 261.63, null,
  146.83, null, 293.66, null, 196.0, null, 392.0, null,
];

const NORMAL_CHORDS: number[][] = [
  [523.25, 659.25, 783.99],
  [587.33, 783.99, 987.77],
  [440.0, 523.25, 659.25],
  [493.88, 659.25, 783.99],
  [440.0, 523.25, 698.46],
  [523.25, 659.25, 783.99],
  [440.0, 587.33, 698.46],
  [493.88, 587.33, 783.99],
];

// Fever 32-step pattern modulated up to D major (94 ms / step ≈ 160 BPM)
const EXCITED_MELODY: (number | null)[] = [
  587.33, 739.99, 880.0, 1174.66, 987.77, 880.0, 739.99, 880.0,
  659.25, 880.0, 1108.73, 1318.51, 1174.66, 1108.73, 880.0, 739.99,
  783.99, 987.77, 1174.66, 1479.98, 1318.51, 1174.66, 987.77, 880.0,
  880.0, 1108.73, 1174.66, 1318.51, 1479.98, null, 1760.0, null,
];

const EXCITED_BASS: (number | null)[] = [
  146.83, 293.66, 146.83, 293.66, 220.0, 440.0, 220.0, 440.0,
  246.94, 493.88, 246.94, 493.88, 185.0, 369.99, 185.0, 369.99,
  196.0, 392.0, 196.0, 392.0, 146.83, 293.66, 146.83, 293.66,
  164.81, 329.63, 164.81, 329.63, 220.0, 440.0, 220.0, 440.0,
];

const EXCITED_CHORDS: number[][] = [
  [587.33, 739.99, 880.0],
  [659.25, 880.0, 1108.73],
  [587.33, 739.99, 987.77],
  [554.37, 739.99, 880.0],
  [587.33, 783.99, 987.77],
  [587.33, 739.99, 880.0],
  [659.25, 783.99, 987.77],
  [659.25, 880.0, 1108.73],
];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private motorGain: GainNode | null = null;
  private motorOsc: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private bgmEnabled = true;
  private bgmMood: BgmMood = 'normal';
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private lastImpactTime = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 1.0;
      this.bgmGain.connect(this.masterGain);

      // Short white-noise buffer for crisp hi-hat ticks
      const bufLen = Math.floor(this.ctx.sampleRate * 0.05);
      this.noiseBuffer = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
      const ch = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        ch[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
      }

      // Continuous stepper motor oscillator (muted until gantry moves)
      this.motorOsc = this.ctx.createOscillator();
      this.motorOsc.type = 'triangle';
      this.motorOsc.frequency.value = 110;

      const motorFilter = this.ctx.createBiquadFilter();
      motorFilter.type = 'lowpass';
      motorFilter.frequency.value = 520;

      this.motorGain = this.ctx.createGain();
      this.motorGain.gain.value = 0;

      this.motorOsc.connect(motorFilter);
      motorFilter.connect(this.motorGain);
      this.motorGain.connect(this.masterGain);
      this.motorOsc.start();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.bgmEnabled && this.bgmTimer === null) {
      this.scheduleNextBgmTick();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.45,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    if (enabled) {
      this.unlock();
      if (this.bgmTimer === null) {
        this.scheduleNextBgmTick();
      }
    } else if (this.bgmTimer !== null) {
      clearTimeout(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  public isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  public setBgmMood(mood: BgmMood, playTransitionCue = false): void {
    if (this.bgmMood === mood) return;
    this.bgmMood = mood;
    this.bgmStep = 0;

    if (playTransitionCue && this.bgmEnabled && !this.muted) {
      if (mood === 'excited') {
        this.playLiftSparkle();
      } else {
        this.playSlipCue();
      }
    }

    if (this.bgmEnabled && this.ctx) {
      if (this.bgmTimer !== null) {
        clearTimeout(this.bgmTimer);
        this.bgmTimer = null;
      }
      this.scheduleNextBgmTick();
    }
  }

  public getBgmMood(): BgmMood {
    return this.bgmMood;
  }

  private scheduleNextBgmTick(): void {
    if (!this.bgmEnabled) return;
    const intervalMs = this.bgmMood === 'excited' ? 94 : 120;
    this.bgmTimer = window.setTimeout(() => {
      this.bgmTimer = null;
      this.tickBgm();
      this.scheduleNextBgmTick();
    }, intervalMs);
  }

  private playTone(
    freq: number,
    type: OscillatorType,
    peakGain: number,
    durationSec: number,
    filterCutoff?: number,
  ): void {
    if (!this.ctx || !this.bgmGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);

    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(peakGain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + durationSec);

    if (filterCutoff !== undefined) {
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(filterCutoff, t);
      osc.connect(filt);
      filt.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(this.bgmGain);
    osc.start(t);
    osc.stop(t + durationSec + 0.015);
  }

  private playKick(gain = 0.14): void {
    if (!this.ctx || !this.bgmGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.08);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g);
    g.connect(this.bgmGain);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  private playHiHat(gain = 0.045): void {
    if (!this.ctx || !this.bgmGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6500, t);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

    src.connect(hp);
    hp.connect(g);
    g.connect(this.bgmGain);
    src.start(t);
  }

  private tickBgm(): void {
    if (!this.bgmEnabled || this.muted || !this.ctx || !this.bgmGain) return;
    if (this.ctx.state !== 'running') return;

    const step = this.bgmStep % 32;
    this.bgmStep++;

    const excited = this.bgmMood === 'excited';
    const melody = excited ? EXCITED_MELODY : NORMAL_MELODY;
    const bass = excited ? EXCITED_BASS : NORMAL_BASS;
    const chords = excited ? EXCITED_CHORDS : NORMAL_CHORDS;

    // 1. Lead melody
    const melFreq = melody[step];
    if (melFreq !== null) {
      if (excited) {
        this.playTone(melFreq, 'square', 0.045, 0.11, 2200);
        this.playTone(melFreq * 1.003, 'triangle', 0.05, 0.12);
      } else {
        this.playTone(melFreq, 'triangle', 0.07, 0.14, 2400);
        this.playTone(melFreq * 2, 'sine', 0.018, 0.09);
      }
    }

    // 2. Bouncy octave bassline
    const bassFreq = bass[step];
    if (bassFreq !== null) {
      this.playTone(bassFreq, 'triangle', excited ? 0.085 : 0.07, excited ? 0.09 : 0.12);
    }

    // 3. Chord off-beats & sparkling fever arpeggio
    const chord = chords[Math.floor(step / 4) % chords.length];
    if (step % 4 === 2) {
      for (const cf of chord) {
        this.playTone(cf, 'sine', excited ? 0.028 : 0.02, 0.09);
      }
    } else if (excited && step % 2 === 1) {
      const arpNote = chord[step % chord.length] * 2;
      this.playTone(arpNote, 'sine', 0.025, 0.075);
    }

    // 4. Arcade beat
    if (step % 4 === 0) {
      this.playKick(excited ? 0.16 : 0.11);
    }
    if (excited ? step % 2 === 1 : step % 4 === 2) {
      this.playHiHat(excited ? 0.05 : 0.032);
    }
  }

  private playLiftSparkle(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    for (const [off, freq] of [
      [0, 1174.66],
      [0.06, 1479.98],
      [0.12, 1760.0],
    ]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + off);
      g.gain.setValueAtTime(0.001, t + off);
      g.gain.exponentialRampToValueAtTime(0.16, t + off + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.14);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + off);
      osc.stop(t + off + 0.16);
    }
  }

  private playSlipCue(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, t);
    osc.frequency.exponentialRampToValueAtTime(280, t + 0.18);
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  public updateMotor(vx: number, vz: number, vy: number): void {
    if (!this.ctx || !this.motorGain || !this.motorOsc) return;
    const speedXZ = Math.hypot(vx, vz);
    const speedY = Math.abs(vy);
    const activity = Math.min(1, speedXZ / 0.34 + speedY / 0.28);

    const t = this.ctx.currentTime;
    const targetGain = activity > 0.05 ? 0.075 * activity : 0;
    const targetFreq = speedY > 0.05 ? 165 : 105 + speedXZ * 130;

    this.motorGain.gain.setTargetAtTime(targetGain, t, 0.04);
    this.motorOsc.frequency.setTargetAtTime(targetFreq, t, 0.04);
  }

  public playCoin(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    for (const [offset, freq] of [
      [0, 1568],
      [0.07, 2093],
    ]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + offset);
      g.gain.setValueAtTime(0.001, t + offset);
      g.gain.exponentialRampToValueAtTime(0.26, t + offset + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.22);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + offset);
      osc.stop(t + offset + 0.24);
    }
  }

  public playClawClick(closing: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(closing ? 340 : 480, t);
    osc.frequency.exponentialRampToValueAtTime(closing ? 140 : 260, t + 0.07);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  public playTopStopBump(): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.11);
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  public playImpact(intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = performance.now();
    if (now - this.lastImpactTime < 75) return;
    this.lastImpactTime = now;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 + intensity * 70, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.09);

    g.gain.setValueAtTime(Math.max(0.02, intensity * 0.18), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  public playWinFanfare(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;

    if (this.bgmGain) {
      this.bgmGain.gain.cancelScheduledValues(t);
      this.bgmGain.gain.setValueAtTime(this.bgmGain.gain.value, t);
      this.bgmGain.gain.linearRampToValueAtTime(0.22, t + 0.05);
      this.bgmGain.gain.setValueAtTime(0.22, t + 0.95);
      this.bgmGain.gain.linearRampToValueAtTime(1.0, t + 1.35);
    }

    const melody = [
      [0.0, 523.25, 0.14],
      [0.11, 659.25, 0.14],
      [0.22, 783.99, 0.14],
      [0.34, 1046.5, 0.28],
      [0.52, 783.99, 0.12],
      [0.64, 1046.5, 0.45],
    ];
    for (const [offset, freq, dur] of melody) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + offset);
      g.gain.setValueAtTime(0.001, t + offset);
      g.gain.exponentialRampToValueAtTime(0.28, t + offset + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + offset + dur);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + offset);
      osc.stop(t + offset + dur + 0.02);
    }
  }
}
