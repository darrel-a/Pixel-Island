/**
 * Offline Web Audio API 32-bit GBA chiptune SFX synthesizer.
 * Lazily creates/resumes AudioContext on first user gesture (re-triggering queued first-tap sounds
 * cleanly once resumed) and respects the user's sound mute toggle with gentle volume levels.
 */
export type SfxKind = 'reward' | 'tap' | 'feed' | 'play' | 'unlock' | 'nap' | 'chest' | 'pop';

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
    if (!this.ctx) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        if (this.enabled && this.ctx?.state === 'running') {
          this.schedule(kind);
        }
      });
      return;
    }
    if (this.ctx.state !== 'running') {
      return;
    }
    this.schedule(kind);
  }

  private schedule(kind: SfxKind): void {
    if (!this.ctx) {
      return;
    }
    const now = this.ctx.currentTime;
    switch (kind) {
      case 'tap':
        this.tone(523.25, now, 0.045, 'square', 0.045);
        break;
      case 'pop':
        this.tone(659.25, now, 0.045, 'triangle', 0.07);
        this.tone(880, now + 0.04, 0.07, 'triangle', 0.07);
        break;
      case 'reward':
        this.tone(523.25, now, 0.075, 'square', 0.06);
        this.tone(659.25, now + 0.065, 0.085, 'square', 0.065);
        this.tone(783.99, now + 0.135, 0.13, 'triangle', 0.09);
        break;
      case 'chest':
        // Classic GBA treasure chest open arpeggio (C5 -> E5 -> G5 -> C6)
        this.tone(523.25, now, 0.07, 'square', 0.065);
        this.tone(659.25, now + 0.065, 0.07, 'square', 0.07);
        this.tone(783.99, now + 0.13, 0.07, 'square', 0.075);
        this.tone(1046.5, now + 0.2, 0.22, 'triangle', 0.1);
        this.tone(523.25, now + 0.2, 0.22, 'sine', 0.06);
        break;
      case 'feed':
        this.tone(440, now, 0.065, 'sine', 0.08);
        this.tone(587.33, now + 0.065, 0.1, 'triangle', 0.085);
        break;
      case 'play':
        this.tone(587.33, now, 0.06, 'triangle', 0.08);
        this.tone(880, now + 0.055, 0.11, 'triangle', 0.08);
        break;
      case 'unlock':
        this.tone(392, now, 0.08, 'square', 0.06);
        this.tone(523.25, now + 0.08, 0.08, 'square', 0.065);
        this.tone(659.25, now + 0.16, 0.08, 'square', 0.07);
        this.tone(783.99, now + 0.24, 0.18, 'triangle', 0.095);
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
    gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }
}
