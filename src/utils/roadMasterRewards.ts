/**
 * Road Master — Phase 5 Coins, Checkpoints & Reward System
 *
 * Implements:
 * - Collectible gold coins placed fairly across open lanes (requiring gentle,
 *   safe weight shifts into a different lane without obstacles blocking the path).
 * - Visible highway checkpoints spaced at configurable distance intervals with
 *   real-time distance-to-next-checkpoint tracking and milestone celebrations.
 * - Encouraging positive messages, immediate reward scoring, and collection animations
 *   while leaving existing COP control, speed math, and traffic collision unchanged.
 */

import { MAX_CONTROL_DT_MS, RoadMasterControlSnapshot } from "./roadMasterControl";
import { getLaneCenterRoadU, RoadLaneIndex } from "./roadMasterEnvironment";
import {
  PLAYER_FRONT_BUMPER_METERS,
  PLAYER_HITBOX_HALF_U,
  PLAYER_REAR_BUMPER_METERS,
  TrafficEntity,
} from "./roadMasterTraffic";

export interface RoadMasterRewardsConfig {
  /** Points awarded once per collected gold coin. */
  coinRewardPoints: number;
  /** Bonus points awarded once per crossed road checkpoint. */
  checkpointBonusPoints: number;
  /** Distance interval between consecutive highway checkpoints (meters). */
  checkpointIntervalMeters: number;
  /** Base interval between coin spawn opportunities at cruise speed (seconds). */
  coinSpawnIntervalSec: number;
  /** Minimum longitudinal separation between consecutive coins (meters). */
  minCoinSpacingMeters: number;
  /** Maximum active coins visible ahead simultaneously. */
  maxActiveCoins: number;
}

export const DEFAULT_REWARDS_CONFIG: RoadMasterRewardsConfig = {
  coinRewardPoints: 25,
  checkpointBonusPoints: 50,
  checkpointIntervalMeters: 120,
  coinSpawnIntervalSec: 2.5,
  minCoinSpacingMeters: 30,
  maxActiveCoins: 3,
};

export const COIN_SPAWN_DISTANCE_METERS = 88;
export const COIN_DESPAWN_BEHIND_METERS = -4.5;
export const COIN_PICKUP_HALF_U = 0.2;
export const COIN_CLEARANCE_BEHIND_OBSTACLE_METERS = 20;
export const COIN_CLEARANCE_AHEAD_OBSTACLE_METERS = 24;
export const CHECKPOINT_VISIBLE_HORIZON_METERS = 98;

export const COIN_EFFECT_DURATION_MS = 700;
export const CHECKPOINT_CELEBRATION_DURATION_MS = 1600;
export const REWARD_MESSAGE_DURATION_MS = 1350;

export interface CoinEntity {
  id: number;
  lane: RoadLaneIndex;
  roadU: number;
  /** Distance ahead of player car (meters). */
  relativeDistanceMeters: number;
  /** Animation phase in radians for smooth gold spin shimmer. */
  spinPhaseRad: number;
  /** Single-collection guard: counts each coin at most once. */
  hasCollected: boolean;
}

export interface CoinCollectionBurst {
  id: number;
  roadU: number;
  pointsAwarded: number;
  /** Decays 1.0 -> 0.0 over COIN_EFFECT_DURATION_MS. */
  progressRemaining: number;
}

export interface RewardCelebrationBanner {
  id: number;
  kind: "coin" | "checkpoint";
  title: string;
  pointsAwarded: number;
  remainingMs: number;
}

export interface VisibleCheckpointGate {
  checkpointNumber: number;
  targetDistanceMeters: number;
  /** Relative distance ahead of player car (<= CHECKPOINT_VISIBLE_HORIZON_METERS). */
  relativeDistanceMeters: number;
}

