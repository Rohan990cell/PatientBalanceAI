/**
 * PatientBalanceAI — Full-Screen Game Mode Helpers
 *
 * Strictly limits full-screen sidebar hiding to the two balance-game exercises
 * ("fruit-catcher" and "road-master"), leaving all other exercises, clinical modules,
 * and dashboard pages in their normal application shell layout.
 */

import { NavigationTab } from "../types/navigation";

export const FULLSCREEN_GAME_EXERCISE_IDS = [
  "fruit-catcher",
  "road-master",
] as const;

export type FullScreenGameExerciseId = (typeof FULLSCREEN_GAME_EXERCISE_IDS)[number];

/**
 * Returns true strictly for Fruit Catcher and Road Master.
 */
export function isFullScreenGameExercise(
  exerciseId: string | null | undefined
): boolean {
  return exerciseId === "fruit-catcher" || exerciseId === "road-master";
}

/**
 * Computes whether AppShell should hide the left navigation sidebar and global header.
 */
export function shouldHideAppShellSidebar(
  currentTab: NavigationTab,
  isExerciseFullScreen: boolean
): boolean {
  return currentTab === "exercises" && Boolean(isExerciseFullScreen);
}
