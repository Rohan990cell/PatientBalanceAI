import assert from "node:assert/strict";
import { RoadMasterAudioService } from "./roadMasterAudio";

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`PASS: ${name}`);
}

interface MockParam {
  lastValue: number;
  targetValues: number[];
  setValueAtTime: (val: number, time: number) => void;
  linearRampToValueAtTime: (val: number, time: number) => void;
  exponentialRampToValueAtTime: (val: number, time: number) => void;
  setTargetAtTime: (val: number, startTime: number, tau: number) => void;
  cancelScheduledValues: (time: number) => void;
}

function makeMockParam(initial = 0): MockParam {
  const param: MockParam = {
    lastValue: initial,
    targetValues: [],
    setValueAtTime: (val) => {
      param.lastValue = val;
    },
    linearRampToValueAtTime: (val) => {
      param.lastValue = val;
    },
    exponentialRampToValueAtTime: (val) => {
      param.lastValue = val;
    },
    setTargetAtTime: (val) => {
      param.lastValue = val;
      param.targetValues.push(val);
    },
    cancelScheduledValues: () => {},
  };
  return param;
}

function createMockAudioContext() {
  const oscStopped: number[] = [];
  const oscDisconnected: number[] = [];
  const gainNodes: Array<{ gain: MockParam }> = [];
  const oscillators: Array<{ type: string; frequency: MockParam; started: boolean; stopped: boolean }> = [];
  let closed = false;

  const ctx = {
    state: "running",
    currentTime: 0,
    destination: {},
    resume: () => Promise.resolve(),
    close: () => {
      closed = true;
      return Promise.resolve();
    },
    createOscillator: () => {
      const idx = oscillators.length;
      const osc = {
        type: "sine",
        frequency: makeMockParam(440),
        started: false,
        stopped: false,
        connect: () => {},
        disconnect: () => {
          oscDisconnected.push(idx);
        },
        start: () => {
          osc.started = true;
        },
        stop: () => {
          osc.stopped = true;
          oscStopped.push(idx);
        },
      };
      oscillators.push(osc);
      return osc;
    },
    createGain: () => {
      const g = {
        gain: makeMockParam(0),
        connect: () => {},
        disconnect: () => {},
      };
      gainNodes.push(g);
      return g;
    },
    createBiquadFilter: () => ({
      type: "lowpass",
      frequency: makeMockParam(200),
      connect: () => {},
      disconnect: () => {},
    }),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    inspect: () => ({
      closed,
      oscillatorCount: oscillators.length,
      stoppedCount: oscStopped.length,
      disconnectedCount: oscDisconnected.length,
      oscillators,
      gainNodes,
    }),
  };
}

runTest("gentle engine hum scales smoothly with speed and responds to pause/resume", () => {
  let fakeNowMs = 1000;
  const mock = createMockAudioContext();
  const audio = new RoadMasterAudioService({
    isMuted: false,
    createAudioContext: () => mock.ctx,
    nowMs: () => fakeNowMs,
  });

  // Idle before starting session -> engine does not start
  audio.syncFrameState({
    isSessionStarted: false,
    isSessionComplete: false,
    isPaused: false,
    isActiveControl: false,
    speedKmh: 0,
    minSpeedKmh: 12,
    maxSpeedKmh: 82,
    speedMode: null,
    coinsCollected: 0,
    checkpointsPassed: 0,
    collisionCount: 0,
  });
  assert.equal(audio.isEngineActive(), false);
  assert.equal(audio.getStats().engineStarts, 0);

  // Start driving at cruise speed (40 km/h) -> continuous gentle engine activates once
  fakeNowMs += 50;
  audio.syncFrameState({
    isSessionStarted: true,
    isSessionComplete: false,
    isPaused: false,
    isActiveControl: true,
    speedKmh: 40,
    minSpeedKmh: 12,
    maxSpeedKmh: 82,
    speedMode: "CRUISE",
    coinsCollected: 0,
    checkpointsPassed: 0,
    collisionCount: 0,
  });
  assert.equal(audio.isEngineActive(), true);
  assert.equal(audio.getStats().engineStarts, 1);
  const cruiseFreq = mock.inspect().oscillators[0].frequency.lastValue;

  // Accelerate smoothly to 78 km/h -> triggers pitch lift + single acceleration cue
  fakeNowMs += 50;
  audio.syncFrameState({
    isSessionStarted: true,
    isSessionComplete: false,
    isPaused: false,
    isActiveControl: true,
    speedKmh: 78,
    minSpeedKmh: 12,
    maxSpeedKmh: 82,
    speedMode: "ACCELERATING",
    coinsCollected: 0,
    checkpointsPassed: 0,
    collisionCount: 0,
  });
  const fastFreq = mock.inspect().oscillators[0].frequency.lastValue;
  assert.ok(fastFreq > cruiseFreq, "Engine frequency must rise smoothly with higher speed");
  assert.equal(audio.getStats().accelCuePlays, 1);

  // Rapid chatter across CRUISE <-> ACCELERATING within cooldown does not duplicate cue
  fakeNowMs += 150;
  audio.syncFrameState({
    isSessionStarted: true,
    isSessionComplete: false,
    isPaused: false,
    isActiveControl: true,
    speedKmh: 72,
    minSpeedKmh: 12,
    maxSpeedKmh: 82,
    speedMode: "CRUISE",
    coinsCollected: 0,
    checkpointsPassed: 0,
    collisionCount: 0,
  });
  fakeNowMs += 100;
  audio.syncFrameState({
    isSessionStarted: true,
    isSessionComplete: false,
    isPaused: false,
    isActiveControl: true,
    speedKmh: 74,
    minSpeedKmh: 12,
    maxSpeedKmh: 82,
    speedMode: "ACCELERATING",
    coinsCollected: 0,
    checkpointsPassed: 0,
    collisionCount: 0,
  });
  assert.equal(audio.getStats().accelCuePlays, 1);

  // Pause silences engine immediately; resume brings it cleanly back
  audio.syncFrameState({
    isSessionStarted: true,
    isSessionComplete: false,
    isPaused: true,
    isActiveControl: false,
    speedKmh: 0,
    minSpeedKmh: 12,
    maxSpeedKmh: 82,
    speedMode: null,
    coinsCollected: 0,
    checkpointsPassed: 0,
    collisionCount: 0,
  });
  assert.equal(audio.isEngineActive(), false);
  assert.ok(mock.inspect().gainNodes[0].gain.lastValue <= 0.001);
});