export interface RoadMasterRewardsSnapshot {
  coins: CoinEntity[];
  coinsCollected: number;
  coinBursts: CoinCollectionBurst[];
  checkpointsPassed: number;
  nextCheckpointNumber: number;
  nextCheckpointTargetMeters: number;
  distanceToNextCheckpointMeters: number;
  visibleCheckpoint: VisibleCheckpointGate | null;
  /** Remaining celebration intensity 0..1 when a checkpoint is crossed. */
  checkpointCelebrationStrength: number;
  activeRewardBanner: RewardCelebrationBanner | null;
  rewardsScore: number;
}

const COIN_PRAISE_MESSAGES = [
  "Nice Balance Shift!",
  "Great Reach!",
  "Gold Coin Collected!",
  "Smooth Lane Change!",
];

const CHECKPOINT_PRAISE_MESSAGES = [
  "Awesome Steady Control!",
  "Milestone Complete!",
  "Great Highway Focus!",
  "Super Driving!",
];

export function normalizeRewardsConfig(
  partial: Partial<RoadMasterRewardsConfig> = {}
): RoadMasterRewardsConfig {
  const coinRewardPoints = Math.max(
    5,
    Math.min(100, Math.round(Number.isFinite(partial.coinRewardPoints) ? Number(partial.coinRewardPoints) : DEFAULT_REWARDS_CONFIG.coinRewardPoints))
  );
  const checkpointBonusPoints = Math.max(
    10,
    Math.min(250, Math.round(Number.isFinite(partial.checkpointBonusPoints) ? Number(partial.checkpointBonusPoints) : DEFAULT_REWARDS_CONFIG.checkpointBonusPoints))
  );
  const checkpointIntervalMeters = Math.max(
    50,
    Math.min(400, Math.round(Number.isFinite(partial.checkpointIntervalMeters) ? Number(partial.checkpointIntervalMeters) : DEFAULT_REWARDS_CONFIG.checkpointIntervalMeters))
  );
  const coinSpawnIntervalSec = Math.max(
    1.5,
    Math.min(6.0, Number.isFinite(partial.coinSpawnIntervalSec) ? Number(partial.coinSpawnIntervalSec) : DEFAULT_REWARDS_CONFIG.coinSpawnIntervalSec)
  );
  const minCoinSpacingMeters = Math.max(
    22,
    Math.min(70, Number.isFinite(partial.minCoinSpacingMeters) ? Number(partial.minCoinSpacingMeters) : DEFAULT_REWARDS_CONFIG.minCoinSpacingMeters)
  );
  const maxActiveCoins = Math.max(
    1,
    Math.min(5, Math.round(Number.isFinite(partial.maxActiveCoins) ? Number(partial.maxActiveCoins) : DEFAULT_REWARDS_CONFIG.maxActiveCoins))
  );

  return {
    coinRewardPoints,
    checkpointBonusPoints,
    checkpointIntervalMeters,
    coinSpawnIntervalSec,
    minCoinSpacingMeters,
    maxActiveCoins,
  };
}

/**
 * Checks whether placing a collectible coin at `(lane, coinDistMeters)` is safe and fair:
 * - No traffic obstacle/vehicle occupies `lane` close ahead of or behind the coin
 *   (across present & approaching trajectories) so the patient isn't lured into a hazard.
 */
export function isCoinLaneFairAndClear(
  lane: RoadLaneIndex,
  coinDistMeters: number,
  trafficEntities: ReadonlyArray<
    Pick<TrafficEntity, "lane" | "relativeDistanceMeters" | "lengthMeters" | "speedKmh">
  >,
  playerSpeedKmh: number = 42
): boolean {
  const playerSpeedMps = Math.max(20, playerSpeedKmh) / 3.6;

  // Evaluate relative separation both now and as the player approaches the coin
  const timeToCoinSec = Math.max(0, coinDistMeters / playerSpeedMps);
  const checkTimes = [0, timeToCoinSec * 0.5, timeToCoinSec];

  for (const tSec of checkTimes) {
    const projectedCoinDist = coinDistMeters - playerSpeedMps * tSec;
    for (const entity of trafficEntities) {
      if (entity.lane !== lane) continue;

      const entitySpeedMps = Math.max(0, entity.speedKmh) / 3.6;
      const projectedRear = entity.relativeDistanceMeters + (entitySpeedMps - playerSpeedMps) * tSec;
      const projectedFront = projectedRear + entity.lengthMeters;

      // Coin must not sit behind/near an obstacle ahead or directly ahead of a trailing entity
      const tooCloseBehindEntity =
        projectedCoinDist >= projectedRear - COIN_CLEARANCE_BEHIND_OBSTACLE_METERS &&
        projectedCoinDist <= projectedFront + COIN_CLEARANCE_AHEAD_OBSTACLE_METERS;
      if (tooCloseBehindEntity) {
        return false;
      }
    }
  }

  return true;
}

