/**
 * Road Master — Phase 4 Highway Traffic, Obstacle Generation & Collision Engine
 *
 * Implements:
 * - Three distinct highway entity types travelling in the same direction (or stationary):
 *   1. Passenger cars (`passenger-car`)
 *   2. Delivery/cargo trucks (`truck`)
 *   3. Stationary highway road obstacles (`road-obstacle`, e.g., safety barricade & cones)
 * - 3-lane guaranteed-passable traffic wave generator (never blocks all 3 lanes
 *   simultaneously, predicts multi-second relative motion to prevent diagonal pinch traps,
 *   and enforces generous lane-switch reaction gaps).
 * - Single-event 2D bounding-box collision detection with configurable avoidance rewards
 *   and collision penalties, plus gentle non-startling feedback timers.
 */

import { MAX_CONTROL_DT_MS, RoadMasterControlSnapshot } from "./roadMasterControl";
import { getLaneCenterRoadU, RoadLaneIndex } from "./roadMasterEnvironment";

export type TrafficEntityKind = "passenger-car" | "truck" | "road-obstacle";

export type TrafficColorVariant = "amber" | "teal" | "coral" | "violet";

export interface TrafficEntity {
  id: number;
  kind: TrafficEntityKind;
  colorVariant: TrafficColorVariant;
  lane: RoadLaneIndex;
  roadU: number;
  /** Distance (meters) from player car reference to the rear of this entity (> 0 = ahead). */
  relativeDistanceMeters: number;
  /** Physical length along highway (meters). */
  lengthMeters: number;
  /** Forward ground speed along highway in same direction as player (km/h, >= 0). */
  speedKmh: number;
  /** Normalized lateral half-width in road U coordinates [-1, +1]. */
  hitboxHalfU: number;
  /** Prevents double-counting collision penalty on the same obstacle. */
  hasCollided: boolean;
  /** Prevents double-counting avoidance reward on the same obstacle. */
  hasPassed: boolean;
}

export interface RoadMasterTrafficConfig {
  /** Base time between traffic wave spawns at cruising speed (seconds). */
  spawnIntervalSec: number;
  /** Minimum longitudinal gap ahead between consecutive waves (meters). */
  minWaveGapMeters: number;
  /** Maximum lanes blocked in a single wave (clamped to [1, 2] — never blocks all 3). */
  maxBlockedLanesPerWave: 1 | 2;
  /** Maximum simultaneous active traffic/obstacles tracked ahead on highway. */
  maxActiveEntities: number;
  /** Fraction [0.05..0.55] of spawns that are stationary road obstacles (`road-obstacle`). */
  obstacleFrequency?: number;
  /** Forward speed of passenger cars travelling in same direction (km/h). */
  passengerCarSpeedKmh: number;
  /** Forward speed of cargo trucks travelling in same direction (km/h). */
  truckSpeedKmh: number;
  /** Points awarded once per obstacle/vehicle cleanly avoided. */
  avoidanceRewardPoints: number;
  /** Points deducted once per obstacle/vehicle collided with. */
  collisionPenaltyPoints: number;
  /** Whether score may drop below 0 (false keeps rehab scores >= 0). */
  allowNegativeScore: boolean;
}

export const DEFAULT_TRAFFIC_CONFIG: RoadMasterTrafficConfig = {
  spawnIntervalSec: 2.1,
  minWaveGapMeters: 28,
  maxBlockedLanesPerWave: 2,
  maxActiveEntities: 7,
  obstacleFrequency: 0.22,
  passengerCarSpeedKmh: 13,
  truckSpeedKmh: 9,
  avoidanceRewardPoints: 10,
  collisionPenaltyPoints: 15,
  allowNegativeScore: false,
};

export const SPAWN_DISTANCE_METERS = 92;
export const DESPAWN_BEHIND_METERS = -6.5;
export const DESPAWN_AHEAD_METERS = 140;

export const PLAYER_HITBOX_HALF_U = 0.17;
export const PLAYER_FRONT_BUMPER_METERS = 2.6;
export const PLAYER_REAR_BUMPER_METERS = -1.2;

