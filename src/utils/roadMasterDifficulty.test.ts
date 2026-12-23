import assert from "node:assert/strict";
import { RoadMasterControlEngine } from "./roadMasterControl";
import {
  CLINICIAN_SAFE_MOVEMENT_LIMITS,
  DEFAULT_ROAD_MASTER_DIFFICULTY,
  resolveDifficultyBundle,
  resolveSessionDifficultyImmutable,
  ROAD_MASTER_DIFFICULTIES,
  ROAD_MASTER_DIFFICULTY_CONFIG,
} from "./roadMasterDifficulty";
import { MAX_CAR_ROAD_U, MIN_CAR_ROAD_U } from "./roadMasterEnvironment";
import { RoadMasterRewardsEngine } from "./roadMasterRewards";
import { hasAlwaysPassableCorridor, RoadMasterTrafficEngine } from "./roadMasterTraffic";

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`PASS: ${name}`);
}

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

runTest("central difficulty configuration covers Easy, Moderate, and Hard with coherent progression", () => {
  assert.deepEqual(ROAD_MASTER_DIFFICULTIES, ["easy", "moderate", "hard"]);
  assert.equal(DEFAULT_ROAD_MASTER_DIFFICULTY, "moderate");

  const easy = ROAD_MASTER_DIFFICULTY_CONFIG.easy;
  const mod = ROAD_MASTER_DIFFICULTY_CONFIG.moderate;
  const hard = ROAD_MASTER_DIFFICULTY_CONFIG.hard;

  // Session duration: Easy longest -> Moderate medium -> Hard shorter
  assert.ok(easy.sessionDurationMs > mod.sessionDurationMs);
  assert.ok(mod.sessionDurationMs > hard.sessionDurationMs);

  // Speeds & acceleration progression
  assert.ok(easy.cruiseSpeedKmh < mod.cruiseSpeedKmh && mod.cruiseSpeedKmh < hard.cruiseSpeedKmh);
  assert.ok(easy.minSpeedKmh < mod.minSpeedKmh && mod.minSpeedKmh < hard.minSpeedKmh);
  assert.ok(easy.maxSpeedKmh < mod.maxSpeedKmh && mod.maxSpeedKmh < hard.maxSpeedKmh);
  assert.ok(
    easy.accelerationDecelerationKmhPerSec < mod.accelerationDecelerationKmhPerSec &&
      mod.accelerationDecelerationKmhPerSec < hard.accelerationDecelerationKmhPerSec
  );

  // Traffic speeds & obstacle frequency progression
  assert.ok(easy.passengerCarSpeedKmh < mod.passengerCarSpeedKmh && mod.passengerCarSpeedKmh < hard.passengerCarSpeedKmh);
  assert.ok(easy.truckSpeedKmh < mod.truckSpeedKmh && mod.truckSpeedKmh < hard.truckSpeedKmh);
  assert.ok(easy.obstacleFrequency < mod.obstacleFrequency && mod.obstacleFrequency < hard.obstacleFrequency);

  // Spawn intervals & obstacle wave gaps wider on Easy, faster on Hard
  assert.ok(easy.trafficSpawnIntervalSec > mod.trafficSpawnIntervalSec && mod.trafficSpawnIntervalSec > hard.trafficSpawnIntervalSec);
  assert.ok(easy.minWaveGapMeters > mod.minWaveGapMeters && mod.minWaveGapMeters > hard.minWaveGapMeters);
  assert.equal(easy.maxBlockedLanesPerWave, 1);

  // Coin & Checkpoint spacing
  assert.ok(easy.coinSpawnIntervalSec > mod.coinSpawnIntervalSec && mod.coinSpawnIntervalSec > hard.coinSpawnIntervalSec);
  assert.ok(easy.checkpointIntervalMeters < mod.checkpointIntervalMeters && mod.checkpointIntervalMeters < hard.checkpointIntervalMeters);

  // Easy has the most forgiving collision penalty
  assert.ok(easy.collisionPenaltyPoints < mod.collisionPenaltyPoints && mod.collisionPenaltyPoints <= hard.collisionPenaltyPoints);
});