export function doesCarCollectCoin(
  playerCarRoadU: number,
  coin: Pick<CoinEntity, "roadU" | "relativeDistanceMeters" | "hasCollected">
): boolean {
  if (coin.hasCollected) return false;
  const lateralOverlap =
    Math.abs(playerCarRoadU - coin.roadU) < PLAYER_HITBOX_HALF_U + COIN_PICKUP_HALF_U;
  if (!lateralOverlap) return false;

  return (
    coin.relativeDistanceMeters <= PLAYER_FRONT_BUMPER_METERS + 0.4 &&
    coin.relativeDistanceMeters >= PLAYER_REAR_BUMPER_METERS - 0.4
  );
}

/**
 * Stateful Phase 5 engine managing gold coins, visible road checkpoints, and encouraging rewards.
 */
export class RoadMasterRewardsEngine {
  private config: RoadMasterRewardsConfig;
  private rng: () => number;
  private coins: CoinEntity[] = [];
  private nextCoinId = 1;
  private coinSpawnTimerSec = 1.4;
  private lastSpawnedCoinLane: RoadLaneIndex | null = null;
  private coinsCollected = 0;

  private bursts: CoinCollectionBurst[] = [];
  private nextBurstId = 1;

  private checkpointsPassed = 0;
  private nextCheckpointNumber = 1;
  private nextCheckpointTargetMeters: number;
  private checkpointCelebrationMs = 0;

  private bannerId = 1;
  private activeBanner: RewardCelebrationBanner | null = null;
  private rewardsScore = 0;

  constructor(
    config: Partial<RoadMasterRewardsConfig> = {},
    rng: () => number = Math.random
  ) {
    this.config = normalizeRewardsConfig(config);
    this.rng = rng;
    this.nextCheckpointTargetMeters = this.config.checkpointIntervalMeters;
  }

  public updateConfig(partial: Partial<RoadMasterRewardsConfig>): void {
    const prevInterval = this.config.checkpointIntervalMeters;
    this.config = normalizeRewardsConfig({ ...this.config, ...partial });
    if (this.config.checkpointIntervalMeters !== prevInterval && this.checkpointsPassed === 0) {
      this.nextCheckpointTargetMeters = this.config.checkpointIntervalMeters;
    }
  }

  public getConfig(): RoadMasterRewardsConfig {
    return { ...this.config };
  }

  public reset(): RoadMasterRewardsSnapshot {
    this.coins = [];
    this.nextCoinId = 1;
    this.coinSpawnTimerSec = 1.4;
    this.lastSpawnedCoinLane = null;
    this.coinsCollected = 0;
    this.bursts = [];
    this.nextBurstId = 1;
    this.checkpointsPassed = 0;
    this.nextCheckpointNumber = 1;
    this.nextCheckpointTargetMeters = this.config.checkpointIntervalMeters;
    this.checkpointCelebrationMs = 0;
    this.activeBanner = null;
    this.rewardsScore = 0;
    return this.getSnapshot(0);
  }

