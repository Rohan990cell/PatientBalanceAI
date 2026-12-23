import assert from "node:assert/strict";
import { RoadMasterControlEngine } from "./roadMasterControl";
import { getLaneCenterRoadU, MAX_CAR_ROAD_U, MIN_CAR_ROAD_U, RoadLaneIndex } from "./roadMasterEnvironment";
import {
  COLLISION_FEEDBACK_DURATION_MS,
  doesCarCollideWithEntity,
  hasAlwaysPassableCorridor,
  mapDistanceMetersToPerspectiveT,
  RoadMasterTrafficEngine,
  SPAWN_DISTANCE_METERS,
} from "./roadMasterTraffic";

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

runTest("spawns passenger cars, trucks, and obstacles across all three lanes travelling same direction", () => {
  const traffic = new RoadMasterTrafficEngine(
    { spawnIntervalSec: 1.2, minWaveGapMeters: 22, maxBlockedLanesPerWave: 2 },
    makeSeededRng(42)
  );
  traffic.reset();

  const seenKinds = new Set<string>();
  const seenLanes = new Set<RoadLaneIndex>();

  for (let tick = 0; tick < 1200; tick++) {
    const snap = traffic.step(50, {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 50,
      carRoadU: getLaneCenterRoadU(1),
    });
    for (const e of snap.entities) {
      seenKinds.add(e.kind);
      seenLanes.add(e.lane);
      if (e.kind === "passenger-car" || e.kind === "truck") {
        assert.ok(e.speedKmh > 0, "Traffic vehicles must travel forward in the same direction");
      } else {
        assert.equal(e.speedKmh, 0, "Road obstacles are stationary hazards");
      }
    }
  }

  assert.equal(seenKinds.has("passenger-car"), true);
  assert.equal(seenKinds.has("truck"), true);
  assert.equal(seenKinds.has("road-obstacle"), true);
  assert.deepEqual([...seenLanes].sort(), [0, 1, 2]);
});

runTest("never blocks all three lanes simultaneously across sustained multi-speed stress simulation", () => {
  for (const seed of [1, 7, 99, 2026]) {
    const traffic = new RoadMasterTrafficEngine(
      {
        spawnIntervalSec: 1.0,
        minWaveGapMeters: 22,
        maxBlockedLanesPerWave: 2,
        maxActiveEntities: 9,
      },
      makeSeededRng(seed)
    );
    traffic.reset();

    for (let tick = 0; tick < 800; tick++) {
      const simulatedSpeed = tick % 120 < 60 ? 64 : 32;
      const snap = traffic.step(50, {
        isActiveControl: true,
        isPaused: false,
        speedKmh: simulatedSpeed,
        carRoadU: getLaneCenterRoadU(1),
      });

      assert.equal(
        hasAlwaysPassableCorridor(snap.entities, []),
        true,
        `Seed ${seed} tick ${tick} blocked all 3 lanes simultaneously!`
      );

      // Verify same-lane non-overlap invariant
      for (const lane of [0, 1, 2] as const) {
        const laneItems = snap.entities
          .filter((e) => e.lane === lane)
          .sort((a, b) => a.relativeDistanceMeters - b.relativeDistanceMeters);
        for (let i = 1; i < laneItems.length; i++) {
          const behind = laneItems[i - 1];
          const ahead = laneItems[i];
          assert.ok(
            ahead.relativeDistanceMeters >= behind.relativeDistanceMeters + behind.lengthMeters - 0.01,
            `Same-lane overlap in lane ${lane}`
          );
        }
      }
    }
  }
});

