/**
 * Fruit Catcher — Pleasant, Non-Startling Web Audio Engine
 *
 * PHASE 5:
 * - Cheerful fruit-catching chime (subtle harmonic lift with catch streak).
 * - Gentle, non-startling wooden low tone when catching a rotten fruit.
 * - Soft sparkle chime when unlocking stars/achievements.
 * - Warm ascending chord arpeggio on level completion.
 * - Zero external asset / network dependencies (works offline in Tauri & browser).
 */

export class FruitCatcherAudioService {
  private ctx: AudioContext | null = null;
  private isMuted: boolean = false;
  private isAmbienceEnabled: boolean = true;
  private isAmbienceRequested: boolean = false;
  private ambienceNodes: {
    source: AudioBufferSourceNode;
    filter: BiquadFilterNode;
    lfo: OscillatorNode;
    lfoGain: GainNode;
    masterGain: GainNode;
  } | null = null;

  constructor(isMuted: boolean = false, isAmbienceEnabled: boolean = true) {
    this.isMuted = isMuted;
    this.isAmbienceEnabled = isAmbienceEnabled;
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.syncAmbiencePlayback();
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public setAmbienceEnabled(enabled: boolean): void {
    this.isAmbienceEnabled = enabled;
    this.syncAmbiencePlayback();
  }

  public getIsAmbienceEnabled(): boolean {
    return this.isAmbienceEnabled;
  }

  public setAmbienceActive(active: boolean): void {
    this.isAmbienceRequested = active;
    this.syncAmbiencePlayback();
  }

  public isAmbiencePlaying(): boolean {
    return Boolean(
      this.ambienceNodes && this.isAmbienceRequested && !this.isMuted && this.isAmbienceEnabled
    );
  }

  private syncAmbiencePlayback(): void {
    const shouldPlay =
      this.isAmbienceRequested && !this.isMuted && this.isAmbienceEnabled;
    if (shouldPlay) {
      this.startGentleBreezeAmbience();
    } else {
      this.stopGentleBreezeAmbience();
    }
  }

  private startGentleBreezeAmbience(): void {
    if (this.ambienceNodes || typeof window === "undefined") return;
    const ctx = this.getContext();
    if (!ctx || typeof ctx.createBuffer !== "function" || typeof ctx.createBiquadFilter !== "function") {
      return;
    }

    try {
      // Synthesize a seamless 3-second warm pink-noise breeze buffer offline once
      const durationSec = 3;
      const sampleRate = ctx.sampleRate || 44100;
      const frameCount = Math.max(1, Math.floor(sampleRate * durationSec));
      const buffer = ctx.createBuffer(1, frameCount, sampleRate);
      const data = buffer.getChannelData(0);

      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < frameCount; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
        b6 = white * 0.115926;
      }

      // Smooth crossfade loop seam over the final 256 samples to avoid clicks
      const fadeSamples = Math.min(256, Math.floor(frameCount / 4));
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const tailIdx = frameCount - fadeSamples + i;
        data[i] = data[i] * t + data[tailIdx] * (1 - t);
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(340, ctx.currentTime);
      filter.Q.setValueAtTime(0.75, ctx.currentTime);

      // Slow organic 9s breeze swell modulation (non-startling natural air drift)
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(0.11, ctx.currentTime);

      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(95, ctx.currentTime);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      masterGain.gain.linearRampToValueAtTime(0.032, ctx.currentTime + 0.5);

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      source.connect(filter);
      filter.connect(masterGain);
      masterGain.connect(ctx.destination);

      source.start();
      lfo.start();
      this.ambienceNodes = { source, filter, lfo, lfoGain, masterGain };
    } catch {
      this.stopGentleBreezeAmbience();
    }
  }

  private stopGentleBreezeAmbience(): void {
    const nodes = this.ambienceNodes;
    if (!nodes) return;
    this.ambienceNodes = null;

    try {
      const ctx = this.ctx;
      const stopAt = ctx ? ctx.currentTime + 0.2 : 0;
      if (ctx) {
        nodes.masterGain.gain.cancelScheduledValues(ctx.currentTime);
        nodes.masterGain.gain.setValueAtTime(
          Math.max(0.0001, nodes.masterGain.gain.value),
          ctx.currentTime
        );
        nodes.masterGain.gain.linearRampToValueAtTime(0.0001, stopAt);
      }
      nodes.source.stop(stopAt + 0.02);
      nodes.lfo.stop(stopAt + 0.02);
    } catch {
      try {
        nodes.source.stop();
        nodes.lfo.stop();
      } catch {
        // ignore stop errors on teardown
      }
    }
  }

  /**
   * Lazily initializes or resumes AudioContext upon user gesture.
   */
  public getContext(): AudioContext | null {
    if (typeof window === "undefined") return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }

    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  /**
   * Light, pleasant chime played when a fresh fruit is caught.
   */
  public playFruitCatch(streak: number = 1): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      // Gentle pentatonic pitch lift across streak steps (capped safely so never shrill)
      const stepOffset = Math.min(6, Math.max(0, streak - 1)) * 28;
      const baseFreq = 523.25 + stepOffset; // Starting around C5

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.32, now + 0.09);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.2);

      // Soft warm overtone
      const chime = ctx.createOscillator();
      const chimeGain = ctx.createGain();
      chime.type = "triangle";
      chime.frequency.setValueAtTime(baseFreq * 1.5, now + 0.025);

      chimeGain.gain.setValueAtTime(0.001, now + 0.025);
      chimeGain.gain.linearRampToValueAtTime(0.08, now + 0.04);
      chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

      chime.connect(chimeGain);
      chimeGain.connect(ctx.destination);

      chime.start(now + 0.025);
      chime.stop(now + 0.2);
    } catch {
      // Safe fallback if audio device is unavailable
    }
  }

  /**
   * Gentle, non-startling warning tone when catching a bomb / hazard.
   */
  public playRottenWarning(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(145, now + 0.24);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.13, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.3);
    } catch {
      // Safe fallback
    }
  }

  /**
   * Distinct yet non-startling low two-tone alert played on third bomb Game Over.
   */
  public playGameOverBomb(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const tones = [196.0, 130.81]; // G3 -> C3 gentle descending thud
      tones.forEach((freq, idx) => {
        const start = now + idx * 0.14;
        const duration = idx === 0 ? 0.18 : 0.34;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.85, start + duration);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.15, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + duration + 0.02);
      });
    } catch {
      // Safe fallback
    }
  }

  /**
   * Subtle sparkle sound when an achievement badge or star milestone unlocks.
   */
  public playAchievementSparkle(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const notes = [659.25, 880.0]; // E5 -> A5
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.075;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.11, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + 0.24);
      });
    } catch {
      // Safe fallback
    }
  }

  /**
   * Pleasant ascending chord arpeggio played when a level completes.
   */
  public playLevelComplete(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 - E5 - G5 - C6
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.09;
        const duration = idx === notes.length - 1 ? 0.48 : 0.24;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.15, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + duration + 0.02);
      });
    } catch {
      // Safe fallback
    }
  }

  /**
   * Clean up AudioContext and environmental ambience nodes cleanly on unmount.
   */
  public dispose(): void {
    this.isAmbienceRequested = false;
    this.stopGentleBreezeAmbience();
    if (this.ctx) {
      try {
        this.ctx.close();
      } catch {
        // ignore close errors
      }
      this.ctx = null;
    }
  }
}
