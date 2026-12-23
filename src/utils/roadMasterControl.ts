/**
 * Road Master — Phase 3 Four-Direction COP Control & Hardware Safety
 *
 * Connects Road Master lane switching and speed modulation directly to real
 * Wii Balance Board telemetry via centralized `mapCopToBoard`:
 * - copX: -1.0 = LEFT, 0.0 = CENTER, +1.0 = RIGHT
 * - copY: -1.0 = BACK / POSTERIOR, 0.0 = CENTER, +1.0 = FRONT / ANTERIOR
 *
 * Key guarantees:
 * - Discrete single-lane transitions with neutral-zone hysteresis, dwell debounce,
 *   and cooldown to prevent repeated lane switching from sensor noise.
 * - Returning to center maintains the current occupied lane.
 * - Smooth forward/backward speed modulation with configurable min/cruise/max speeds
 *   (strictly non-negative).
 * - Simultaneous diagonal control (speed modulation while changing lanes).
 * - Strict hardware safety: real readings only (rejects simulated, disconnected,
 *   unloaded <= 2.0 kg, or non-finite/corrupt readings), pauses safely on disconnect,
 *   and resumes without jumps only after valid real readings return.
 */

import { mapCopToBoard } from "./copMapping";
import {
  alignCarToLane,
  clampCarRoadU,
  DEFAULT_PHASE2_LANE,
  getLaneCenterRoadU,
  LANE_LABELS,
  RoadLaneIndex,
  RoadMasterEnvironmentState,
} from "./roadMasterEnvironment";

export const DEFAULT_MIN_SPEED_KMH = 15.0;
export const DEFAULT_CRUISE_SPEED_KMH = 42.0;
export const DEFAULT_MAX_SPEED_KMH = 82.0;

export const DEFAULT_LANE_TRIGGER_THRESHOLD = 0.22;
export const DEFAULT_LATERAL_NEUTRAL_ZONE = 0.1;
export const DEFAULT_LANE_DWELL_MS = 45;
export const DEFAULT_LANE_COOLDOWN_MS = 320;
export const DEFAULT_LANE_SMOOTHING_TAU_SEC = 0.085;
export const DEFAULT_MAX_CAR_LATERAL_U_PER_SEC = 4.2;

export const DEFAULT_SPEED_NEUTRAL_ZONE = 0.09;
/** Strict minimum longitudinal deadzone floor to avoid accidental braking/throttle from sensor noise. */
export const MIN_SPEED_NEUTRAL_ZONE = 0.04;
export const DEFAULT_SPEED_SENSITIVITY = 1.35;
export const DEFAULT_BRAKING_SENSITIVITY = 1.35;
export const DEFAULT_SPEED_SMOOTHING_TAU_SEC = 0.22;
export const DEFAULT_MAX_SPEED_DELTA_KMH_PER_SEC = 58.0;
export const DEFAULT_MAX_BRAKING_STRENGTH_KMH_PER_SEC = 54.0;
/** Safe rehabilitation full-effort forward/backward COP Y displacement (well inside extreme lean limits). */
export const SAFE_FULL_LONGITUDINAL_LEAN_Y = 0.48;
export const LONGITUDINAL_RESPONSE_EXPONENT = 1.15;

export const MIN_ACTIVE_BOARD_WEIGHT_KG = 2.0;
export const MAX_CONTROL_DT_MS = 60.0;

export type RoadControlPauseReason =
  | "none"
  | "user-paused"
  | "disconnected"
  | "simulated-rejected"
  | "unloaded"
  | "invalid-reading";

export type SpeedControlMode = "ACCELERATING" | "CRUISE" | "BRAKING";
export type LateralPostureZone = "LEFT" | "NEUTRAL" | "RIGHT";
export type LateralTriggerLatch = "ARMED" | "LOCKED_LEFT" | "LOCKED_RIGHT";

export interface RoadMasterControlConfig {
  /** Minimum active driving speed (km/h, strictly >= 0). */
  minSpeedKmh: number;
  /** Comfortable steady speed when leaning near center (km/h). */
  cruiseSpeedKmh: number;
  /** Maximum forward driving speed (km/h). */
  maxSpeedKmh: number;
  /** Normalized COP X magnitude required to trigger a discrete lane change. */
  laneTriggerThreshold: number;
  /** Normalized COP X radius where patient must return to re-arm lane switching. */
  lateralNeutralZone: number;
  /** Continuous dwell time past laneTriggerThreshold required to ignore spike noise (ms). */
  laneDwellMs: number;
  /** Minimum delay between consecutive lane transitions (ms). */
  laneCooldownMs: number;
  /** Exponential smoothing time constant for lateral car animation between lanes (sec). */
  laneSmoothingTauSec: number;
  /** Maximum lateral car velocity in normalized road units/sec (prevents jumps). */
  maxCarLateralUPerSec: number;
  /** Normalized COP Y neutral deadzone around center before changing speed (strictly >= MIN_SPEED_NEUTRAL_ZONE). */
  speedNeutralZone: number;
  /** Multiplier for forward longitudinal COP Y acceleration sensitivity. */
  speedSensitivity: number;
  /** Multiplier for backward longitudinal COP Y braking sensitivity. */
  brakingSensitivity: number;
  /** Exponential smoothing time constant for speed acceleration/deceleration (sec). */
  speedSmoothingTauSec: number;
  /** Maximum acceleration rate (km/h per sec). */
  maxSpeedDeltaKmhPerSec: number;
  /** Maximum braking deceleration strength (km/h per sec). */
  maxBrakingStrengthKmhPerSec: number;
}

