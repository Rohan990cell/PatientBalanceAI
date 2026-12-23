import assert from "node:assert/strict";
import {
  computeCopYSpeedControl,
  DEFAULT_CRUISE_SPEED_KMH,
  DEFAULT_MAX_SPEED_KMH,
  mapCopYToTargetSpeedKmh,
  MIN_SPEED_NEUTRAL_ZONE,
  normalizeRoadMasterConfig,
  RoadMasterControlEngine,
  SAFE_FULL_LONGITUDINAL_LEAN_Y,
  validateRealFourDirectionSample,
} from "./roadMasterControl";
import {
  getLaneCenterRoadU,
  mapRoadUToViewportXPercent,
  MAX_CAR_ROAD_U,
  MIN_CAR_ROAD_U,
} from "./roadMasterEnvironment";
import { RoadMasterTrafficEngine } from "./roadMasterTraffic";

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`PASS: ${name}`);
}

function stepFrames(
  engine: RoadMasterControlEngine,
  startMs: number,
  frames: number,
  dtMs: number,
  sample: { copX: number; copY: number; totalWeight?: number; isConnected?: boolean; isSimulated?: boolean },
  isUserPaused: boolean = false
) {
  let snap = engine.update(
    {
      copX: sample.copX,
      copY: sample.copY,
      totalWeight: sample.totalWeight ?? 70,
      isConnected: sample.isConnected ?? true,
      isSimulated: sample.isSimulated ?? false,
    },
    startMs,
    isUserPaused
  );
  for (let i = 1; i <= frames; i++) {
    snap = engine.update(
      {
        copX: sample.copX,
        copY: sample.copY,
        totalWeight: sample.totalWeight ?? 70,
        isConnected: sample.isConnected ?? true,
        isSimulated: sample.isSimulated ?? false,
      },
      startMs + i * dtMs,
      isUserPaused
    );
  }
  return { snap, endMs: startMs + frames * dtMs };
}

runTest("hardware validator rejects simulated, disconnected, unloaded, and invalid readings", () => {
  assert.equal(
    validateRealFourDirectionSample({
      copX: 0,
      copY: 0,
      totalWeight: 70,
      isConnected: true,
      isSimulated: true,
    }).reason,
    "simulated-rejected"
  );

  assert.equal(
    validateRealFourDirectionSample({
      copX: 0,
      copY: 0,
      totalWeight: 70,
      isConnected: false,
      isSimulated: false,
    }).reason,
    "disconnected"
  );

  assert.equal(
    validateRealFourDirectionSample({
      copX: 0,
      copY: 0,
      totalWeight: 1.5,
      isConnected: true,
    }).reason,
    "unloaded"
  );

  assert.equal(
    validateRealFourDirectionSample({
      copX: Number.NaN,
      copY: 0,
      totalWeight: 70,
      isConnected: true,
    }).reason,
    "invalid-reading"
  );

  assert.equal(
    validateRealFourDirectionSample({
      copX: 0,
      copY: Number.POSITIVE_INFINITY,
      totalWeight: 70,
      isConnected: true,
    }).reason,
    "invalid-reading"
  );

  assert.equal(
    validateRealFourDirectionSample({
      copX: 12,
      copY: 0,
      totalWeight: 70,
      isConnected: true,
    }).reason,
    "invalid-reading"
  );

  const valid = validateRealFourDirectionSample({
    copX: -0.35,
    copY: 0.45,
    totalWeight: 68.4,
    isConnected: true,
    isSimulated: false,
  });
  assert.equal(valid.isValid, true);
  assert.equal(valid.reason, "none");
  assert.equal(valid.copX, -0.35);
  assert.equal(valid.copY, 0.45);
  // Preserves centralized mapCopToBoard convention: left < 50%, forward < 50% (CSS top)
  assert.ok((valid.xPercent ?? 50) < 50);
  assert.ok((valid.yPercent ?? 50) < 50);
});