export const COLLISION_FEEDBACK_DURATION_MS = 950;
export const REWARD_FEEDBACK_DURATION_MS = 750;

export interface TrafficEventBanner {
  id: number;
  kind: "avoided" | "collision";
  pointsDelta: number;
  label: string;
  remainingMs: number;
}

export interface RoadMasterTrafficSnapshot {
  entities: TrafficEntity[];
  score: number;
  avoidedCount: number;
  collisionCount: number;
  lastCollisionEntityKind: TrafficEntityKind | null;
  /** Smooth 0..1 intensity decaying gently after a collision (no strobe/flash). */
  collisionEffectStrength: number;
  activeFeedbackBanner: TrafficEventBanner | null;
  spawnedCount: number;
}

const ENTITY_COLORS: TrafficColorVariant[] = ["amber", "teal", "coral", "violet"];

export const TRAFFIC_ENTITY_SPECS: Record<
  TrafficEntityKind,
  { lengthMeters: number; hitboxHalfU: number; label: string }
> = {
  "passenger-car": { lengthMeters: 4.0, hitboxHalfU: 0.175, label: "Car" },
  truck: { lengthMeters: 6.2, hitboxHalfU: 0.205, label: "Truck" },
  "road-obstacle": { lengthMeters: 2.0, hitboxHalfU: 0.18, label: "Road Barrier" },
};

export function normalizeTrafficConfig(
  partial: Partial<RoadMasterTrafficConfig> = {}
): RoadMasterTrafficConfig {
  const spawnIntervalSec = Math.max(
    1.0,
    Math.min(5.0, Number.isFinite(partial.spawnIntervalSec) ? Number(partial.spawnIntervalSec) : DEFAULT_TRAFFIC_CONFIG.spawnIntervalSec)
  );
  const minWaveGapMeters = Math.max(
    20,
    Math.min(60, Number.isFinite(partial.minWaveGapMeters) ? Number(partial.minWaveGapMeters) : DEFAULT_TRAFFIC_CONFIG.minWaveGapMeters)
  );
  // Strictly never allow blocking all 3 lanes (max 2)
  const rawMaxBlocked = partial.maxBlockedLanesPerWave ?? DEFAULT_TRAFFIC_CONFIG.maxBlockedLanesPerWave;
  const maxBlockedLanesPerWave: 1 | 2 = rawMaxBlocked <= 1 ? 1 : 2;
  const maxActiveEntities = Math.max(
    2,
    Math.min(14, Math.round(Number.isFinite(partial.maxActiveEntities) ? Number(partial.maxActiveEntities) : DEFAULT_TRAFFIC_CONFIG.maxActiveEntities))
  );
  const passengerCarSpeedKmh = Math.max(
    4,
    Math.min(28, Number.isFinite(partial.passengerCarSpeedKmh) ? Number(partial.passengerCarSpeedKmh) : DEFAULT_TRAFFIC_CONFIG.passengerCarSpeedKmh)
  );
  const truckSpeedKmh = Math.max(
    3,
    Math.min(passengerCarSpeedKmh, Number.isFinite(partial.truckSpeedKmh) ? Number(partial.truckSpeedKmh) : DEFAULT_TRAFFIC_CONFIG.truckSpeedKmh)
  );
  const avoidanceRewardPoints = Math.max(
    0,
    Math.min(100, Math.round(Number.isFinite(partial.avoidanceRewardPoints) ? Number(partial.avoidanceRewardPoints) : DEFAULT_TRAFFIC_CONFIG.avoidanceRewardPoints))
  );
  const collisionPenaltyPoints = Math.max(
    0,
    Math.min(100, Math.round(Number.isFinite(partial.collisionPenaltyPoints) ? Number(partial.collisionPenaltyPoints) : DEFAULT_TRAFFIC_CONFIG.collisionPenaltyPoints))
  );
  const obstacleFrequency = Math.max(
    0.05,
    Math.min(
      0.55,
      Number.isFinite(partial.obstacleFrequency)
        ? Number(partial.obstacleFrequency)
        : DEFAULT_TRAFFIC_CONFIG.obstacleFrequency ?? 0.22
    )
  );

  return {
    spawnIntervalSec,
    minWaveGapMeters,
    maxBlockedLanesPerWave,
    maxActiveEntities,
    obstacleFrequency,
    passengerCarSpeedKmh,
    truckSpeedKmh,
    avoidanceRewardPoints,
    collisionPenaltyPoints,
    allowNegativeScore: Boolean(partial.allowNegativeScore),
  };
}