export const DEFAULT_ROAD_CONTROL_CONFIG: RoadMasterControlConfig = {
  minSpeedKmh: DEFAULT_MIN_SPEED_KMH,
  cruiseSpeedKmh: DEFAULT_CRUISE_SPEED_KMH,
  maxSpeedKmh: DEFAULT_MAX_SPEED_KMH,
  laneTriggerThreshold: DEFAULT_LANE_TRIGGER_THRESHOLD,
  lateralNeutralZone: DEFAULT_LATERAL_NEUTRAL_ZONE,
  laneDwellMs: DEFAULT_LANE_DWELL_MS,
  laneCooldownMs: DEFAULT_LANE_COOLDOWN_MS,
  laneSmoothingTauSec: DEFAULT_LANE_SMOOTHING_TAU_SEC,
  maxCarLateralUPerSec: DEFAULT_MAX_CAR_LATERAL_U_PER_SEC,
  speedNeutralZone: DEFAULT_SPEED_NEUTRAL_ZONE,
  speedSensitivity: DEFAULT_SPEED_SENSITIVITY,
  brakingSensitivity: DEFAULT_BRAKING_SENSITIVITY,
  speedSmoothingTauSec: DEFAULT_SPEED_SMOOTHING_TAU_SEC,
  maxSpeedDeltaKmhPerSec: DEFAULT_MAX_SPEED_DELTA_KMH_PER_SEC,
  maxBrakingStrengthKmhPerSec: DEFAULT_MAX_BRAKING_STRENGTH_KMH_PER_SEC,
};

export interface RoadMasterHardwareSample {
  copX: number | null | undefined;
  copY: number | null | undefined;
  copXMm?: number | null | undefined;
  copYMm?: number | null | undefined;
  totalWeight: number | null | undefined;
  isConnected: boolean;
  isSimulated?: boolean;
}

export interface RoadMasterControlSnapshot extends RoadMasterEnvironmentState {
  /** Lane label ("Left" | "Center" | "Right"). */
  laneLabel: string;
  /** Smoothed visual target speed derived from COP Y (null when inactive). */
  targetSpeedKmh: number | null;
  /** Normalized car lateral velocity (road units/sec) for gentle car banking effect. */
  lateralVelocityU: number;
  /** Whether genuine Wii Balance Board readings are actively driving the car. */
  isActiveControl: boolean;
  /** Reason movement is currently held/paused, or "none". */
  pauseReason: RoadControlPauseReason;
  /** Validated physical copX [-1, +1] (null if invalid/disconnected/unloaded). */
  validCopX: number | null;
  /** Validated physical copY [-1, +1] (null if invalid/disconnected/unloaded). */
  validCopY: number | null;
  /** Validated physical copX in mm (null if unavailable). */
  validCopXMm: number | null;
  /** Validated physical copY in mm (null if unavailable). */
  validCopYMm: number | null;
  /** Centralized physical board coordinates mapped via mapCopToBoard (null if inactive). */
  boardXPercent: number | null;
  boardYPercent: number | null;
  /** Instantaneous lateral lean state relative to neutralZone & threshold. */
  lateralZone: LateralPostureZone | null;
  /** Instantaneous speed control state ("ACCELERATING" | "CRUISE" | "BRAKING"). */
  speedMode: SpeedControlMode | null;
  /** Smoothed accelerator input intensity [0..1] during active forward lean. */
  throttleIntensity: number;
  /** Smoothed brake pressure [0..1] during active backward lean (drives brake lights & HUD). */
  brakePressure: number;
  /** Whether rear brakes are actively engaged (true only while actively braking). */
  isBraking: boolean;
  /** Lateral lane trigger arm state (helps clinicians visualize noise rejection). */
  lateralLatch: LateralTriggerLatch;
}

/**
 * Enforces safe numeric bounds & hysteresis ordering on configurable settings.
 */
