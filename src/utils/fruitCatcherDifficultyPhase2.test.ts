import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapCopToBoard } from "./copMapping";
import { BasketControlEngine } from "./fruitCatcherBasket";
import {
  CANONICAL_DIFFICULTIES,
  CanonicalDifficulty,
  DIFFICULTY_PRESETS,
  FRUIT_CATCHER_DIFFICULTY_CONFIG,
  FRUIT_SPECS,
  FruitCatchGameEngine,
  MAX_BOMB_HITS,
  normalizeFruitCatcherDifficulty,
} from "./fruitCatcherGame";

function createSeededRng(initialSeed = 20261206): () => number {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

describe("Fruit Catcher Phase 2 — Easy, Moderate & Hard Difficulty Configurations", () => {
  it("Test 1: Uses one central configuration object with exact Easy (60s), Moderate (40s), and Hard (30s) values", () => {
    assert.deepEqual(CANONICAL_DIFFICULTIES, ["easy", "moderate", "hard"]);

    const easy = FRUIT_CATCHER_DIFFICULTY_CONFIG.easy;
    const moderate = FRUIT_CATCHER_DIFFICULTY_CONFIG.moderate;
    const hard = FRUIT_CATCHER_DIFFICULTY_CONFIG.hard;

    // Exact durations
    assert.equal(easy.roundDurationMs, 60000);
    assert.equal(moderate.roundDurationMs, 40000);
    assert.equal(hard.roundDurationMs, 30000);

    // Exact central config values
    assert.equal(easy.healthySpawnIntervalMs, 1800);
    assert.equal(moderate.healthySpawnIntervalMs, 1250);
    assert.equal(hard.healthySpawnIntervalMs, 850);

    assert.equal(easy.maxConcurrentHealthyFruits, 3);
    assert.equal(moderate.maxConcurrentHealthyFruits, 5);
    assert.equal(hard.maxConcurrentHealthyFruits, 7);

    assert.equal(easy.fallSpeedMultiplier, 0.72);
    assert.equal(moderate.fallSpeedMultiplier, 1.0);
    assert.equal(hard.fallSpeedMultiplier, 1.32);

    assert.equal(easy.bombSpawnChance, 0.08);
    assert.equal(moderate.bombSpawnChance, 0.18);
    assert.equal(hard.bombSpawnChance, 0.28);

    assert.equal(easy.maxConcurrentBombs, 1);
    assert.equal(moderate.maxConcurrentBombs, 2);
    assert.equal(hard.maxConcurrentBombs, 3);

    // Strict progression rules
    assert.ok(easy.healthySpawnIntervalMs > moderate.healthySpawnIntervalMs);
    assert.ok(moderate.healthySpawnIntervalMs > hard.healthySpawnIntervalMs);
    assert.ok(easy.maxConcurrentHealthyFruits < moderate.maxConcurrentHealthyFruits);
    assert.ok(moderate.maxConcurrentHealthyFruits < hard.maxConcurrentHealthyFruits);
    assert.ok(easy.fallSpeedMultiplier < moderate.fallSpeedMultiplier);
    assert.ok(moderate.fallSpeedMultiplier < hard.fallSpeedMultiplier);
    assert.ok(easy.bombSpawnChance < moderate.bombSpawnChance);
    assert.ok(moderate.bombSpawnChance < hard.bombSpawnChance);
    assert.ok(easy.maxConcurrentBombs < moderate.maxConcurrentBombs);
    assert.ok(moderate.maxConcurrentBombs < hard.maxConcurrentBombs);

    // Alias mapping consistency
    assert.equal(normalizeFruitCatcherDifficulty("beginner"), "easy");
    assert.equal(normalizeFruitCatcherDifficulty("intermediate"), "moderate");
    assert.equal(normalizeFruitCatcherDifficulty("advanced"), "hard");
    assert.equal(DIFFICULTY_PRESETS.beginner, easy);
    assert.equal(DIFFICULTY_PRESETS.intermediate, moderate);
    assert.equal(DIFFICULTY_PRESETS.advanced, hard);
  });

  it("Test 2: Engine applies exact session duration (60s / 40s / 30s) and completes each timer accurately", () => {
    const expectedDurations: Record<CanonicalDifficulty, number> = {
      easy: 60000,
      moderate: 40000,
      hard: 30000,
    };

    for (const diff of CANONICAL_DIFFICULTIES) {
      const engine = new FruitCatchGameEngine({ bombSpawnChance: 0 }, () => 0.5);
      engine.applyDifficultyPreset(diff);
      engine.updateConfig({ bombSpawnChance: 0 }); // keep bombs off while testing full timer completion
      engine.reset();

      let snap = engine.getSnapshot();
      assert.equal(snap.timeRemainingMs, expectedDurations[diff]);
      assert.equal(snap.isLevelComplete, false);

      let t = 1000;
      snap = engine.step(t, 50, false);
      const totalSteps = expectedDurations[diff] / 50;
      for (let i = 0; i < totalSteps - 1; i++) {
        t += 50;
        snap = engine.step(t, 50, false);
        assert.equal(snap.isLevelComplete, false, `${diff} completed too early at ${snap.elapsedActiveMs}ms`);
      }

      // Final 50ms frame hits exact target duration
      t += 50;
      snap = engine.step(t, 50, false);
      assert.equal(snap.elapsedActiveMs, expectedDurations[diff]);
      assert.equal(snap.timeRemainingMs, 0);
      assert.equal(snap.isLevelComplete, true);
    }
  });

  it("Test 3: Enforces maximum simultaneous healthy fruits and maximum simultaneous bombs per difficulty", () => {
    // 1. Always-bomb RNG checks strict maxConcurrentBombs cap (1, 2, 3) & healthy fallback cap
    for (const diff of CANONICAL_DIFFICULTIES) {
      const preset = FRUIT_CATCHER_DIFFICULTY_CONFIG[diff];
      const engine = new FruitCatchGameEngine(
        { minSpawnXPercent: 10, maxSpawnXPercent: 90 },
        () => 0.0 // always wantsBomb (< bombSpawnChance)
      );
      engine.applyDifficultyPreset(diff);
      // Keep items slow enough during test window that they accumulate up to caps while falling
      engine.updateConfig({ fallSpeedMultiplier: 0.5, healthySpawnIntervalMs: 300 });
      engine.reset();

      let peakHealthy = 0;
      let peakBombs = 0;
      let t = 1000;
      engine.step(t, 5, false); // keep basket away at x=5 to avoid catching bombs or healthy fruits

      for (let i = 0; i < 100; i++) {
        t += 50;
        const res = engine.step(t, 5, false);
        const healthyNow = res.fruits.filter((f) => !f.isBomb).length;
        const bombsNow = res.fruits.filter((f) => f.isBomb).length;
        assert.ok(
          healthyNow <= preset.maxConcurrentHealthyFruits,
          `${diff} healthy count ${healthyNow} exceeded cap ${preset.maxConcurrentHealthyFruits}`
        );
        assert.ok(
          bombsNow <= preset.maxConcurrentBombs,
          `${diff} bomb count ${bombsNow} exceeded cap ${preset.maxConcurrentBombs}`
        );
        peakHealthy = Math.max(peakHealthy, healthyNow);
        peakBombs = Math.max(peakBombs, bombsNow);
      }

      assert.equal(peakBombs, preset.maxConcurrentBombs, `${diff} should reach exact bomb cap`);
      assert.equal(
        peakHealthy,
        preset.maxConcurrentHealthyFruits,
        `${diff} should reach exact healthy fruit cap`
      );
    }
  });

  it("Test 4: Falling speeds scale strictly (Easy < Moderate < Hard) and all positions stay within safe boundaries", () => {
    const dropPositions: Record<CanonicalDifficulty, number> = {
      easy: -5,
      moderate: -5,
      hard: -5,
    };

    for (const diff of CANONICAL_DIFFICULTIES) {
      const rng = createSeededRng(99);
      const engine = new FruitCatchGameEngine(
        { minSpawnXPercent: 12, maxSpawnXPercent: 88, healthySpawnIntervalMs: 999999 },
        rng
      );
      engine.applyDifficultyPreset(diff);

      // Verify spawn positions remain inside safe boundaries across 40 auto spawns
      for (let i = 0; i < 100; i++) {
        const item = engine.spawnFruit();
        assert.ok(
          item.xPercent >= 12 && item.xPercent <= 88,
          `${diff} spawned X ${item.xPercent} out of clinician boundaries [12, 88]`
        );
      }
      engine.reset();

      // Measure actual vertical drop over 1000ms for an identical apple
      const apple = engine.spawnFruit("apple", 50, { isBomb: false });
      assert.equal(apple.yPercent, -5.0);
      let t = 1000;
      engine.step(t, 15, false);
      for (let i = 0; i < 20; i++) {
        t += 50;
        const res = engine.step(t, 15, false);
        const tracked = res.fruits.find((f) => f.id === apple.id);
        if (tracked) {
          dropPositions[diff] = tracked.yPercent;
        }
      }
    }

    assert.ok(
      dropPositions.easy < dropPositions.moderate,
      `Easy drop (${dropPositions.easy}) must be slower than Moderate (${dropPositions.moderate})`
    );
    assert.ok(
      dropPositions.moderate < dropPositions.hard,
      `Moderate drop (${dropPositions.moderate}) must be slower than Hard (${dropPositions.hard})`
    );
  });

  it("Test 5: Bomb frequency scales strictly (Easy < Moderate < Hard) matching configured probabilities", () => {
    const bombRates: Record<CanonicalDifficulty, number> = {
      easy: 0,
      moderate: 0,
      hard: 0,
    };

    for (const diff of CANONICAL_DIFFICULTIES) {
      const engine = new FruitCatchGameEngine({}, createSeededRng(777));
      engine.applyDifficultyPreset(diff);

      let bombs = 0;
      const sampleTotal = 600;
      for (let i = 0; i < sampleTotal; i++) {
        const spawned = engine.spawnFruit();
        if (spawned.isBomb) bombs += 1;
      }
      bombRates[diff] = bombs / sampleTotal;
    }

    assert.ok(
      bombRates.easy < bombRates.moderate && bombRates.moderate < bombRates.hard,
      `Expected bomb rate Easy (${bombRates.easy.toFixed(3)}) < Moderate (${bombRates.moderate.toFixed(3)}) < Hard (${bombRates.hard.toFixed(3)})`
    );
  });

  it("Test 6: All three difficulties retain 3-bomb Game Over limit, unchanged healthy scoring, and COP integrity", () => {
    for (const diff of CANONICAL_DIFFICULTIES) {
      const engine = new FruitCatchGameEngine({}, () => 0.5);
      engine.applyDifficultyPreset(diff);
      engine.updateConfig({ healthySpawnIntervalMs: 999999 });
      engine.reset();

      // Healthy apple (+10) & watermelon (+25) points identical on all difficulties
      assert.equal(FRUIT_SPECS.apple.points, 10);
      assert.equal(FRUIT_SPECS.watermelon.points, 25);

      let t = 1000;
      for (let strike = 1; strike <= MAX_BOMB_HITS; strike++) {
        engine.spawnFruit(undefined, 50, { isBomb: true });
        let res = engine.step(t, 50, false);
        for (let step = 0; step < 200; step++) {
          t += 50;
          res = engine.step(t, 50, false);
          if (res.didCatchRottenThisFrame || res.isGameOver) break;
        }
        assert.equal(res.bombsHitCount, strike);
        assert.equal(res.isGameOver, strike === MAX_BOMB_HITS);
      }
    }

    // Confirm COP calibration & BasketControlEngine remain untouched
    assert.equal(mapCopToBoard(-1.0, 0).xPercent, 0);
    assert.equal(mapCopToBoard(0.0, 0).xPercent, 50);
    assert.equal(mapCopToBoard(1.0, 0).xPercent, 100);

    const basket = new BasketControlEngine();
    const s = basket.update({ copX: -0.5, copXMm: -111, totalWeight: 70, isConnected: true }, 1000, false);
    assert.equal(s.isActiveControl, true);
    assert.equal(s.direction, "LEFT");
  });
});
