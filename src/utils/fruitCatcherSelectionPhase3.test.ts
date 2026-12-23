import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BasketControlEngine } from "./fruitCatcherBasket";
import {
  BOMB_SAFETY_REMINDER,
  CANONICAL_DIFFICULTIES,
  CanonicalDifficulty,
  createInitialDifficultySelectionState,
  DIFFICULTY_SELECTION_CARDS,
  FRUIT_CATCHER_DIFFICULTY_CONFIG,
  FRUIT_SPECS,
  FruitCatchGameEngine,
  MAX_BOMB_HITS,
  returnToDifficultySelectionScreen,
  selectDifficultyBeforeStart,
  startSelectedDifficultySession,
} from "./fruitCatcherGame";

describe("Fruit Catcher Phase 3 — Difficulty Selection Screen & Launch Controls", () => {
  it("Test 1: Card metadata and exact bomb safety reminder match Phase 3 screen specifications", () => {
    assert.equal(
      BOMB_SAFETY_REMINDER,
      "Be careful! Catch fruits and avoid bombs. Three bomb hits will end the game."
    );

    assert.deepEqual(CANONICAL_DIFFICULTIES, ["easy", "moderate", "hard"]);

    assert.equal(DIFFICULTY_SELECTION_CARDS.easy.heading, "EASY");
    assert.deepEqual(DIFFICULTY_SELECTION_CARDS.easy.bullets, [
      "60 seconds.",
      "Fewer fruits.",
      "Slower falling speed.",
      "Beginner-friendly.",
    ]);

    assert.equal(DIFFICULTY_SELECTION_CARDS.moderate.heading, "MODERATE");
    assert.deepEqual(DIFFICULTY_SELECTION_CARDS.moderate.bullets, [
      "40 seconds.",
      "More fruits.",
      "Medium falling speed.",
      "Moderate challenge.",
    ]);

    assert.equal(DIFFICULTY_SELECTION_CARDS.hard.heading, "HARD");
    assert.deepEqual(DIFFICULTY_SELECTION_CARDS.hard.bullets, [
      "30 seconds.",
      "Many fruits.",
      "Faster falling speed.",
      "Challenging gameplay.",
    ]);
  });

  it("Test 2: Timer does not start before pressing Start and allows switching difficulties freely", () => {
    const engine = new FruitCatchGameEngine({}, () => 0.5);
    let selState = createInitialDifficultySelectionState("easy");
    assert.equal(selState.isSessionStarted, false);
    assert.equal(selState.selectedDifficulty, "easy");

    // Switching before starting must succeed cleanly
    const modPick = selectDifficultyBeforeStart(selState, "moderate");
    assert.equal(modPick.accepted, true);
    selState = modPick.state;
    assert.equal(selState.selectedDifficulty, "moderate");

    const hardPick = selectDifficultyBeforeStart(selState, "hard");
    assert.equal(hardPick.accepted, true);
    selState = hardPick.state;
    assert.equal(selState.selectedDifficulty, "hard");

    const easyPick = selectDifficultyBeforeStart(selState, "easy");
    assert.equal(easyPick.accepted, true);
    selState = easyPick.state;
    assert.equal(selState.selectedDifficulty, "easy");

    // Step frames BEFORE Start is pressed -> timer & spawning remain completely halted
    engine.applyDifficultyPreset(selState.selectedDifficulty);
    let t = 1000;
    let res = engine.step(t, 50, !selState.isSessionStarted);
    for (let i = 0; i < 40; i++) {
      t += 50;
      res = engine.step(t, 50, !selState.isSessionStarted);
    }
    assert.equal(res.elapsedActiveMs, 0, "Timer must NOT advance before pressing Start");
    assert.equal(res.timeRemainingMs, 60000);
    assert.equal(res.fruits.length, 0, "Fruits must NOT spawn before pressing Start");
  });

  it("Test 3: Selecting and launching EASY, MODERATE, and HARD starts each exact configuration", () => {
    const expected: Record<
      CanonicalDifficulty,
      {
        roundDurationMs: number;
        healthySpawnIntervalMs: number;
        maxConcurrentHealthyFruits: number;
        fallSpeedMultiplier: number;
        bombSpawnChance: number;
        maxConcurrentBombs: number;
      }
    > = {
      easy: {
        roundDurationMs: 60000,
        healthySpawnIntervalMs: 1800,
        maxConcurrentHealthyFruits: 3,
        fallSpeedMultiplier: 0.72,
        bombSpawnChance: 0.08,
        maxConcurrentBombs: 1,
      },
      moderate: {
        roundDurationMs: 40000,
        healthySpawnIntervalMs: 1250,
        maxConcurrentHealthyFruits: 5,
        fallSpeedMultiplier: 1.0,
        bombSpawnChance: 0.18,
        maxConcurrentBombs: 2,
      },
      hard: {
        roundDurationMs: 30000,
        healthySpawnIntervalMs: 850,
        maxConcurrentHealthyFruits: 7,
        fallSpeedMultiplier: 1.32,
        bombSpawnChance: 0.28,
        maxConcurrentBombs: 3,
      },
    };

    for (const diff of CANONICAL_DIFFICULTIES) {
      const engine = new FruitCatchGameEngine({}, () => 0.5);
      let selState = createInitialDifficultySelectionState("easy");
      selState = selectDifficultyBeforeStart(selState, diff).state;

      const started = startSelectedDifficultySession(engine, selState);
      assert.equal(started.isSessionStarted, true);
      assert.equal(started.selectedDifficulty, diff);

      const cfg = engine.getConfig();
      const exp = expected[diff];
      assert.equal(cfg.roundDurationMs, exp.roundDurationMs);
      assert.equal(cfg.healthySpawnIntervalMs, exp.healthySpawnIntervalMs);
      assert.equal(cfg.maxConcurrentHealthyFruits, exp.maxConcurrentHealthyFruits);
      assert.equal(cfg.fallSpeedMultiplier, exp.fallSpeedMultiplier);
      assert.equal(cfg.bombSpawnChance, exp.bombSpawnChance);
      assert.equal(cfg.maxConcurrentBombs, exp.maxConcurrentBombs);

      // Verify countdown ticks ONLY after Start
      let t = 1000;
      engine.step(t, 50, !started.isSessionStarted);
      t += 50;
      const running = engine.step(t, 50, !started.isSessionStarted);
      assert.equal(running.elapsedActiveMs, 50);
      assert.equal(running.timeRemainingMs, exp.roundDurationMs - 50);
    }
  });

  it("Test 4: Prevents difficulty changes mid-session and supports returning cleanly to choose another difficulty", () => {
    const engine = new FruitCatchGameEngine({}, () => 0.5);
    let selState = createInitialDifficultySelectionState("easy");
    selState = startSelectedDifficultySession(engine, selState);

    assert.equal(selState.selectedDifficulty, "easy");
    assert.equal(selState.isSessionStarted, true);

    // Attempt to switch difficulty during active gameplay -> must be rejected
    const midSessionAttempt = selectDifficultyBeforeStart(selState, "hard");
    assert.equal(midSessionAttempt.accepted, false);
    assert.equal(midSessionAttempt.state.selectedDifficulty, "easy");
    assert.equal(
      engine.getConfig().roundDurationMs,
      FRUIT_CATCHER_DIFFICULTY_CONFIG.easy.roundDurationMs
    );

    // Score some points & earn active time first
    engine.spawnFruit("watermelon", 50, { isBomb: false });
    let t = 1000;
    for (let i = 0; i < 100; i++) {
      t += 50;
      engine.step(t, 50, false);
    }
    assert.equal(engine.getSnapshot().score, 25);

    // Return to difficulty selection screen -> resets session and unlocks selection
    selState = returnToDifficultySelectionScreen(engine, selState);
    assert.equal(selState.isSessionStarted, false);
    assert.equal(engine.getSnapshot().score, 0);
    assert.equal(engine.getSnapshot().elapsedActiveMs, 0);

    // Now patient can pick HARD before starting next round
    const nextPick = selectDifficultyBeforeStart(selState, "hard");
    assert.equal(nextPick.accepted, true);
    selState = startSelectedDifficultySession(engine, nextPick.state);
    assert.equal(selState.selectedDifficulty, "hard");
    assert.equal(engine.getConfig().roundDurationMs, 30000);
  });

  it("Test 5: Preserves COP basket control, fruit scoring & 3-bomb Game Over rules", () => {
    assert.equal(FRUIT_SPECS.apple.points, 10);
    assert.equal(FRUIT_SPECS.watermelon.points, 25);
    assert.equal(MAX_BOMB_HITS, 3);

    const basket = new BasketControlEngine();
    const snap = basket.update({ copX: 0.6, copXMm: 133, totalWeight: 68, isConnected: true }, 1000, false);
    assert.equal(snap.isActiveControl, true);
    assert.equal(snap.direction, "RIGHT");
  });
});
