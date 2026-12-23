/**
 * Fruit Catcher — Real-Time Basket Control & COP Mapping
 *
 * PHASE 3:
 * - Connects basket horizontal movement directly to real Wii Balance Board COP X telemetry.
 * - Preserves centralized `mapCopToBoard` coordinate convention (-1.0 = LEFT, 0.0 = CENTER, +1.0 = RIGHT).
 * - Provides configurable sensitivity, continuous neutral deadzone around centre,
 *   frame-rate-independent smoothing, anti-jump velocity clamping, and strict playfield boundaries.
 * - Enforces hardware safety: pauses on disconnect, unloaded board, or invalid/non-finite readings,
 *   never substituting fake or simulated COP values.
 */

import { mapCopToBoard } from "./copMapping";

export const DEFAULT_MIN_BASKET_PERCENT = 9.0;
export const DEFAULT_MAX_BASKET_PERCENT = 91.0;
export const DEFAULT_BASKET_NEUTRAL_DEADZONE = 0.04; // ~4% lateral shift (~8.9 mm)
export const DEFAULT_BASKET_SENSITIVITY = 1.4; // Comfortably reaches edges without unsafe 100% single-leg lean
export const DEFAULT_SMOOTHING_TAU_SEC = 0.085; // Responsive yet smooth (85 ms time constant)
export const DEFAULT_MAX_SPEED_PERCENT_PER_SEC = 180.0; // Prevents sudden jumps on reconnect/spikes
export const MIN_ACTIVE_BOARD_WEIGHT_KG = 2.0; // Matches Rust UNLOADED_THRESHOLD_KG (2.0 kg)
export const MAX_FRAME_DT_MS = 60.0; // Cap delta-time so pause/focus/reconnect never jumps

export type BasketControlPauseReason =
  | "none"
  | "user-paused"
  | "disconnected"
  | "unloaded"
  | "invalid-reading";

export type LateralDirectionLabel = "LEFT" | "CENTER" | "RIGHT";

export interface BasketControlConfig {
  /** Multiplier applied to normalized copX outside deadzone (clamped [0.6, 2.5]). */
  sensitivity: number;
  /** Neutral deadzone radius around 0.0 in normalized COP units (clamped [0.0, 0.2]). */
  neutralDeadzone: number;
  /** Minimum horizontal basket center position in % (keeps basket inside left wall). */
  minBoundaryPercent: number;
  /** Maximum horizontal basket center position in % (keeps basket inside right wall). */
  maxBoundaryPercent: number;
  /** Smoothing time constant in seconds (higher = smoother, lower = snappier). */
  smoothingTauSec: number;
  /** Maximum travel speed in %/s to eliminate sudden single-frame jumps. */
  maxSpeedPercentPerSec: number;
}

export const DEFAULT_BASKET_CONFIG: BasketControlConfig = {
  sensitivity: DEFAULT_BASKET_SENSITIVITY,
  neutralDeadzone: DEFAULT_BASKET_NEUTRAL_DEADZONE,
  minBoundaryPercent: DEFAULT_MIN_BASKET_PERCENT,
  maxBoundaryPercent: DEFAULT_MAX_BASKET_PERCENT,
  smoothingTauSec: DEFAULT_SMOOTHING_TAU_SEC,
  maxSpeedPercentPerSec: DEFAULT_MAX_SPEED_PERCENT_PER_SEC,
};

export interface BasketCopSample {
  copX: number | null | undefined;
  copXMm?: number | null | undefined;
  totalWeight: number | null | undefined;
  isConnected: boolean;
}