runTest("prevents duplicate playback for coins, checkpoints, collisions, and level complete", () => {
  let fakeNowMs = 1000;
  const mock = createMockAudioContext();
  const audio = new RoadMasterAudioService({
    isMuted: false,
    createAudioContext: () => mock.ctx,
    nowMs: () => fakeNowMs,
  });

  const base = {
    isSessionStarted: true,
    isSessionComplete: false,
    isPaused: false,
    isActiveControl: true,
    speedKmh: 45,
    minSpeedKmh: 15,
    maxSpeedKmh: 78,
    speedMode: "CRUISE" as const,
  };

  // Coin #1 repeated across 10 animation frames plays exactly ONCE
  for (let i = 0; i < 10; i++) {
    fakeNowMs += 100;
    audio.syncFrameState({ ...base, coinsCollected: 1, checkpointsPassed: 0, collisionCount: 0 });
  }
  assert.equal(audio.getStats().coinPlays, 1);

  // Checkpoint #1 repeated across 10 frames plays exactly ONCE
  for (let i = 0; i < 10; i++) {
    fakeNowMs += 100;
    audio.syncFrameState({ ...base, coinsCollected: 1, checkpointsPassed: 1, collisionCount: 0 });
  }
  assert.equal(audio.getStats().checkpointPlays, 1);

  // Collision #1 repeated across 10 frames plays exactly ONCE
  for (let i = 0; i < 10; i++) {
    fakeNowMs += 100;
    audio.syncFrameState({ ...base, coinsCollected: 1, checkpointsPassed: 1, collisionCount: 1 });
  }
  assert.equal(audio.getStats().collisionPlays, 1);

  // Level completion repeated across 10 frames plays exactly ONCE & silences engine
  for (let i = 0; i < 10; i++) {
    fakeNowMs += 100;
    audio.syncFrameState({
      ...base,
      isSessionComplete: true,
      isActiveControl: false,
      speedKmh: 0,
      coinsCollected: 1,
      checkpointsPassed: 1,
      collisionCount: 1,
    });
  }
  assert.equal(audio.getStats().levelCompletePlays, 1);
  assert.equal(audio.isEngineActive(), false);
});

runTest("sound ON/OFF mutes safely without replaying stale events and dispose cleans up completely", () => {
  let fakeNowMs = 1000;
  const mock = createMockAudioContext();
  const audio = new RoadMasterAudioService({
    isMuted: false,
    createAudioContext: () => mock.ctx,
    nowMs: () => fakeNowMs,
  });

  const frame = (coins: number) =>
    audio.syncFrameState({
      isSessionStarted: true,
      isSessionComplete: false,
      isPaused: false,
      isActiveControl: true,
      speedKmh: 45,
      minSpeedKmh: 15,
      maxSpeedKmh: 78,
      speedMode: "CRUISE",
      coinsCollected: coins,
      checkpointsPassed: 0,
      collisionCount: 0,
    });

  frame(0);
  assert.equal(audio.isEngineActive(), true);

  // Turn Sound OFF -> silences engine and blocks SFX
  audio.setMuted(true);
  assert.equal(audio.isEngineActive(), false);
  fakeNowMs += 200;
  frame(1); // Collect coin while muted
  assert.equal(audio.getStats().coinPlays, 0);

  // Turn Sound ON -> stale muted coin #1 does NOT replay; coin #2 plays normally
  audio.setMuted(false);
  fakeNowMs += 200;
  frame(1);
  assert.equal(audio.getStats().coinPlays, 0);
  assert.equal(audio.isEngineActive(), true);

  fakeNowMs += 200;
  frame(2);
  assert.equal(audio.getStats().coinPlays, 1);

  // Exit exercise cleanup -> stops engine oscillators, closes AudioContext, blocks future sounds
  audio.dispose();
  assert.equal(audio.getIsDisposed(), true);
  assert.equal(audio.isEngineActive(), false);
  const afterDispose = mock.inspect();
  assert.equal(afterDispose.closed, true);
  assert.ok(afterDispose.stoppedCount >= 2, "Continuous engine oscillators must be stopped on exit");

  fakeNowMs += 200;
  audio.playCoinCollect();
  frame(3);
  assert.equal(audio.getStats().coinPlays, 1);
  assert.equal(audio.getStats().disposals, 1);
});
