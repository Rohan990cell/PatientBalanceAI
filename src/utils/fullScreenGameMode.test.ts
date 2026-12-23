import assert from "node:assert/strict";
import {
  FULLSCREEN_GAME_EXERCISE_IDS,
  isFullScreenGameExercise,
  shouldHideAppShellSidebar,
} from "./fullScreenGameMode";

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`PASS: ${name}`);
}

runTest("FULLSCREEN_GAME_EXERCISE_IDS includes only fruit-catcher and road-master", () => {
  assert.deepEqual([...FULLSCREEN_GAME_EXERCISE_IDS], ["fruit-catcher", "road-master"]);
  assert.equal(isFullScreenGameExercise("fruit-catcher"), true);
  assert.equal(isFullScreenGameExercise("road-master"), true);
});

runTest("isFullScreenGameExercise returns false for non-fullscreen exercises and empty values", () => {
  const nonFullScreenIds: Array<string | null | undefined> = [
    "directional-weight-shift",
    "weight-shift-cop-target",
    "posture-balance-multimodal",
    "posture-alignment",
    "multimodal-leg-raise-balance",
    null,
    undefined,
    "",
  ];

  for (const exerciseId of nonFullScreenIds) {
    assert.equal(
      isFullScreenGameExercise(exerciseId),
      false,
      `Expected ${String(exerciseId)} not to enter full-screen game mode`
    );
  }
});

runTest("shouldHideAppShellSidebar hides sidebar strictly on exercises tab when active", () => {
  assert.equal(shouldHideAppShellSidebar("exercises", true), true);
  assert.equal(shouldHideAppShellSidebar("exercises", false), false);

  const otherTabs = [
    "home",
    "balance",
    "vision",
    "progress",
    "reports",
    "profile",
    "devices",
    "settings",
    "doctor-dashboard",
  ] as const;

  for (const tab of otherTabs) {
    assert.equal(
      shouldHideAppShellSidebar(tab, true),
      false,
      `Expected tab "${tab}" to preserve sidebar even if isExerciseFullScreen=true`
    );
    assert.equal(
      shouldHideAppShellSidebar(tab, false),
      false,
      `Expected tab "${tab}" to preserve sidebar when isExerciseFullScreen=false`
    );
  }
});