  public getSnapshot(currentDistanceMeters: number): RoadMasterRewardsSnapshot {
    const remainingDist = Math.max(0, this.nextCheckpointTargetMeters - currentDistanceMeters);
    const visibleCheckpoint: VisibleCheckpointGate | null =
      remainingDist <= CHECKPOINT_VISIBLE_HORIZON_METERS
        ? {
            checkpointNumber: this.nextCheckpointNumber,
            targetDistanceMeters: this.nextCheckpointTargetMeters,
            relativeDistanceMeters: remainingDist,
          }
        : null;

    return {
      coins: this.coins.map((c) => ({ ...c })),
      coinsCollected: this.coinsCollected,
      coinBursts: this.bursts.map((b) => ({ ...b })),
      checkpointsPassed: this.checkpointsPassed,
      nextCheckpointNumber: this.nextCheckpointNumber,
      nextCheckpointTargetMeters: this.nextCheckpointTargetMeters,
      distanceToNextCheckpointMeters: remainingDist,
      visibleCheckpoint,
      checkpointCelebrationStrength: Math.max(
        0,
        Math.min(1, this.checkpointCelebrationMs / CHECKPOINT_CELEBRATION_DURATION_MS)
      ),
      activeRewardBanner: this.activeBanner ? { ...this.activeBanner } : null,
      rewardsScore: this.rewardsScore,
    };
  }

  private trySpawnFairCoin(
    playerLane: RoadLaneIndex,
    playerSpeedKmh: number,
    trafficEntities: ReadonlyArray<TrafficEntity>
  ): void {
    if (this.coins.length >= this.config.maxActiveCoins) {
      return;
    }

    const farthestCoinDist = this.coins.reduce(
      (max, c) => Math.max(max, c.relativeDistanceMeters),
      -Infinity
    );
    if (COIN_SPAWN_DISTANCE_METERS - farthestCoinDist < this.config.minCoinSpacingMeters) {
      return;
    }

    // Encourage patient to shift weight into a DIFFERENT lane from their current lane,
    // prioritizing adjacent 1-step lanes first so lateral shifts remain gentle (not rapid zigzag).
    const allLanes: RoadLaneIndex[] = [0, 1, 2];
    const differentLanes = allLanes.filter((l) => l !== playerLane);
    const gentleLanes = differentLanes.filter((l) => Math.abs(l - playerLane) === 1);
    const otherLanes = differentLanes.filter((l) => Math.abs(l - playerLane) > 1);

    const preferOrdered = [...gentleLanes, ...otherLanes];
    // Avoid repeatedly picking the exact same coin lane when another safe lane is available
    preferOrdered.sort((a, b) => {
      const aRepeat = a === this.lastSpawnedCoinLane ? 1 : 0;
      const bRepeat = b === this.lastSpawnedCoinLane ? 1 : 0;
      if (aRepeat !== bRepeat) return aRepeat - bRepeat;
      return this.rng() < 0.5 ? -1 : 1;
    });

    const chosenLane = preferOrdered.find((lane) =>
      isCoinLaneFairAndClear(lane, COIN_SPAWN_DISTANCE_METERS, trafficEntities, playerSpeedKmh)
    );
    if (chosenLane === undefined) {
      return;
    }

    this.coins.push({
      id: this.nextCoinId++,
      lane: chosenLane,
      roadU: getLaneCenterRoadU(chosenLane),
      relativeDistanceMeters: COIN_SPAWN_DISTANCE_METERS,
      spinPhaseRad: this.rng() * Math.PI * 2,
      hasCollected: false,
    });
    this.lastSpawnedCoinLane = chosenLane;
  }