runTest("left/right lean performs discrete single-lane transitions and holds lane on return to center", () => {
  const engine = new RoadMasterControlEngine();
  engine.reset();

  // Start in Center (lane 1)
  let { snap, endMs } = stepFrames(engine, 1000, 10, 20, { copX: 0, copY: 0 });
  assert.equal(snap.currentLane, 1);
  assert.equal(snap.laneLabel, "Center");

  // Lean left past threshold continuously -> moves discretely Center (1) -> Left (0)
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 10, 20, { copX: -0.32, copY: 0 }));
  assert.equal(snap.currentLane, 0);
  assert.equal(snap.laneLabel, "Left");
  assert.equal(snap.lateralLatch, "LOCKED_LEFT");

  // Hold left continuously -> does NOT repeat or leave road boundary
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 30, 20, { copX: -0.65, copY: 0 }));
  assert.equal(snap.currentLane, 0);
  assert.ok(snap.carRoadU >= MIN_CAR_ROAD_U && snap.carRoadU <= MAX_CAR_ROAD_U);

  // Return towards centre -> re-arms steering while MAINTAINING current Left lane (0)
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 20, 20, { copX: 0.0, copY: 0 }));
  assert.equal(snap.lateralLatch, "ARMED");
  assert.equal(snap.currentLane, 0);
  assert.ok(Math.abs(snap.carRoadU - getLaneCenterRoadU(0)) < 0.05);

  // Lean right from Left -> moves discretely ONE lane: Left (0) -> Center (1)
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 10, 20, { copX: 0.34, copY: 0 }));
  assert.equal(snap.currentLane, 1);
  assert.equal(snap.lateralLatch, "LOCKED_RIGHT");

  // Staying leaned right stays in Center (discrete 1-lane step per lean)
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 25, 20, { copX: 0.5, copY: 0 }));
  assert.equal(snap.currentLane, 1);

  // Return towards centre -> maintains Center (1), re-arms
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 15, 20, { copX: 0.02, copY: 0 }));
  assert.equal(snap.lateralLatch, "ARMED");
  assert.equal(snap.currentLane, 1);

  // Lean right again -> moves discretely Center (1) -> Right (2)
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 15, 20, { copX: 0.36, copY: 0 }));
  assert.equal(snap.currentLane, 2);
  assert.equal(snap.laneLabel, "Right");
  assert.ok(snap.carRoadU >= MIN_CAR_ROAD_U && snap.carRoadU <= MAX_CAR_ROAD_U);
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 20, 20, { copX: 0.0, copY: 0 }));
  assert.ok(Math.abs(snap.carRoadU - getLaneCenterRoadU(2)) < 0.05);
  assert.ok(mapRoadUToViewportXPercent(snap.carRoadU, 0.9) > 65);

  // Return leftward from Right (2) -> Center (1) -> Left (0)
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 15, 20, { copX: -0.32, copY: 0 }));
  assert.equal(snap.currentLane, 1);
  assert.equal(snap.lateralLatch, "LOCKED_LEFT");

  // Re-arm near neutral then lean left again -> Center (1) -> Left (0) cleanly
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 20, 20, { copX: 0.0, copY: 0 }));
  assert.equal(snap.lateralLatch, "ARMED");
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 20, 20, { copX: -0.32, copY: 0 }));
  assert.equal(snap.currentLane, 0);
  assert.equal(snap.laneLabel, "Left");
  assert.ok(mapRoadUToViewportXPercent(snap.carRoadU, 0.9) < 35);
});

