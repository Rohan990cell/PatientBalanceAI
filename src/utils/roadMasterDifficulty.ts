/**
 * Road Master — Phase 6 Central Difficulty Configuration & Clinical Safety Bounds
 *
 * Provides one central configuration object (`ROAD_MASTER_DIFFICULTY_CONFIG`) governing
 * Easy, Moderate, and Hard modes across:
 * - Session duration
 * - Minimum, cruising, and maximum speeds
 * - Acceleration and deceleration limits
 * - Traffic spawn interval and speeds
 * - Road obstacle frequency
 * - Coin spawn interval and spacing
 * - Checkpoint distance spacing
 *
 * Enforces clinician-safe limits: never requires extreme leaning, prevents rapid
 * left-right movements via bounded cooldown & neutral zones, preserves clinician overrides,
 * and keeps difficulty fixed throughout each started session (no auto-escalation).
 */

import {
  DEFAULT_ROAD_CONTROL_CONFIG,
  normalizeRoadMasterConfig,
  RoadMasterControlConfig,
} from "./roadMasterControl";
import { RoadMasterRewardsConfig, normalizeRewardsConfig } from "./roadMasterRewards";
import { RoadMasterTrafficConfig, normalizeTrafficConfig } from "./roadMasterTraffic";

export type RoadMasterDifficulty = "easy" | "moderate" | "hard";

export const ROAD_MASTER_DIFFICULTIES: readonly RoadMasterDifficulty[] = [
  "easy",
  "moderate",
  "hard",
];

export const DEFAULT_ROAD_MASTER_DIFFICULTY: RoadMasterDifficulty = "moderate";

/**
 * Hard clinician safety boundaries so no difficulty mode can ever demand extreme postural lean,
 * unsafe speed, or rapid back-and-forth lateral shifting.
 */
export const CLINICIAN_SAFE_MOVEMENT_LIMITS = {
  minSpeedFloorKmh: 0,
  maxSpeedCeilingKmh: 98,
  minLaneThreshold: 0.14,
  maxLaneThreshold: 0.36,
  minLateralNeutralZone: 0.06,
  minLaneCooldownMs: 300,
  minSpeedNeutralZone: 0.03,
  minSpeedSensitivity: 0.85,
  maxSpeedSensitivity: 2.0,
  maxAccelDecelKmhPerSec: 75,
} as const;

export interface ClinicianMovementOverrides {
  maxSpeedCapKmh?: number;
  laneTriggerThreshold?: number;
  lateralNeutralZone?: number;
  speedNeutralZone?: number;
  speedSensitivity?: number;
}

export interface RoadMasterDifficultyConfig {
  id: RoadMasterDifficulty;
  levelNumber: 1 | 2 | 3;
  label: string;
  speedBadge: string;
  description: string;
  accentColor: string;
  accentBg: string;
  accentBorder: string;

  /** Session duration (ms): Easy 90s > Moderate 60s > Hard 45s */
  sessionDurationMs: number;
  /** Minimum speed when leaning back (km/h) */
  minSpeedKmh: number;
  /** Steady cruise speed in neutral stance (km/h) */
  cruiseSpeedKmh: number;
  /** Maximum speed when leaning forward (km/h) */
  maxSpeedKmh: number;
  /** Smooth acceleration & deceleration cap (km/h per sec) */
  accelerationDecelerationKmhPerSec: number;
  /** Exponential speed smoothing time constant (sec) */
  speedSmoothingTauSec: number;

  /** Traffic pacing & obstacle frequency */
  trafficSpawnIntervalSec: number;
  minWaveGapMeters: number;
  maxBlockedLanesPerWave: 1 | 2;
  maxActiveEntities: number;
  obstacleFrequency: number;
  passengerCarSpeedKmh: number;
  truckSpeedKmh: number;

  /** Coins & Checkpoints */
  coinSpawnIntervalSec: number;
  minCoinSpacingMeters: number;
  maxActiveCoins: number;
  checkpointIntervalMeters: number;

  /** Scoring rules */
  avoidanceRewardPoints: number;
  collisionPenaltyPoints: number;
  coinRewardPoints: number;
  checkpointBonusPoints: number;

  /** Default posture safety settings for this difficulty (bounded by clinician limits) */
  laneTriggerThreshold: number;
  lateralNeutralZone: number;
  laneCooldownMs: number;
  speedNeutralZone: number;
  speedSensitivity: number;
}

/**
 * Single central configuration object controlling all Easy, Moderate, and Hard Road Master parameters.
 */
export const ROAD_MASTER_DIFFICULTY_CONFIG: Record<
  RoadMasterDifficulty,
  RoadMasterDifficultyConfig
