import assert from "node:assert/strict";
import { buildRoadMasterPdfDocument } from "../services/roadMasterPdfReport";
import { RoadMasterAudioService } from "./roadMasterAudio";
import { RoadMasterControlEngine } from "./roadMasterControl";
import { resolveDifficultyBundle } from "./roadMasterDifficulty";
import {
  buildRoadMasterSessionSummary,
  computeRoadMasterCopStats,
  createFreshSpeedTracker,
  formatRoadMetricNumber,
  formatRoadSpeedKmh,
  formatRoadSummaryDistance,
  formatRoadSummaryDuration,
  loadSavedRoadMasterSessions,
  recordGenuineSpeedSample,
  RecordedRoadMasterCopPoint,
  recordRoadMasterCopPoint,
  ROAD_MASTER_NON_DIAGNOSTIC_NOTICE,
  ROAD_MASTER_SESSIONS_STORAGE_KEY,
  saveRoadMasterSessionResult,
  SimpleRoadStorage,
} from "./roadMasterResults";
import { RoadMasterRewardsEngine } from "./roadMasterRewards";
import { RoadMasterTrafficEngine } from "./roadMasterTraffic";

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`PASS: ${name}`);
}

runTest("records genuine COP trajectory and rejects simulated, disconnected, or non-finite samples", () => {
  const buf: RecordedRoadMasterCopPoint[] = [];
  let lastTs = 0;

  // Rejected: simulated
  let res = recordRoadMasterCopPoint(
    buf,
    {
      timestampMs: 1000,
      isConnected: true,
      isSimulated: true,
      isActiveControl: true,
      copX: 0.2,
      copY: 0.3,
    },
    lastTs
  );
  assert.equal(res.recorded, false);
  assert.equal(buf.length, 0);

  // Rejected: disconnected or paused (!isActiveControl)
  res = recordRoadMasterCopPoint(
    buf,
    {
      timestampMs: 1100,
      isConnected: false,
      isSimulated: false,
      isActiveControl: false,
      copX: 0.2,
      copY: 0.3,
    },
    lastTs
  );
  assert.equal(res.recorded, false);

  // Rejected: NaN
  res = recordRoadMasterCopPoint(
    buf,
    {
      timestampMs: 1200,
      isConnected: true,
      isSimulated: false,
      isActiveControl: true,
      copX: Number.NaN,
      copY: 0.1,
    },
    lastTs
  );
  assert.equal(res.recorded, false);

  // Accepted genuine readings >= 50ms apart
  res = recordRoadMasterCopPoint(
    buf,
    {
      timestampMs: 1300,
      isConnected: true,
      isSimulated: false,
      isActiveControl: true,
      copX: -0.25,
      copY: 0.15,
      copXMm: -55.75,
      copYMm: 17.85,
    },
    lastTs
  );
  assert.equal(res.recorded, true);
  lastTs = res.nextLastRecordedTimestampMs;

  // Throttled (< 50ms)
  res = recordRoadMasterCopPoint(
    buf,
    {
      timestampMs: 1320,
      isConnected: true,
      isSimulated: false,
      isActiveControl: true,
      copX: 0.0,
      copY: 0.0,
    },
    lastTs
  );
  assert.equal(res.recorded, false);

  // Second accepted reading >= 50ms later
  res = recordRoadMasterCopPoint(
    buf,
    {
      timestampMs: 1360,
      isConnected: true,
      isSimulated: false,
      isActiveControl: true,
      copX: 0.3,
      copY: -0.1,
      copXMm: 66.9,
      copYMm: -11.9,
    },
    lastTs
  );
  assert.equal(res.recorded, true);
  assert.equal(buf.length, 2);

  const stats = computeRoadMasterCopStats(buf);
  assert.equal(stats.hasValidTrajectory, true);
  assert.equal(stats.sampleCount, 2);
  assert.equal(stats.minCopX, -0.25);
  assert.equal(stats.maxCopX, 0.3);
  assert.ok(Math.abs((stats.lateralSpanMm ?? 0) - 122.65) < 0.01);
  assert.ok(Math.abs((stats.apSpanMm ?? 0) - 29.75) < 0.01);
});

