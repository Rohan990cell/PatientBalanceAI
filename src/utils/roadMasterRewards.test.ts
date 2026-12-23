import assert from "node:assert/strict";
import { getLaneCenterRoadU, MAX_CAR_ROAD_U, MIN_CAR_ROAD_U, RoadLaneIndex } from "./roadMasterEnvironment";
import {
  CHECKPOINT_VISIBLE_HORIZON_METERS,
  COIN_SPAWN_DISTANCE_METERS,
  doesCarCollectCoin,
  isCoinLaneFairAndClear,
  RoadMasterRewardsEngine,
} from "./roadMasterRewards";
import { RoadMasterTrafficEngine, TrafficEntity } from "./roadMasterTraffic";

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

runTest("fairness filter never places coins behind or near unavoidable obstacles in the same lane", () => {
  const blockedEntities: TrafficEntity[] = [
    {
      id: 1,
      kind: "road-obstacle",
      colorVariant: "amber",
      lane: 0,
      roadU: getLaneCenterRoadU(0),
      relativeDistanceMeters: COIN_SPAWN_DISTANCE_METERS - 8,
      lengthMeters: 2.0,
      speedKmh: 0,
      hitboxHalfU: 0.18,
      hasCollided: false,
      hasPassed: false,
    },
    {
      id: 2,
      kind: "truck",
      colorVariant: "teal",
      lane: 2,
      roadU: getLaneCenterRoadU(2),
      relativeDistanceMeters: COIN_SPAWN_DISTANCE_METERS - 14,
      lengthMeters: 6.2,
      speedKmh: 9,
      hitboxHalfU: 0.205,
      hasCollided: false,
      hasPassed: false,
    },
  ];

  // Lane 0 and Lane 2 are unsafe near spawn; Lane 1 is cleanly unobstructed
  assert.equal(isCoinLaneFairAndClear(0, COIN_SPAWN_DISTANCE_METERS, blockedEntities, 42), false);
  assert.equal(isCoinLaneFairAndClear(2, COIN_SPAWN_DISTANCE_METERS, blockedEntities, 42), false);
  assert.equal(isCoinLaneFairAndClear(1, COIN_SPAWN_DISTANCE_METERS, blockedEntities, 42), true);

  // Integrated multi-lane traffic + fair coin generator across 800 ticks
  const traffic = new RoadMasterTrafficEngine({}, makeSeededRng(101));
  const rewards = new RoadMasterRewardsEngine(
    { coinSpawnIntervalSec: 1.5, minCoinSpacingMeters: 26 },
    makeSeededRng(202)
  );
  traffic.reset();
  rewards.reset();

  const seenCoinLanes = new Set<RoadLaneIndex>();
  let totalDist = 0;
  for (let i = 0; i < 800; i++) {
    totalDist += (42 / 3.6) * 0.05;
    const lane = ((i >> 6) % 3) as RoadLaneIndex;
    const carU = getLaneCenterRoadU(lane);
    assert.ok(carU >= MIN_CAR_ROAD_U && carU <= MAX_CAR_ROAD_U);

    const tSnap = traffic.step(50, {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 42,
      carRoadU: carU,
    });
    const rSnap = rewards.step(
      50,
      {
        isActiveControl: true,
        isPaused: false,
        speedKmh: 42,
        carRoadU: carU,
        currentLane: lane,
        distanceMeters: totalDist,
      },
      tSnap.entities
    );
    for (const c of rSnap.coins) {
      seenCoinLanes.add(c.lane);
    }
  }

  assert.deepEqual([...seenCoinLanes].sort(), [0, 1, 2]);
});

