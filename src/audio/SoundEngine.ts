export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private motorGain: GainNode | null = null;
  private motorOsc: OscillatorNode | null = null;

  private muted = false;
  private bgmEnabled = false;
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
        this.bgmTimer = window.setInterval(() => this.tickBgm(), 220);
      }
    } else if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  public isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  private tickBgm(): void {
    if (!this.bgmEnabled || this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;

    // Upbeat arcade major-pentatonic bass + chime arpeggio
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25, 587.33, 659.25];
    const freq = notes[this.bgmStep % notes.length];
    this.bgmStep++;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);

    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.055, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.2);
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
