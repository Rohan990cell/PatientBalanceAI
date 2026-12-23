/**
 * Road Master — Phase 8 Results Dashboard, COP Trajectory Recording & Data Integrity
 *
 * Strictly enforces scientific & clinical data integrity:
 * - Records COP trajectory and speed telemetry ONLY from genuine connected physical
 *   Wii Balance Board readings during active driving control (never simulated or fabricated).
 * - Preserves actual event timestamps, counts, and durations; reports unavailable metrics
 *   strictly as `null` so UI and PDF render them as "--".
 * - Never presents game scores or balance driving metrics as clinical diagnoses.
 */

import { getDifficultyPreset, RoadMasterDifficulty } from "./roadMasterDifficulty";

export const ROAD_MASTER_SESSIONS_STORAGE_KEY = "pb_road_master_sessions";
export const ROAD_MASTER_NON_DIAGNOSTIC_NOTICE =
  "Informational Biofeedback Summary Only: Game scores, driving metrics, and recorded COP paths reflect exercise engagement and do not constitute a clinical diagnosis.";

export const DEFAULT_ROAD_COP_MIN_INTERVAL_MS = 50;
export const MAX_ROAD_COP_POINTS = 4000;

export interface RecordedRoadMasterCopPoint {
  timestampMs: number;
  copX: number;
  copY: number;
  copXMm: number | null;
  copYMm: number | null;
}

export interface RoadMasterSpeedTracker {
  speedSumKmh: number;
  sampleCount: number;
  maxSpeedKmh: number | null;
}

export interface RoadMasterCopTrajectoryStats {
  sampleCount: number;
  hasValidTrajectory: boolean;
  minCopX: number | null;
  maxCopX: number | null;
  minCopY: number | null;
  maxCopY: number | null;
  minCopXMm: number | null;
  maxCopXMm: number | null;
  lateralSpanMm: number | null;
  apSpanMm: number | null;
}

export type RoadMasterSessionStatus = "completed" | "ended-early";

export interface RoadMasterSessionSummary {
  sessionId: string;
  difficulty: RoadMasterDifficulty;
  difficultyLabel: string;
  sessionStatus: RoadMasterSessionStatus;
  totalScore: number | null;
  totalDistanceMeters: number | null;
  coinsCollected: number | null;
  checkpointsCompleted: number | null;
  obstaclesAvoided: number | null;
  collisions: number | null;
  averageSpeedKmh: number | null;
  maxSpeedKmh: number | null;
  sessionDurationMs: number | null;
  activeDriveDurationMs: number | null;
  wasHardwareConnected: boolean;
  copTrajectory: RecordedRoadMasterCopPoint[];
  trajectoryStats: RoadMasterCopTrajectoryStats;
  completedAtIso: string;
}

export function createFreshSpeedTracker(): RoadMasterSpeedTracker {
  return {
    speedSumKmh: 0,
    sampleCount: 0,
    maxSpeedKmh: null,
  };
}

/**
 * Records a genuine driving speed measurement during active physical board control.
 */
export function recordGenuineSpeedSample(
  tracker: RoadMasterSpeedTracker,
  speedKmh: number,
  isActiveControl: boolean
): void {
  if (!isActiveControl || typeof speedKmh !== "number" || !Number.isFinite(speedKmh) || speedKmh < 0) {
    return;
  }
  tracker.speedSumKmh += speedKmh;
  tracker.sampleCount += 1;
  tracker.maxSpeedKmh =
    tracker.maxSpeedKmh === null ? speedKmh : Math.max(tracker.maxSpeedKmh, speedKmh);
}

/**
 * Records a genuine physical Wii Balance Board COP coordinate point.
 * Rejects disconnected, inactive, simulated, or non-finite samples without fabrication.
 */
