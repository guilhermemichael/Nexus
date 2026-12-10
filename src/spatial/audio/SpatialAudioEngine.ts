export class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private muted = true; // Silenciado por padrão até interação explícita do usuário

  isMuted(): boolean {
    return this.muted;
  }

  ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined' || typeof AudioContext === 'undefined') {
      return null;
    }
    if (!this.ctx) {
      this.ctx = new AudioContext();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted && this.humGain && this.ctx) {
      this.humGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  playPing(freqHz = 440, durationSec = 0.12, gainPeak = 0.05): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqHz, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationSec + 0.02);
  }

  updateEnergyHum(intensity01: number, scaleFactor: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.humOsc || !this.humGain) {
      this.humOsc = ctx.createOscillator();
      this.humGain = ctx.createGain();
      this.humOsc.type = 'triangle';
      this.humGain.gain.value = 0;
      this.humOsc.connect(this.humGain).connect(ctx.destination);
      this.humOsc.start();
    }
    const targetFreq =
      72 + Math.max(0, Math.min(1, intensity01)) * 140 + (1 / Math.max(0.4, scaleFactor)) * 35;
    const targetGain = Math.max(0, Math.min(0.08, intensity01 * 0.065));
    this.humOsc.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.06);
    this.humGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.08);
  }

  stopEnergyHum(): void {
    if (this.humGain && this.ctx) {
      this.humGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  dispose(): void {
    try {
      this.humOsc?.stop();
    } catch {
      // ignora
    }
    this.humOsc = null;
    this.humGain = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export class SpatialAudioEngine {
  readonly procedural = new ProceduralSoundEngine();

  isMuted(): boolean {
    return this.procedural.isMuted();
  }

  setMuted(muted: boolean): void {
    this.procedural.setMuted(muted);
  }

  dispose(): void {
    this.procedural.dispose();
  }
}
