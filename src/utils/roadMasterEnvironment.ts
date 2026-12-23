/**
 * Road Master — Phase 2 Three-Lane Highway Geometry, Perspective & Preview Environment
 *
 * Pure TypeScript utilities for:
 * - Three-lane highway coordinates (Left = 0, Center = 1, Right = 2).
 * - Strict road-boundary clamping so the player car stays inside road edges.
 * - Lightweight 1/z perspective projection for smooth 60 FPS forward-driving road segments
 *   and roadside scenery.
 * - Fixed-speed preview state machine (COP steering, lane switching & speed control are
 *   intentionally deferred to subsequent phases).
 */

export type RoadLaneIndex = 0 | 1 | 2;

export const ROAD_LANE_COUNT = 3;

export const LANE_LABELS: Record<RoadLaneIndex, string> = {
  0: "Left",
  1: "Center",
  2: "Right",
};

export const DEFAULT_PHASE2_LANE: RoadLaneIndex = 1;
export const PHASE2_PREVIEW_SPEED_KMH = 42;
export const MAX_ROAD_STEP_DT_MS = 60;

/**
 * Normalized half-width of the player car relative to full road width [-1.0, +1.0].
 * Each lane has width 2/3 (~0.667), so car half-width 0.19 fits comfortably inside one lane.
 */
export const CAR_HALF_WIDTH_ROAD_U = 0.19;
export const MIN_CAR_ROAD_U = -1.0 + CAR_HALF_WIDTH_ROAD_U; // -0.81
export const MAX_CAR_ROAD_U = 1.0 - CAR_HALF_WIDTH_ROAD_U; // +0.81

export interface RoadPerspectiveConfig {
  /** Horizon vertical position as fraction of canvas height [0..1]. */
  horizonYRatio: number;
  /** Half-width of highway at the horizon as fraction of canvas width. */
  roadTopHalfWidthRatio: number;
  /** Half-width of highway at the bottom edge of canvas as fraction of canvas width. */
  roadBottomHalfWidthRatio: number;
}

export const DEFAULT_ROAD_PERSPECTIVE: RoadPerspectiveConfig = {
  horizonYRatio: 0.34,
  roadTopHalfWidthRatio: 0.046,
  roadBottomHalfWidthRatio: 0.39,
};

/**
 * Returns the exact normalized lateral road center coordinate `u` in [-1.0, +1.0]
 * for a given highway lane index: Left = -2/3, Center = 0, Right = +2/3.
 */
export function getLaneCenterRoadU(lane: RoadLaneIndex): number {
  const raw = (lane - 1) * (2.0 / 3.0);
  return clampCarRoadU(raw);
}

/**
 * Strictly clamps any normalized lateral road coordinate so the player car never exits
 * the left or right asphalt road boundaries.
 */
export function clampCarRoadU(roadU: number): number {
  if (typeof roadU !== "number" || !Number.isFinite(roadU)) {
    return 0.0;
  }
  return Math.max(MIN_CAR_ROAD_U, Math.min(MAX_CAR_ROAD_U, roadU));
}

/**
 * Aligns a car smoothly/strictly to the requested lane index while enforcing road bounds.
 */
export function alignCarToLane(lane: RoadLaneIndex): {
  lane: RoadLaneIndex;
  laneLabel: string;
  carRoadU: number;
} {
  const safeLane: RoadLaneIndex = lane === 0 || lane === 1 || lane === 2 ? lane : 1;
  return {
    lane: safeLane,
    laneLabel: LANE_LABELS[safeLane],
    carRoadU: getLaneCenterRoadU(safeLane),
  };
}

/**
 * Projects a horizontal slice at depth factor `perspectiveT` (0 = horizon, 1 = camera/bottom)
 * into pixel/viewport coordinates for smooth third-person highway rendering.
 */