export interface BasketControlSnapshot {
  /** Current smoothed basket horizontal center in arena % [minBoundary, maxBoundary]. */
  positionPercent: number;
  /** Raw unsmoothed target % derived directly from current valid COP X (null when unavailable). */
  targetPercent: number | null;
  /** Whether real hardware telemetry is actively driving the basket. */
  isActiveControl: boolean;
  /** Reason control is currently held/paused, or "none". */
  pauseReason: BasketControlPauseReason;
  /** Validated physical copX used for movement (null if disconnected/invalid/unloaded). */
  validCopX: number | null;
  /** Validated physical copX in mm (null if unavailable). */
  validCopXMm: number | null;
  /** Lateral weight shift indicator (null when no live valid reading). */
  direction: LateralDirectionLabel | null;
}

/**
 * Validates that a hardware reading contains real, finite COP X and active patient/test load.
 * Never fabricates or substitutes simulated values when hardware is disconnected or empty.
 */
export function validateRealCopSample(sample: BasketCopSample): {
  isValid: boolean;
  reason: BasketControlPauseReason;
  copX: number | null;
  copXMm: number | null;
} {
  if (!sample.isConnected) {
    return { isValid: false, reason: "disconnected", copX: null, copXMm: null };
  }

  if (
    typeof sample.copX !== "number" ||
    !Number.isFinite(sample.copX) ||
    typeof sample.totalWeight !== "number" ||
    !Number.isFinite(sample.totalWeight)
  ) {
    return { isValid: false, reason: "invalid-reading", copX: null, copXMm: null };
  }

  // Reject unloaded board (Rust zeros empty board <= 2.0 kg to copX = 0)
  if (sample.totalWeight <= MIN_ACTIVE_BOARD_WEIGHT_KG) {
    return { isValid: false, reason: "unloaded", copX: null, copXMm: null };
  }

  const clampedCopX = Math.max(-1.0, Math.min(1.0, sample.copX));
  const copXMm =
    typeof sample.copXMm === "number" && Number.isFinite(sample.copXMm)
      ? sample.copXMm
      : null;

  return {
    isValid: true,
    reason: "none",
    copX: clampedCopX,
    copXMm,
  };
}

/**
 * Computes bounded target X percentage from a valid normalized `copX` [-1.0, +1.0],
 * applying neutral deadzone, configurable sensitivity, existing `mapCopToBoard` mapping,
 * and playfield boundary clamping.
 */
export function mapCopXToBasketTargetPercent(
  copX: number,
  config: Partial<BasketControlConfig> = {}
): {
  targetPercent: number;
  scaledCopX: number;
  direction: LateralDirectionLabel;
} {
  const sensitivity = Math.max(
    0.6,
    Math.min(2.5, config.sensitivity ?? DEFAULT_BASKET_SENSITIVITY)
  );
  const deadzone = Math.max(
    0.0,
    Math.min(0.2, config.neutralDeadzone ?? DEFAULT_BASKET_NEUTRAL_DEADZONE)
  );
  const minBound = Math.max(
    0.0,
    Math.min(45.0, config.minBoundaryPercent ?? DEFAULT_MIN_BASKET_PERCENT)
  );
  const maxBound = Math.max(
    55.0,
    Math.min(100.0, config.maxBoundaryPercent ?? DEFAULT_MAX_BASKET_PERCENT)
  );

  const clampedRaw = Math.max(-1.0, Math.min(1.0, copX));
  const absX = Math.abs(clampedRaw);

  // Continuous neutral zone ramp (avoids step jump when exiting deadzone)
  let shapedNormX = 0.0;
  let direction: LateralDirectionLabel = "CENTER";

  if (absX > deadzone && deadzone < 0.99) {
    const sign = clampedRaw < 0 ? -1.0 : 1.0;
    const ramp = (absX - deadzone) / (1.0 - deadzone);
    shapedNormX = Math.max(-1.0, Math.min(1.0, sign * ramp * sensitivity));
    direction = sign < 0 ? "LEFT" : "RIGHT";
  }

  // Preserve centralized physical-to-screen mapping: xPercent = 50 + clampedX * 50
  const boardCoords = mapCopToBoard(shapedNormX, 0.0);

  // Map [0%, 100%] cleanly inside [minBound%, maxBound%] while keeping 50% at exact center
  const targetPercent =
    minBound + (boardCoords.xPercent / 100.0) * (maxBound - minBound);

  return {
    targetPercent: Math.max(minBound, Math.min(maxBound, targetPercent)),
    scaledCopX: boardCoords.clampedX,
    direction,
  };
}

