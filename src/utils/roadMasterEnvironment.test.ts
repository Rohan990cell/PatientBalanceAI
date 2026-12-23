import assert from "node:assert/strict";
import {
  alignCarToLane,
  CAR_HALF_WIDTH_ROAD_U,
  clampCarRoadU,
  createInitialRoadMasterState,
  DEFAULT_PHASE2_LANE,
  formatRoadDistance,
  formatRoadTimer,
  getLaneCenterRoadU,
  LANE_LABELS,
  mapRoadUToViewportXPercent,
  MAX_CAR_ROAD_U,
  MAX_ROAD_STEP_DT_MS,
  MIN_CAR_ROAD_U,
  PHASE2_PREVIEW_SPEED_KMH,
  projectRoadSlice,
  ROAD_LANE_COUNT,
  stepRoadMasterEnvironment,
} from "./roadMasterEnvironment";

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`PASS: ${name}`);
}

runTest("three-lane coordinates and labels match Phase 2 specification", () => {
  assert.equal(ROAD_LANE_COUNT, 3);
  assert.equal(LANE_LABELS[0], "Left");
  assert.equal(LANE_LABELS[1], "Center");
  assert.equal(LANE_LABELS[2], "Right");
  assert.equal(DEFAULT_PHASE2_LANE, 1);

  assert.ok(Math.abs(getLaneCenterRoadU(0) - -2 / 3) < 1e-9);
  assert.equal(getLaneCenterRoadU(1), 0);
  assert.ok(Math.abs(getLaneCenterRoadU(2) - 2 / 3) < 1e-9);

  const centerAligned = alignCarToLane(1);
  assert.deepEqual(centerAligned, {
    lane: 1,
    laneLabel: "Center",
    carRoadU: 0,
  });
});

runTest("player car lateral coordinate never exceeds road boundaries", () => {
  assert.equal(MIN_CAR_ROAD_U, -1 + CAR_HALF_WIDTH_ROAD_U);
  assert.equal(MAX_CAR_ROAD_U, 1 - CAR_HALF_WIDTH_ROAD_U);

  assert.equal(clampCarRoadU(-3.5), MIN_CAR_ROAD_U);
  assert.equal(clampCarRoadU(4.25), MAX_CAR_ROAD_U);
  assert.equal(clampCarRoadU(Number.NaN), 0);
  assert.equal(clampCarRoadU(Number.POSITIVE_INFINITY), 0);

  const extremeLeftPct = mapRoadUToViewportXPercent(-50, 0.9);
  const extremeRightPct = mapRoadUToViewportXPercent(50, 0.9);
  const centerPct = mapRoadUToViewportXPercent(0, 0.9);

  assert.equal(centerPct, 50);
  assert.ok(extremeLeftPct > 10 && extremeLeftPct < 50);
  assert.ok(extremeRightPct > 50 && extremeRightPct < 90);
});

runTest("perspective road slices expand monotonically from horizon to foreground", () => {
  const w = 960;
  const h = 540;
  const far = projectRoadSlice(0.0, w, h);
  const mid = projectRoadSlice(0.5, w, h);
  const near = projectRoadSlice(1.0, w, h);

  assert.ok(far.y < mid.y && mid.y < near.y);
  assert.ok(far.halfWidth < mid.halfWidth && mid.halfWidth < near.halfWidth);
  assert.ok(far.shoulderWidth <= mid.shoulderWidth && mid.shoulderWidth <= near.shoulderWidth);
  assert.equal(near.centerX, w * 0.5);
  assert.ok(Math.abs(near.laneDividerOffsets[0] + near.halfWidth / 3) < 1e-9);
  assert.ok(Math.abs(near.laneDividerOffsets[1] - near.halfWidth / 3) < 1e-9);

  // Out-of-range perspective parameters clamp smoothly to horizon/bottom bounds
  assert.equal(projectRoadSlice(-0.4, w, h).y, far.y);
  assert.equal(projectRoadSlice(1.8, w, h).y, near.y);
});