runTest("collision detection counts each obstacle at most once and penalizes score configurably", () => {
  const traffic = new RoadMasterTrafficEngine(
    {
      spawnIntervalSec: 1.0,
      avoidanceRewardPoints: 10,
      collisionPenaltyPoints: 15,
      allowNegativeScore: false,
      passengerCarSpeedKmh: 10,
    },
    () => 0.1 // Deterministic choice -> spawns passenger-car cleanly ahead
  );
  traffic.reset();

  // Confirm spatial hitbox separation across all three lanes
  assert.equal(
    doesCarCollideWithEntity(getLaneCenterRoadU(1), {
      roadU: getLaneCenterRoadU(0),
      hitboxHalfU: 0.18,
      relativeDistanceMeters: 1.0,
      lengthMeters: 4.0,
    }),
    false
  );
  assert.equal(
    doesCarCollideWithEntity(getLaneCenterRoadU(1), {
      roadU: getLaneCenterRoadU(1),
      hitboxHalfU: 0.18,
      relativeDistanceMeters: 1.0,
      lengthMeters: 4.0,
    }),
    true
  );

  // Give player an initial clean pass score buffer (+20) by first driving around obstacles,
  // OR spawn and test avoid -> collide deterministically via sequential driving.
  // First step until an entity spawns ahead, inspect its lane, and drive in the SAME lane to hit it once!
  let snap = traffic.getSnapshot();
  for (let i = 0; i < 60 && snap.entities.length === 0; i++) {
    snap = traffic.step(50, {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 45,
      carRoadU: getLaneCenterRoadU(1),
    });
  }
  assert.ok(snap.entities.length >= 1);
  const targetLane = snap.entities[0].lane;
  const altLane: RoadLaneIndex = targetLane === 0 ? 1 : 0;

  // Step cleanly past first wave in an OPEN lane (`altLane`) to earn avoidance reward (+10 pts)
  for (let i = 0; i < 220 && snap.avoidedCount === 0; i++) {
    snap = traffic.step(50, {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 60,
      carRoadU: getLaneCenterRoadU(altLane),
    });
  }
  assert.ok(snap.avoidedCount >= 1);
  const scoreBeforeHit = snap.score;
  assert.ok(scoreBeforeHit >= 10);

  // Now steer straight into the closest upcoming obstacle's lane until collision fires
  let hitHappened = false;
  let scoreRightBeforeHit = scoreBeforeHit;
  let scoreAfterHit = scoreBeforeHit;
  for (let i = 0; i < 260; i++) {
    const nextTarget =
      snap.entities.find((e) => !e.hasCollided && e.relativeDistanceMeters > 2.5) ??
      snap.entities[0];
    const steerU = nextTarget ? getLaneCenterRoadU(nextTarget.lane) : getLaneCenterRoadU(1);
    const prevHits = snap.collisionCount;
    const preStepScore = snap.score;
    snap = traffic.step(40, {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 65,
      carRoadU: steerU,
    });
    if (snap.collisionCount > prevHits) {
      hitHappened = true;
      scoreRightBeforeHit = preStepScore;
      scoreAfterHit = snap.score;
      assert.equal(snap.collisionCount - prevHits, 1, "Same obstacle must count only once per contact");
      assert.ok(snap.collisionEffectStrength > 0.8);
      assert.equal(snap.activeFeedbackBanner?.kind, "collision");

      // Continue overlapping the EXACT SAME obstacle for 8 more frames -> zero repeat hit!
      for (let extra = 0; extra < 8; extra++) {
        snap = traffic.step(20, {
          isActiveControl: true,
          isPaused: false,
          speedKmh: 65,
          carRoadU: steerU,
        });
      }
      assert.equal(snap.collisionCount, prevHits + 1, "Repeated frames through collided entity must not double-count");
      assert.equal(snap.score, scoreAfterHit);
      break;
    }
  }
  assert.equal(hitHappened, true);
  assert.equal(scoreAfterHit, Math.max(0, scoreRightBeforeHit - 15));

  // Verify gentle collision effect decays cleanly over COLLISION_FEEDBACK_DURATION_MS
  for (let i = 0; i < 25; i++) {
    snap = traffic.step(50, {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 42,
      carRoadU: getLaneCenterRoadU(1),
    });
  }
  assert.equal(snap.collisionEffectStrength, 0);
  void COLLISION_FEEDBACK_DURATION_MS;
});

runTest("pausing or disconnecting hardware freezes traffic and preserves COP bounds", () => {
  const control = new RoadMasterControlEngine();
  control.reset();
  const traffic = new RoadMasterTrafficEngine({ spawnIntervalSec: 1.0 }, makeSeededRng(12));
  traffic.reset();

  let now = 1000;
  let ctrlSnap = control.update({ copX: 0, copY: 0, totalWeight: 70, isConnected: true }, now, false);
  let trafSnap = traffic.getSnapshot();

  // Drive actively until at least one obstacle appears down the highway
  for (let i = 0; i < 40; i++) {
    now += 40;
    ctrlSnap = control.update({ copX: -0.35, copY: 0.4, totalWeight: 70, isConnected: true }, now, false);
    trafSnap = traffic.step(40, ctrlSnap);
    assert.ok(ctrlSnap.carRoadU >= MIN_CAR_ROAD_U && ctrlSnap.carRoadU <= MAX_CAR_ROAD_U);
  }
  assert.ok(trafSnap.entities.length >= 1);
  const frozenDistances = trafSnap.entities.map((e) => e.relativeDistanceMeters);

  // Disconnect Wii Board -> both control and traffic freeze in place
  now += 500;
  ctrlSnap = control.update({ copX: 0, copY: 0, totalWeight: 70, isConnected: false }, now, false);
  assert.equal(ctrlSnap.isActiveControl, false);
  trafSnap = traffic.step(50, ctrlSnap);
  assert.deepEqual(
    trafSnap.entities.map((e) => e.relativeDistanceMeters),
    frozenDistances
  );

  // Check perspective mapping range from spawn horizon to bumper
  const farT = mapDistanceMetersToPerspectiveT(SPAWN_DISTANCE_METERS);
  const nearT = mapDistanceMetersToPerspectiveT(0);
  assert.ok(farT > 0 && farT < 0.2);
  assert.ok(Math.abs(nearT - 0.9) < 1e-9);
});