/**
 * Computes pinhole perspective factor T in [0..1] (0 = horizon, 0.90 = player car bumper)
 * from longitudinal distance ahead of player car in meters.
 */
export function mapDistanceMetersToPerspectiveT(distanceMeters: number): number {
  const zCam = 10.0;
  const effectiveZ = zCam + Math.max(-5.0, distanceMeters);
  return 0.9 * (zCam / effectiveZ);
}

/**
 * Checks spatial 2D bounding-box intersection between the player car and a highway entity.
 */
export function doesCarCollideWithEntity(
  playerCarRoadU: number,
  entity: Pick<TrafficEntity, "roadU" | "hitboxHalfU" | "relativeDistanceMeters" | "lengthMeters">
): boolean {
  const lateralOverlap =
    Math.abs(playerCarRoadU - entity.roadU) < PLAYER_HITBOX_HALF_U + entity.hitboxHalfU;
  if (!lateralOverlap) {
    return false;
  }

  const entityRear = entity.relativeDistanceMeters;
  const entityFront = entityRear + entity.lengthMeters;
  return entityRear <= PLAYER_FRONT_BUMPER_METERS && entityFront >= PLAYER_REAR_BUMPER_METERS;
}

/**
 * Verifies whether adding `candidates` to `existing` preserves at least one open lane
 * across all longitudinal slices over the next 8 seconds of relative traffic motion.
 */
