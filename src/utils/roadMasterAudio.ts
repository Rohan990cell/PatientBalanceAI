/**
 * Road Master — Phase 7 Web Audio Engine & Deduplicated Game Feedback
 *
 * Synthesizes pleasant, non-startling arcade driving audio zero external assets:
 * - Gentle speed-modulated engine hum (smoothly paused/silenced when idle, paused, muted, or disconnected)
 * - Smooth acceleration pitch & harmonic lift cue (cooldown-guarded)
 * - Sparkling gold coin chime
 * - Uplifting checkpoint fanfare
 * - Soft muted thud for obstacle collisions
 * - Warm ascending chord arpeggio on level completion
 *
 * Guarantees:
 * - Strict deduplication per coin, checkpoint, collision, and session completion.
 * - Clean pause/resume gain ramps (no harsh audio clicks).
 * - Immediate stop + AudioContext disposal on exit/unmount.
 */

import { SpeedControlMode } from "./roadMasterControl";

export interface RoadMasterAudioTelemetry {
  isSessionStarted: boolean;
  isSessionComplete: boolean;
  isPaused: boolean;
  isActiveControl: boolean;
  speedKmh: number;
  minSpeedKmh: number;
  maxSpeedKmh: number;
  speedMode: SpeedControlMode | null;
  coinsCollected: number;
  checkpointsPassed: number;
  collisionCount: number;
}

export interface RoadMasterAudioOptions {
  isMuted?: boolean;
  createAudioContext?: () => AudioContext | null;
  nowMs?: () => number;
}

export interface RoadMasterAudioStats {
  engineStarts: number;
  engineStops: number;
  accelCuePlays: number;
  coinPlays: number;
  checkpointPlays: number;
  collisionPlays: number;
  levelCompletePlays: number;
  disposals: number;
}

const ACCEL_CUE_COOLDOWN_MS = 950;
const SFX_MIN_GAP_MS = 55;

function defaultCreateAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    return new AudioCtx();
  } catch {
    return null;
  }
}

export class RoadMasterAudioService {
  private ctx: AudioContext | null = null;
  private createAudioContextFn: () => AudioContext | null;
  private nowMsFn: () => number;
  private isMuted: boolean;
  private isDisposed = false;

  // Continuous gentle engine nodes
  private engineMainOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private isEngineRunning = false;

  // Strict deduplication & cooldown tracking
  private lastCoinsCollected = 0;
  private lastCheckpointsPassed = 0;
  private lastCollisionCount = 0;
  private hasPlayedCompletion = false;
  private lastSpeedMode: SpeedControlMode | null = null;
  private lastAccelCueAtMs = -Infinity;
  private lastSfxAtMs: Record<string, number> = {};

  private stats: RoadMasterAudioStats = {
    engineStarts: 0,
    engineStops: 0,
    accelCuePlays: 0,
    coinPlays: 0,
    checkpointPlays: 0,
    collisionPlays: 0,
    levelCompletePlays: 0,
    disposals: 0,
  };