> = {
  easy: {
    id: "easy",
    levelNumber: 1,
    label: "Easy",
    speedBadge: "Gentle • 90s",
    description:
      "Longer, relaxed highway drive with slower traffic, wide obstacle gaps, single-lane obstacles, and forgiving scoring.",
    accentColor: "#047857",
    accentBg: "#ECFDF5",
    accentBorder: "#6EE7B7",

    sessionDurationMs: 90_000,
    minSpeedKmh: 12,
    cruiseSpeedKmh: 34,
    maxSpeedKmh: 62,
    accelerationDecelerationKmhPerSec: 42,
    speedSmoothingTauSec: 0.26,

    trafficSpawnIntervalSec: 2.9,
    minWaveGapMeters: 36,
    maxBlockedLanesPerWave: 1,
    maxActiveEntities: 4,
    obstacleFrequency: 0.14,
    passengerCarSpeedKmh: 10,
    truckSpeedKmh: 7,

    coinSpawnIntervalSec: 2.8,
    minCoinSpacingMeters: 34,
    maxActiveCoins: 3,
    checkpointIntervalMeters: 90,

    avoidanceRewardPoints: 15,
    collisionPenaltyPoints: 5,
    coinRewardPoints: 30,
    checkpointBonusPoints: 60,

    laneTriggerThreshold: 0.2,
    lateralNeutralZone: 0.1,
    laneCooldownMs: 380,
    speedNeutralZone: 0.09,
    speedSensitivity: 1.35,
  },
  moderate: {
    id: "moderate",
    levelNumber: 2,
    label: "Moderate",
    speedBadge: "Balanced • 60s",
    description:
      "Balanced highway pace with moderate traffic flow, regular road obstacles, and steady coin & checkpoint milestones.",
    accentColor: "#1D4ED8",
    accentBg: "#EFF6FF",
    accentBorder: "#93C5FD",

    sessionDurationMs: 60_000,
    minSpeedKmh: 15,
    cruiseSpeedKmh: 42,
    maxSpeedKmh: 78,
    accelerationDecelerationKmhPerSec: 55,
    speedSmoothingTauSec: 0.22,

    trafficSpawnIntervalSec: 2.1,
    minWaveGapMeters: 28,
    maxBlockedLanesPerWave: 2,
    maxActiveEntities: 7,
    obstacleFrequency: 0.24,
    passengerCarSpeedKmh: 13,
    truckSpeedKmh: 9,

    coinSpawnIntervalSec: 2.4,
    minCoinSpacingMeters: 30,
    maxActiveCoins: 3,
    checkpointIntervalMeters: 120,

    avoidanceRewardPoints: 10,
    collisionPenaltyPoints: 15,
    coinRewardPoints: 25,
    checkpointBonusPoints: 50,

    laneTriggerThreshold: 0.22,
    lateralNeutralZone: 0.1,
    laneCooldownMs: 340,
    speedNeutralZone: 0.09,
    speedSensitivity: 1.35,
  },
  hard: {
    id: "hard",
    levelNumber: 3,
    label: "Hard",
    speedBadge: "Challenging • 45s",
    description:
      "Faster, brisk highway drive with denser traffic, more road hazards, and challenging yet safe coin paths.",
    accentColor: "#B45309",
    accentBg: "#FFFBEB",
    accentBorder: "#FCD34D",

    sessionDurationMs: 45_000,
    minSpeedKmh: 20,
    cruiseSpeedKmh: 52,
    maxSpeedKmh: 92,
    accelerationDecelerationKmhPerSec: 68,
    speedSmoothingTauSec: 0.18,

    trafficSpawnIntervalSec: 1.45,
    minWaveGapMeters: 24,
    maxBlockedLanesPerWave: 2,
    maxActiveEntities: 9,
    obstacleFrequency: 0.36,
    passengerCarSpeedKmh: 17,
    truckSpeedKmh: 12,

    coinSpawnIntervalSec: 1.9,
    minCoinSpacingMeters: 26,
    maxActiveCoins: 3,
    checkpointIntervalMeters: 150,

    avoidanceRewardPoints: 15,
    collisionPenaltyPoints: 20,
    coinRewardPoints: 30,
    checkpointBonusPoints: 70,

    laneTriggerThreshold: 0.22,
    lateralNeutralZone: 0.1,
    laneCooldownMs: 310,
    speedNeutralZone: 0.09,
    speedSensitivity: 1.35,
  },
};

export interface ResolvedDifficultyBundle {
  preset: RoadMasterDifficultyConfig;
  sessionDurationMs: number;
  controlConfig: RoadMasterControlConfig;
  trafficConfig: RoadMasterTrafficConfig;
  rewardsConfig: RoadMasterRewardsConfig;
}

export function getDifficultyPreset(
  difficulty: RoadMasterDifficulty
): RoadMasterDifficultyConfig {
  return ROAD_MASTER_DIFFICULTY_CONFIG[difficulty] ?? ROAD_MASTER_DIFFICULTY_CONFIG.moderate;
}

/**
 * Resolves engine configs from `ROAD_MASTER_DIFFICULTY_CONFIG` while preserving
 * clinician-configured safety limits (never requiring extreme leans or rapid whipping).
 */