runTest("unavailable and unreliable session metrics stay strictly null and format as '--'", () => {
  const emptySpeed = createFreshSpeedTracker();
  recordGenuineSpeedSample(emptySpeed, 50, false); // Inactive sample must be ignored
  assert.equal(emptySpeed.sampleCount, 0);

  const summary = buildRoadMasterSessionSummary({
    sessionId: "rm_empty_1",
    difficulty: "easy",
    isCompletedNormally: false,
    totalScore: 0,
    distanceMeters: 0,
    coinsCollected: 0,
    checkpointsPassed: 0,
    avoidedCount: 0,
    collisionCount: 0,
    trafficSpawnedCount: 0,
    activeElapsedMs: 0,
    wallDurationMs: 0,
    speedTracker: emptySpeed,
    wasHardwareConnected: false,
    copTrajectory: [],
  });

  assert.equal(summary.totalScore, null);
  assert.equal(summary.totalDistanceMeters, null);
  assert.equal(summary.coinsCollected, null);
  assert.equal(summary.checkpointsCompleted, null);
  assert.equal(summary.obstaclesAvoided, null);
  assert.equal(summary.collisions, null);
  assert.equal(summary.averageSpeedKmh, null);
  assert.equal(summary.maxSpeedKmh, null);
  assert.equal(summary.sessionDurationMs, null);
  assert.equal(summary.trajectoryStats.hasValidTrajectory, false);

  assert.equal(formatRoadMetricNumber(summary.totalScore), "--");
  assert.equal(formatRoadSummaryDistance(summary.totalDistanceMeters), "--");
  assert.equal(formatRoadSpeedKmh(summary.averageSpeedKmh), "--");
  assert.equal(formatRoadSpeedKmh(summary.maxSpeedKmh), "--");
  assert.equal(formatRoadSummaryDuration(summary.sessionDurationMs), "--");
});

