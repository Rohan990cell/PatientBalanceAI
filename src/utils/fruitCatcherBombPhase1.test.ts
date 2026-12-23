import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FruitCatcherAudioService } from "./fruitCatcherAudio";
import { BasketControlEngine } from "./fruitCatcherBasket";
import {
  buildFruitCatcherSessionSummary,
  DEFAULT_ROUND_DURATION_MS,
  DIFFICULTY_PRESETS,
  FRUIT_SPECS,
  FruitCatchGameEngine,
  loadSavedFruitCatcherSessions,
  MAX_BOMB_HITS,
  saveFruitCatcherSessionResult,
  SimpleKeyValueStorage,
} from "./fruitCatcherGame";

function dropUntilGoneOrHalted(
  engine: FruitCatchGameEngine,
  startMs: number,
  basketXPercent: number,
  maxSteps = 220,
  dtMs = 50
) {
  let t = startMs;
  let last = engine.step(t, basketXPercent, false);
  let catchEvents = 0;

  for (let i = 0; i < maxSteps; i++) {
    t += dtMs;
    last = engine.step(t, basketXPercent, false);
    if (last.didCatchThisFrame) {
      catchEvents += last.newlyCaught.length;
    }
    if (last.isGameOver || last.fruits.length === 0) {
      break;
    }
  }
  return { last, endMs: t, catchEvents };
}

