import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BasketControlEngine,
  DEFAULT_MAX_BASKET_PERCENT,
  DEFAULT_MIN_BASKET_PERCENT,
  mapCopXToBasketTargetPercent,
  validateRealCopSample,
} from "./fruitCatcherBasket";

describe("Fruit Catcher Phase 3 — Real-Time COP Basket Control", () => {
  it("Test 1: Leaning left moves basket left while staying within left boundary", () => {
    const engine = new BasketControlEngine();
    let t = 1000;

    // Initial valid sample initializes baseline at center without jump
    const init = engine.update(
      { copX: -0.45, copXMm: -100.35, totalWeight: 65, isConnected: true },
      t,
      false
    );
    assert.equal(init.isActiveControl, true);
    assert.equal(init.pauseReason, "none");
    assert.equal(init.direction, "LEFT");
    assert.equal(init.positionPercent, 50);

    // Step continuously at 30fps for ~1s leaning left
    let last = init;
    for (let i = 0; i < 30; i++) {
      t += 33;
      last = engine.update(
        { copX: -0.45, copXMm: -100.35, totalWeight: 65, isConnected: true },
        t,
        false
      );
    }

    assert.ok(last.positionPercent < 40, `Expected basket < 40%, got ${last.positionPercent}`);
    assert.ok(
      last.positionPercent >= DEFAULT_MIN_BASKET_PERCENT,
      "Basket must remain inside left playfield boundary"
    );

    // Extreme left shift (-1.0) must clamp cleanly to minBoundaryPercent
    for (let i = 0; i < 40; i++) {
      t += 33;
      last = engine.update(
        { copX: -1.0, copXMm: -223.0, totalWeight: 65, isConnected: true },
        t,
        false
      );
    }
    assert.ok(
      Math.abs(last.positionPercent - DEFAULT_MIN_BASKET_PERCENT) < 0.5,
      `Expected full left near ${DEFAULT_MIN_BASKET_PERCENT}%, got ${last.positionPercent}`
    );
  });

  it("Test 2: Leaning right moves basket right while staying within right boundary", () => {
    const engine = new BasketControlEngine();
    let t = 1000;

    engine.update({ copX: 0.45, copXMm: 100.35, totalWeight: 70, isConnected: true }, t, false);
    let lastPos = 50;
    for (let i = 0; i < 30; i++) {
      t += 33;
      const snap = engine.update(
        { copX: 0.45, copXMm: 100.35, totalWeight: 70, isConnected: true },
        t,
        false
      );
      lastPos = snap.positionPercent;
      assert.equal(snap.direction, "RIGHT");
    }

    assert.ok(lastPos > 60, `Expected basket > 60%, got ${lastPos}`);
    assert.ok(
      lastPos <= DEFAULT_MAX_BASKET_PERCENT,
      "Basket must remain inside right playfield boundary"
    );

    // Extreme right (+1.0) clamps to maxBoundaryPercent
    for (let i = 0; i < 40; i++) {
      t += 33;
      lastPos = engine.update(
        { copX: 1.0, copXMm: 223.0, totalWeight: 70, isConnected: true },
        t,
        false
      ).positionPercent;
    }
    assert.ok(
      Math.abs(lastPos - DEFAULT_MAX_BASKET_PERCENT) < 0.5,
      `Expected full right near ${DEFAULT_MAX_BASKET_PERCENT}%, got ${lastPos}`
    );
  });

  it("Test 3: Returning towards centre smoothly returns basket to 50%", () => {
    const engine = new BasketControlEngine();
    let t = 1000;

    // First lean right
    engine.update({ copX: 0.55, totalWeight: 68, isConnected: true }, t, false);
    for (let i = 0; i < 30; i++) {
      t += 33;
      engine.update({ copX: 0.55, totalWeight: 68, isConnected: true }, t, false);
    }
    assert.ok(engine.getPositionPercent() > 70);

    // Return to centre (copX = 0.0)
    let snap = engine.update({ copX: 0.0, totalWeight: 68, isConnected: true }, (t += 33), false);
    assert.equal(snap.direction, "CENTER");
    assert.equal(snap.targetPercent, 50);

    for (let i = 0; i < 45; i++) {
      t += 33;
      snap = engine.update({ copX: 0.0, totalWeight: 68, isConnected: true }, t, false);
    }
    assert.ok(
      Math.abs(snap.positionPercent - 50.0) < 0.3,
      `Expected basket returned to 50%, got ${snap.positionPercent}`
    );
  });

  it("Test 4: Neutral deadzone eliminates small jitter and ramps smoothly at threshold", () => {
    const insideSmallLeft = mapCopXToBasketTargetPercent(-0.03, { neutralDeadzone: 0.05 });
    const insideSmallRight = mapCopXToBasketTargetPercent(0.04, { neutralDeadzone: 0.05 });
    assert.equal(insideSmallLeft.targetPercent, 50);
    assert.equal(insideSmallLeft.direction, "CENTER");
    assert.equal(insideSmallRight.targetPercent, 50);
    assert.equal(insideSmallRight.direction, "CENTER");

    // Just outside deadzone starts continuously from near 50% (no jump)
    const justOutside = mapCopXToBasketTargetPercent(0.055, {
      neutralDeadzone: 0.05,
      sensitivity: 1.4,
    });
    assert.equal(justOutside.direction, "RIGHT");
    assert.ok(
      justOutside.targetPercent > 50 && justOutside.targetPercent < 51,
      `Expected smooth onset near 50%, got ${justOutside.targetPercent}`
    );
  });

  it("Test 5: Configurable sensitivity scales horizontal responsiveness safely", () => {
    const lowSens = mapCopXToBasketTargetPercent(0.35, { sensitivity: 0.9, neutralDeadzone: 0.04 });
    const highSens = mapCopXToBasketTargetPercent(0.35, { sensitivity: 2.0, neutralDeadzone: 0.04 });
    assert.ok(highSens.targetPercent > lowSens.targetPercent);
    assert.ok(highSens.targetPercent <= DEFAULT_MAX_BASKET_PERCENT);
  });

  it("Test 6: Movement is smooth and caps large frame deltas to avoid sudden jumps", () => {
    const engine = new BasketControlEngine();
    engine.update({ copX: 0, totalWeight: 65, isConnected: true }, 1000, false);

    // Sudden step input + huge 5000ms timestamp gap (e.g. tab switch)
    const snap = engine.update({ copX: 1.0, totalWeight: 65, isConnected: true }, 6000, false);
    // Max dt clamped to 60ms * 180%/s = max 10.8% step, well below target ~91%
    assert.ok(
      snap.positionPercent < 62,
      `Basket must not jump instantly on huge dt/step, got ${snap.positionPercent}`
    );
  });

  it("Test 7: Disconnecting the Wii Board pauses movement safely (rejects non-connected readings)", () => {
    const engine = new BasketControlEngine();
    let t = 1000;
    engine.update({ copX: 0.4, totalWeight: 70, isConnected: true }, t, false);
    for (let i = 0; i < 15; i++) {
      t += 33;
      engine.update({ copX: 0.4, totalWeight: 70, isConnected: true }, t, false);
    }
    const frozenPos = engine.getPositionPercent();
    assert.ok(frozenPos > 55);

    // Board disconnects even if simulated/stale copX = -1.0 is passed
    const dcSnap = engine.update({ copX: -1.0, totalWeight: 70, isConnected: false }, t + 50, false);
    assert.equal(dcSnap.isActiveControl, false);
    assert.equal(dcSnap.pauseReason, "disconnected");
    assert.equal(dcSnap.targetPercent, null);
    assert.equal(dcSnap.validCopX, null);
    assert.equal(dcSnap.positionPercent, frozenPos);
  });

  it("Test 8: Invalid, NaN, or unloaded readings never control the basket", () => {
    assert.equal(
      validateRealCopSample({ copX: NaN, totalWeight: 65, isConnected: true }).reason,
      "invalid-reading"
    );
    assert.equal(
      validateRealCopSample({ copX: null, totalWeight: 65, isConnected: true }).reason,
      "invalid-reading"
    );
    assert.equal(
      validateRealCopSample({ copX: 0.0, totalWeight: 1.5, isConnected: true }).reason,
      "unloaded"
    );

    const engine = new BasketControlEngine();
    engine.update({ copX: 0.35, totalWeight: 65, isConnected: true }, 1000, false);
    engine.update({ copX: 0.35, totalWeight: 65, isConnected: true }, 1050, false);
    const prevPos = engine.getPositionPercent();

    const nanSnap = engine.update({ copX: NaN, totalWeight: 65, isConnected: true }, 1100, false);
    assert.equal(nanSnap.isActiveControl, false);
    assert.equal(nanSnap.pauseReason, "invalid-reading");
    assert.equal(nanSnap.positionPercent, prevPos);

    const emptySnap = engine.update({ copX: 0, totalWeight: 0, isConnected: true }, 1150, false);
    assert.equal(emptySnap.isActiveControl, false);
    assert.equal(emptySnap.pauseReason, "unloaded");
    assert.equal(emptySnap.positionPercent, prevPos);
  });

  it("Test 9: Safe resume after reconnection starts smoothly from current position without jumping", () => {
    const engine = new BasketControlEngine();
    let t = 1000;
    engine.update({ copX: 0.5, totalWeight: 70, isConnected: true }, t, false);
    for (let i = 0; i < 20; i++) {
      t += 33;
      engine.update({ copX: 0.5, totalWeight: 70, isConnected: true }, t, false);
    }
    const posBeforeDc = engine.getPositionPercent();

    // Disconnect for 4 seconds
    engine.update({ copX: null, totalWeight: null, isConnected: false }, (t += 4000), false);

    // Reconnect with patient shifted full left (-0.8)
    const rcFirstFrame = engine.update(
      { copX: -0.8, totalWeight: 70, isConnected: true },
      (t += 33),
      false
    );
    assert.equal(rcFirstFrame.isActiveControl, true);
    assert.equal(rcFirstFrame.pauseReason, "none");
    // First reconnect frame uses dt=0 so position does NOT teleport instantly
    assert.equal(rcFirstFrame.positionPercent, posBeforeDc);

    // Subsequent frames glide smoothly left toward new target
    const rcSecondFrame = engine.update(
      { copX: -0.8, totalWeight: 70, isConnected: true },
      (t += 33),
      false
    );
    assert.ok(rcSecondFrame.positionPercent < posBeforeDc);
    assert.ok(posBeforeDc - rcSecondFrame.positionPercent < 10);
  });
});