export function normalizeRoadMasterConfig(
  partial: Partial<RoadMasterControlConfig> = {}
): RoadMasterControlConfig {
  const minSpeedKmh = Math.max(
    0,
    Math.min(45, Number.isFinite(partial.minSpeedKmh) ? Number(partial.minSpeedKmh) : DEFAULT_MIN_SPEED_KMH)
  );
  const maxSpeedKmh = Math.max(
    minSpeedKmh + 5,
    Math.min(140, Number.isFinite(partial.maxSpeedKmh) ? Number(partial.maxSpeedKmh) : DEFAULT_MAX_SPEED_KMH)
  );
  const cruiseSpeedKmh = Math.max(
    minSpeedKmh,
    Math.min(maxSpeedKmh, Number.isFinite(partial.cruiseSpeedKmh) ? Number(partial.cruiseSpeedKmh) : DEFAULT_CRUISE_SPEED_KMH)
  );
  const laneTriggerThreshold = Math.max(
    0.1,
    Math.min(0.65, Number.isFinite(partial.laneTriggerThreshold) ? Number(partial.laneTriggerThreshold) : DEFAULT_LANE_TRIGGER_THRESHOLD)
  );
  const lateralNeutralZone = Math.max(
    0.02,
    Math.min(
      laneTriggerThreshold - 0.04,
      Number.isFinite(partial.lateralNeutralZone)
        ? Number(partial.lateralNeutralZone)
        : DEFAULT_LATERAL_NEUTRAL_ZONE
    )
  );
  const laneDwellMs = Math.max(
    0,
    Math.min(350, Number.isFinite(partial.laneDwellMs) ? Number(partial.laneDwellMs) : DEFAULT_LANE_DWELL_MS)
  );
  const laneCooldownMs = Math.max(
    80,
    Math.min(1200, Number.isFinite(partial.laneCooldownMs) ? Number(partial.laneCooldownMs) : DEFAULT_LANE_COOLDOWN_MS)
  );
  const laneSmoothingTauSec = Math.max(
    0.02,
    Math.min(0.4, Number.isFinite(partial.laneSmoothingTauSec) ? Number(partial.laneSmoothingTauSec) : DEFAULT_LANE_SMOOTHING_TAU_SEC)
  );
  const maxCarLateralUPerSec = Math.max(
    1.0,
    Math.min(10.0, Number.isFinite(partial.maxCarLateralUPerSec) ? Number(partial.maxCarLateralUPerSec) : DEFAULT_MAX_CAR_LATERAL_U_PER_SEC)
  );
  const speedNeutralZone = Math.max(
    MIN_SPEED_NEUTRAL_ZONE,
    Math.min(0.25, Number.isFinite(partial.speedNeutralZone) ? Number(partial.speedNeutralZone) : DEFAULT_SPEED_NEUTRAL_ZONE)
  );
  const speedSensitivity = Math.max(
    0.5,
    Math.min(2.5, Number.isFinite(partial.speedSensitivity) ? Number(partial.speedSensitivity) : DEFAULT_SPEED_SENSITIVITY)
  );
  const brakingSensitivity = Math.max(
    0.5,
    Math.min(
      2.5,
      Number.isFinite(partial.brakingSensitivity)
        ? Number(partial.brakingSensitivity)
        : DEFAULT_BRAKING_SENSITIVITY
    )
  );
  const speedSmoothingTauSec = Math.max(
    0.05,
    Math.min(1.0, Number.isFinite(partial.speedSmoothingTauSec) ? Number(partial.speedSmoothingTauSec) : DEFAULT_SPEED_SMOOTHING_TAU_SEC)
  );
  const maxSpeedDeltaKmhPerSec = Math.max(
    10.0,
    Math.min(150.0, Number.isFinite(partial.maxSpeedDeltaKmhPerSec) ? Number(partial.maxSpeedDeltaKmhPerSec) : DEFAULT_MAX_SPEED_DELTA_KMH_PER_SEC)
  );
  const maxBrakingStrengthKmhPerSec = Math.max(
    12.0,
    Math.min(
      140.0,
      Number.isFinite(partial.maxBrakingStrengthKmhPerSec)
        ? Number(partial.maxBrakingStrengthKmhPerSec)
        : Number.isFinite(partial.maxSpeedDeltaKmhPerSec)
        ? Number(partial.maxSpeedDeltaKmhPerSec) * 0.92
        : DEFAULT_MAX_BRAKING_STRENGTH_KMH_PER_SEC
    )
  );

  return {
    minSpeedKmh,
    cruiseSpeedKmh,
    maxSpeedKmh,
    laneTriggerThreshold,
    lateralNeutralZone,
    laneDwellMs,
    laneCooldownMs,
    laneSmoothingTauSec,
    maxCarLateralUPerSec,
    speedNeutralZone,
    speedSensitivity,
    brakingSensitivity,
    speedSmoothingTauSec,
    maxSpeedDeltaKmhPerSec,
    maxBrakingStrengthKmhPerSec,
  };
}