export function recordRoadMasterCopPoint(
  buffer: RecordedRoadMasterCopPoint[],
  candidate: {
    timestampMs: number;
    isConnected: boolean;
    isSimulated?: boolean;
    isActiveControl: boolean;
    copX: number | null | undefined;
    copY: number | null | undefined;
    copXMm?: number | null | undefined;
    copYMm?: number | null | undefined;
  },
  lastRecordedTimestampMs: number,
  minIntervalMs: number = DEFAULT_ROAD_COP_MIN_INTERVAL_MS
): { recorded: boolean; nextLastRecordedTimestampMs: number } {
  if (!candidate.isConnected || candidate.isSimulated === true || !candidate.isActiveControl) {
    return { recorded: false, nextLastRecordedTimestampMs: lastRecordedTimestampMs };
  }

  if (
    typeof candidate.copX !== "number" ||
    !Number.isFinite(candidate.copX) ||
    typeof candidate.copY !== "number" ||
    !Number.isFinite(candidate.copY) ||
    typeof candidate.timestampMs !== "number" ||
    !Number.isFinite(candidate.timestampMs)
  ) {
    return { recorded: false, nextLastRecordedTimestampMs: lastRecordedTimestampMs };
  }

  if (
    lastRecordedTimestampMs > 0 &&
    candidate.timestampMs - lastRecordedTimestampMs < minIntervalMs
  ) {
    return { recorded: false, nextLastRecordedTimestampMs: lastRecordedTimestampMs };
  }

  if (buffer.length >= MAX_ROAD_COP_POINTS) {
    return { recorded: false, nextLastRecordedTimestampMs: lastRecordedTimestampMs };
  }

  buffer.push({
    timestampMs: candidate.timestampMs,
    copX: Math.max(-1.0, Math.min(1.0, candidate.copX)),
    copY: Math.max(-1.0, Math.min(1.0, candidate.copY)),
    copXMm:
      typeof candidate.copXMm === "number" && Number.isFinite(candidate.copXMm)
        ? candidate.copXMm
        : null,
    copYMm:
      typeof candidate.copYMm === "number" && Number.isFinite(candidate.copYMm)
        ? candidate.copYMm
        : null,
  });

  return { recorded: true, nextLastRecordedTimestampMs: candidate.timestampMs };
}

export function computeRoadMasterCopStats(
  points: ReadonlyArray<RecordedRoadMasterCopPoint>
): RoadMasterCopTrajectoryStats {
  const valid = points.filter(
    (p) =>
      typeof p.copX === "number" &&
      Number.isFinite(p.copX) &&
      typeof p.copY === "number" &&
      Number.isFinite(p.copY)
  );

  if (valid.length < 2) {
    return {
      sampleCount: valid.length,
      hasValidTrajectory: false,
      minCopX: null,
      maxCopX: null,
      minCopY: null,
      maxCopY: null,
      minCopXMm: null,
      maxCopXMm: null,
      lateralSpanMm: null,
      apSpanMm: null,
    };
  }

  let minCopX = valid[0].copX;
  let maxCopX = valid[0].copX;
  let minCopY = valid[0].copY;
  let maxCopY = valid[0].copY;
  let minCopXMm: number | null = null;
  let maxCopXMm: number | null = null;
  let minCopYMm: number | null = null;
  let maxCopYMm: number | null = null;

  for (const p of valid) {
    if (p.copX < minCopX) minCopX = p.copX;
    if (p.copX > maxCopX) maxCopX = p.copX;
    if (p.copY < minCopY) minCopY = p.copY;
    if (p.copY > maxCopY) maxCopY = p.copY;
    if (typeof p.copXMm === "number" && Number.isFinite(p.copXMm)) {
      minCopXMm = minCopXMm === null ? p.copXMm : Math.min(minCopXMm, p.copXMm);
      maxCopXMm = maxCopXMm === null ? p.copXMm : Math.max(maxCopXMm, p.copXMm);
    }
    if (typeof p.copYMm === "number" && Number.isFinite(p.copYMm)) {
      minCopYMm = minCopYMm === null ? p.copYMm : Math.min(minCopYMm, p.copYMm);
      maxCopYMm = maxCopYMm === null ? p.copYMm : Math.max(maxCopYMm, p.copYMm);
    }
  }

  return {
    sampleCount: valid.length,
    hasValidTrajectory: true,
    minCopX,
    maxCopX,
    minCopY,
    maxCopY,
    minCopXMm,
    maxCopXMm,
    lateralSpanMm:
      minCopXMm !== null && maxCopXMm !== null ? Math.max(0, maxCopXMm - minCopXMm) : null,
    apSpanMm:
      minCopYMm !== null && maxCopYMm !== null ? Math.max(0, maxCopYMm - minCopYMm) : null,
  };
}

/**
 * Builds an immutable Road Master session results summary strictly from genuine session data.
 * Any unrecorded/unreliable metric remains strictly `null` (rendered as "--").
 */
