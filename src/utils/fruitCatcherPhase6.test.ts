import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapCopToBoard } from "./copMapping";
import { BasketControlEngine } from "./fruitCatcherBasket";
import {
  buildFruitCatcherSessionSummary,
  DIFFICULTY_PRESETS,
  formatMetricDuration,
  FruitCatchGameEngine,
  RecordedFruitCatcherCopPoint,
  recordGenuineCopPoint,
} from "./fruitCatcherGame";

function advanceFrames(
  engine: FruitCatchGameEngine,
  startMs: number,
  basketXPercent: number,
  frameCount: number,
  dtMs = 50
) {
  let t = startMs;
  let res = engine.step(t, basketXPercent, false);
  for (let i = 0; i < frameCount; i++) {
    t += dtMs;
    res = engine.step(t, basketXPercent, false);
  }
  return { res, endMs: t };
}

describe("Fruit Catcher Phase 6 — Results Dashboard, Session Isolation & End-to-End Integrity", () => {
  it("Test 1: Preserves real Wii Balance Board COP mapping for left, center, and right basket control", () => {
    // Verify centralized mapCopToBoard contract remains completely intact
    assert.equal(mapCopToBoard(-1.0, 0.0).xPercent, 0.0);
    assert.equal(mapCopToBoard(0.0, 0.0).xPercent, 50.0);
    assert.equal(mapCopToBoard(1.0, 0.0).xPercent, 100.0);

    const basket = new BasketControlEngine();
    let t = 1000;
    let snap = basket.update({ copX: 0, copXMm: 0, totalWeight: 65, isConnected: true }, t, false);
    assert.equal(snap.isActiveControl, true);
    assert.equal(snap.direction, "CENTER");

    // Shift left smoothly
    for (let i = 0; i < 15; i++) {
      t += 40;
      snap = basket.update({ copX: -0.7, copXMm: -156, totalWeight: 65, isConnected: true }, t, false);
    }
    assert.ok(snap.positionPercent < 30, `Expected basket well left of center, got ${snap.positionPercent}`);
    assert.equal(snap.direction, "LEFT");

    // Shift right smoothly
    for (let i = 0; i < 20; i++) {
      t += 40;
      snap = basket.update({ copX: 0.7, copXMm: 156, totalWeight: 65, isConnected: true }, t, false);
    }
    assert.ok(snap.positionPercent > 70, `Expected basket well right of center, got ${snap.positionPercent}`);
    assert.equal(snap.direction, "RIGHT");
  });

  it("Test 2 & 3: Integrated catching, misses, accurate scoring, rotten penalty, and disconnect/reconnect recovery", () => {
    const basket = new BasketControlEngine();
    const engine = new FruitCatchGameEngine({ spawnIntervalMs: 999999, rottenPenaltyPoints: 15 }, () => 0.5);
    const copBuffer: RecordedFruitCatcherCopPoint[] = [];
    let lastCopRec = 0;

    // 1. Disconnected / unloaded samples must be rejected from basket and COP trajectory
    let t = 1000;
    const discSnap = basket.update({ copX: 0.6, copXMm: 120, totalWeight: 65, isConnected: false }, t, false);
    assert.equal(discSnap.isActiveControl, false);
    assert.equal(discSnap.pauseReason, "disconnected");

    const unloadedSnap = basket.update({ copX: 0.6, copXMm: 120, totalWeight: 1.5, isConnected: true }, t + 40, false);
    assert.equal(unloadedSnap.isActiveControl, false);
    assert.equal(unloadedSnap.pauseReason, "unloaded");

    const recRejected = recordGenuineCopPoint(
      copBuffer,
      { timestampMs: t, isConnected: false, isActiveControl: false, copX: 0.5, copY: 0.1 },
      lastCopRec
    );
    assert.equal(recRejected.recorded, false);
    assert.equal(copBuffer.length, 0);

    // 2. Reconnect with real loaded readings (COP X = 0.0 -> center) and catch 1 watermelon (+25) and 1 apple (+10)
    t = 2000;
    let snap = basket.update({ copX: 0.0, copXMm: 0, totalWeight: 68, isConnected: true }, t, false);
    assert.equal(snap.isActiveControl, true);

    engine.spawnFruit("watermelon", 50, { isRotten: false });
    let lastRes = engine.step(t, snap.positionPercent, false);
    for (let i = 0; i < 120; i++) {
      t += 50;
      const copX = (i % 4 === 0 ? -0.02 : 0.02);
      snap = basket.update({ copX, copXMm: copX * 222.5, totalWeight: 68, isConnected: true }, t, false);
      const rec = recordGenuineCopPoint(
        copBuffer,
        {
          timestampMs: t,
          isConnected: true,
          isActiveControl: snap.isActiveControl,
          copX,
          copY: 0.05,
          copXMm: copX * 222.5,
          copYMm: 6.0,
        },
        lastCopRec
      );
      if (rec.recorded) lastCopRec = rec.nextLastRecordedTimestampMs;
      lastRes = engine.step(t, snap.positionPercent, false);
      if (lastRes.fruits.length === 0) break;
    }
    assert.equal(lastRes.score, 25);
    assert.equal(lastRes.fruitsCaughtCount, 1);

    // Catch an apple (+10 -> 35), miss 1 banana (stays healthyMissed = 1), catch 1 rotten (-15 -> 20)
    engine.spawnFruit("apple", 50, { isRotten: false });
    const afterApple = advanceFrames(engine, t + 50, 50, 120);
    t = afterApple.endMs;
    assert.equal(afterApple.res.score, 35);
    assert.equal(afterApple.res.fruitsCaughtCount, 2);

    engine.spawnFruit("banana", 14, { isRotten: false }); // far left while basket at center -> missed
    const afterMiss = advanceFrames(engine, t + 50, 50, 130);
    t = afterMiss.endMs;
    assert.equal(afterMiss.res.fruitsMissedCount, 1);
    assert.equal(afterMiss.res.score, 35);

    engine.spawnFruit("orange", 50, { isRotten: true });
    const afterRotten = advanceFrames(engine, t + 50, 50, 130);
    t = afterRotten.endMs;
    assert.equal(afterRotten.res.rottenCaughtCount, 1);
    assert.equal(afterRotten.res.score, 20);

    // Verify Results Summary values from actual gameplay + genuine COP trajectory
    const summary = buildFruitCatcherSessionSummary({
      sessionId: "fruit_catcher_test_1",
      snapshot: afterRotten.res,
      difficulty: "beginner",
      wallDurationMs: 24500,
      wasHardwareConnected: true,
      copTrajectory: copBuffer,
    });

    assert.equal(summary.totalScore, 20);
    assert.equal(summary.healthyFruitsCaught, 2);
    assert.equal(summary.healthyFruitsMissed, 1);
    assert.equal(summary.rottenFruitsCaught, 1);
    // 2 / (2 + 1) = 66.7%
    assert.equal(summary.achievementPercentage, 66.7);
    assert.equal(summary.sessionDurationMs, 24500);
    assert.ok(summary.activePlayDurationMs !== null && summary.activePlayDurationMs > 0);
    assert.equal(summary.trajectoryStats.hasValidTrajectory, true);
    assert.ok(summary.trajectoryStats.sampleCount >= 2);
    assert.ok(summary.trajectoryStats.lateralSpanMm !== null && summary.trajectoryStats.lateralSpanMm > 0);
  });

  it("Test 4: Results Data Integrity never fabricates missing metrics and renders unavailable fields as '--'", () => {
    const emptyEngine = new FruitCatchGameEngine({ spawnIntervalMs: 999999 }, () => 0.5);
    const snapshot = emptyEngine.getSnapshot();

    // Also try recording invalid/NaN COP samples — must be ignored cleanly
    const copBuffer: RecordedFruitCatcherCopPoint[] = [];
    recordGenuineCopPoint(
      copBuffer,
      { timestampMs: 1000, isConnected: true, isActiveControl: true, copX: Number.NaN, copY: 0 },
      0
    );
    recordGenuineCopPoint(
      copBuffer,
      { timestampMs: 1100, isConnected: true, isActiveControl: true, copX: 0.2, copY: Number.POSITIVE_INFINITY },
      0
    );
    assert.equal(copBuffer.length, 0);

    const emptySummary = buildFruitCatcherSessionSummary({
      sessionId: "empty_session",
      snapshot,
      difficulty: "intermediate",
      wallDurationMs: null,
      wasHardwareConnected: false,
      copTrajectory: copBuffer,
    });

    assert.equal(emptySummary.totalScore, null, "Zero-activity session score must be null -> '--'");
    assert.equal(emptySummary.achievementPercentage, null, "0/0 catch rate must be null -> '--'");
    assert.equal(emptySummary.sessionDurationMs, null, "No duration must be null -> '--'");
    assert.equal(emptySummary.activePlayDurationMs, null);
    assert.equal(emptySummary.trajectoryStats.hasValidTrajectory, false);
    assert.equal(emptySummary.trajectoryStats.lateralSpanMm, null);
    assert.equal(formatMetricDuration(emptySummary.sessionDurationMs), "--");
    assert.equal(formatMetricDuration(0), "--");
    assert.equal(formatMetricDuration(15200), "15.2 s");
    assert.equal(formatMetricDuration(65000), "1m 05s");
  });

  it("Test 5: Session reset ('Play Again') prevents previous scores, fruits, achievements & COP trajectories from carrying over", () => {
    const engine = new FruitCatchGameEngine(
      {
        difficulty: "intermediate",
        spawnIntervalMs: 999999,
        rottenPenaltyPoints: 15,
      },
      () => 0.5
    );
    const basket = new BasketControlEngine();
    const session1Cop: RecordedFruitCatcherCopPoint[] = [];

    // Session 1: catch 2 watermelons, miss 1 apple, record genuine COP points
    let t = 1000;
    for (let i = 0; i < 4; i++) {
      t += 60;
      const snap = basket.update({ copX: -0.3 + i * 0.2, copXMm: (-0.3 + i * 0.2) * 220, totalWeight: 70, isConnected: true }, t, false);
      recordGenuineCopPoint(
        session1Cop,
        {
          timestampMs: t,
          isConnected: true,
          isActiveControl: snap.isActiveControl,
          copX: -0.3 + i * 0.2,
          copY: 0.1,
          copXMm: (-0.3 + i * 0.2) * 220,
          copYMm: 12,
        },
        0
      );
    }

    engine.spawnFruit("watermelon", 50, { isRotten: false });
    t = advanceFrames(engine, t + 50, 50, 120).endMs;
    engine.spawnFruit("watermelon", 50, { isRotten: false });
    const s1Step = advanceFrames(engine, t + 50, 50, 120);
    t = s1Step.endMs;

    const summary1 = buildFruitCatcherSessionSummary({
      sessionId: "s1",
      snapshot: s1Step.res,
      difficulty: "intermediate",
      wallDurationMs: 12000,
      wasHardwareConnected: true,
      copTrajectory: session1Cop,
    });

    assert.equal(summary1.totalScore, 50);
    assert.equal(summary1.healthyFruitsCaught, 2);
    assert.ok(summary1.achievements.length >= 1);
    const s1TrajectoryLen = summary1.copTrajectory.length;
    assert.equal(s1TrajectoryLen, 4);

    // PLAY AGAIN: full reset cleanly clears engine, basket & new trajectory array
    engine.applyDifficultyPreset("beginner");
    engine.reset();
    basket.reset();
    const session2Cop: RecordedFruitCatcherCopPoint[] = [];

    const freshSnapshot = engine.getSnapshot();
    assert.equal(freshSnapshot.score, 0);
    assert.equal(freshSnapshot.fruitsCaughtCount, 0);
    assert.equal(freshSnapshot.fruitsMissedCount, 0);
    assert.equal(freshSnapshot.rottenCaughtCount, 0);
    assert.equal(freshSnapshot.rottenAvoidedCount, 0);
    assert.equal(freshSnapshot.streak, 0);
    assert.equal(freshSnapshot.bestStreak, 0);
    assert.equal(freshSnapshot.elapsedActiveMs, 0);
    assert.equal(freshSnapshot.isLevelComplete, false);
    assert.deepEqual(freshSnapshot.achievements, []);
    assert.deepEqual(freshSnapshot.fruits, []);
    assert.equal(freshSnapshot.timeRemainingMs, DIFFICULTY_PRESETS.beginner.roundDurationMs);
    assert.equal(basket.getPositionPercent(), 50.0);

    // Build Session 2 summary immediately -> confirms zero carryover AND Session 1 summary stays immutable!
    const summary2 = buildFruitCatcherSessionSummary({
      sessionId: "s2",
      snapshot: freshSnapshot,
      difficulty: "beginner",
      wallDurationMs: null,
      wasHardwareConnected: true,
      copTrajectory: session2Cop,
    });

    assert.equal(summary2.totalScore, null);
    assert.equal(summary2.healthyFruitsCaught, 0);
    assert.equal(summary2.copTrajectory.length, 0);
    assert.equal(summary2.achievements.length, 0);

    // Confirm summary1 retained its isolated immutable copy cleanly
    assert.equal(summary1.totalScore, 50);
    assert.equal(summary1.copTrajectory.length, 4);
  });
});