/**
 * Validates that a telemetry sample comes from a genuinely connected physical Wii Balance Board
 * with finite, reasonable COP X/Y values and active weight (> 2.0 kg).
 */
export function validateRealFourDirectionSample(sample: RoadMasterHardwareSample): {
  isValid: boolean;
  reason: RoadControlPauseReason;
  copX: number | null;
  copY: number | null;
  copXMm: number | null;
  copYMm: number | null;
  xPercent: number | null;
  yPercent: number | null;
} {
  if (sample.isSimulated === true) {
    return {
      isValid: false,
      reason: "simulated-rejected",
      copX: null,
      copY: null,
      copXMm: null,
      copYMm: null,
      xPercent: null,
      yPercent: null,
    };
  }

  if (!sample.isConnected) {
    return {
      isValid: false,
      reason: "disconnected",
      copX: null,
      copY: null,
      copXMm: null,
      copYMm: null,
      xPercent: null,
      yPercent: null,
    };
  }

  if (
    typeof sample.copX !== "number" ||
    !Number.isFinite(sample.copX) ||
    typeof sample.copY !== "number" ||
    !Number.isFinite(sample.copY) ||
    typeof sample.totalWeight !== "number" ||
    !Number.isFinite(sample.totalWeight) ||
    Math.abs(sample.copX) > 2.0 ||
    Math.abs(sample.copY) > 2.0 ||
    sample.totalWeight < 0 ||
    sample.totalWeight > 300
  ) {
    return {
      isValid: false,
      reason: "invalid-reading",
      copX: null,
      copY: null,
      copXMm: null,
      copYMm: null,
      xPercent: null,
      yPercent: null,
    };
  }

  if (sample.totalWeight <= MIN_ACTIVE_BOARD_WEIGHT_KG) {
    return {
      isValid: false,
      reason: "unloaded",
      copX: null,
      copY: null,
      copXMm: null,
      copYMm: null,
      xPercent: null,
      yPercent: null,
    };
  }

  // Map strictly through centralized physical COP mapper (-1=Left/+1=Right, -1=Back/+1=Front)
  const boardCoords = mapCopToBoard(sample.copX, sample.copY);
  const copXMm =
    typeof sample.copXMm === "number" && Number.isFinite(sample.copXMm) ? sample.copXMm : null;
  const copYMm =
    typeof sample.copYMm === "number" && Number.isFinite(sample.copYMm) ? sample.copYMm : null;

  return {
    isValid: true,
    reason: "none",
    copX: boardCoords.clampedX,
    copY: boardCoords.clampedY,
    copXMm,
    copYMm,
    xPercent: boardCoords.xPercent,
    yPercent: boardCoords.yPercent,
  };
}

/**
 * Computes progressive longitudinal acceleration/deceleration rate directly from
 * physical normalized `copY` (+Y = Forward/Anterior, -Y = Backward/Posterior):
 * - `copY > +speedNeutralZone`: positive acceleration increasing smoothly with displacement
 *   across the safe lean envelope (`SAFE_FULL_LONGITUDINAL_LEAN_Y`).
 * - `copY < -speedNeutralZone`: stronger deceleration proportional to backward displacement.
 * - Inside `[-speedNeutralZone, +speedNeutralZone]`: zero acceleration (maintains current speed).
 */
export function computeCopYSpeedControl(
  copY: number,
  config: Partial<RoadMasterControlConfig> = {}
): {
  mode: SpeedControlMode;
  normalizedEffort: number;
  throttleIntensity: number;
  brakePressure: number;
  accelerationKmhPerSec: number;
} {
  const cfg = normalizeRoadMasterConfig(config);
  const boardCoords = mapCopToBoard(0, copY);
  const y = boardCoords.clampedY;
  const absY = Math.abs(y);

  if (absY <= cfg.speedNeutralZone || cfg.speedNeutralZone >= 0.95) {
    return {
      mode: "CRUISE",
      normalizedEffort: 0,
      throttleIntensity: 0,
      brakePressure: 0,
      accelerationKmhPerSec: 0,
    };
  }

  const effectiveSafeSpan = Math.max(0.12, SAFE_FULL_LONGITUDINAL_LEAN_Y - cfg.speedNeutralZone);

  if (y > 0) {
    const sensitivityFactor = cfg.speedSensitivity / DEFAULT_SPEED_SENSITIVITY;
    const linearFraction = Math.max(
      0,
      Math.min(1, ((absY - cfg.speedNeutralZone) / effectiveSafeSpan) * sensitivityFactor)
    );
    const throttleIntensity = Math.pow(linearFraction, LONGITUDINAL_RESPONSE_EXPONENT);
    const maxActiveRate = cfg.maxSpeedDeltaKmhPerSec * 0.78;
    return {
      mode: "ACCELERATING",
      normalizedEffort: throttleIntensity,
      throttleIntensity,
      brakePressure: 0,
      accelerationKmhPerSec: maxActiveRate * throttleIntensity,
    };
  }

  const brakeSensFactor = cfg.brakingSensitivity / DEFAULT_BRAKING_SENSITIVITY;
  const linearFraction = Math.max(
    0,
    Math.min(1, ((absY - cfg.speedNeutralZone) / effectiveSafeSpan) * brakeSensFactor)
  );
  const brakePressure = Math.pow(linearFraction, LONGITUDINAL_RESPONSE_EXPONENT);
  return {
    mode: "BRAKING",
    normalizedEffort: brakePressure,
    throttleIntensity: 0,
    brakePressure,
    accelerationKmhPerSec: -cfg.maxBrakingStrengthKmhPerSec * brakePressure,
  };
}

