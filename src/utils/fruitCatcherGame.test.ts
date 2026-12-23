import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_FRUIT_TYPES,
  FRUIT_SPECS,
  FruitCatchGameEngine,
  FruitType,
  isFruitCaughtByBasket,
} from "./fruitCatcherGame";
import { BasketControlEngine } from "./fruitCatcherBasket";

describe("Fruit Catcher Phase 4 — Fruit Generation, Falling, Collision & Scoring", () => {
  it("Test 1: Supports all 5 fruit types with exact Phase 4 point values (no rotten fruits)", () => {
    assert.deepEqual(
      ALL_FRUIT_TYPES,
      ["apple", "orange", "banana", "strawberry", "watermelon"]
    );
    assert.equal(FRUIT_SPECS.apple.points, 10);
    assert.equal(FRUIT_SPECS.orange.points, 10);
    assert.equal(FRUIT_SPECS.banana.points, 15);
    assert.equal(FRUIT_SPECS.strawberry.points, 20);
    assert.equal(FRUIT_SPECS.watermelon.points, 25);
  });

  it("Test 2: Spawned fruits stay within game horizontal boundaries and have varied X positions", () => {
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const engine = new FruitCatchGameEngine(
      { minSpawnXPercent: 12, maxSpawnXPercent: 88 },
      rng
    );

    const spawnedX: number[] = [];
    for (let i = 0; i < 8; i++) {
      const f = engine.spawnFruit();
      assert.ok(f.xPercent >= 12 && f.xPercent <= 88, `Out of bounds X: ${f.xPercent}`);
      assert.equal(f.yPercent, -5.0);
      spawnedX.push(f.xPercent);
    }

    const uniqueCount = new Set(spawnedX.map((x) => Math.round(x))).size;
    assert.ok(uniqueCount >= 4, `Expected varied spawn positions, got ${uniqueCount}`);
  });

  it("Test 3: Configurable falling speed scales fruit drop velocity accurately", () => {
    const fixedRng = () => 0.5;
    const slowEngine = new FruitCatchGameEngine({ fallSpeedMultiplier: 0.7 }, fixedRng);
    const fastEngine = new FruitCatchGameEngine({ fallSpeedMultiplier: 1.5 }, fixedRng);

    const slowApple = slowEngine.spawnFruit("apple", 50);
    const fastApple = fastEngine.spawnFruit("apple", 50);

    assert.ok(
      fastApple.speedPercentPerSec > slowApple.speedPercentPerSec * 2.0,
      `Expected fast (${fastApple.speedPercentPerSec}) > 2x slow (${slowApple.speedPercentPerSec})`
    );
  });

  it("Test 4: Every fruit type collides accurately with basket and awards exact points once", () => {
    const expectedPoints: Record<FruitType, number> = {
      apple: 10,
      orange: 10,
      banana: 15,
      strawberry: 20,
      watermelon: 25,
    };

    for (const type of ALL_FRUIT_TYPES) {
      const engine = new FruitCatchGameEngine(
        {
          spawnIntervalMs: 999999, // control spawn manually
          basketHalfWidthPercent: 7.5,
          basketTopYPercent: 84,
          basketBottomYPercent: 94,
        },
        () => 0.5
      );

      const fruit = engine.spawnFruit(type, 50);
      assert.equal(fruit.points, expectedPoints[type]);

      // Advance fruit down from y=-5 until caught at basket y=84..94 with basket at x=50
      let t = 1000;
      let res = engine.step(t, 50, false);
      let catchEvents = 0;

      for (let i = 0; i < 200; i++) {
        t += 50;
        res = engine.step(t, 50, false);
        if (res.didCatchThisFrame) {
          catchEvents += res.newlyCaught.length;
        }
      }

      assert.equal(catchEvents, 1, `Fruit ${type} must be caught strictly once`);
      assert.equal(res.fruitsCaughtCount, 1);
      assert.equal(res.score, expectedPoints[type]);
      // Caught fruit must be removed from active fruits
      assert.equal(res.fruits.length, 0);
    }
  });

  it("Test 5: Collision helper rejects fruits outside horizontal or vertical basket zone", () => {
    const zone = {
      basketHalfWidthPercent: 7.0,
      basketTopYPercent: 84.0,
      basketBottomYPercent: 93.0,
    };
    // Too high
    assert.equal(
      isFruitCaughtByBasket(
        { xPercent: 50, yPercent: 75, radiusPercentX: 2.8, radiusPercentY: 4.5 },
        50,
        zone
      ),
      false
    );
    // Inside vertical mouth, aligned X -> Caught
    assert.equal(
      isFruitCaughtByBasket(
        { xPercent: 54, yPercent: 86, radiusPercentX: 2.8, radiusPercentY: 4.5 },
        50,
        zone
      ),
      true
    );
    // Too far horizontally -> Missed
    assert.equal(
      isFruitCaughtByBasket(
        { xPercent: 72, yPercent: 86, radiusPercentX: 2.8, radiusPercentY: 4.5 },
        50,
        zone
      ),
      false
    );
  });

  it("Test 6: Missed fruit falls cleanly past bottom without adding points", () => {
    const engine = new FruitCatchGameEngine(
      { spawnIntervalMs: 999999, fallSpeedMultiplier: 1.5 },
      () => 0.5
    );
    // Spawn on far left (15%) while basket stays on right (80%)
    engine.spawnFruit("watermelon", 15);

    let t = 1000;
    let res = engine.step(t, 80, false);
    for (let i = 0; i < 150; i++) {
      t += 50;
      res = engine.step(t, 80, false);
    }

    assert.equal(res.score, 0);
    assert.equal(res.fruitsCaughtCount, 0);
    assert.equal(res.fruitsMissedCount, 1);
    assert.equal(res.fruits.length, 0);
  });

  it("Test 7: Real COP basket steering catches left, right, and center fruits sequentially", () => {
    const basket = new BasketControlEngine();
    const game = new FruitCatchGameEngine({ spawnIntervalMs: 999999 }, () => 0.5);
    let t = 1000;

    // 1. Lean left (-0.5) -> catches Watermelon (+25)
    game.spawnFruit("watermelon", 20);
    basket.update({ copX: -0.5, totalWeight: 68, isConnected: true }, t, false);
    game.step(t, basket.getPositionPercent(), false);
    for (let i = 0; i < 120; i++) {
      t += 40;
      const bSnap = basket.update({ copX: -0.5, totalWeight: 68, isConnected: true }, t, false);
      game.step(t, bSnap.positionPercent, !bSnap.isActiveControl);
    }
    assert.equal(game.getSnapshot().score, 25);

    // 2. Lean right (+0.5) -> catches Banana (+15)
    game.spawnFruit("banana", 80);
    for (let i = 0; i < 140; i++) {
      t += 40;
      const bSnap = basket.update({ copX: 0.5, totalWeight: 68, isConnected: true }, t, false);
      game.step(t, bSnap.positionPercent, !bSnap.isActiveControl);
    }
    assert.equal(game.getSnapshot().score, 40);

    // 3. Return to center (0.0) -> catches Strawberry (+20)
    game.spawnFruit("strawberry", 50);
    for (let i = 0; i < 120; i++) {
      t += 40;
      const bSnap = basket.update({ copX: 0.0, totalWeight: 68, isConnected: true }, t, false);
      game.step(t, bSnap.positionPercent, !bSnap.isActiveControl);
    }
    assert.equal(game.getSnapshot().score, 60);
    assert.equal(game.getSnapshot().fruitsCaughtCount, 3);
  });

  it("Test 8: Hardware disconnect / pause freezes fruit falling and resumes without jump", () => {
    const engine = new FruitCatchGameEngine({ spawnIntervalMs: 999999 }, () => 0.5);
    engine.spawnFruit("orange", 50);

    // Fall for 1 second
    let t = 1000;
    engine.step(t, 50, false);
    for (let i = 0; i < 20; i++) {
      t += 50;
      engine.step(t, 50, false);
    }
    const yBeforeFreeze = engine.getSnapshot().fruits[0].yPercent;
    assert.ok(yBeforeFreeze > 10);

    // Freeze for 5 seconds while board disconnected / paused
    for (let i = 0; i < 20; i++) {
      t += 250;
      engine.step(t, 50, true);
    }
    assert.equal(engine.getSnapshot().fruits[0].yPercent, yBeforeFreeze);

    // First frame after resume uses dt=0 (no teleport jump)
    const resumeFirst = engine.step((t += 50), 50, false);
    assert.equal(resumeFirst.fruits[0].yPercent, yBeforeFreeze);

    // Next frame resumes smooth fall
    const resumeSecond = engine.step((t += 50), 50, false);
    assert.ok(resumeSecond.fruits[0].yPercent > yBeforeFreeze);
  });
});