runTest("left lane remains reachable when starting leaned left and never wastes cooldown at edge", () => {
  // 1. Starting session while already shifted left must NOT lock out switching to Left lane
  const engineStartLeft = new RoadMasterControlEngine();
  engineStartLeft.reset();
  let t = 1000;
  let snap = engineStartLeft.update({ copX: -0.3, copY: 0, totalWeight: 70, isConnected: true }, t, false);
  assert.equal(snap.lateralLatch, "ARMED");
  for (let i = 0; i < 6; i++) {
    t += 20;
    snap = engineStartLeft.update({ copX: -0.3, copY: 0, totalWeight: 70, isConnected: true }, t, false);
  }
  assert.equal(snap.currentLane, 0, "Sustained left lean from start must reach Left lane (0)");

  // 2. While already in Left lane (0) and recentered (ARMED), leaning left must stay at 0
  //    WITHOUT locking steering or consuming cooldown needed to immediately steer right back to Center
  ({ snap, endMs: t } = stepFrames(engineStartLeft, t + 20, 20, 20, { copX: 0.0, copY: 0 }));
  assert.equal(snap.lateralLatch, "ARMED");
  ({ snap, endMs: t } = stepFrames(engineStartLeft, t + 20, 8, 20, { copX: -0.35, copY: 0 }));
  assert.equal(snap.currentLane, 0);
  assert.equal(snap.lateralLatch, "ARMED");
  assert.ok(snap.carRoadU >= MIN_CAR_ROAD_U);

  ({ snap, endMs: t } = stepFrames(engineStartLeft, t + 20, 6, 20, { copX: 0.35, copY: 0 }));
  assert.equal(snap.currentLane, 1, "Steering right from Left boundary must transition cleanly without wasted cooldown");

  // 3. Moderate left lean near threshold with slight ADC bounce triggers reliably once dwell builds
  const engineBounce = new RoadMasterControlEngine({
    laneTriggerThreshold: 0.22,
    lateralNeutralZone: 0.1,
    laneDwellMs: 45,
    laneCooldownMs: 320,
  });
  engineBounce.reset();
  let bTime = 1000;
  snap = engineBounce.update({ copX: 0, copY: 0, totalWeight: 70, isConnected: true }, bTime, false);
  for (const x of [-0.23, -0.20, -0.24, -0.23]) {
    bTime += 25;
    snap = engineBounce.update({ copX: x, copY: 0, totalWeight: 70, isConnected: true }, bTime, false);
  }
  assert.equal(snap.currentLane, 0, "Sustained left lean near threshold must not stall on minor ADC dip");
});

runTest("threshold hysteresis and dwell debounce prevent repeated switching from sensor noise", () => {
  const engine = new RoadMasterControlEngine({
    laneTriggerThreshold: 0.22,
    lateralNeutralZone: 0.1,
    laneDwellMs: 65,
    laneCooldownMs: 320,
  });
  engine.reset();

  // Initialize neutral
  let t = 1000;
  let snap = engine.update({ copX: 0, copY: 0, totalWeight: 70, isConnected: true }, t, false);
  assert.equal(snap.currentLane, 1);

  // Single 16ms spike past threshold then neutral -> ignored (no transition)
  t += 16;
  snap = engine.update({ copX: -0.5, copY: 0, totalWeight: 70, isConnected: true }, t, false);
  t += 16;
  snap = engine.update({ copX: 0.0, copY: 0, totalWeight: 70, isConnected: true }, t, false);
  assert.equal(snap.currentLane, 1);

  // Legitimate sustained left lean triggers Left (0), then noise oscillates around -0.22 (-0.24 <-> -0.17)
  ({ snap, endMs: t } = stepFrames(engine, t + 20, 6, 20, { copX: -0.25, copY: 0 }));
  assert.equal(snap.currentLane, 0);

  const noisySamples = [-0.18, -0.24, -0.17, -0.25, -0.19, -0.26, -0.16, -0.23];
  for (const x of noisySamples) {
    t += 40;
    snap = engine.update({ copX: x, copY: 0, totalWeight: 70, isConnected: true }, t, false);
    assert.equal(snap.currentLane, 0);
    assert.equal(snap.lateralLatch, "LOCKED_LEFT");
  }
});