runTest("Phase 2 driving loop moves forward steadily and preserves center lane without COP control", () => {
  const initial = createInitialRoadMasterState(false);
  assert.equal(initial.currentLane, 1);
  assert.equal(initial.carRoadU, 0);
  assert.equal(initial.speedKmh, PHASE2_PREVIEW_SPEED_KMH);
  assert.equal(initial.distanceMeters, 0);
  assert.equal(initial.score, 0);
  assert.equal(initial.isPaused, false);

  const afterOneFrame = stepRoadMasterEnvironment(initial, 16, false);
  const expectedMeters = (PHASE2_PREVIEW_SPEED_KMH / 3.6) * 0.016;
  assert.ok(Math.abs(afterOneFrame.distanceMeters - expectedMeters) < 1e-9);
  assert.ok(Math.abs(afterOneFrame.scrollMeters - expectedMeters) < 1e-9);
  assert.equal(afterOneFrame.elapsedMs, 16);
  assert.equal(afterOneFrame.currentLane, 1);
  assert.equal(afterOneFrame.carRoadU, 0);
  assert.equal(afterOneFrame.score, 0);

  // Large frame delta spike is capped to MAX_ROAD_STEP_DT_MS to keep animation smooth
  const afterSpike = stepRoadMasterEnvironment(afterOneFrame, 5000, false);
  assert.equal(afterSpike.elapsedMs, 16 + MAX_ROAD_STEP_DT_MS);
  const maxStepMeters = (PHASE2_PREVIEW_SPEED_KMH / 3.6) * (MAX_ROAD_STEP_DT_MS / 1000);
  assert.ok(Math.abs(afterSpike.distanceMeters - (afterOneFrame.distanceMeters + maxStepMeters)) < 1e-9);

  // Pausing zeroes displayed speed and freezes distance & session timer
  const paused = stepRoadMasterEnvironment(afterSpike, 25, true);
  assert.equal(paused.isPaused, true);
  assert.equal(paused.speedKmh, 0);
  assert.equal(paused.distanceMeters, afterSpike.distanceMeters);
  assert.equal(paused.scrollMeters, afterSpike.scrollMeters);
  assert.equal(paused.elapsedMs, afterSpike.elapsedMs);

  // Resuming continues cleanly from preserved totals
  const resumed = stepRoadMasterEnvironment(paused, 20, false);
  assert.equal(resumed.isPaused, false);
  assert.equal(resumed.speedKmh, PHASE2_PREVIEW_SPEED_KMH);
  assert.equal(resumed.elapsedMs, paused.elapsedMs + 20);
  assert.ok(resumed.distanceMeters > paused.distanceMeters);
});

runTest("HUD distance and timer formatters handle standard and edge values", () => {
  assert.equal(formatRoadDistance(0), "0 m");
  assert.equal(formatRoadDistance(-15), "0 m");
  assert.equal(formatRoadDistance(Number.NaN), "0 m");
  assert.equal(formatRoadDistance(425.7), "426 m");
  assert.equal(formatRoadDistance(1250), "1.25 km");

  assert.equal(formatRoadTimer(0), "00:00");
  assert.equal(formatRoadTimer(-500), "00:00");
  assert.equal(formatRoadTimer(65900), "01:05");
  assert.equal(formatRoadTimer(600000), "10:00");
});

runTest("lightweight environment math stays well under 60 FPS CPU budget", () => {
  let state = createInitialRoadMasterState(false);
  const start = performance.now();

  for (let frame = 0; frame < 600; frame++) {
    state = stepRoadMasterEnvironment(state, 16.67, false);
    for (let band = 0; band < 18; band++) {
      const slice = projectRoadSlice(band / 18, 960, 540);
      assert.ok(slice.halfWidth > 0);
    }
  }

  const elapsedMs = performance.now() - start;
  console.log(`Benchmark: 600 frames x 18 slices completed in ${elapsedMs.toFixed(3)} ms`);
  assert.ok(elapsedMs < 50, `Expected < 50 ms for 600 frames, got ${elapsedMs.toFixed(3)} ms`);
});