/**
 * Computes instantaneous reference speed envelope from normalized `copY`:
 * - `copY > +speedNeutralZone` (lean forward): ramps smoothly toward `maxSpeedKmh`.
 * - `copY < -speedNeutralZone` (lean backward): ramps smoothly toward `minSpeedKmh`.
 * - Inside `[-speedNeutralZone, +speedNeutralZone]`: `cruiseSpeedKmh`.
 * Never produces negative speed.
 */
export function mapCopYToTargetSpeedKmh(
  copY: number,
  config: Partial<RoadMasterControlConfig> = {}
): {
  targetSpeedKmh: number;
  mode: SpeedControlMode;
} {
  const cfg = normalizeRoadMasterConfig(config);
  const cmd = computeCopYSpeedControl(copY, cfg);

  if (cmd.mode === "CRUISE") {
    return {
      targetSpeedKmh: cfg.cruiseSpeedKmh,
      mode: "CRUISE",
    };
  }

  if (cmd.mode === "ACCELERATING") {
    const targetSpeedKmh =
      cfg.cruiseSpeedKmh + cmd.normalizedEffort * (cfg.maxSpeedKmh - cfg.cruiseSpeedKmh);
    return {
      targetSpeedKmh: Math.max(0, Math.min(cfg.maxSpeedKmh, targetSpeedKmh)),
      mode: "ACCELERATING",
    };
  }

  const targetSpeedKmh =
    cfg.cruiseSpeedKmh - cmd.normalizedEffort * (cfg.cruiseSpeedKmh - cfg.minSpeedKmh);
  return {
    targetSpeedKmh: Math.max(0, Math.min(cfg.cruiseSpeedKmh, targetSpeedKmh)),
    mode: "BRAKING",
  };
}

/**
 * Stateful frame-by-frame four-direction controller for Road Master.
 * Supports simultaneous diagonal lean, discrete noise-proof lane transitions,
 * displacement-proportional acceleration/deceleration with neutral cruise-hold,
 * and strict hardware disconnect pause/resume safety.
 */
export class RoadMasterControlEngine {
  private config: RoadMasterControlConfig;
  private currentLane: RoadLaneIndex = DEFAULT_PHASE2_LANE;
  private carRoadU: number = getLaneCenterRoadU(DEFAULT_PHASE2_LANE);
  private lateralVelocityU: number = 0;
  private speedKmh: number = 0;
  private cruiseHoldSpeedKmh: number;
  private isRampingToCruise: boolean = true;
  private currentAccelRateKmhPerSec: number = 0;
  private smoothedThrottleIntensity: number = 0;
  private smoothedBrakePressure: number = 0;
  private distanceMeters: number = 0;
  private scrollMeters: number = 0;
  private score: number = 0;
  private elapsedMs: number = 0;

  private lateralLatch: LateralTriggerLatch = "ARMED";
  private pendingDirection: -1 | 0 | 1 = 0;
  private pendingDwellMs: number = 0;
  private lastLaneSwitchMs: number = Number.NEGATIVE_INFINITY;
  private lastTimestampMs: number | null = null;
  private wasHoldingOrPaused: boolean = true;

  constructor(config: Partial<RoadMasterControlConfig> = {}) {
    this.config = normalizeRoadMasterConfig(config);
    this.cruiseHoldSpeedKmh = this.config.cruiseSpeedKmh;
  }

  public updateConfig(partial: Partial<RoadMasterControlConfig>): void {
    this.config = normalizeRoadMasterConfig({ ...this.config, ...partial });
    this.carRoadU = clampCarRoadU(this.carRoadU);
    this.cruiseHoldSpeedKmh = Math.max(
      0,
      Math.min(this.config.maxSpeedKmh, this.elapsedMs === 0 ? this.config.cruiseSpeedKmh : this.cruiseHoldSpeedKmh)
    );
    if (this.speedKmh > this.config.maxSpeedKmh) {
      this.speedKmh = this.config.maxSpeedKmh;
    }
  }