/**
 * Frame-by-frame smooth basket movement controller.
 * Keeps basket safely paused on disconnect/unloaded/invalid data and prevents jumps on resume.
 */
export class BasketControlEngine {
  private positionPercent: number = 50.0;
  private lastTimestampMs: number | null = null;
  private wasHoldingOrPaused: boolean = true;
  private config: BasketControlConfig;

  constructor(config: Partial<BasketControlConfig> = {}) {
    this.config = { ...DEFAULT_BASKET_CONFIG, ...config };
  }

  public updateConfig(partial: Partial<BasketControlConfig>): void {
    this.config = { ...this.config, ...partial };
    this.positionPercent = Math.max(
      this.config.minBoundaryPercent,
      Math.min(this.config.maxBoundaryPercent, this.positionPercent)
    );
  }

  public getConfig(): BasketControlConfig {
    return { ...this.config };
  }

  public getPositionPercent(): number {
    return this.positionPercent;
  }

  public reset(): void {
    this.positionPercent = 50.0;
    this.lastTimestampMs = null;
    this.wasHoldingOrPaused = true;
  }

  /**
   * Advances basket position smoothly using real COP telemetry and elapsed time.
   * When paused, disconnected, unloaded, or receiving invalid data, position freezes safely.
   */
  public update(
    sample: BasketCopSample,
    nowMs: number,
    isUserPaused: boolean
  ): BasketControlSnapshot {
    if (isUserPaused) {
      this.wasHoldingOrPaused = true;
      this.lastTimestampMs = nowMs;
      return {
        positionPercent: this.positionPercent,
        targetPercent: null,
        isActiveControl: false,
        pauseReason: "user-paused",
        validCopX: null,
        validCopXMm: null,
        direction: null,
      };
    }

    const validation = validateRealCopSample(sample);
    if (!validation.isValid || validation.copX === null) {
      this.wasHoldingOrPaused = true;
      this.lastTimestampMs = nowMs;
      return {
        positionPercent: this.positionPercent,
        targetPercent: null,
        isActiveControl: false,
        pauseReason: validation.reason,
        validCopX: null,
        validCopXMm: null,
        direction: null,
      };
    }

    const mapped = mapCopXToBasketTargetPercent(validation.copX, this.config);

    // On first valid frame or right after reconnection/resume, zero dt so basket never jumps
    let dtMs = 0;
    if (!this.wasHoldingOrPaused && this.lastTimestampMs !== null) {
      dtMs = Math.max(0, Math.min(MAX_FRAME_DT_MS, nowMs - this.lastTimestampMs));
    }
    this.wasHoldingOrPaused = false;
    this.lastTimestampMs = nowMs;

    if (dtMs > 0) {
      const dtSec = dtMs / 1000.0;
      const tau = Math.max(0.01, this.config.smoothingTauSec);
      const alpha = 1.0 - Math.exp(-dtSec / tau);

      const desiredDelta = (mapped.targetPercent - this.positionPercent) * alpha;
      const maxStep = this.config.maxSpeedPercentPerSec * dtSec;
      const clampedDelta = Math.max(-maxStep, Math.min(maxStep, desiredDelta));

      this.positionPercent = Math.max(
        this.config.minBoundaryPercent,
        Math.min(this.config.maxBoundaryPercent, this.positionPercent + clampedDelta)
      );
    }

    return {
      positionPercent: this.positionPercent,
      targetPercent: mapped.targetPercent,
      isActiveControl: true,
      pauseReason: "none",
      validCopX: validation.copX,
      validCopXMm: validation.copXMm,
      direction: mapped.direction,
    };
  }
}