  /**
   * Steps coins, collection detection, checkpoints, and reward banners.
   * Freezes cleanly when COP control is paused or disconnected.
   */
  public step(
    rawDtMs: number,
    control: Pick<
      RoadMasterControlSnapshot,
      "isActiveControl" | "isPaused" | "speedKmh" | "carRoadU" | "currentLane" | "distanceMeters"
    >,
    trafficEntities: ReadonlyArray<TrafficEntity>
  ): RoadMasterRewardsSnapshot {
    if (!control.isActiveControl || control.isPaused) {
      return this.getSnapshot(control.distanceMeters);
    }

    const dtMs = Math.max(0, Math.min(MAX_CONTROL_DT_MS, Number.isFinite(rawDtMs) ? rawDtMs : 0));
    if (dtMs <= 0) {
      return this.getSnapshot(control.distanceMeters);
    }

    const dtSec = dtMs / 1000.0;
    const playerSpeedMps = Math.max(0, control.speedKmh) / 3.6;

    // 1. Decay celebration & banner timers
    if (this.checkpointCelebrationMs > 0) {
      this.checkpointCelebrationMs = Math.max(0, this.checkpointCelebrationMs - dtMs);
    }
    if (this.activeBanner) {
      const rem = this.activeBanner.remainingMs - dtMs;
      this.activeBanner = rem > 0 ? { ...this.activeBanner, remainingMs: rem } : null;
    }

    this.bursts = this.bursts
      .map((b) => ({
        ...b,
        progressRemaining: b.progressRemaining - dtMs / COIN_EFFECT_DURATION_MS,
      }))
      .filter((b) => b.progressRemaining > 0);

    // 2. Advance stationary highway coins smoothly toward the player car & check single-collect pickup
    for (const coin of this.coins) {
      coin.relativeDistanceMeters -= playerSpeedMps * dtSec;
      coin.spinPhaseRad = (coin.spinPhaseRad + dtSec * 4.5) % (Math.PI * 2);

      if (!coin.hasCollected && doesCarCollectCoin(control.carRoadU, coin)) {
        coin.hasCollected = true;
        this.coinsCollected += 1;
        this.rewardsScore += this.config.coinRewardPoints;

        this.bursts.push({
          id: this.nextBurstId++,
          roadU: coin.roadU,
          pointsAwarded: this.config.coinRewardPoints,
          progressRemaining: 1.0,
        });

        const praise =
          COIN_PRAISE_MESSAGES[(this.coinsCollected - 1) % COIN_PRAISE_MESSAGES.length];
        this.activeBanner = {
          id: this.bannerId++,
          kind: "coin",
          title: praise,
          pointsAwarded: this.config.coinRewardPoints,
          remainingMs: REWARD_MESSAGE_DURATION_MS,
        };
      }
    }

    // Prune collected or passed coins
    this.coins = this.coins.filter(
      (c) => !c.hasCollected && c.relativeDistanceMeters >= COIN_DESPAWN_BEHIND_METERS
    );

    // 3. Check road checkpoint crossing & trigger milestone reward
    if (control.distanceMeters >= this.nextCheckpointTargetMeters) {
      const crossedNumber = this.nextCheckpointNumber;
      this.checkpointsPassed += 1;
      this.nextCheckpointNumber += 1;
      this.nextCheckpointTargetMeters += this.config.checkpointIntervalMeters;

      this.rewardsScore += this.config.checkpointBonusPoints;
      this.checkpointCelebrationMs = CHECKPOINT_CELEBRATION_DURATION_MS;

      const praise =
        CHECKPOINT_PRAISE_MESSAGES[
          (this.checkpointsPassed - 1) % CHECKPOINT_PRAISE_MESSAGES.length
        ];
      this.activeBanner = {
        id: this.bannerId++,
        kind: "checkpoint",
        title: `Checkpoint ${crossedNumber} • ${praise}`,
        pointsAwarded: this.config.checkpointBonusPoints,
        remainingMs: CHECKPOINT_CELEBRATION_DURATION_MS,
      };
    }

    // 4. Periodically spawn safe, fair coins in other lanes
    const speedFactor = Math.max(0.5, Math.min(1.6, control.speedKmh / 42));
    this.coinSpawnTimerSec -= dtSec * speedFactor;
    if (this.coinSpawnTimerSec <= 0) {
      this.trySpawnFairCoin(control.currentLane, control.speedKmh, trafficEntities);
      this.coinSpawnTimerSec = this.config.coinSpawnIntervalSec;
    }

    return this.getSnapshot(control.distanceMeters);
  }
}