  public getConfig(): RoadMasterControlConfig {
    return { ...this.config };
  }

  public reset(): RoadMasterControlSnapshot {
    const aligned = alignCarToLane(DEFAULT_PHASE2_LANE);
    this.currentLane = aligned.lane;
    this.carRoadU = aligned.carRoadU;
    this.lateralVelocityU = 0;
    this.speedKmh = 0;
    this.cruiseHoldSpeedKmh = this.config.cruiseSpeedKmh;
    this.isRampingToCruise = true;
    this.currentAccelRateKmhPerSec = 0;
    this.smoothedThrottleIntensity = 0;
    this.smoothedBrakePressure = 0;
    this.distanceMeters = 0;
    this.scrollMeters = 0;
    this.score = 0;
    this.elapsedMs = 0;
    this.lateralLatch = "ARMED";
    this.pendingDirection = 0;
    this.pendingDwellMs = 0;
    this.lastLaneSwitchMs = Number.NEGATIVE_INFINITY;
    this.lastTimestampMs = null;
    this.wasHoldingOrPaused = true;

    return this.buildInactiveSnapshot("disconnected");
  }

  private buildInactiveSnapshot(
    pauseReason: Exclude<RoadControlPauseReason, "none">
  ): RoadMasterControlSnapshot {
    return {
      currentLane: this.currentLane,
      laneLabel: LANE_LABELS[this.currentLane],
      carRoadU: this.carRoadU,
      speedKmh: 0,
      targetSpeedKmh: null,
      lateralVelocityU: 0,
      distanceMeters: this.distanceMeters,
      scrollMeters: this.scrollMeters,
      score: this.score,
      elapsedMs: this.elapsedMs,
      isPaused: true,
      isActiveControl: false,
      pauseReason,
      validCopX: null,
      validCopY: null,
      validCopXMm: null,
      validCopYMm: null,
      boardXPercent: null,
      boardYPercent: null,
      lateralZone: null,
      speedMode: null,
      throttleIntensity: 0,
      brakePressure: 0,
      isBraking: false,
      lateralLatch: this.lateralLatch,
    };
  }

