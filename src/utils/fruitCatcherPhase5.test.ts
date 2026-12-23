import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_ACHIEVEMENTS,
  ALL_FRUIT_TYPES,
  computeStarsEarned,
  DEFAULT_ROTTEN_PENALTY_POINTS,
  DIFFICULTY_PRESETS,
  FruitCatcherDifficulty,
  FruitCatchGameEngine,
} from "./fruitCatcherGame";
import { FruitCatcherAudioService } from "./fruitCatcherAudio";

function stepUntilEmpty(
  engine: FruitCatchGameEngine,
  startMs: number,
  basketXPercent: number,
  maxSteps = 220,
  dtMs = 50
) {
  let t = startMs;
  let last = engine.step(t, basketXPercent, false);
  let stepsTaken = 0;

  while (stepsTaken < maxSteps) {
    t += dtMs;
    last = engine.step(t, basketXPercent, false);
    stepsTaken += 1;
    if (last.fruits.length === 0) {
      break;
    }
  }
  return { last, endMs: t };
}

describe("Fruit Catcher Phase 5 — Rotten Fruits, Rewards, Difficulty Presets & Sound", () => {
  it("Test 1: Rotten fruits are visually marked (isRotten), deduct configurable penalty, reset streak, and floor score at 0", () => {
    const engine = new FruitCatchGameEngine(
      {
        spawnIntervalMs: 999999,
        rottenPenaltyPoints: DEFAULT_ROTTEN_PENALTY_POINTS,
        basketHalfWidthPercent: 8,
        basketTopYPercent: 84,
        basketBottomYPercent: 94,
      },
      () => 0.5
    );

    // Earn 25 pts first via watermelon
    engine.spawnFruit("watermelon", 50, { isRotten: false });
    const afterWatermelon = stepUntilEmpty(engine, 1000, 50);
    assert.equal(afterWatermelon.last.score, 25);
    assert.equal(afterWatermelon.last.streak, 1);

    // Earn +10 via apple -> 35 pts, streak 2
    engine.spawnFruit("apple", 50, { isRotten: false });
    const afterApple = stepUntilEmpty(engine, afterWatermelon.endMs + 50, 50);
    assert.equal(afterApple.last.score, 35);
    assert.equal(afterApple.last.streak, 2);

    // Catch a rotten fruit with default 15-pt penalty -> score becomes 20, streak resets to 0
    const rotten = engine.spawnFruit("apple", 50, { isRotten: true });
    assert.equal(rotten.isRotten, true);

    let t = afterApple.endMs + 50;
    let sawRottenCatch = false;
    let res = engine.step(t, 50, false);
    for (let i = 0; i < 200; i++) {
      t += 50;
      res = engine.step(t, 50, false);
      if (res.didCatchRottenThisFrame) {
        sawRottenCatch = true;
        assert.equal(res.didCatchFreshThisFrame, false);
        assert.equal(res.feedbackTone, "warning");
      }
      if (res.fruits.length === 0) break;
    }

    assert.equal(sawRottenCatch, true, "Should trigger rotten catch event once");
    assert.equal(res.score, 20, "Score should decrease by default penalty (35 - 15 = 20)");
    assert.equal(res.rottenCaughtCount, 1);
    assert.equal(res.streak, 0, "Catching rotten fruit must reset active streak");
    assert.equal(res.bestStreak, 2, "Best streak must remain preserved");
    assert.equal(res.fruitsCaughtCount, 2, "Fresh fruits caught count stays unchanged");

    // Reconfigure higher penalty (25 pts) -> remaining 20 pts should floor cleanly at 0
    engine.updateConfig({ rottenPenaltyPoints: 25 });
    engine.spawnFruit("orange", 50, { isRotten: true });
    const floored = stepUntilEmpty(engine, t + 50, 50);
    assert.equal(floored.last.score, 0, "Score penalty must floor cleanly at 0");
    assert.equal(floored.last.rottenCaughtCount, 2);
  });

  it("Test 2: Missing/dodging rotten fruits gives zero penalty and increments rottenAvoidedCount", () => {
    const engine = new FruitCatchGameEngine(
      {
        spawnIntervalMs: 999999,
        rottenPenaltyPoints: 20,
      },
      () => 0.5
    );

    engine.spawnFruit("watermelon", 50, { isRotten: false });
    const freshDone = stepUntilEmpty(engine, 1000, 50);
    assert.equal(freshDone.last.score, 25);

    // Spawn rotten fruit at x=15 while basket stays safely at x=85
    engine.spawnFruit("banana", 15, { isRotten: true });
    const dodged = stepUntilEmpty(engine, freshDone.endMs + 50, 85);

    assert.equal(dodged.last.score, 25, "Avoiding rotten fruit must apply zero score penalty");
    assert.equal(dodged.last.rottenCaughtCount, 0);
    assert.equal(dodged.last.rottenAvoidedCount, 1);
    assert.equal(dodged.last.fruitsMissedCount, 0, "Dodged rotten fruit is not a missed fresh fruit");
    assert.equal(dodged.last.streak, 1, "Dodging rotten fruit preserves fresh streak");
  });

  it("Test 3: Rewards system unlocks achievements, awards stars, and emits positive feedback", () => {
    const engine = new FruitCatchGameEngine(
      {
        spawnIntervalMs: 999999,
        roundDurationMs: 60000,
      },
      () => 0.5
    );

    assert.equal(computeStarsEarned(0, 0, false), 0);
    assert.ok(ALL_ACHIEVEMENTS["first-catch"]);
    assert.ok(ALL_ACHIEVEMENTS["streak-3"]);
    assert.ok(ALL_ACHIEVEMENTS["streak-5"]);
    assert.ok(ALL_ACHIEVEMENTS["rotten-dodger"]);
    assert.ok(ALL_ACHIEVEMENTS["century-scorer"]);
    assert.ok(ALL_ACHIEVEMENTS["level-complete"]);

    let t = 1000;
    let firstCatchPositive = false;
    const seenAchIds = new Set<string>();

    // Catch 5 watermelons in a row -> 125 pts, streak 5 -> unlocks first-catch, streak-3, streak-5, century-scorer
    for (let i = 0; i < 5; i++) {
      engine.spawnFruit("watermelon", 50, { isRotten: false });
      for (let step = 0; step < 220; step++) {
        t += 50;
        const res = engine.step(t, 50, false);
        for (const a of res.newlyUnlockedAchievements) {
          seenAchIds.add(a.id);
        }
        if (i === 0 && res.didCatchFreshThisFrame) {
          assert.equal(res.feedbackTone, "positive");
          assert.ok(res.feedbackMessage && res.feedbackMessage.length > 0);
          firstCatchPositive = true;
        }
        if (res.fruits.length === 0) break;
      }
    }

    assert.equal(firstCatchPositive, true);
    assert.ok(seenAchIds.has("first-catch"));
    assert.ok(seenAchIds.has("streak-3"));
    assert.ok(seenAchIds.has("streak-5"));
    assert.ok(seenAchIds.has("century-scorer"));

    // Dodge 3 rotten fruits -> unlocks rotten-dodger
    for (let i = 0; i < 3; i++) {
      engine.spawnFruit("strawberry", 15, { isRotten: true });
      const res = stepUntilEmpty(engine, t + 50, 85);
      t = res.endMs;
      for (const a of res.last.achievements) {
        seenAchIds.add(a.id);
      }
    }
    assert.ok(seenAchIds.has("rotten-dodger"));

    const snapshot = engine.getSnapshot();
    assert.equal(snapshot.score, 125);
    assert.equal(snapshot.streak, 5);
    assert.equal(snapshot.rottenAvoidedCount, 3);
    assert.ok(snapshot.starsEarned >= 2 && snapshot.starsEarned <= 3);
    assert.equal(computeStarsEarned(15, 250, true), 3);
  });

  it("Test 4: Difficulty presets (Beginner / Intermediate / Advanced) scale challenge while respecting clinician lateral limits", () => {
    const levels: FruitCatcherDifficulty[] = ["beginner", "intermediate", "advanced"];
    for (const lvl of levels) {
      assert.ok(DIFFICULTY_PRESETS[lvl], `Missing preset ${lvl}`);
    }

    const beg = DIFFICULTY_PRESETS.beginner;
    const mid = DIFFICULTY_PRESETS.intermediate;
    const adv = DIFFICULTY_PRESETS.advanced;

    assert.equal(beg.levelNumber, 1);
    assert.equal(mid.levelNumber, 2);
    assert.equal(adv.levelNumber, 3);

    assert.ok(beg.fallSpeedMultiplier < mid.fallSpeedMultiplier);
    assert.ok(mid.fallSpeedMultiplier < adv.fallSpeedMultiplier);
    assert.ok(beg.spawnIntervalMs > mid.spawnIntervalMs);
    assert.ok(mid.spawnIntervalMs > adv.spawnIntervalMs);
    assert.ok(beg.rottenSpawnChance < mid.rottenSpawnChance);
    assert.ok(beg.lateralReachScale < mid.lateralReachScale);

    // Deterministic RNG across many spawns to validate clinician horizontal boundaries & consecutive step guard
    let seed = 123456;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (const presetKey of levels) {
      const engine = new FruitCatchGameEngine({ minSpawnXPercent: 12, maxSpawnXPercent: 88 }, rng);
      engine.applyDifficultyPreset(presetKey);
      const cfg = engine.getConfig();

      let prevX: number | null = null;
      for (let i = 0; i < 30; i++) {
        const fruit = engine.spawnFruit();
        assert.ok(
          fruit.xPercent >= cfg.minSpawnXPercent && fruit.xPercent <= cfg.maxSpawnXPercent,
          `${presetKey} fruit X ${fruit.xPercent} out of clinician limits`
        );
        if (prevX !== null) {
          const delta = Math.abs(fruit.xPercent - prevX);
          assert.ok(
            delta <= cfg.maxConsecutiveStepPercent + 0.001,
            `${presetKey} consecutive lateral step ${delta} exceeded clinician max ${cfg.maxConsecutiveStepPercent}`
          );
        }
        prevX = fruit.xPercent;
        assert.ok(ALL_FRUIT_TYPES.includes(fruit.type));
      }
    }
  });

  it("Test 5: Round countdown timer freezes during Pause/Hardware Block and completes level cleanly", () => {
    const engine = new FruitCatchGameEngine(
      {
        spawnIntervalMs: 999999,
        roundDurationMs: 25000,
      },
      () => 0.5
    );

    // Spawn a high-value watermelon at center and advance 500ms first
    engine.spawnFruit("watermelon", 50, { isRotten: false });
    const startRes = engine.step(1000, 50, false);
    assert.equal(startRes.isLevelComplete, false);
    assert.equal(startRes.timeRemainingMs, 25000);

    // Advance 500ms in 50ms frames (respecting DEFAULT_MAX_STEP_DT_MS = 60ms safety clamp)
    let t = 1000;
    let midRes = startRes;
    for (let i = 0; i < 10; i++) {
      t += 50;
      midRes = engine.step(t, 50, false);
    }
    assert.equal(midRes.elapsedActiveMs, 500);
    assert.equal(midRes.timeRemainingMs, 24500);

    // Paused / board disconnected must freeze countdown completely
    engine.step(2000, 50, true);
    const pausedRes = engine.step(3000, 50, true);
    assert.equal(pausedRes.elapsedActiveMs, 500, "Elapsed timer must freeze when paused/blocked");
    assert.equal(pausedRes.timeRemainingMs, 24500);
    assert.equal(pausedRes.isLevelComplete, false);

    // Resume and play through the remaining duration while catching fresh fruits (>= 2 stars)
    let resumeT = 3100;
    let doneRes = engine.step(resumeT, 50, false); // first unpause frame clears pause gap without jump
    for (let k = 0; k < 5; k++) {
      engine.spawnFruit("watermelon", 50, { isRotten: false });
      for (let i = 0; i < 80; i++) {
        resumeT += 50;
        doneRes = engine.step(resumeT, 50, false);
        if (doneRes.fruits.length === 0) break;
      }
    }

    let completionTriggers = 0;
    while (!doneRes.isLevelComplete && doneRes.elapsedActiveMs < 30000) {
      resumeT += 50;
      doneRes = engine.step(resumeT, 50, false);
      if (doneRes.didCompleteLevelThisFrame) {
        completionTriggers += 1;
      }
    }

    assert.equal(completionTriggers, 1);
    assert.equal(doneRes.isLevelComplete, true);
    assert.equal(doneRes.timeRemainingMs, 0);
    assert.ok(doneRes.starsEarned >= 2, `Expected >= 2 stars, got ${doneRes.starsEarned}`);
    assert.ok(
      doneRes.achievements.some((a) => a.id === "level-complete"),
      "Completing round with >=2 stars unlocks level-complete achievement"
    );

    // Subsequent step remains completed without re-triggering didCompleteLevelThisFrame
    const postDoneRes = engine.step(resumeT + 50, 50, false);
    assert.equal(postDoneRes.isLevelComplete, true);
    assert.equal(postDoneRes.didCompleteLevelThisFrame, false);
  });

  it("Test 6: Audio service supports mute/unmute, safe headless execution, and Web Audio sound synthesis", () => {
    // 1. Headless / Node safety (no window.AudioContext)
    const audio = new FruitCatcherAudioService(false);
    assert.equal(audio.getIsMuted(), false);
    assert.equal(audio.getContext(), null);

    audio.playFruitCatch(1);
    audio.playFruitCatch(5);
    audio.playRottenWarning();
    audio.playAchievementSparkle();
    audio.playLevelComplete();

    audio.setMuted(true);
    assert.equal(audio.getIsMuted(), true);
    audio.playFruitCatch(2);
    audio.dispose();

    // 2. Mocked Web Audio environment to verify synthesis vs mute gating
    let oscillatorCount = 0;
    let closeCount = 0;

    class MockParam {
      setValueAtTime() {}
      linearRampToValueAtTime() {}
      exponentialRampToValueAtTime() {}
    }

    class MockAudioContext {
      state = "running";
      currentTime = 0;
      destination = {};
      resume() {
        return Promise.resolve();
      }
      close() {
        closeCount += 1;
        return Promise.resolve();
      }
      createOscillator() {
        oscillatorCount += 1;
        return {
          type: "sine",
          frequency: new MockParam(),
          connect() {},
          start() {},
          stop() {},
        };
      }
      createGain() {
        return {
          gain: new MockParam(),
          connect() {},
        };
      }
    }

    const g = globalThis as unknown as { window?: unknown };
    const prevWindow = g.window;
    g.window = { AudioContext: MockAudioContext };

    try {
      const liveAudio = new FruitCatcherAudioService(true);
      liveAudio.playFruitCatch(1);
      liveAudio.playRottenWarning();
      liveAudio.playAchievementSparkle();
      liveAudio.playLevelComplete();
      assert.equal(oscillatorCount, 0, "Muted audio service must emit zero oscillators");

      liveAudio.setMuted(false);
      liveAudio.playFruitCatch(3);
      const afterCatch = oscillatorCount;
      assert.ok(afterCatch >= 2, "Fruit catch sound should schedule pleasant chime oscillators");

      liveAudio.playRottenWarning();
      const afterWarning = oscillatorCount;
      assert.ok(afterWarning > afterCatch, "Rotten warning should schedule gentle warning tones");

      liveAudio.playAchievementSparkle();
      const afterAch = oscillatorCount;
      assert.ok(afterAch > afterWarning, "Achievement sparkle should schedule tones");

      liveAudio.playLevelComplete();
      assert.ok(oscillatorCount > afterAch, "Level complete fanfare should schedule ascending chord tones");

      liveAudio.dispose();
      assert.equal(closeCount, 1);
      // Calling dispose() a second time is a no-op because ctx was nulled
      liveAudio.dispose();
      assert.equal(closeCount, 1);
    } finally {
      if (prevWindow === undefined) {
        delete g.window;
      } else {
        g.window = prevWindow;
      }
    }
  });

  it("Test 7: Environmental gentle wind ambience is independently muteable, soft, and cleans up safely", () => {
    let bufferSourcesStarted = 0;
    let bufferSourcesStopped = 0;
    let lfoOscStarted = 0;
    let lfoOscStopped = 0;
    let closeCount = 0;

    class MockParam {
      value = 0;
      setValueAtTime(v: number) {
        this.value = v;
      }
      linearRampToValueAtTime(v: number) {
        this.value = v;
      }
      exponentialRampToValueAtTime(v: number) {
        this.value = v;
      }
      cancelScheduledValues() {}
    }

    class MockAmbienceAudioContext {
      currentTime = 0;
      sampleRate = 44100;
      state = "running";
      destination = {};
      resume() {
        return Promise.resolve();
      }
      close() {
        closeCount += 1;
        return Promise.resolve();
      }
      createBuffer(_ch: number, len: number) {
        const buf = new Float32Array(len);
        return { getChannelData: () => buf };
      }
      createBufferSource() {
        return {
          buffer: null as unknown,
          loop: false,
          connect() {},
          start() {
            bufferSourcesStarted += 1;
          },
          stop() {
            bufferSourcesStopped += 1;
          },
        };
      }
      createBiquadFilter() {
        return {
          type: "bandpass",
          frequency: new MockParam(),
          Q: new MockParam(),
          connect() {},
        };
      }
      createOscillator() {
        return {
          type: "sine",
          frequency: new MockParam(),
          connect() {},
          start() {
            lfoOscStarted += 1;
          },
          stop() {
            lfoOscStopped += 1;
          },
        };
      }
      createGain() {
        return {
          gain: new MockParam(),
          connect() {},
        };
      }
    }

    const g = globalThis as unknown as { window?: unknown };
    const prevWindow = g.window;
    g.window = { AudioContext: MockAmbienceAudioContext };

    try {
      const audio = new FruitCatcherAudioService(false, false);
      // With independent ambience disabled, activating ambience starts zero background wind
      audio.setAmbienceActive(true);
      assert.equal(audio.isAmbiencePlaying(), false);
      assert.equal(bufferSourcesStarted, 0);

      // Enabling independent ambience starts gentle filtered wind cleanly
      audio.setAmbienceEnabled(true);
      assert.equal(audio.isAmbiencePlaying(), true);
      assert.equal(bufferSourcesStarted, 1);
      assert.equal(lfoOscStarted, 1);

      // Pausing stops background breeze softly
      audio.setAmbienceActive(false);
      assert.equal(audio.isAmbiencePlaying(), false);
      assert.equal(bufferSourcesStopped, 1);
      assert.equal(lfoOscStopped, 1);

      // Master mute also suppresses ambience even when ambience is enabled & active
      audio.setAmbienceActive(true);
      assert.equal(audio.isAmbiencePlaying(), true);
      audio.setMuted(true);
      assert.equal(audio.isAmbiencePlaying(), false);

      audio.dispose();
      assert.equal(closeCount, 1);
    } finally {
      if (prevWindow === undefined) {
        delete g.window;
      } else {
        g.window = prevWindow;
      }
    }
  });
});