runTest("clinician-configurable movement limits are preserved and extreme lean requests are safely clamped", () => {
  // Clinician sets a conservative 58 km/h ceiling and 0.27 lateral threshold
  const conservativeEasy = resolveDifficultyBundle("easy", {
    maxSpeedCapKmh: 58,
    laneTriggerThreshold: 0.27,
    lateralNeutralZone: 0.12,
    speedSensitivity: 1.15,
  });
  const conservativeHard = resolveDifficultyBundle("hard", {
    maxSpeedCapKmh: 58,
    laneTriggerThreshold: 0.27,
    lateralNeutralZone: 0.12,
    speedSensitivity: 1.15,
  });

  // Switching difficulty preserves clinician safety limits across modes
  assert.equal(conservativeEasy.controlConfig.maxSpeedKmh, 58);
  assert.equal(conservativeHard.controlConfig.maxSpeedKmh, 58);
  assert.equal(conservativeEasy.controlConfig.laneTriggerThreshold, 0.27);
  assert.equal(conservativeHard.controlConfig.laneTriggerThreshold, 0.27);
  assert.equal(conservativeEasy.controlConfig.lateralNeutralZone, 0.12);
  assert.equal(conservativeHard.controlConfig.lateralNeutralZone, 0.12);

  // Attempting to force unsafe extreme leans or dangerous speeds is capped strictly
  const clampedExtreme = resolveDifficultyBundle("hard", {
    maxSpeedCapKmh: 180,
    laneTriggerThreshold: 0.85,
    speedSensitivity: 4.5,
  });
  assert.ok(clampedExtreme.controlConfig.maxSpeedKmh <= CLINICIAN_SAFE_MOVEMENT_LIMITS.maxSpeedCeilingKmh);
  assert.ok(clampedExtreme.controlConfig.laneTriggerThreshold <= CLINICIAN_SAFE_MOVEMENT_LIMITS.maxLaneThreshold);
  assert.ok(clampedExtreme.controlConfig.speedSensitivity <= CLINICIAN_SAFE_MOVEMENT_LIMITS.maxSpeedSensitivity);
  assert.ok(clampedExtreme.controlConfig.laneCooldownMs >= CLINICIAN_SAFE_MOVEMENT_LIMITS.minLaneCooldownMs);
});

runTest("difficulty never auto-increases mid-session regardless of score, time, or checkpoints", () => {
  assert.equal(resolveSessionDifficultyImmutable("easy", 85_000, 1200, 6), "easy");
  assert.equal(resolveSessionDifficultyImmutable("moderate", 55_000, 900, 4), "moderate");
  assert.equal(resolveSessionDifficultyImmutable("hard", 40_000, 2000, 8), "hard");
});

runTest("integrated Easy, Moderate, and Hard runs stay passable, bounded, and obstacle-frequency ordered", () => {
  const obstacleRatios: Record<string, number> = {};

  for (const difficulty of ROAD_MASTER_DIFFICULTIES) {
    const bundle = resolveDifficultyBundle(difficulty);
    const control = new RoadMasterControlEngine(bundle.controlConfig);
    const traffic = new RoadMasterTrafficEngine(bundle.trafficConfig, makeSeededRng(77));
    const rewards = new RoadMasterRewardsEngine(bundle.rewardsConfig, makeSeededRng(88));
    control.reset();
    traffic.reset();
    rewards.reset();

    let nowMs = 1000;
    let obstaclesSeen = 0;
    let totalSpawnsSeen = 0;
    const seenSpawnIds = new Set<number>();

    // Simulate active connected driving across full session duration in 50ms steps
    const totalSteps = Math.floor(bundle.sessionDurationMs / 50);
    for (let step = 0; step < totalSteps; step++) {
      nowMs += 50;
      // Gentle postural sway within safe limits (never extreme leaning)
      const gentleX = Math.sin(step * 0.04) * 0.25;
      const gentleY = Math.cos(step * 0.03) * 0.3;

      const cSnap = control.update(
        { copX: gentleX, copY: gentleY, totalWeight: 70, isConnected: true },
        nowMs,
        false
      );
      assert.ok(cSnap.carRoadU >= MIN_CAR_ROAD_U && cSnap.carRoadU <= MAX_CAR_ROAD_U);
      assert.ok(cSnap.speedKmh >= 0 && cSnap.speedKmh <= bundle.controlConfig.maxSpeedKmh + 0.01);

      const tSnap = traffic.step(50, cSnap);
      assert.equal(
        hasAlwaysPassableCorridor(tSnap.entities, []),
        true,
        `${difficulty} generated an impassable 3-lane wall at step ${step}`
      );
      for (const e of tSnap.entities) {
        if (!seenSpawnIds.has(e.id)) {
          seenSpawnIds.add(e.id);
          totalSpawnsSeen += 1;
          if (e.kind === "road-obstacle") obstaclesSeen += 1;
        }
      }

      rewards.step(50, cSnap, tSnap.entities);
    }

    assert.ok(totalSpawnsSeen >= 5, `${difficulty} should generate active traffic`);
    obstacleRatios[difficulty] = obstaclesSeen / totalSpawnsSeen;
  }

  // Easy should have a strictly lower obstacle share/count vs Hard
  assert.ok(
    obstacleRatios.easy <= obstacleRatios.hard,
    `Expected easy obstacle ratio (${obstacleRatios.easy.toFixed(2)}) <= hard (${obstacleRatios.hard.toFixed(2)})`
  );
});