  public update(
    sample: RoadMasterHardwareSample,
    nowMs: number,
    isUserPaused: boolean
  ): RoadMasterControlSnapshot {
    if (isUserPaused) {
      if (!this.wasHoldingOrPaused) {
        this.cruiseHoldSpeedKmh = this.speedKmh;
        this.isRampingToCruise = this.speedKmh > 0.1;
      }
      this.wasHoldingOrPaused = true;
      this.pendingDirection = 0;
      this.pendingDwellMs = 0;
      this.lateralVelocityU = 0;
      this.speedKmh = 0;
      this.currentAccelRateKmhPerSec = 0;
      this.smoothedThrottleIntensity = 0;
      this.smoothedBrakePressure = 0;
      this.lastTimestampMs = nowMs;
      return this.buildInactiveSnapshot("user-paused");
    }

    const validation = validateRealFourDirectionSample(sample);
    if (!validation.isValid || validation.copX === null || validation.copY === null) {
      if (!this.wasHoldingOrPaused) {
        this.cruiseHoldSpeedKmh = this.speedKmh;
        this.isRampingToCruise = this.speedKmh > 0.1;
      }
      this.wasHoldingOrPaused = true;
      this.pendingDirection = 0;
      this.pendingDwellMs = 0;
      this.lateralVelocityU = 0;
      this.speedKmh = 0;
      this.currentAccelRateKmhPerSec = 0;
      this.smoothedThrottleIntensity = 0;
      this.smoothedBrakePressure = 0;
      this.lastTimestampMs = nowMs;
      return this.buildInactiveSnapshot(
        validation.reason === "none" ? "invalid-reading" : validation.reason
      );
    }

    const copX = validation.copX;
    const copY = validation.copY;

    // On first valid frame after mount/disconnect/pause: zero dt to prevent any jump,
    // while keeping steering armed so sustained left/right shifts work without stalling.
    let dtMs = 0;
    if (this.wasHoldingOrPaused || this.lastTimestampMs === null) {
      this.lateralLatch = "ARMED";
      this.pendingDirection = 0;
      this.pendingDwellMs = 0;
    } else {
      dtMs = Math.max(0, Math.min(MAX_CONTROL_DT_MS, nowMs - this.lastTimestampMs));
    }

    this.wasHoldingOrPaused = false;
    this.lastTimestampMs = nowMs;

    // 1. Re-arm lateral lane switcher once patient returns towards neutral zone
    if (this.lateralLatch === "LOCKED_LEFT" && copX >= -this.config.lateralNeutralZone) {
      this.lateralLatch = "ARMED";
    } else if (this.lateralLatch === "LOCKED_RIGHT" && copX <= this.config.lateralNeutralZone) {
      this.lateralLatch = "ARMED";
    }

    // 2. Discrete lane transition check with dwell debounce & cooldown
    if (dtMs > 0 && this.lateralLatch === "ARMED") {
      const triggerDir: -1 | 0 | 1 =
        copX <= -this.config.laneTriggerThreshold
          ? -1
          : copX >= this.config.laneTriggerThreshold
          ? 1
          : 0;

      if (triggerDir === 0) {
        const stillOnPendingSide =
          (this.pendingDirection === -1 && copX < -this.config.lateralNeutralZone) ||
          (this.pendingDirection === 1 && copX > this.config.lateralNeutralZone);
        if (stillOnPendingSide) {
          this.pendingDwellMs = Math.max(0, this.pendingDwellMs - dtMs * 0.5);
        } else {
          this.pendingDirection = 0;
          this.pendingDwellMs = 0;
        }
      } else {
        const nextLane = Math.max(0, Math.min(2, this.currentLane + triggerDir)) as RoadLaneIndex;
        if (nextLane === this.currentLane) {
          // Already at Left (0) or Right (2) road edge — do not lock steering or consume cooldown
          this.pendingDirection = 0;
          this.pendingDwellMs = 0;
        } else {
          if (this.pendingDirection === triggerDir) {
            this.pendingDwellMs += dtMs;
          } else {
            this.pendingDirection = triggerDir;
            this.pendingDwellMs = dtMs;
          }

          const cooldownElapsed = nowMs - this.lastLaneSwitchMs >= this.config.laneCooldownMs;
          if (this.pendingDwellMs >= this.config.laneDwellMs && cooldownElapsed) {
            this.currentLane = nextLane;
            this.lateralLatch = triggerDir === -1 ? "LOCKED_LEFT" : "LOCKED_RIGHT";
            this.pendingDirection = 0;
            this.pendingDwellMs = 0;
            this.lastLaneSwitchMs = nowMs;
          }
        }
      }
    } else if (this.lateralLatch !== "ARMED") {
      this.pendingDirection = 0;
      this.pendingDwellMs = 0;
    }

    // 3. Smooth visual car trajectory toward discrete occupied lane center
    const targetLaneU = getLaneCenterRoadU(this.currentLane);
    if (dtMs > 0) {
      const dtSec = dtMs / 1000.0;
      const alphaLat =
        1.0 - Math.exp(-dtSec / Math.max(0.02, this.config.laneSmoothingTauSec));
      const desiredLatDelta = (targetLaneU - this.carRoadU) * alphaLat;
      const maxLatStep = this.config.maxCarLateralUPerSec * dtSec;
      const clampedLatDelta = Math.max(-maxLatStep, Math.min(maxLatStep, desiredLatDelta));
      const nextRoadU = clampCarRoadU(this.carRoadU + clampedLatDelta);
      this.lateralVelocityU = (nextRoadU - this.carRoadU) / dtSec;
      this.carRoadU = nextRoadU;
    } else {
      this.lateralVelocityU = 0;
    }

    // 4. Longitudinal acceleration, braking & cruise-hold control
    // - Forward (+copY): smooth acceleration up toward maxSpeedKmh
    // - Backward (-copY): smooth progressive braking pressure down to 0 km/h (never negative)
    // - Neutral (|copY| <= neutralZone): releases brake/throttle and maintains current speed (including 0 km/h stop)
    const speedCmd = computeCopYSpeedControl(copY, this.config);
    if (dtMs > 0) {
      const dtSec = dtMs / 1000.0;
      const maxAccelStep = this.config.maxSpeedDeltaKmhPerSec * dtSec;
      const maxBrakeStep = this.config.maxBrakingStrengthKmhPerSec * dtSec;
      const pedalAlpha = 1.0 - Math.exp(-dtSec / 0.08);

      if (speedCmd.mode === "ACCELERATING") {
        this.isRampingToCruise = false;
        this.smoothedBrakePressure = 0;
        this.smoothedThrottleIntensity +=
          (speedCmd.throttleIntensity - this.smoothedThrottleIntensity) * pedalAlpha;
        if (this.currentAccelRateKmhPerSec < 0) {
          this.currentAccelRateKmhPerSec = 0;
        }
        const accelTau = Math.max(0.05, this.config.speedSmoothingTauSec * 0.45);
        const alphaAccel = 1.0 - Math.exp(-dtSec / accelTau);
        this.currentAccelRateKmhPerSec +=
          (speedCmd.accelerationKmhPerSec - this.currentAccelRateKmhPerSec) * alphaAccel;

        const speedDelta = Math.max(
          0,
          Math.min(maxAccelStep, this.currentAccelRateKmhPerSec * dtSec)
        );
        this.speedKmh = Math.max(
          0,
          Math.min(this.config.maxSpeedKmh, this.speedKmh + speedDelta)
        );
        this.cruiseHoldSpeedKmh = this.speedKmh;
      } else if (speedCmd.mode === "BRAKING") {
        this.isRampingToCruise = false;
        this.smoothedThrottleIntensity = 0;
        this.smoothedBrakePressure +=
          (speedCmd.brakePressure - this.smoothedBrakePressure) * pedalAlpha;
        if (this.currentAccelRateKmhPerSec > 0) {
          this.currentAccelRateKmhPerSec = 0;
        }
        const decelTau = Math.max(0.05, this.config.speedSmoothingTauSec * 0.45);
        const alphaDecel = 1.0 - Math.exp(-dtSec / decelTau);
        this.currentAccelRateKmhPerSec +=
          (speedCmd.accelerationKmhPerSec - this.currentAccelRateKmhPerSec) * alphaDecel;

        const speedDelta = Math.max(
          -maxBrakeStep,
          Math.min(0, this.currentAccelRateKmhPerSec * dtSec)
        );
        const nextSpeed = Math.max(0, Math.min(this.config.maxSpeedKmh, this.speedKmh + speedDelta));
        this.speedKmh = nextSpeed <= 0.05 ? 0 : nextSpeed;
        this.cruiseHoldSpeedKmh = this.speedKmh;
      } else {
        // Neutral zone: release brake/throttle immediately and maintain current speed (or finish launch ramp once)
        this.currentAccelRateKmhPerSec = 0;
        this.smoothedThrottleIntensity = 0;
        this.smoothedBrakePressure = 0;
        if (this.isRampingToCruise) {
          const alphaSpeed =
            1.0 - Math.exp(-dtSec / Math.max(0.05, this.config.speedSmoothingTauSec));
          const desiredSpeedDelta = (this.cruiseHoldSpeedKmh - this.speedKmh) * alphaSpeed;
          const clampedSpeedDelta = Math.max(
            -maxAccelStep,
            Math.min(maxAccelStep, desiredSpeedDelta)
          );
          this.speedKmh = Math.max(
            0,
            Math.min(this.config.maxSpeedKmh, this.speedKmh + clampedSpeedDelta)
          );
          if (Math.abs(this.cruiseHoldSpeedKmh - this.speedKmh) <= 0.15) {
            this.speedKmh = this.cruiseHoldSpeedKmh;
            this.isRampingToCruise = false;
          }
        } else {
          this.speedKmh = Math.max(0, Math.min(this.config.maxSpeedKmh, this.speedKmh));
          this.cruiseHoldSpeedKmh = this.speedKmh;
        }
      }

      const speedMetersPerSec = this.speedKmh / 3.6;
      const deltaMeters = speedMetersPerSec * dtSec;
      this.distanceMeters += deltaMeters;
      this.scrollMeters += deltaMeters;
      this.elapsedMs += dtMs;
    }

    const reportedTargetSpeedKmh =
      speedCmd.mode === "ACCELERATING"
        ? this.config.maxSpeedKmh
        : speedCmd.mode === "BRAKING"
        ? 0
        : this.isRampingToCruise
        ? this.cruiseHoldSpeedKmh
        : this.speedKmh;

    const lateralZone: LateralPostureZone =
      copX <= -this.config.lateralNeutralZone
        ? "LEFT"
        : copX >= this.config.lateralNeutralZone
        ? "RIGHT"
        : "NEUTRAL";

    return {
      currentLane: this.currentLane,
      laneLabel: LANE_LABELS[this.currentLane],
      carRoadU: this.carRoadU,
      speedKmh: this.speedKmh,
      targetSpeedKmh: reportedTargetSpeedKmh,
      lateralVelocityU: this.lateralVelocityU,
      distanceMeters: this.distanceMeters,
      scrollMeters: this.scrollMeters,
      score: this.score,
      elapsedMs: this.elapsedMs,
      isPaused: false,
      isActiveControl: true,
      pauseReason: "none",
      validCopX: copX,
      validCopY: copY,
      validCopXMm: validation.copXMm,
      validCopYMm: validation.copYMm,
      boardXPercent: validation.xPercent,
      boardYPercent: validation.yPercent,
      lateralZone,
      speedMode: speedCmd.mode,
      throttleIntensity: this.smoothedThrottleIntensity,
      brakePressure: this.smoothedBrakePressure,
      isBraking: speedCmd.mode === "BRAKING" && this.smoothedBrakePressure > 0.01,
      lateralLatch: this.lateralLatch,
    };
  }
}