runTest("forward and backward COP Y control scales acceleration/deceleration smoothly and preserves cruise speed in neutral", () => {
  // 1. Neutral zone yields zero accel/decel; positive Y accelerates; negative Y brakes
  const neutralCmd = computeCopYSpeedControl(0.05);
  assert.equal(neutralCmd.mode, "CRUISE");
  assert.equal(neutralCmd.accelerationKmhPerSec, 0);

  const gentleForwardCmd = computeCopYSpeedControl(0.2);
  const strongerForwardCmd = computeCopYSpeedControl(0.42);
  assert.equal(gentleForwardCmd.mode, "ACCELERATING");
  assert.equal(strongerForwardCmd.mode, "ACCELERATING");
  assert.ok(gentleForwardCmd.accelerationKmhPerSec > 0);
  assert.ok(
    strongerForwardCmd.accelerationKmhPerSec > gentleForwardCmd.accelerationKmhPerSec,
    "Greater forward COP displacement must produce greater acceleration"
  );
  // Full effort achieved inside safe rehab lean range without extreme leaning
  assert.equal(computeCopYSpeedControl(SAFE_FULL_LONGITUDINAL_LEAN_Y).normalizedEffort, 1);

  const gentleBackCmd = computeCopYSpeedControl(-0.2);
  const strongerBackCmd = computeCopYSpeedControl(-0.42);
  assert.equal(gentleBackCmd.mode, "BRAKING");
  assert.equal(strongerBackCmd.mode, "BRAKING");
  assert.ok(gentleBackCmd.accelerationKmhPerSec < 0);
  assert.ok(
    strongerBackCmd.accelerationKmhPerSec < gentleBackCmd.accelerationKmhPerSec,
    "Greater backward COP displacement must produce stronger deceleration"
  );

  const centerTarget = mapCopYToTargetSpeedKmh(0.0);
  assert.equal(centerTarget.mode, "CRUISE");
  assert.equal(centerTarget.targetSpeedKmh, DEFAULT_CRUISE_SPEED_KMH);
  assert.equal(mapCopYToTargetSpeedKmh(1.0).targetSpeedKmh, DEFAULT_MAX_SPEED_KMH);

  // Even with minSpeedKmh configured to 0 and backward lean, speed stays >= 0
  const zeroMinBack = mapCopYToTargetSpeedKmh(-1.0, { minSpeedKmh: 0 });
  assert.equal(zeroMinBack.targetSpeedKmh, 0);

  // 2. Greater forward displacement accelerates measurably faster over equal duration
  const engineMild = new RoadMasterControlEngine();
  engineMild.reset();
  let mildRun = stepFrames(engineMild, 1000, 80, 20, { copX: 0, copY: 0 });
  const startCruise = mildRun.snap.speedKmh;
  assert.ok(Math.abs(startCruise - DEFAULT_CRUISE_SPEED_KMH) < 0.5);
  ({ snap: mildRun.snap } = stepFrames(engineMild, mildRun.endMs + 20, 25, 20, { copX: 0, copY: 0.22 }));

  const engineStrong = new RoadMasterControlEngine();
  engineStrong.reset();
  let strongRun = stepFrames(engineStrong, 1000, 80, 20, { copX: 0, copY: 0 });
  ({ snap: strongRun.snap } = stepFrames(engineStrong, strongRun.endMs + 20, 25, 20, { copX: 0, copY: 0.42 }));

  assert.ok(
    strongRun.snap.speedKmh > mildRun.snap.speedKmh + 6,
    `Expected stronger lean (${strongRun.snap.speedKmh.toFixed(1)}) > mild lean (${mildRun.snap.speedKmh.toFixed(1)})`
  );

  // 3. Progressive acceleration -> neutral holds achieved high cruising speed (NO unexpected reset!)
  const engine = new RoadMasterControlEngine();
  engine.reset();
  let { snap, endMs } = stepFrames(engine, 1000, 80, 20, { copX: 0, copY: 0 });

  let prevSpeed = snap.speedKmh;
  for (let i = 1; i <= 35; i++) {
    endMs += 20;
    snap = engine.update({ copX: 0, copY: 0.36, totalWeight: 70, isConnected: true }, endMs, false);
    assert.ok(snap.speedKmh >= prevSpeed - 1e-6);
    assert.ok(snap.speedKmh - prevSpeed <= 58 * 0.02 + 0.01);
    prevSpeed = snap.speedKmh;
  }
  const acceleratedSpeed = snap.speedKmh;
  assert.ok(acceleratedSpeed > DEFAULT_CRUISE_SPEED_KMH + 15);

  ({ snap, endMs } = stepFrames(engine, endMs + 20, 60, 20, { copX: 0, copY: 0.0 }));
  assert.equal(snap.speedMode, "CRUISE");
  assert.ok(
    Math.abs(snap.speedKmh - acceleratedSpeed) < 0.2,
    `Returning to neutral must maintain current cruising speed (${acceleratedSpeed.toFixed(2)}), got ${snap.speedKmh.toFixed(2)}`
  );

  // 4. Lean backward -> progressive deceleration without negative speed -> neutral holds reduced speed
  prevSpeed = snap.speedKmh;
  for (let i = 1; i <= 45; i++) {
    endMs += 20;
    snap = engine.update({ copX: 0, copY: -0.32, totalWeight: 70, isConnected: true }, endMs, false);
    assert.ok(snap.speedKmh >= 0);
    assert.ok(snap.speedKmh <= prevSpeed + 1e-6);
    assert.equal(snap.isBraking, true);
    assert.ok(snap.brakePressure > 0.05);
    assert.equal(snap.throttleIntensity, 0);
    prevSpeed = snap.speedKmh;
  }
  assert.ok(snap.brakePressure > 0.35);
  const slowedSpeed = snap.speedKmh;
  assert.ok(
    slowedSpeed < acceleratedSpeed - 15 && slowedSpeed > 0,
    `Expected slowed speed in (0, ${acceleratedSpeed - 15}), got ${slowedSpeed}`
  );

  // Return to neutral after braking -> releases brakes & maintains slowed speed instead of snapping back
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 60, 20, { copX: 0, copY: 0.0 }));
  assert.equal(snap.speedMode, "CRUISE");
  assert.equal(snap.isBraking, false);
  assert.equal(snap.brakePressure, 0);
  assert.ok(
    Math.abs(snap.speedKmh - slowedSpeed) < 0.2,
    `Returning to neutral after braking must maintain current speed (${slowedSpeed.toFixed(2)}), got ${snap.speedKmh.toFixed(2)}`
  );

  // Stronger backward lean brings vehicle cleanly down to 0 km/h (even with default minSpeedKmh=15 preset)
  // and vehicle REMAINS stopped at 0 km/h in neutral until forward acceleration is applied
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 90, 20, { copX: 0, copY: -0.46 }));
  assert.equal(snap.speedKmh, 0, "Sustained braking must bring car cleanly down to 0 km/h");
  assert.equal(snap.isBraking, true);

  const stoppedScroll = snap.scrollMeters;
  const stoppedDist = snap.distanceMeters;
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 45, 20, { copX: 0, copY: 0.0 }));
  assert.equal(snap.speedKmh, 0, "Car must remain stopped at 0 km/h after releasing brake in neutral");
  assert.equal(snap.isBraking, false);
  assert.equal(snap.brakePressure, 0);
  assert.equal(snap.scrollMeters, stoppedScroll, "Road scroll must freeze completely when stopped at 0 km/h");
  assert.equal(snap.distanceMeters, stoppedDist);

  // Forward weight shift from 0 km/h smoothly accelerates vehicle again
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 30, 20, { copX: 0, copY: 0.35 }));
  assert.equal(snap.speedMode, "ACCELERATING");
  assert.equal(snap.isBraking, false);
  assert.ok(snap.throttleIntensity > 0.3);
  assert.ok(snap.speedKmh > 12, `Expected forward shift from stop to accelerate cleanly, got ${snap.speedKmh}`);
  assert.ok(snap.scrollMeters > stoppedScroll);
});

