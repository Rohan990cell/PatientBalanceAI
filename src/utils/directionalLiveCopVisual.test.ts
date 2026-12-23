import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { BalanceBoardReading } from "../types/hardware";
import { mapCopToBoard } from "./copMapping";
import {
  clampCopBoardPercent,
  DEFAULT_HARDWARE_STALE_MS,
  isHardwareStreamStale,
  LiveCopVisualInterpolator,
  resolveGenuineCopInput,
} from "./directionalLiveCopVisual";

function makeReading(
  overrides: Partial<BalanceBoardReading> = {}
): BalanceBoardReading {
  const fl = overrides.frontLeft ?? 17;
  const fr = overrides.frontRight ?? 17;
  const bl = overrides.backLeft ?? 17;
  const br = overrides.backRight ?? 17;
  const totalWeight = overrides.totalWeight ?? fl + fr + bl + br;
  return {
    timestamp: overrides.timestamp ?? Date.now(),
    frontLeft: fl,
    frontRight: fr,
    backLeft: bl,
    backRight: br,
    topLeft: fl,
    topRight: fr,
    bottomLeft: bl,
    bottomRight: br,
    rawFrontLeft: 0,
    rawFrontRight: 0,
    rawBackLeft: 0,
    rawBackRight: 0,
    rawTopLeft: 0,
    rawTopRight: 0,
    rawBottomLeft: 0,
    rawBottomRight: 0,
    totalWeight,
    leftWeight: fl + bl,
    rightWeight: fr + br,
    anteriorWeight: fl + fr,
    posteriorWeight: bl + br,
    leftPercent: 50,
    rightPercent: 50,
    anteriorPercent: 50,
    posteriorPercent: 50,
    frontPercent: 50,
    backPercent: 50,
    copX: overrides.copX ?? 0,
    copY: overrides.copY ?? 0,
    copXMm: overrides.copXMm ?? 0,
    copYMm: overrides.copYMm ?? 0,
  };
}