export function resolveDifficultyBundle(
  difficulty: RoadMasterDifficulty,
  clinicianOverrides?: ClinicianMovementOverrides
): ResolvedDifficultyBundle {
  const preset = getDifficultyPreset(difficulty);

  const safeCeiling = Math.min(
    CLINICIAN_SAFE_MOVEMENT_LIMITS.maxSpeedCeilingKmh,
    clinicianOverrides?.maxSpeedCapKmh ?? CLINICIAN_SAFE_MOVEMENT_LIMITS.maxSpeedCeilingKmh
  );
  const clampedMaxSpeed = Math.max(
    preset.minSpeedKmh + 8,
    Math.min(preset.maxSpeedKmh, safeCeiling)
  );
  const clampedCruiseSpeed = Math.max(
    preset.minSpeedKmh,
    Math.min(preset.cruiseSpeedKmh, clampedMaxSpeed)
  );

  const laneTrigger = Math.max(
    CLINICIAN_SAFE_MOVEMENT_LIMITS.minLaneThreshold,
    Math.min(
      CLINICIAN_SAFE_MOVEMENT_LIMITS.maxLaneThreshold,
      clinicianOverrides?.laneTriggerThreshold ?? preset.laneTriggerThreshold
    )
  );
  const lateralNeutral = Math.max(
    CLINICIAN_SAFE_MOVEMENT_LIMITS.minLateralNeutralZone,
    Math.min(
      laneTrigger - 0.04,
      clinicianOverrides?.lateralNeutralZone ?? preset.lateralNeutralZone
    )
  );
  const speedNeutral = Math.max(
    CLINICIAN_SAFE_MOVEMENT_LIMITS.minSpeedNeutralZone,
    clinicianOverrides?.speedNeutralZone ?? preset.speedNeutralZone
  );
  const speedSens = Math.max(
    CLINICIAN_SAFE_MOVEMENT_LIMITS.minSpeedSensitivity,
    Math.min(
      CLINICIAN_SAFE_MOVEMENT_LIMITS.maxSpeedSensitivity,
      clinicianOverrides?.speedSensitivity ?? preset.speedSensitivity
    )
  );

  const controlConfig = normalizeRoadMasterConfig({
    ...DEFAULT_ROAD_CONTROL_CONFIG,
    minSpeedKmh: Math.max(CLINICIAN_SAFE_MOVEMENT_LIMITS.minSpeedFloorKmh, preset.minSpeedKmh),
    cruiseSpeedKmh: clampedCruiseSpeed,
    maxSpeedKmh: clampedMaxSpeed,
    maxSpeedDeltaKmhPerSec: Math.min(
      CLINICIAN_SAFE_MOVEMENT_LIMITS.maxAccelDecelKmhPerSec,
      preset.accelerationDecelerationKmhPerSec
    ),
    speedSmoothingTauSec: preset.speedSmoothingTauSec,
    laneTriggerThreshold: laneTrigger,
    lateralNeutralZone: lateralNeutral,
    laneCooldownMs: Math.max(
      CLINICIAN_SAFE_MOVEMENT_LIMITS.minLaneCooldownMs,
      preset.laneCooldownMs
    ),
    speedNeutralZone: speedNeutral,
    speedSensitivity: speedSens,
  });

  const trafficConfig = normalizeTrafficConfig({
    spawnIntervalSec: preset.trafficSpawnIntervalSec,
    minWaveGapMeters: preset.minWaveGapMeters,
    maxBlockedLanesPerWave: preset.maxBlockedLanesPerWave,
    maxActiveEntities: preset.maxActiveEntities,
    obstacleFrequency: preset.obstacleFrequency,
    passengerCarSpeedKmh: preset.passengerCarSpeedKmh,
    truckSpeedKmh: preset.truckSpeedKmh,
    avoidanceRewardPoints: preset.avoidanceRewardPoints,
    collisionPenaltyPoints: preset.collisionPenaltyPoints,
    allowNegativeScore: false,
  });

  const rewardsConfig = normalizeRewardsConfig({
    coinRewardPoints: preset.coinRewardPoints,
    checkpointBonusPoints: preset.checkpointBonusPoints,
    checkpointIntervalMeters: preset.checkpointIntervalMeters,
    coinSpawnIntervalSec: preset.coinSpawnIntervalSec,
    minCoinSpacingMeters: preset.minCoinSpacingMeters,
    maxActiveCoins: preset.maxActiveCoins,
  });

  return {
    preset,
    sessionDurationMs: preset.sessionDurationMs,
    controlConfig,
    trafficConfig,
    rewardsConfig,
  };
}

/**
 * Locks difficulty cleanly for an active session — guarantees difficulty never
 * auto-escalates mid-session regardless of score, elapsed time, or checkpoints.
 */
export function resolveSessionDifficultyImmutable(
  lockedSessionDifficulty: RoadMasterDifficulty,
  _elapsedMs: number,
  _score: number,
  _checkpointsPassed: number
): RoadMasterDifficulty {
  return lockedSessionDifficulty;
}