runTest("braking sensitivity, max braking strength, and minimum neutral zone noise guard", () => {
  // Enforces strictly positive minimum neutral zone even if 0.0 is passed
  const minCfg = normalizeRoadMasterConfig({ speedNeutralZone: 0.0 });
  assert.equal(minCfg.speedNeutralZone, MIN_SPEED_NEUTRAL_ZONE);

  // Micro-sway inside minimum neutral zone produces zero braking or throttle noise
  const tinyNoiseCmd = computeCopYSpeedControl(-0.035, { speedNeutralZone: 0.0 });
  assert.equal(tinyNoiseCmd.mode, "CRUISE");
  assert.equal(tinyNoiseCmd.brakePressure, 0);
  assert.equal(tinyNoiseCmd.throttleIntensity, 0);

  // Configurable braking sensitivity & max braking strength produce stronger proportional deceleration
  const gentleBrakeEngine = new RoadMasterControlEngine({
    brakingSensitivity: 0.9,
    maxBrakingStrengthKmhPerSec: 26,
  });
  gentleBrakeEngine.reset();
  let gRun = stepFrames(gentleBrakeEngine, 1000, 80, 20, { copX: 0, copY: 0 });
  const startSpeedGentle = gRun.snap.speedKmh;
  ({ snap: gRun.snap } = stepFrames(gentleBrakeEngine, gRun.endMs + 20, 25, 20, { copX: 0, copY: -0.28 }));

  const strongBrakeEngine = new RoadMasterControlEngine({
    brakingSensitivity: 1.85,
    maxBrakingStrengthKmhPerSec: 72,
  });
  strongBrakeEngine.reset();
  let sRun = stepFrames(strongBrakeEngine, 1000, 80, 20, { copX: 0, copY: 0 });
  const startSpeedStrong = sRun.snap.speedKmh;
  ({ snap: sRun.snap } = stepFrames(strongBrakeEngine, sRun.endMs + 20, 25, 20, { copX: 0, copY: -0.28 }));

  const gentleDrop = startSpeedGentle - gRun.snap.speedKmh;
  const strongDrop = startSpeedStrong - sRun.snap.speedKmh;
  assert.ok(
    gentleDrop > 2 && strongDrop > gentleDrop * 1.5,
    `Expected strong brake config drop (${strongDrop.toFixed(1)}) >> gentle (${gentleDrop.toFixed(1)})`
  );

  // Stronger backward COP displacement produces higher brakePressure and greater speed drop under same config
  const lightDispl = computeCopYSpeedControl(-0.2);
  const heavyDispl = computeCopYSpeedControl(-0.44);
  assert.ok(heavyDispl.brakePressure > lightDispl.brakePressure);
  assert.ok(heavyDispl.accelerationKmhPerSec < lightDispl.accelerationKmhPerSec);
});