export function buildRoadMasterSessionSummary(params: {
  sessionId: string;
  difficulty: RoadMasterDifficulty;
  isCompletedNormally: boolean;
  totalScore: number;
  distanceMeters: number;
  coinsCollected: number;
  checkpointsPassed: number;
  avoidedCount: number;
  collisionCount: number;
  trafficSpawnedCount: number;
  activeElapsedMs: number;
  wallDurationMs: number | null;
  speedTracker: RoadMasterSpeedTracker;
  wasHardwareConnected: boolean;
  copTrajectory: ReadonlyArray<RecordedRoadMasterCopPoint>;
  completedAtIso?: string;
}): RoadMasterSessionSummary {
  const {
    sessionId,
    difficulty,
    isCompletedNormally,
    totalScore,
    distanceMeters,
    coinsCollected,
    checkpointsPassed,
    avoidedCount,
    collisionCount,
    trafficSpawnedCount,
    activeElapsedMs,
    wallDurationMs,
    speedTracker,
    wasHardwareConnected,
    copTrajectory,
    completedAtIso = new Date().toISOString(),
  } = params;

  const hasActiveDriving =
    typeof activeElapsedMs === "number" && Number.isFinite(activeElapsedMs) && activeElapsedMs > 0;

  const activeDriveDurationMs = hasActiveDriving ? activeElapsedMs : null;
  const sessionDurationMs =
    typeof wallDurationMs === "number" && Number.isFinite(wallDurationMs) && wallDurationMs > 0
      ? wallDurationMs
      : activeDriveDurationMs;

  const averageSpeedKmh =
    hasActiveDriving && speedTracker.sampleCount > 0
      ? Math.round((speedTracker.speedSumKmh / speedTracker.sampleCount) * 10) / 10
      : null;

  const maxSpeedKmh =
    hasActiveDriving &&
    speedTracker.maxSpeedKmh !== null &&
    Number.isFinite(speedTracker.maxSpeedKmh)
      ? Math.round(speedTracker.maxSpeedKmh * 10) / 10
      : null;

  // Obstacles avoided is only reliable when driving actively and traffic was actually generated
  const obstaclesAvoidedReliable =
    hasActiveDriving && Number.isFinite(trafficSpawnedCount) && trafficSpawnedCount > 0;

  const cleanTrajectory = copTrajectory
    .filter(
      (p) =>
        typeof p.copX === "number" &&
        Number.isFinite(p.copX) &&
        typeof p.copY === "number" &&
        Number.isFinite(p.copY)
    )
    .map((p) => ({ ...p }));

  return {
    sessionId,
    difficulty,
    difficultyLabel: getDifficultyPreset(difficulty).label,
    sessionStatus: isCompletedNormally ? "completed" : "ended-early",
    totalScore: hasActiveDriving && Number.isFinite(totalScore) ? totalScore : null,
    totalDistanceMeters:
      hasActiveDriving && Number.isFinite(distanceMeters) ? distanceMeters : null,
    coinsCollected: hasActiveDriving ? Math.max(0, coinsCollected) : null,
    checkpointsCompleted: hasActiveDriving ? Math.max(0, checkpointsPassed) : null,
    obstaclesAvoided: obstaclesAvoidedReliable ? Math.max(0, avoidedCount) : null,
    collisions: hasActiveDriving ? Math.max(0, collisionCount) : null,
    averageSpeedKmh,
    maxSpeedKmh,
    sessionDurationMs,
    activeDriveDurationMs,
    wasHardwareConnected,
    copTrajectory: cleanTrajectory,
    trajectoryStats: computeRoadMasterCopStats(cleanTrajectory),
    completedAtIso,
  };
}

export function formatRoadMetricNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || typeof value !== "number" || !Number.isFinite(value)) {
    return "--";
  }
  return String(Math.round(value));
}

export function formatRoadSpeedKmh(speedKmh: number | null | undefined): string {
  if (
    speedKmh === null ||
    speedKmh === undefined ||
    typeof speedKmh !== "number" ||
    !Number.isFinite(speedKmh)
  ) {
    return "--";
  }
  return `${speedKmh.toFixed(1)} km/h`;
}

export function formatRoadSummaryDistance(meters: number | null | undefined): string {
  if (
    meters === null ||
    meters === undefined ||
    typeof meters !== "number" ||
    !Number.isFinite(meters) ||
    meters < 0
  ) {
    return "--";
  }
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters)} m`;
}

export function formatRoadSummaryDuration(ms: number | null | undefined): string {
  if (
    ms === null ||
    ms === undefined ||
    typeof ms !== "number" ||
    !Number.isFinite(ms) ||
    ms <= 0
  ) {
    return "--";
  }
  if (ms < 60000) {
    return `${(ms / 1000).toFixed(1)} s`;
  }
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export interface SimpleRoadStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function saveRoadMasterSessionResult(
  summary: RoadMasterSessionSummary,
  storageOverride?: SimpleRoadStorage | null
): boolean {
  try {
    const store =
      storageOverride !== undefined
        ? storageOverride
        : typeof localStorage !== "undefined"
        ? localStorage
        : null;
    if (!store) return false;

    const existing = loadSavedRoadMasterSessions(store);
    const deduped = existing.filter((s) => s.sessionId !== summary.sessionId);
    const next = [summary, ...deduped].slice(0, 50);
    store.setItem(ROAD_MASTER_SESSIONS_STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function loadSavedRoadMasterSessions(
  storageOverride?: SimpleRoadStorage | null
): RoadMasterSessionSummary[] {
  try {
    const store =
      storageOverride !== undefined
        ? storageOverride
        : typeof localStorage !== "undefined"
        ? localStorage
        : null;
    if (!store) return [];

    const raw = store.getItem(ROAD_MASTER_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RoadMasterSessionSummary[]) : [];
  } catch {
    return [];
  }
}