  constructor(options: RoadMasterAudioOptions = {}) {
    this.isMuted = Boolean(options.isMuted);
    this.createAudioContextFn = options.createAudioContext ?? defaultCreateAudioContext;
    this.nowMsFn =
      options.nowMs ??
      (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  }

  public setMuted(muted: boolean): void {
    this.isMuted = Boolean(muted);
    if (this.isMuted) {
      this.silenceEngine();
    }
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public getIsDisposed(): boolean {
    return this.isDisposed;
  }

  public isEngineActive(): boolean {
    return this.isEngineRunning;
  }

  public getStats(): RoadMasterAudioStats {
    return { ...this.stats };
  }

  public resetSessionTracking(): void {
    this.lastCoinsCollected = 0;
    this.lastCheckpointsPassed = 0;
    this.lastCollisionCount = 0;
    this.hasPlayedCompletion = false;
    this.lastSpeedMode = null;
    this.lastAccelCueAtMs = -Infinity;
    this.lastSfxAtMs = {};
    this.silenceEngine();
  }

  private ensureContext(): AudioContext | null {
    if (this.isDisposed) return null;
    if (!this.ctx) {
      this.ctx = this.createAudioContextFn();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      try {
        const res = this.ctx.resume?.();
        if (res && typeof res.catch === "function") {
          res.catch(() => {});
        }
      } catch {
        // Ignore browser autoplay resume rejection before user gesture
      }
    }
    return this.ctx;
  }

  private ensureEngineNodes(ctx: AudioContext): boolean {
    if (this.engineMainOsc && this.engineSubOsc && this.engineGain && this.engineFilter) {
      return true;
    }

    try {
      const mainOsc = ctx.createOscillator();
      const subOsc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      mainOsc.type = "triangle";
      subOsc.type = "sine";
      mainOsc.frequency.setValueAtTime(64, ctx.currentTime);
      subOsc.frequency.setValueAtTime(32, ctx.currentTime);

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(210, ctx.currentTime);

      gain.gain.setValueAtTime(0.0001, ctx.currentTime);

      mainOsc.connect(filter);
      subOsc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      mainOsc.start(ctx.currentTime);
      subOsc.start(ctx.currentTime);

      this.engineMainOsc = mainOsc;
      this.engineSubOsc = subOsc;
      this.engineFilter = filter;
      this.engineGain = gain;
      this.isEngineRunning = true;
      this.stats.engineStarts += 1;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Updates gentle continuous engine hum smoothly according to speed & active control.
   */
  public updateEngine(
    isRunning: boolean,
    speedKmh: number,
    minSpeedKmh: number = 12,
    maxSpeedKmh: number = 92
  ): void {
    if (this.isDisposed || this.isMuted || !isRunning || speedKmh <= 0.5) {
      this.silenceEngine();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.ensureEngineNodes(ctx)) return;

    try {
      const now = ctx.currentTime;
      const span = Math.max(10, maxSpeedKmh - minSpeedKmh);
      const speedNorm = Math.max(0, Math.min(1, (speedKmh - minSpeedKmh) / span));

      // Gentle low-pitched purr: ~58 Hz idle cruise -> ~98 Hz top speed
      const baseHz = 56 + speedNorm * 42;
      const filterHz = 185 + speedNorm * 145;
      const targetGain = 0.022 + speedNorm * 0.022;

      this.engineMainOsc?.frequency.setTargetAtTime(baseHz, now, 0.08);
      this.engineSubOsc?.frequency.setTargetAtTime(baseHz * 0.5, now, 0.08);
      this.engineFilter?.frequency.setTargetAtTime(filterHz, now, 0.08);
      this.engineGain?.gain.setTargetAtTime(targetGain, now, 0.08);
      this.isEngineRunning = true;
    } catch {
      // Ignore Web Audio scheduling errors
    }
  }

  /**
   * Immediately fades out & silences the engine hum cleanly (used on pause, disconnect, mute, or complete).
   */
  public silenceEngine(): void {
    if (!this.isEngineRunning && !this.engineGain) return;
    if (this.ctx && this.engineGain) {
      try {
        const now = this.ctx.currentTime;
        this.engineGain.gain.cancelScheduledValues?.(now);
        this.engineGain.gain.setTargetAtTime(0.0001, now, 0.03);
      } catch {
        // Ignore ramp error
      }
    }
    this.isEngineRunning = false;
  }

  private stopAndReleaseEngineNodes(): void {
    const hadNodes = Boolean(this.engineMainOsc || this.engineSubOsc);
    for (const osc of [this.engineMainOsc, this.engineSubOsc]) {
      if (osc) {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // Ignore already stopped oscillator
        }
      }
    }
    try {
      this.engineFilter?.disconnect();
      this.engineGain?.disconnect();
    } catch {
      // Ignore disconnect error
    }
    this.engineMainOsc = null;
    this.engineSubOsc = null;
    this.engineFilter = null;
    this.engineGain = null;
    if (this.isEngineRunning || hadNodes) {
      this.stats.engineStops += 1;
    }
    this.isEngineRunning = false;
  }

  private canPlayChannel(channel: string, minGapMs: number = SFX_MIN_GAP_MS): boolean {
    if (this.isDisposed || this.isMuted) return false;
    const now = this.nowMsFn();
    const last = this.lastSfxAtMs[channel] ?? -Infinity;
    if (now - last < minGapMs) return false;
    this.lastSfxAtMs[channel] = now;
    return true;
  }

  /**
   * Smooth soft upward swell cue when actively accelerating forward.
   */
  public playAccelerationCue(): void {
    if (!this.canPlayChannel("accel", ACCEL_CUE_COOLDOWN_MS)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.stats.accelCuePlays += 1;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.24);

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(420, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.045, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.28);
    } catch {
      // Safe fallback
    }
  }

  /**
   * Bright, friendly two-tone gold coin chime.
   */
  public playCoinCollect(): void {
    if (!this.canPlayChannel("coin")) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.stats.coinPlays += 1;
    try {
      const now = ctx.currentTime;
      const notes = [987.77, 1318.51]; // B5 -> E6
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.06;
        const duration = idx === 0 ? 0.09 : 0.22;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.14, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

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
   * Uplifting 3-note fanfare when reaching a highway checkpoint.
   */
  public playCheckpointReached(): void {
    if (!this.canPlayChannel("checkpoint", 200)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.stats.checkpointPlays += 1;
    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.08;
        const duration = idx === notes.length - 1 ? 0.3 : 0.16;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.13, start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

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
   * Soft, non-startling muted bump on vehicle or obstacle contact.
   */
  public playSoftCollision(): void {
    if (!this.canPlayChannel("collision", 180)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.stats.collisionPlays += 1;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(88, now + 0.22);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.26);
    } catch {
      // Safe fallback
    }
  }

  /**
   * Warm celebratory chord arpeggio played once when timed drive completes.
   */
  public playLevelComplete(): void {
    if (!this.canPlayChannel("complete", 300)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.stats.levelCompletePlays += 1;
    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 - E5 - G5 - C6
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.095;
        const duration = idx === notes.length - 1 ? 0.5 : 0.25;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.15, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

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
   * Synchronizes continuous engine sound & strictly deduplicates event SFX against live telemetry.
   * Advancing counters even when muted prevents queued replays if unmuted later.
   */
  public syncFrameState(state: RoadMasterAudioTelemetry): void {
    if (this.isDisposed) return;

    // 1. Update continuous engine sound (stops immediately if idle, paused, complete, muted, or disconnected)
    const shouldRunEngine =
      state.isSessionStarted &&
      !state.isSessionComplete &&
      !state.isPaused &&
      state.isActiveControl;
    this.updateEngine(
      shouldRunEngine,
      state.speedKmh,
      state.minSpeedKmh,
      state.maxSpeedKmh
    );

    // 2. Smooth acceleration transition cue
    if (
      shouldRunEngine &&
      state.speedMode === "ACCELERATING" &&
      this.lastSpeedMode !== "ACCELERATING"
    ) {
      const now = this.nowMsFn();
      if (now - this.lastAccelCueAtMs >= ACCEL_CUE_COOLDOWN_MS) {
        this.lastAccelCueAtMs = now;
        this.playAccelerationCue();
      }
    }
    this.lastSpeedMode = shouldRunEngine ? state.speedMode : null;

    // 3. Strictly deduplicated discrete gameplay sounds
    if (state.isSessionStarted && !state.isPaused && state.isActiveControl) {
      if (state.coinsCollected > this.lastCoinsCollected) {
        this.lastCoinsCollected = state.coinsCollected;
        this.playCoinCollect();
      }
      if (state.checkpointsPassed > this.lastCheckpointsPassed) {
        this.lastCheckpointsPassed = state.checkpointsPassed;
        this.playCheckpointReached();
      }
      if (state.collisionCount > this.lastCollisionCount) {
        this.lastCollisionCount = state.collisionCount;
        this.playSoftCollision();
      }
    }

    // 4. Single level completion celebration trigger
    if (state.isSessionStarted && state.isSessionComplete && !this.hasPlayedCompletion) {
      this.hasPlayedCompletion = true;
      this.silenceEngine();
      this.playLevelComplete();
    }
  }

  /**
   * Immediately stops all engine/SFX playback and closes AudioContext on exit or unmount.
   */
  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.silenceEngine();
    this.stopAndReleaseEngineNodes();
    if (this.ctx) {
      try {
        const res = this.ctx.close?.();
        if (res && typeof res.catch === "function") {
          res.catch(() => {});
        }
      } catch {
        // Ignore close errors
      }
      this.ctx = null;
    }
    this.stats.disposals += 1;
  }
}