runTest("speedometer, scroll progression, distance, and traffic approach share exact engine speed state", () => {
  const engine = new RoadMasterControlEngine();
  const traffic = new RoadMasterTrafficEngine({ spawnIntervalSec: 1.0 }, () => 0.9);
  engine.reset();
  traffic.reset();

  // Bring to cruise, then cruise at ~42 km/h vs accelerated ~75 km/h
  let now = 1000;
  let cSnap = engine.update({ copX: 0, copY: 0, totalWeight: 70, isConnected: true }, now, false);
  for (let i = 0; i < 60; i++) {
    now += 20;
    cSnap = engine.update({ copX: 0, copY: 0, totalWeight: 70, isConnected: true }, now, false);
    traffic.step(20, cSnap);
  }

  // Spawn an obstacle ahead if needed and measure 1-step scroll, distance & obstacle approach at cruise
  for (let i = 0; i < 60 && traffic.getSnapshot().entities.length === 0; i++) {
    now += 40;
    cSnap = engine.update({ copX: 0, copY: 0, totalWeight: 70, isConnected: true }, now, false);
    traffic.step(40, cSnap);
  }
  const cruiseTrafficBefore = traffic.getSnapshot();
  assert.ok(cruiseTrafficBefore.entities.length > 0);
  const trackedId = cruiseTrafficBefore.entities[0].id;
  const obsDistBeforeCruise = cruiseTrafficBefore.entities[0].relativeDistanceMeters;
  const obsSpeedMps = cruiseTrafficBefore.entities[0].speedKmh / 3.6;

  now += 40;
  const beforeCruiseScroll = cSnap.scrollMeters;
  const beforeCruiseDist = cSnap.distanceMeters;
  cSnap = engine.update({ copX: 0, copY: 0, totalWeight: 70, isConnected: true }, now, false);
  const tCruiseAfter = traffic.step(40, cSnap);
  const cruiseScrollDelta = cSnap.scrollMeters - beforeCruiseScroll;
  const cruiseDistDelta = cSnap.distanceMeters - beforeCruiseDist;
  const obsDistAfterCruise = tCruiseAfter.entities.find((e) => e.id === trackedId)!.relativeDistanceMeters;

  assert.ok(Math.abs(cruiseScrollDelta - (cSnap.speedKmh / 3.6) * 0.04) < 1e-6);
  assert.ok(Math.abs(cruiseDistDelta - cruiseScrollDelta) < 1e-9);
  assert.ok(
    Math.abs((obsDistBeforeCruise - obsDistAfterCruise) - (cSnap.speedKmh / 3.6 - obsSpeedMps) * 0.04) < 1e-5
  );

  // Accelerate smoothly forward -> speedKmh, scroll rate, distance rate, and approach rate ALL increase together
  for (let i = 0; i < 40; i++) {
    now += 40;
    cSnap = engine.update({ copX: 0, copY: 0.44, totalWeight: 70, isConnected: true }, now, false);
    traffic.step(40, cSnap);
  }
  const fastSpeedKmh = cSnap.speedKmh;
  assert.ok(fastSpeedKmh > DEFAULT_CRUISE_SPEED_KMH + 25);

  const beforeFastScroll = cSnap.scrollMeters;
  const obsFastBefore = traffic.getSnapshot().entities.find((e) => e.id === trackedId);
  now += 40;
  cSnap = engine.update({ copX: 0, copY: 0.0, totalWeight: 70, isConnected: true }, now, false);
  const tFastAfter = traffic.step(40, cSnap);
  const fastScrollDelta = cSnap.scrollMeters - beforeFastScroll;

  assert.ok(fastScrollDelta > cruiseScrollDelta * 1.4);
  assert.ok(Math.abs(fastScrollDelta - (cSnap.speedKmh / 3.6) * 0.04) < 1e-6);
  if (obsFastBefore) {
    const obsFastAfter = tFastAfter.entities.find((e) => e.id === trackedId);
    if (obsFastAfter) {
      assert.ok(
        obsFastBefore.relativeDistanceMeters - obsFastAfter.relativeDistanceMeters >
          obsDistBeforeCruise - obsDistAfterCruise
      );
    }
  }
});