export function hasAlwaysPassableCorridor(
  existing: ReadonlyArray<
    Pick<TrafficEntity, "lane" | "relativeDistanceMeters" | "lengthMeters" | "speedKmh">
  >,
  candidates: ReadonlyArray<
    Pick<TrafficEntity, "lane" | "relativeDistanceMeters" | "lengthMeters" | "speedKmh">
  >,
  corridorCheckHalfWindowMeters: number = 8.5
): boolean {
  const combined = [...existing, ...candidates];
  if (combined.length < 3) {
    return true;
  }

  // Evaluate at horizon and across approach window [0s .. 8s] so faster cars never align
  // across all 3 lanes to form a moving wall.
  for (let tSec = 0; tSec <= 8.0; tSec += 0.5) {
    for (let i = 0; i < combined.length; i++) {
      const anchorZ =
        combined[i].relativeDistanceMeters + (combined[i].speedKmh / 3.6) * tSec;
      const blockedLanes = new Set<RoadLaneIndex>();

      for (let j = 0; j < combined.length; j++) {
        const zRear =
          combined[j].relativeDistanceMeters + (combined[j].speedKmh / 3.6) * tSec;
        const zFront = zRear + combined[j].lengthMeters;
        if (
          zFront >= anchorZ - corridorCheckHalfWindowMeters &&
          zRear <= anchorZ + corridorCheckHalfWindowMeters
        ) {
          blockedLanes.add(combined[j].lane);
        }
      }

      if (blockedLanes.size >= 3) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Manages traffic/obstacle generation, relative motion, collision/avoidance scoring,
 * and anti-impossible-blockade guarantees for Road Master Phase 4.
 */
export class RoadMasterTrafficEngine {
  private config: RoadMasterTrafficConfig;
  private rng: () => number;
  private entities: TrafficEntity[] = [];
  private nextEntityId = 1;
  private spawnTimerSec = 0.8; // Initial warm-up grace before first obstacle spawns
  private waveCount = 0;
  private lastOpenLane: RoadLaneIndex = 1;

  private score = 0;
  private avoidedCount = 0;
  private collisionCount = 0;
  private lastCollisionEntityKind: TrafficEntityKind | null = null;
  private collisionFeedbackRemainingMs = 0;
  private bannerId = 1;
  private activeBanner: TrafficEventBanner | null = null;
  private spawnedCount = 0;

  constructor(
    config: Partial<RoadMasterTrafficConfig> = {},
    rng: () => number = Math.random
  ) {
    this.config = normalizeTrafficConfig(config);
    this.rng = rng;
  }

  public updateConfig(partial: Partial<RoadMasterTrafficConfig>): void {
    this.config = normalizeTrafficConfig({ ...this.config, ...partial });
  }

  public getConfig(): RoadMasterTrafficConfig {
    return { ...this.config };
  }

  public reset(): RoadMasterTrafficSnapshot {
    this.entities = [];
    this.nextEntityId = 1;
    this.spawnTimerSec = 0.9;
    this.waveCount = 0;
    this.lastOpenLane = 1;
    this.score = 0;
    this.avoidedCount = 0;
    this.collisionCount = 0;
    this.lastCollisionEntityKind = null;
    this.collisionFeedbackRemainingMs = 0;
    this.activeBanner = null;
    this.spawnedCount = 0;
    return this.getSnapshot();
  }

  public getSnapshot(): RoadMasterTrafficSnapshot {
    const strength = Math.max(
      0,
      Math.min(1, this.collisionFeedbackRemainingMs / COLLISION_FEEDBACK_DURATION_MS)
    );
    return {
      entities: this.entities.map((e) => ({ ...e })),
      score: this.score,
      avoidedCount: this.avoidedCount,
      collisionCount: this.collisionCount,
      lastCollisionEntityKind: this.lastCollisionEntityKind,
      collisionEffectStrength: strength,
      activeFeedbackBanner: this.activeBanner ? { ...this.activeBanner } : null,
      spawnedCount: this.spawnedCount,
    };
  }

  private pickEntityKindAndSpeed(lane: RoadLaneIndex, baseSpawnDist: number): {
    kind: TrafficEntityKind;
    speedKmh: number;
  } {
    const r = this.rng();
    const obsFreq = this.config.obstacleFrequency ?? 0.22;
    const vehicleSpan = 1.0 - obsFreq;
    const carCutoff = vehicleSpan * 0.615;
    let kind: TrafficEntityKind =
      r < carCutoff ? "passenger-car" : r < vehicleSpan ? "truck" : "road-obstacle";

    let rawSpeedKmh =
      kind === "passenger-car"
        ? this.config.passengerCarSpeedKmh
        : kind === "truck"
        ? this.config.truckSpeedKmh
        : 0;

    // Keep longitudinal flow natural in the same lane: if an existing vehicle closer
    // to the player in this lane is travelling faster toward our horizon spawn point,
    // pick a vehicle moving at least as fast so vehicles don't bunch up.
    const sameLaneBehind = this.entities
      .filter((e) => e.lane === lane && e.relativeDistanceMeters < baseSpawnDist)
      .sort((a, b) => b.relativeDistanceMeters - a.relativeDistanceMeters)[0];

    if (
      sameLaneBehind &&
      sameLaneBehind.speedKmh > 0 &&
      baseSpawnDist - sameLaneBehind.relativeDistanceMeters < 22 &&
      rawSpeedKmh < sameLaneBehind.speedKmh
    ) {
      kind = "passenger-car";
      rawSpeedKmh = Math.max(this.config.passengerCarSpeedKmh, sameLaneBehind.speedKmh);
    }

    return { kind, speedKmh: rawSpeedKmh };
  }

  private trySpawnWave(playerSpeedKmh: number): void {
    if (this.entities.length >= this.config.maxActiveEntities) {
      return;
    }

    const effectiveWaveGap = Math.max(
      this.config.minWaveGapMeters,
      (Math.max(playerSpeedKmh, 35) / 3.6) * 2.1
    );

    const farthestEntity = this.entities.reduce<TrafficEntity | null>(
      (acc, cur) =>
        !acc || cur.relativeDistanceMeters > acc.relativeDistanceMeters ? cur : acc,
      null
    );

    if (
      farthestEntity &&
      SPAWN_DISTANCE_METERS - (farthestEntity.relativeDistanceMeters + farthestEntity.lengthMeters) <
        effectiveWaveGap
    ) {
      return;
    }

    // Decide 1 or 2 blocked lanes while guaranteeing open corridor across waves
    const desiredCount =
      this.config.maxBlockedLanesPerWave === 1
        ? 1
        : this.rng() < 0.55 && this.entities.length + 2 <= this.config.maxActiveEntities
        ? 2
        : 1;

    // Choose an open lane guaranteed to stay clear in this wave; prefer 1-step reachability
    // from the previous wave's open lane when spacing is tight.
    const allLanes: RoadLaneIndex[] = [0, 1, 2];
    let candidateOpenLanes: RoadLaneIndex[];
    if (
      farthestEntity &&
      SPAWN_DISTANCE_METERS - farthestEntity.relativeDistanceMeters < effectiveWaveGap * 1.45
    ) {
      candidateOpenLanes = allLanes.filter(
        (lane) => Math.abs(lane - this.lastOpenLane) <= 1
      );
    } else {
      candidateOpenLanes = allLanes;
    }

    const chosenOpenLane =
      candidateOpenLanes[Math.floor(this.rng() * candidateOpenLanes.length)] ?? 1;
    const blockedPool = allLanes.filter((lane) => lane !== chosenOpenLane);

    // Shuffle blockedPool deterministically via this.rng()
    if (blockedPool.length === 2 && this.rng() < 0.5) {
      const tmp = blockedPool[0];
      blockedPool[0] = blockedPool[1];
      blockedPool[1] = tmp;
    }

    const chosenBlockedLanes = blockedPool.slice(0, desiredCount);
    const candidates: TrafficEntity[] = [];

    for (let idx = 0; idx < chosenBlockedLanes.length; idx++) {
      const lane = chosenBlockedLanes[idx];
      const specPick = this.pickEntityKindAndSpeed(lane, SPAWN_DISTANCE_METERS);
      const spec = TRAFFIC_ENTITY_SPECS[specPick.kind];
      const candidate: TrafficEntity = {
        id: this.nextEntityId,
        kind: specPick.kind,
        colorVariant: ENTITY_COLORS[(this.nextEntityId + idx) % ENTITY_COLORS.length],
        lane,
        roadU: getLaneCenterRoadU(lane),
        relativeDistanceMeters: SPAWN_DISTANCE_METERS + idx * 1.5,
        lengthMeters: spec.lengthMeters,
        speedKmh: specPick.speedKmh,
        hitboxHalfU: spec.hitboxHalfU,
        hasCollided: false,
        hasPassed: false,
      };

      if (hasAlwaysPassableCorridor(this.entities, [...candidates, candidate])) {
        this.nextEntityId += 1;
        candidates.push(candidate);
      }
    }

    if (candidates.length > 0) {
      this.entities.push(...candidates);
      this.spawnedCount += candidates.length;
      this.waveCount += 1;
      this.lastOpenLane = chosenOpenLane;
    }
  }

  /**
   * Advances all traffic vehicles/obstacles, checks collisions & avoidance rewards once per entity,
   * and spawns new guaranteed-passable highway waves when active hardware control is engaged.
   */
  public step(
    rawDtMs: number,
    control: Pick<RoadMasterControlSnapshot, "isActiveControl" | "isPaused" | "speedKmh" | "carRoadU">
  ): RoadMasterTrafficSnapshot {
    if (!control.isActiveControl || control.isPaused) {
      return this.getSnapshot();
    }

    const dtMs = Math.max(0, Math.min(MAX_CONTROL_DT_MS, Number.isFinite(rawDtMs) ? rawDtMs : 0));
    if (dtMs <= 0) {
      return this.getSnapshot();
    }

    const dtSec = dtMs / 1000.0;
    const playerSpeedMps = Math.max(0, control.speedKmh) / 3.6;

    // 1. Decay gentle feedback timers
    if (this.collisionFeedbackRemainingMs > 0) {
      this.collisionFeedbackRemainingMs = Math.max(0, this.collisionFeedbackRemainingMs - dtMs);
    }
    if (this.activeBanner) {
      const nextRemaining = this.activeBanner.remainingMs - dtMs;
      this.activeBanner =
        nextRemaining > 0 ? { ...this.activeBanner, remainingMs: nextRemaining } : null;
    }

    // 2. Advance traffic along lanes with safe following separation in the same lane
    const laneSorted: Record<RoadLaneIndex, TrafficEntity[]> = { 0: [], 1: [], 2: [] };
    for (const entity of this.entities) {
      laneSorted[entity.lane].push(entity);
    }

    for (const lane of [0, 1, 2] as const) {
      const list = laneSorted[lane];
      // Sort front-to-back (descending relativeDistanceMeters) so trailing vehicles respect lead gap
      list.sort((a, b) => b.relativeDistanceMeters - a.relativeDistanceMeters);
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        const entitySpeedMps = Math.max(0, entity.speedKmh) / 3.6;
        let nextDist = entity.relativeDistanceMeters + (entitySpeedMps - playerSpeedMps) * dtSec;

        if (i > 0) {
          const lead = list[i - 1];
          const minRearDistBehindLead = lead.relativeDistanceMeters - entity.lengthMeters - 6.0;
          if (nextDist > minRearDistBehindLead && entity.speedKmh > lead.speedKmh) {
            entity.speedKmh = lead.speedKmh;
            nextDist = minRearDistBehindLead;
          }
        }

        entity.relativeDistanceMeters = nextDist;
      }
    }

    // 3. Collision detection & single-count avoidance rewards
    for (const entity of this.entities) {
      if (!entity.hasCollided && doesCarCollideWithEntity(control.carRoadU, entity)) {
        entity.hasCollided = true;
        this.collisionCount += 1;
        this.lastCollisionEntityKind = entity.kind;

        const nextScore = this.score - this.config.collisionPenaltyPoints;
        this.score = this.config.allowNegativeScore ? nextScore : Math.max(0, nextScore);

        this.collisionFeedbackRemainingMs = COLLISION_FEEDBACK_DURATION_MS;
        this.activeBanner = {
          id: this.bannerId++,
          kind: "collision",
          pointsDelta: -this.config.collisionPenaltyPoints,
          label: `${TRAFFIC_ENTITY_SPECS[entity.kind].label} Contact`,
          remainingMs: COLLISION_FEEDBACK_DURATION_MS,
        };
      } else if (
        !entity.hasCollided &&
        !entity.hasPassed &&
        entity.relativeDistanceMeters + entity.lengthMeters < PLAYER_REAR_BUMPER_METERS
      ) {
        entity.hasPassed = true;
        this.avoidedCount += 1;
        this.score += this.config.avoidanceRewardPoints;
        this.activeBanner = {
          id: this.bannerId++,
          kind: "avoided",
          pointsDelta: this.config.avoidanceRewardPoints,
          label: `Clean Pass`,
          remainingMs: REWARD_FEEDBACK_DURATION_MS,
        };
      }
    }

    // 4. Prune out-of-range entities
    this.entities = this.entities.filter(
      (e) =>
        e.relativeDistanceMeters + e.lengthMeters >= DESPAWN_BEHIND_METERS &&
        e.relativeDistanceMeters <= DESPAWN_AHEAD_METERS
    );

    // 5. Spawn new waves based on configurable spawnIntervalSec (scales smoothly with speed)
    const speedFactor = Math.max(0.45, Math.min(1.8, control.speedKmh / 42));
    this.spawnTimerSec -= dtSec * speedFactor;
    if (this.spawnTimerSec <= 0) {
      this.trySpawnWave(control.speedKmh);
      this.spawnTimerSec = this.config.spawnIntervalSec;
    }

    void this.waveCount;
    return this.getSnapshot();
  }
}