runTest("patient must switch to the coin lane to collect it, counting each coin only once", () => {
  const engine = new RoadMasterRewardsEngine(
    { coinRewardPoints: 25, coinSpawnIntervalSec: 1.5, checkpointIntervalMeters: 200 },
    makeSeededRng(17)
  );
  engine.reset();

  // Verify pickup boundary rejects adjacent lanes and collects matching lane
  assert.equal(
    doesCarCollectCoin(getLaneCenterRoadU(1), {
      roadU: getLaneCenterRoadU(0),
      relativeDistanceMeters: 0.5,
      hasCollected: false,
    }),
    false
  );
  assert.equal(
    doesCarCollectCoin(getLaneCenterRoadU(0), {
      roadU: getLaneCenterRoadU(0),
      relativeDistanceMeters: 0.5,
      hasCollected: false,
    }),
    true
  );

  // Stay strictly in Center lane until first coin spawns in Left or Right lane
  let rSnap = engine.getSnapshot(0);
  let dist = 0;
  for (let i = 0; i < 120 && rSnap.coins.length === 0; i++) {
    dist += (45 / 3.6) * 0.05;
    rSnap = engine.step(
      50,
      {
        isActiveControl: true,
        isPaused: false,
        speedKmh: 45,
        carRoadU: getLaneCenterRoadU(1),
        currentLane: 1,
        distanceMeters: dist,
      },
      []
    );
  }
  assert.ok(rSnap.coins.length >= 1);
  const firstCoin = rSnap.coins[0];
  assert.notEqual(firstCoin.lane, 1, "Coins must invite changing away from current lane");

  // Stay in Center lane while coin approaches & passes behind -> NOT collected!
  const beforePassId = firstCoin.id;
  for (let i = 0; i < 200; i++) {
    dist += (55 / 3.6) * 0.05;
    rSnap = engine.step(
      50,
      {
        isActiveControl: true,
        isPaused: false,
        speedKmh: 55,
        carRoadU: getLaneCenterRoadU(1),
        currentLane: 1,
        distanceMeters: dist,
      },
      []
    );
    if (!rSnap.coins.some((c) => c.id === beforePassId)) break;
  }
  assert.equal(rSnap.coinsCollected, 0, "Staying in wrong lane must not collect the coin");

  // Wait for next coin and steer cleanly into its lane to collect ONCE
  for (let i = 0; i < 120 && rSnap.coins.length === 0; i++) {
    dist += (45 / 3.6) * 0.05;
    rSnap = engine.step(
      50,
      {
        isActiveControl: true,
        isPaused: false,
        speedKmh: 45,
        carRoadU: getLaneCenterRoadU(1),
        currentLane: 1,
        distanceMeters: dist,
      },
      []
    );
  }
  assert.ok(rSnap.coins.length >= 1);
  const targetCoin = rSnap.coins[0];
  const prevScore = rSnap.rewardsScore;

  // Approach and collect inside targetCoin.lane
  let collected = false;
  for (let i = 0; i < 200; i++) {
    dist += (50 / 3.6) * 0.04;
    rSnap = engine.step(
      40,
      {
        isActiveControl: true,
        isPaused: false,
        speedKmh: 50,
        carRoadU: getLaneCenterRoadU(targetCoin.lane),
        currentLane: targetCoin.lane,
        distanceMeters: dist,
      },
      []
    );
    if (rSnap.coinsCollected === 1) {
      collected = true;
      assert.equal(rSnap.rewardsScore, prevScore + 25);
      assert.ok(rSnap.coinBursts.length >= 1, "Coin pickup animation burst must activate");
      assert.equal(rSnap.activeRewardBanner?.kind, "coin");

      // Step 10 extra frames immediately -> same coin never double-counts
      for (let extra = 0; extra < 10; extra++) {
        dist += (50 / 3.6) * 0.02;
        rSnap = engine.step(
          20,
          {
            isActiveControl: true,
            isPaused: false,
            speedKmh: 50,
            carRoadU: getLaneCenterRoadU(targetCoin.lane),
            currentLane: targetCoin.lane,
            distanceMeters: dist,
          },
          []
        );
      }
      assert.equal(rSnap.coinsCollected, 1);
      assert.equal(rSnap.rewardsScore, prevScore + 25);
      break;
    }
  }
  assert.equal(collected, true);
});

runTest("checkpoints appear within horizon, report accurate distance, and award milestone bonus once", () => {
  const engine = new RoadMasterRewardsEngine({
    checkpointIntervalMeters: 120,
    checkpointBonusPoints: 50,
    coinSpawnIntervalSec: 6.0,
  });
  engine.reset();

  // At 10m driven: 110m left (> 98m visible horizon -> gate not yet visible)
  let rSnap = engine.step(
    40,
    {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 42,
      carRoadU: 0,
      currentLane: 1,
      distanceMeters: 10,
    },
    []
  );
  assert.equal(rSnap.distanceToNextCheckpointMeters, 110);
  assert.equal(rSnap.visibleCheckpoint, null);

  // At 45m driven: 75m left (<= 98m visible horizon -> Checkpoint 1 gate visible)
  rSnap = engine.step(
    40,
    {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 42,
      carRoadU: 0,
      currentLane: 1,
      distanceMeters: 45,
    },
    []
  );
  assert.equal(rSnap.distanceToNextCheckpointMeters, 75);
  assert.equal(rSnap.visibleCheckpoint?.checkpointNumber, 1);
  assert.equal(rSnap.visibleCheckpoint?.relativeDistanceMeters, 75);
  assert.ok(75 <= CHECKPOINT_VISIBLE_HORIZON_METERS);

  // Cross Checkpoint 1 (121m >= 120m) -> awards +50 bonus, celebration & advances CP #2 (240m)
  rSnap = engine.step(
    40,
    {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 42,
      carRoadU: 0,
      currentLane: 1,
      distanceMeters: 121,
    },
    []
  );
  assert.equal(rSnap.checkpointsPassed, 1);
  assert.equal(rSnap.nextCheckpointNumber, 2);
  assert.equal(rSnap.nextCheckpointTargetMeters, 240);
  assert.equal(rSnap.distanceToNextCheckpointMeters, 119);
  assert.equal(rSnap.rewardsScore, 50);
  assert.ok(rSnap.checkpointCelebrationStrength > 0.9);
  assert.equal(rSnap.activeRewardBanner?.kind, "checkpoint");

  // Next frame at 125m -> same checkpoint does NOT repeat bonus
  rSnap = engine.step(
    40,
    {
      isActiveControl: true,
      isPaused: false,
      speedKmh: 42,
      carRoadU: 0,
      currentLane: 1,
      distanceMeters: 125,
    },
    []
  );
  assert.equal(rSnap.checkpointsPassed, 1);
  assert.equal(rSnap.rewardsScore, 50);

  // Paused / disconnected -> freezes checkpoint celebration & reward timers safely
  const celebrationBeforePause = rSnap.checkpointCelebrationStrength;
  rSnap = engine.step(
    50,
    {
      isActiveControl: false,
      isPaused: true,
      speedKmh: 0,
      carRoadU: 0,
      currentLane: 1,
      distanceMeters: 125,
    },
    []
  );
  assert.equal(rSnap.checkpointCelebrationStrength, celebrationBeforePause);
});