runTest("simultaneous diagonal COP movement changes lanes while modulating speed", () => {
  const engine = new RoadMasterControlEngine();
  engine.reset();

  // Reach steady center cruise
  let { snap, endMs } = stepFrames(engine, 1000, 70, 20, { copX: 0, copY: 0 });
  const cruiseSpeed = snap.speedKmh;

  // Simultaneous Front-Right diagonal lean
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 35, 20, { copX: 0.35, copY: 0.42 }));
  assert.equal(snap.currentLane, 2);
  assert.equal(snap.laneLabel, "Right");
  assert.equal(snap.speedMode, "ACCELERATING");
  assert.ok(snap.speedKmh > cruiseSpeed + 8);

  // Recenter maintains current cruising speed; Back-Left diagonal lean brakes smoothly while shifting Left
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 25, 20, { copX: 0, copY: 0 }));
  const recenteredSpeed = snap.speedKmh;
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 35, 20, { copX: -0.35, copY: -0.42 }));
  assert.equal(snap.currentLane, 1);
  assert.equal(snap.speedMode, "BRAKING");
  assert.ok(snap.speedKmh < recenteredSpeed - 8);
});

runTest("disconnect pauses safely and resumes without jumps only after valid readings return", () => {
  const engine = new RoadMasterControlEngine();
  engine.reset();

  // Step onto board in neutral stance, then intentionally lean left to Left lane (0)
  let { snap, endMs } = stepFrames(engine, 1000, 10, 20, { copX: 0.0, copY: 0.0 });
  ({ snap, endMs } = stepFrames(engine, endMs + 20, 20, 20, { copX: -0.32, copY: 0.25 }));
  assert.equal(snap.currentLane, 0);
  const savedDistance = snap.distanceMeters;
  const savedElapsed = snap.elapsedMs;
  assert.ok(savedDistance > 0 && savedElapsed > 0);

  // Simulate sudden hardware disconnect -> must freeze distance & timer, zero speed
  snap = engine.update(
    { copX: -0.8, copY: 0.9, totalWeight: 70, isConnected: false },
    endMs + 50,
    false
  );
  assert.equal(snap.isActiveControl, false);
  assert.equal(snap.isPaused, true);
  assert.equal(snap.pauseReason, "disconnected");
  assert.equal(snap.speedKmh, 0);
  assert.equal(snap.distanceMeters, savedDistance);
  assert.equal(snap.elapsedMs, savedElapsed);
  assert.equal(snap.currentLane, 0);

  // Reconnect arrives WITHOUT valid reading (NaN / unloaded / simulated) -> must stay paused with zero false braking/throttle
  snap = engine.update(
    { copX: Number.NaN, copY: -0.8, totalWeight: 70, isConnected: true },
    endMs + 2000,
    false
  );
  assert.equal(snap.isActiveControl, false);
  assert.equal(snap.pauseReason, "invalid-reading");
  assert.equal(snap.brakePressure, 0);
  assert.equal(snap.throttleIntensity, 0);
  assert.equal(snap.isBraking, false);
  assert.equal(snap.distanceMeters, savedDistance);

  snap = engine.update(
    { copX: 0, copY: -0.9, totalWeight: 0.4, isConnected: true },
    endMs + 2500,
    false
  );
  assert.equal(snap.isActiveControl, false);
  assert.equal(snap.pauseReason, "unloaded");
  assert.equal(snap.brakePressure, 0);
  assert.equal(snap.isBraking, false);

  // Simulated flag true must also remain rejected
  snap = engine.update(
    { copX: 0, copY: 0.9, totalWeight: 70, isConnected: true, isSimulated: true },
    endMs + 2800,
    false
  );
  assert.equal(snap.isActiveControl, false);
  assert.equal(snap.pauseReason, "simulated-rejected");
  assert.equal(snap.throttleIntensity, 0);

  // Valid physical reading finally returns 3 seconds later -> NO time jump on first resume frame
  const resumeAt = endMs + 3000;
  snap = engine.update(
    { copX: 0.02, copY: 0.01, totalWeight: 70, isConnected: true, isSimulated: false },
    resumeAt,
    false
  );
  assert.equal(snap.isActiveControl, true);
  assert.equal(snap.pauseReason, "none");
  assert.equal(snap.distanceMeters, savedDistance);
  assert.equal(snap.elapsedMs, savedElapsed);
  assert.equal(snap.currentLane, 0);

  // Subsequent frames accelerate smoothly forward from preserved progress
  ({ snap } = stepFrames(engine, resumeAt + 20, 25, 20, { copX: 0.01, copY: 0.0 }));
  assert.ok(snap.speedKmh > 15);
  assert.ok(snap.distanceMeters > savedDistance);
  assert.ok(snap.elapsedMs > savedElapsed);
});
