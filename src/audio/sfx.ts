/**
 * Offline Web Audio API chiptune SFX synthesizer.
 * Lazily creates/resumes AudioContext on first user gesture and respects
 * the user's sound toggle with gentle, non-startling volume levels.
 */
export type SfxKind = 'reward' | 'tap' | 'feed' | 'play' | 'unlock' | 'nap';

export class SoundEffects {
  private ctx: AudioContext | null = null;
  private enabled = true;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  unlock(): void {
    if (!this.enabled || typeof window === 'undefined') {
      return;
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  play(kind: SfxKind): void {
    if (!this.enabled) {
      return;
    }
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    switch (kind) {
      case 'tap':
        this.tone(523.25, now, 0.05, 'triangle', 0.06);
        break;
      case 'reward':
        this.tone(523.25, now, 0.08, 'triangle', 0.09);
        this.tone(659.25, now + 0.07, 0.09, 'triangle', 0.09);
        this.tone(783.99, now + 0.14, 0.14, 'triangle', 0.1);
        break;
      case 'feed':
        this.tone(440, now, 0.07, 'sine', 0.08);
        this.tone(587.33, now + 0.07, 0.1, 'sine', 0.09);
        break;
      case 'play':
        this.tone(587.33, now, 0.06, 'triangle', 0.08);
        this.tone(880, now + 0.06, 0.11, 'triangle', 0.08);
        break;
      case 'unlock':
        this.tone(392, now, 0.08, 'triangle', 0.09);
        this.tone(523.25, now + 0.08, 0.08, 'triangle', 0.09);
        this.tone(659.25, now + 0.16, 0.08, 'triangle', 0.09);
        this.tone(783.99, now + 0.24, 0.18, 'triangle', 0.1);
        break;
      case 'nap':
        this.tone(392, now, 0.12, 'sine', 0.06);
        this.tone(329.63, now + 0.13, 0.18, 'sine', 0.05);
        break;
    }
  }

  private tone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    peakGain: number
  ): void {
    if (!this.ctx) {
      return;
    }
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }
}