export function projectRoadSlice(
  perspectiveT: number,
  canvasWidth: number,
  canvasHeight: number,
  config: RoadPerspectiveConfig = DEFAULT_ROAD_PERSPECTIVE
): {
  y: number;
  centerX: number;
  halfWidth: number;
  shoulderWidth: number;
  laneDividerOffsets: [number, number];
  scale: number;
} {
  const clampedT = Math.max(0.0, Math.min(1.0, perspectiveT));
  const horizonY = canvasHeight * config.horizonYRatio;
  const y = horizonY + (canvasHeight - horizonY) * clampedT;
  const centerX = canvasWidth * 0.5;
  const halfWidth =
    canvasWidth *
    (config.roadTopHalfWidthRatio +
      (config.roadBottomHalfWidthRatio - config.roadTopHalfWidthRatio) * clampedT);
  const shoulderWidth = Math.max(2, halfWidth * 0.075);

  return {
    y,
    centerX,
    halfWidth,
    shoulderWidth,
    laneDividerOffsets: [-halfWidth / 3.0, halfWidth / 3.0],
    scale: Math.max(0.12, clampedT),
  };
}

/**
 * Maps a normalized lateral road coordinate `roadU` ([-1, +1]) at a given vertical
 * depth `perspectiveT` (e.g., player car near bottom camera plane) to viewport %.
 */
export function mapRoadUToViewportXPercent(
  roadU: number,
  perspectiveT: number = 0.88,
  config: RoadPerspectiveConfig = DEFAULT_ROAD_PERSPECTIVE
): number {
  const safeU = clampCarRoadU(roadU);
  const clampedT = Math.max(0.0, Math.min(1.0, perspectiveT));
  const halfWidthFraction =
    config.roadTopHalfWidthRatio +
    (config.roadBottomHalfWidthRatio - config.roadTopHalfWidthRatio) * clampedT;
  return 50.0 + safeU * halfWidthFraction * 100.0;
}

export interface RoadMasterEnvironmentState {
  currentLane: RoadLaneIndex;
  carRoadU: number;
  speedKmh: number;
  distanceMeters: number;
  scrollMeters: number;
  score: number;
  elapsedMs: number;
  isPaused: boolean;
}

export function createInitialRoadMasterState(
  initialPaused: boolean = false
): RoadMasterEnvironmentState {
  const aligned = alignCarToLane(DEFAULT_PHASE2_LANE);
  return {
    currentLane: aligned.lane,
    carRoadU: aligned.carRoadU,
    speedKmh: initialPaused ? 0 : PHASE2_PREVIEW_SPEED_KMH,
    distanceMeters: 0,
    scrollMeters: 0,
    score: 0,
    elapsedMs: 0,
    isPaused: initialPaused,
  };
}

/**
 * Advances the Phase 2 three-lane highway forward-driving illusion at fixed preview speed.
 * Strictly leaves lane alignment, COP steering, and scoring disabled for Phase 2.
 */
export function stepRoadMasterEnvironment(
  state: RoadMasterEnvironmentState,
  rawDtMs: number,
  isPaused: boolean
): RoadMasterEnvironmentState {
  const aligned = alignCarToLane(DEFAULT_PHASE2_LANE);

  if (isPaused) {
    return {
      ...state,
      currentLane: aligned.lane,
      carRoadU: aligned.carRoadU,
      speedKmh: 0,
      isPaused: true,
    };
  }

  const dtMs = Math.max(0, Math.min(MAX_ROAD_STEP_DT_MS, Number.isFinite(rawDtMs) ? rawDtMs : 0));
  const dtSec = dtMs / 1000.0;
  const speedMetersPerSec = PHASE2_PREVIEW_SPEED_KMH / 3.6;
  const deltaMeters = speedMetersPerSec * dtSec;

  return {
    currentLane: aligned.lane,
    carRoadU: aligned.carRoadU,
    speedKmh: PHASE2_PREVIEW_SPEED_KMH,
    distanceMeters: state.distanceMeters + deltaMeters,
    scrollMeters: state.scrollMeters + deltaMeters,
    score: 0,
    elapsedMs: state.elapsedMs + dtMs,
    isPaused: false,
  };
}

export function formatRoadDistance(meters: number): string {
  const safeMeters = Math.max(0, Number.isFinite(meters) ? meters : 0);
  if (safeMeters >= 1000) {
    return `${(safeMeters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(safeMeters)} m`;
}

export function formatRoadTimer(ms: number): string {
  const totalSec = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