describe("Directional Weight Shift — Live COP Validation & Smooth Visual Interpolation", () => {
  it("resolves genuine 4-load-cell COP with accurate physical direction signs", () => {
    const now = Date.now();
    // Lean Right (+X) and Forward (+Y)
    const rightForward = makeReading({
      timestamp: now,
      frontLeft: 10,
      frontRight: 30,
      backLeft: 5,
      backRight: 15,
    });
    const resRF = resolveGenuineCopInput({
      isSimulationMode: false,
      simCopX: 0,
      simCopY: 0,
      isHardwareConnected: true,
      reading: rightForward,
      nowMs: now,
    });
    assert.equal(resRF.isValid, true);
    assert.equal(resRF.isStale, false);
    assert.ok((resRF.copX ?? 0) > 0.4, `Expected right lean +X, got ${resRF.copX}`);
    assert.ok((resRF.copY ?? 0) > 0.3, `Expected forward lean +Y, got ${resRF.copY}`);

    // Lean Left (-X) and Backward (-Y)
    const leftBack = makeReading({
      timestamp: now,
      frontLeft: 15,
      frontRight: 5,
      backLeft: 30,
      backRight: 10,
    });
    const resLB = resolveGenuineCopInput({
      isSimulationMode: false,
      simCopX: 0,
      simCopY: 0,
      isHardwareConnected: true,
      reading: leftBack,
      nowMs: now,
    });
    assert.equal(resLB.isValid, true);
    assert.ok((resLB.copX ?? 0) < -0.4, `Expected left lean -X, got ${resLB.copX}`);
    assert.ok((resLB.copY ?? 0) < -0.3, `Expected backward lean -Y, got ${resLB.copY}`);
  });

  it("rejects disconnected, unloaded (<10kg), NaN, negative, and stale readings safely", () => {
    const now = Date.now();

    // Disconnected
    assert.equal(
      resolveGenuineCopInput({
        isSimulationMode: false,
        simCopX: 0,
        simCopY: 0,
        isHardwareConnected: false,
        reading: makeReading({ timestamp: now }),
        nowMs: now,
      }).isValid,
      false
    );

    // Unloaded board (< 10kg) even if hardwareReading.copX happens to contain stale value
    const unloaded = resolveGenuineCopInput({
      isSimulationMode: false,
      simCopX: 0,
      simCopY: 0,
      isHardwareConnected: true,
      reading: makeReading({
        timestamp: now,
        frontLeft: 0.4,
        frontRight: 0.4,
        backLeft: 0.4,
        backRight: 0.4,
        copX: 0.55,
        copY: -0.4,
      }),
      nowMs: now,
    });
    assert.equal(unloaded.isValid, false);
    assert.equal(unloaded.copX, null);

    // NaN load cell rejection (must NOT fall back to hardwareReading.copX)
    const invalidNan = resolveGenuineCopInput({
      isSimulationMode: false,
      simCopX: 0,
      simCopY: 0,
      isHardwareConnected: true,
      reading: makeReading({
        timestamp: now,
        frontLeft: Number.NaN,
        copX: 0.4,
        copY: 0.4,
      }),
      nowMs: now,
    });
    assert.equal(invalidNan.isValid, false);
    assert.equal(invalidNan.copX, null);

    // Stale timestamp (> DEFAULT_HARDWARE_STALE_MS)
    const stale = resolveGenuineCopInput({
      isSimulationMode: false,
      simCopX: 0,
      simCopY: 0,
      isHardwareConnected: true,
      reading: makeReading({
        timestamp: now - DEFAULT_HARDWARE_STALE_MS - 250,
      }),
      nowMs: now,
    });
    assert.equal(stale.isValid, false);
    assert.equal(stale.isStale, true);
    assert.equal(isHardwareStreamStale(now - DEFAULT_HARDWARE_STALE_MS - 10, now), true);
    assert.equal(isHardwareStreamStale(now - 500, now), false);
  });

  it("snaps immediately on first active reading, interpolates responsively without dropping updates, and resets cleanly", () => {
    const interp = new LiveCopVisualInterpolator();
    assert.equal(interp.isActive(), false);

    // Initial board contact snaps immediately without dragging from (50%, 50%)
    const firstGoal = mapCopToBoard(-0.5, 0.3);
    const s0 = interp.step(0.016, firstGoal, true);
    assert.equal(s0.visible, true);
    assert.ok(Math.abs(s0.xPercent - clampCopBoardPercent(firstGoal).xPercent) < 0.01);
    assert.ok(Math.abs(s0.yPercent - clampCopBoardPercent(firstGoal).yPercent) < 0.01);

    // Shift weight right/forward and verify fast smooth convergence across ~6 frames (~100ms)
    const nextGoal = clampCopBoardPercent(mapCopToBoard(0.6, 0.5));
    let latest = s0;
    for (let i = 0; i < 12; i++) {
      latest = interp.step(0.016, nextGoal, true);
    }
    assert.ok(
      Math.hypot(latest.xPercent - nextGoal.xPercent, latest.yPercent - nextGoal.yPercent) < 1.2,
      `Expected fast convergence within ~190ms, remained (${latest.xPercent}, ${latest.yPercent}) vs (${nextGoal.xPercent}, ${nextGoal.yPercent})`
    );

    // Disconnect cleanly clears active state and resets coordinates
    const off = interp.step(0.016, nextGoal, false);
    assert.equal(off.visible, false);
    assert.equal(interp.isActive(), false);
  });

  it("uses dedicated scrollable container inside full-screen result layout cleanly", () => {
    const compPath = path.resolve(
      process.cwd(),
      "src/components/exercise/DirectionalWeightShiftExercise.tsx"
    );
    const src = fs.readFileSync(compPath, "utf8");

    assert.ok(src.includes('data-testid={phase === "COMPLETED" ? "directional-result-fullscreen-shell" : undefined}'));
    assert.ok(src.includes('data-testid="directional-result-scroll-container"'));
    assert.ok(src.includes('overflowY: "auto"'));
    assert.ok(src.includes("LiveCopVisualInterpolator"));
    assert.ok(src.includes("resolveGenuineCopInput"));
    // Verify broken <32ms early-return drop and 80ms CSS position transition lag were removed
    assert.ok(!src.includes('if (now - lastBallUpdateRef.current < 32) return;'));
    assert.ok(!src.includes('transition: "left 80ms cubic-bezier'));
    assert.ok(!src.includes('minHeight: phase === "COMPLETED" ? "100vh" : undefined'));
  });
});