describe("Fruit Catcher Phase 1 — Dangerous Bomb Design Metrics & Three-Strike Failure", () => {
  it("Test 1, 2 & 3: First bomb -> 1/3, second bomb -> 2/3, third bomb -> 3/3 Game Over immediately", () => {
    assert.equal(MAX_BOMB_HITS, 3);

    const engine = new FruitCatchGameEngine(
      {
        spawnIntervalMs: 999999,
        rottenPenaltyPoints: 15,
        basketHalfWidthPercent: 8,
        basketTopYPercent: 84,
        basketBottomYPercent: 94,
      },
      () => 0.5
    );

    // Earn some healthy fruit score first (+25 + 20 = 45)
    engine.spawnFruit("watermelon", 50, { isBomb: false });
    let run = dropUntilGoneOrHalted(engine, 1000, 50);
    engine.spawnFruit("strawberry", 50, { isBomb: false });
    run = dropUntilGoneOrHalted(engine, run.endMs + 50, 50);
    assert.equal(run.last.score, 45);
    assert.equal(run.last.bombsHitCount, 0);
    assert.equal(run.last.isGameOver, false);

    // Bomb #1 -> increments counter to 1/3, game continues
    const b1 = engine.spawnFruit(undefined, 50, { isBomb: true });
    assert.equal(b1.isBomb, true);
    assert.equal(b1.isRotten, true);
    run = dropUntilGoneOrHalted(engine, run.endMs + 50, 50);
    assert.equal(run.catchEvents, 1, "First bomb must be counted strictly once");
    assert.equal(run.last.bombsHitCount, 1);
    assert.equal(run.last.rottenCaughtCount, 1);
    assert.equal(run.last.isGameOver, false);
    assert.equal(run.last.score, 30);

    // Bomb #2 -> increments counter to 2/3, game continues
    engine.spawnFruit(undefined, 50, { isBomb: true });
    run = dropUntilGoneOrHalted(engine, run.endMs + 50, 50);
    assert.equal(run.catchEvents, 1, "Second bomb must be counted strictly once");
    assert.equal(run.last.bombsHitCount, 2);
    assert.equal(run.last.rottenCaughtCount, 2);
    assert.equal(run.last.isGameOver, false);
    assert.equal(run.last.score, 15);

    // Bomb #3 -> increments counter to 3/3 and triggers immediate Game Over
    engine.spawnFruit(undefined, 50, { isBomb: true });
    let t = run.endMs + 50;
    let frame = engine.step(t, 50, false);
    let gameOverTriggers = 0;
    for (let i = 0; i < 200; i++) {
      t += 50;
      frame = engine.step(t, 50, false);
      if (frame.didTriggerGameOverThisFrame) {
        gameOverTriggers += 1;
      }
      if (frame.isGameOver) break;
    }

    assert.equal(gameOverTriggers, 1);
    assert.equal(frame.bombsHitCount, 3);
    assert.equal(frame.rottenCaughtCount, 3);
    assert.equal(frame.maxBombHits, 3);
    assert.equal(frame.isGameOver, true);
    assert.equal(frame.isLevelComplete, false);
    assert.equal(frame.feedbackMessage, "Too Many Bombs!");
    assert.equal(frame.score, 0);
  });

  it("Test 4: Missed bombs do not increment bomb counter and apply zero penalty", () => {
    const engine = new FruitCatchGameEngine(
      { spawnIntervalMs: 999999, rottenPenaltyPoints: 15 },
      () => 0.5
    );

    engine.spawnFruit("apple", 50, { isBomb: false });
    let run = dropUntilGoneOrHalted(engine, 1000, 50);
    assert.equal(run.last.score, 10);

    // Drop 3 bombs at x=15 while basket stays safely at x=85
    for (let i = 0; i < 3; i++) {
      engine.spawnFruit(undefined, 15, { isBomb: true });
      run = dropUntilGoneOrHalted(engine, run.endMs + 50, 85);
    }

    assert.equal(run.last.bombsHitCount, 0);
    assert.equal(run.last.rottenCaughtCount, 0);
    assert.equal(run.last.rottenAvoidedCount, 3);
    assert.equal(run.last.fruitsMissedCount, 0);
    assert.equal(run.last.isGameOver, false);
    assert.equal(run.last.score, 10);
  });

  it("Test 5: Single bomb cannot be counted twice and 3rd bomb immediately blocks co-occurring catches", () => {
    const engine = new FruitCatchGameEngine(
      {
        spawnIntervalMs: 999999,
        rottenPenaltyPoints: 10,
        basketHalfWidthPercent: 9,
        basketTopYPercent: 80,
        basketBottomYPercent: 96,
      },
      () => 0.5
    );

    // Hit 2 bombs first while scoring 30 points
    engine.spawnFruit("banana", 50, { isBomb: false });
    let run = dropUntilGoneOrHalted(engine, 1000, 50);
    engine.spawnFruit("banana", 50, { isBomb: false });
    run = dropUntilGoneOrHalted(engine, run.endMs + 50, 50); // 30 pts
    engine.spawnFruit(undefined, 50, { isBomb: true });
    run = dropUntilGoneOrHalted(engine, run.endMs + 50, 50); // 20 pts, 1/3
    engine.spawnFruit(undefined, 50, { isBomb: true });
    run = dropUntilGoneOrHalted(engine, run.endMs + 50, 50); // 10 pts, 2/3
    assert.equal(run.last.score, 10);
    assert.equal(run.last.bombsHitCount, 2);

    // Spawn 3rd bomb PLUS a 4th bomb AND an apple falling at x=50:
    // bomb speed (23%/s) is faster than apple (19%/s), so bomb 3 hits first/on same frame and must halt 4th bomb & apple
    engine.spawnFruit(undefined, 50, { isBomb: true });
    engine.spawnFruit(undefined, 50, { isBomb: true });
    engine.spawnFruit("apple", 50, { isBomb: false });

    let t = run.endMs + 50;
    let res = engine.step(t, 50, false);
    for (let i = 0; i < 200; i++) {
      t += 50;
      res = engine.step(t, 50, false);
      if (res.isGameOver) break;
    }

    assert.equal(res.isGameOver, true);
    assert.equal(res.bombsHitCount, 3, "Must never exceed 3 bombs hit even on same frame");
    assert.equal(res.fruitsCaughtCount, 2, "Apple trailing 3rd bomb must not be caught");
    assert.equal(res.score, 0, "Score must halt at 10 - 10 = 0 without adding +10");
  });

  it("Test 6: No gameplay continues after Game Over (timer, spawning, fruit falling, catching & basket pause)", () => {
    const engine = new FruitCatchGameEngine(
      {
        spawnIntervalMs: 300, // short spawn interval to verify spawning halts after Game Over
        roundDurationMs: 15000, // > 11.1s needed for 3 sequential bombs, < 18.6s total test advance
        rottenPenaltyPoints: 10,
      },
      () => 0.5
    );
    const basket = new BasketControlEngine();

    // Catch 3 bombs fast
    let t = 1000;
    engine.updateConfig({ spawnIntervalMs: 999999 });
    for (let b = 0; b < 3; b++) {
      engine.spawnFruit(undefined, 50, { isBomb: true });
      const res = dropUntilGoneOrHalted(engine, t, 50);
      t = res.endMs + 50;
    }

    const atGameOver = engine.getSnapshot();
    assert.equal(atGameOver.isGameOver, true);
    assert.equal(atGameOver.bombsHitCount, 3);
    assert.equal(atGameOver.isLevelComplete, false);

    // Re-enable low spawn interval & spawn an extra fresh fruit right at basket position
    engine.updateConfig({ spawnIntervalMs: 100 });
    engine.spawnFruit("watermelon", 50, { isBomb: false });
    const countBefore = engine.getSnapshot().fruits.length;
    const elapsedAtFailure = engine.getSnapshot().elapsedActiveMs;
    const remainingAtFailure = engine.getSnapshot().timeRemainingMs;
    const scoreAtFailure = engine.getSnapshot().score;

    // Advance many frames past roundDurationMs
    let afterRes = engine.getSnapshot();
    for (let i = 0; i < 150; i++) {
      t += 50;
      afterRes = engine.step(t, 50, false);
    }

    assert.equal(afterRes.isGameOver, true);
    assert.equal(afterRes.isLevelComplete, false, "Failed session must NEVER mark normally completed");
    assert.equal(afterRes.elapsedActiveMs, elapsedAtFailure, "Timer must freeze on Game Over");
    assert.equal(afterRes.timeRemainingMs, remainingAtFailure);
    assert.equal(afterRes.score, scoreAtFailure, "No scoring allowed after Game Over");
    assert.equal(afterRes.fruitsCaughtCount, 0, "No healthy fruit catches allowed after Game Over");
    assert.equal(afterRes.fruits.length, countBefore, "No new spawns allowed after Game Over");

    // Verify basket pauses immediately when Game Over freeze flag is passed
    const pausedBasket = basket.update(
      { copX: 0.9, copXMm: 200, totalWeight: 70, isConnected: true },
      t + 50,
      true
    );
    assert.equal(pausedBasket.isActiveControl, false);
    assert.equal(pausedBasket.pauseReason, "user-paused");
    assert.equal(pausedBasket.positionPercent, 50.0);

    // Play Again reset restores 0/3 bombs & allows normal play
    engine.reset();
    const fresh = engine.getSnapshot();
    assert.equal(fresh.bombsHitCount, 0);
    assert.equal(fresh.isGameOver, false);
    assert.equal(fresh.isLevelComplete, false);
  });

  it("Test 7: Failed session saves actual results and cannot be marked normally completed", () => {
    const engine = new FruitCatchGameEngine(
      { spawnIntervalMs: 999999, rottenPenaltyPoints: 10, roundDurationMs: 60000 },
      () => 0.5
    );

    // Earn 25 pts + miss 1 apple + catch 3 bombs
    let t = 1000;
    engine.spawnFruit("watermelon", 50, { isBomb: false });
    t = dropUntilGoneOrHalted(engine, t, 50).endMs + 50;
    engine.spawnFruit("apple", 15, { isBomb: false });
    t = dropUntilGoneOrHalted(engine, t, 50).endMs + 50;

    for (let b = 0; b < 3; b++) {
      engine.spawnFruit(undefined, 50, { isBomb: true });
      t = dropUntilGoneOrHalted(engine, t, 50).endMs + 50;
    }

    const snap = engine.getSnapshot();
    assert.equal(snap.isGameOver, true);
    assert.equal(snap.score, 0); // 25 - 3*10 floored at 0

    const summary = buildFruitCatcherSessionSummary({
      sessionId: "bomb_fail_session_1",
      snapshot: snap,
      difficulty: "beginner",
      wallDurationMs: 14200,
      wasHardwareConnected: true,
      copTrajectory: [
        { timestampMs: 1000, copX: -0.2, copY: 0.0, copXMm: -44, copYMm: 0 },
        { timestampMs: 1100, copX: 0.25, copY: 0.05, copXMm: 55, copYMm: 6 },
      ],
    });

    assert.equal(summary.isFailed, true);
    assert.equal(summary.isCompletedNormally, false);
    assert.equal(summary.sessionStatus, "failed-bombs");
    assert.equal(summary.bombsHitCount, 3);
    assert.equal(summary.maxBombHits, 3);
    assert.equal(summary.healthyFruitsCaught, 1);
    assert.equal(summary.healthyFruitsMissed, 1);
    assert.equal(summary.totalScore, 0);
    assert.equal(summary.sessionDurationMs, 14200);

    // Verify local persistence helper saves and loads failed session cleanly
    const backing = new Map<string, string>();
    const mockStorage: SimpleKeyValueStorage = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      },
    };
    const saved = saveFruitCatcherSessionResult(summary, mockStorage);
    assert.equal(saved, true);

    const loaded = loadSavedFruitCatcherSessions(mockStorage);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].sessionId, "bomb_fail_session_1");
    assert.equal(loaded[0].isFailed, true);
    assert.equal(loaded[0].isCompletedNormally, false);
    assert.equal(loaded[0].bombsHitCount, 3);
  });

  it("Test 8: Preserves healthy fruit scoring, difficulty spawn rates, round duration & safe Game Over audio", () => {
    assert.equal(FRUIT_SPECS.apple.points, 10);
    assert.equal(FRUIT_SPECS.orange.points, 10);
    assert.equal(FRUIT_SPECS.banana.points, 15);
    assert.equal(FRUIT_SPECS.strawberry.points, 20);
    assert.equal(FRUIT_SPECS.watermelon.points, 25);

    assert.equal(DIFFICULTY_PRESETS.easy.roundDurationMs, 60000);
    assert.equal(DIFFICULTY_PRESETS.moderate.roundDurationMs, 40000);
    assert.equal(DIFFICULTY_PRESETS.hard.roundDurationMs, 30000);
    assert.equal(DEFAULT_ROUND_DURATION_MS, 60000);

    const audio = new FruitCatcherAudioService(false);
    audio.playGameOverBomb();
    audio.setMuted(true);
    audio.playGameOverBomb();
    audio.dispose();
  });
});