runTest("end-to-end driving session builds accurate metrics, PDF report, and isolates fresh replays", () => {
  const bundle = resolveDifficultyBundle("moderate");
  const control = new RoadMasterControlEngine(bundle.controlConfig);
  const traffic = new RoadMasterTrafficEngine(bundle.trafficConfig);
  const rewards = new RoadMasterRewardsEngine(bundle.rewardsConfig);
  const audio = new RoadMasterAudioService({ isMuted: true });

  control.reset();
  traffic.reset();
  rewards.reset();
  audio.resetSessionTracking();

  const speedTracker = createFreshSpeedTracker();
  const trajectory: RecordedRoadMasterCopPoint[] = [];
  let lastCopTs = 0;
  let nowMs = 1000;
  let score = 0;
  let prevAvoid = 0;
  let prevHit = 0;
  let prevCoin = 0;
  let prevCp = 0;

  // Simulate full 12-second active real-board drive with left, right, forward & back leans
  for (let i = 0; i < 300; i++) {
    nowMs += 40;
    const copX = i < 60 ? 0.0 : i < 130 ? -0.34 : i < 180 ? 0.0 : 0.34;
    const copY = i < 100 ? 0.55 : i < 200 ? -0.35 : 0.1;

    const cSnap = control.update(
      { copX, copY, copXMm: copX * 223, copYMm: copY * 119, totalWeight: 68, isConnected: true },
      nowMs,
      false
    );
    const tSnap = traffic.step(40, cSnap);
    const rSnap = rewards.step(40, cSnap, tSnap.entities);

    recordGenuineSpeedSample(speedTracker, cSnap.speedKmh, cSnap.isActiveControl);
    const rec = recordRoadMasterCopPoint(
      trajectory,
      {
        timestampMs: nowMs,
        isConnected: true,
        isSimulated: false,
        isActiveControl: cSnap.isActiveControl,
        copX: cSnap.validCopX,
        copY: cSnap.validCopY,
        copXMm: cSnap.validCopXMm,
        copYMm: cSnap.validCopYMm,
      },
      lastCopTs
    );
    lastCopTs = rec.nextLastRecordedTimestampMs;

    score +=
      (tSnap.avoidedCount - prevAvoid) * bundle.trafficConfig.avoidanceRewardPoints +
      (rSnap.coinsCollected - prevCoin) * bundle.rewardsConfig.coinRewardPoints +
      (rSnap.checkpointsPassed - prevCp) * bundle.rewardsConfig.checkpointBonusPoints -
      (tSnap.collisionCount - prevHit) * bundle.trafficConfig.collisionPenaltyPoints;
    score = Math.max(0, score);

    prevAvoid = tSnap.avoidedCount;
    prevHit = tSnap.collisionCount;
    prevCoin = rSnap.coinsCollected;
    prevCp = rSnap.checkpointsPassed;
  }

  const finalC = control.update(
    { copX: 0, copY: 0, totalWeight: 68, isConnected: true },
    nowMs + 20,
    true
  );
  const finalT = traffic.getSnapshot();
  const finalR = rewards.getSnapshot(finalC.distanceMeters);

  const summary = buildRoadMasterSessionSummary({
    sessionId: "rm_e2e_session_1",
    difficulty: "moderate",
    isCompletedNormally: true,
    totalScore: score,
    distanceMeters: finalC.distanceMeters,
    coinsCollected: finalR.coinsCollected,
    checkpointsPassed: finalR.checkpointsPassed,
    avoidedCount: finalT.avoidedCount,
    collisionCount: finalT.collisionCount,
    trafficSpawnedCount: finalT.spawnedCount,
    activeElapsedMs: finalC.elapsedMs,
    wallDurationMs: 12000,
    speedTracker,
    wasHardwareConnected: true,
    copTrajectory: trajectory,
  });

  assert.equal(summary.sessionStatus, "completed");
  assert.ok((summary.totalDistanceMeters ?? 0) > 80);
  assert.ok((summary.averageSpeedKmh ?? 0) > 15);
  assert.ok((summary.maxSpeedKmh ?? 0) >= (summary.averageSpeedKmh ?? 0));
  assert.equal(summary.trajectoryStats.hasValidTrajectory, true);
  assert.ok(summary.trajectoryStats.sampleCount > 100);
  assert.ok(ROAD_MASTER_NON_DIAGNOSTIC_NOTICE.toLowerCase().includes("not constitute a clinical diagnosis"));

  // Verify PDF report builds cleanly without throwing and stays strictly separate from Fruit Catcher storage
  const pdfDoc = buildRoadMasterPdfDocument(summary);
  assert.ok(pdfDoc.output("arraybuffer").byteLength > 1000);

  const mapStore = new Map<string, string>();
  mapStore.set("pb_fruit_catcher_sessions", '[{"sessionId":"fc_1"}]');
  const mockStorage: SimpleRoadStorage = {
    getItem: (k) => mapStore.get(k) ?? null,
    setItem: (k, v) => {
      mapStore.set(k, v);
    },
  };
  assert.equal(saveRoadMasterSessionResult(summary, mockStorage), true);
  assert.equal(loadSavedRoadMasterSessions(mockStorage).length, 1);
  assert.equal(loadSavedRoadMasterSessions(mockStorage)[0].sessionId, "rm_e2e_session_1");
  assert.equal(mapStore.get("pb_fruit_catcher_sessions"), '[{"sessionId":"fc_1"}]');
  assert.equal(ROAD_MASTER_SESSIONS_STORAGE_KEY, "pb_road_master_sessions");

  // Play Again reset clears all engines and telemetry completely cleanly
  const freshControl = control.reset();
  const freshTraffic = traffic.reset();
  const freshRewards = rewards.reset();
  const freshSpeed = createFreshSpeedTracker();
  assert.equal(freshControl.distanceMeters, 0);
  assert.equal(freshControl.elapsedMs, 0);
  assert.equal(freshTraffic.collisionCount, 0);
  assert.equal(freshTraffic.avoidedCount, 0);
  assert.equal(freshRewards.coinsCollected, 0);
  assert.equal(freshRewards.checkpointsPassed, 0);
  assert.equal(freshSpeed.sampleCount, 0);
});
