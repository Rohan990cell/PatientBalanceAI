import {
  DIRECTIONAL_COMPLEXITY_PRESETS,
  DIRECTIONAL_SAFE_BOUNDS,
  EASY_FIXED_DIRECTIONAL_ORDER,
  WII_BOARD_DIMENSIONS,
  buildDistanceConfigFromComplexity,
  buildTolerancesFromComplexity,
  getDirectionalComplexityPreset,
  getRandomizedFarDirectionalTargets,
} from "./directionalWeightShiftExercise";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

console.log("=== directionalComplexityLevels ===");

const easy = getDirectionalComplexityPreset("easy");
const medium = getDirectionalComplexityPreset("medium");
const hard = getDirectionalComplexityPreset("hard");

assert(easy.sequenceMode === "fixed", "easy uses fixed sequence");
assert(medium.sequenceMode === "randomized", "medium uses randomized sequence");
assert(hard.sequenceMode === "full_shuffle", "hard uses full shuffle");

assert(easy.toleranceMm === 64, "easy balloon radius 64 mm");
assert(medium.toleranceMm === 48, "medium balloon radius 48 mm");
assert(hard.toleranceMm === 28, "hard balloon radius 28 mm");

assert(
  easy.leftDistanceMm < medium.leftDistanceMm,
  "easy reach closer than medium"
);
assert(
  hard.leftDistanceMm > medium.leftDistanceMm,
  "hard reach farther than medium"
);
assert(
  hard.forwardDistanceMm > medium.forwardDistanceMm,
  "hard AP reach farther than medium"
);

const hardNx = hard.leftDistanceMm / WII_BOARD_DIMENSIONS.halfDistanceXMm;
const hardNy = hard.forwardDistanceMm / WII_BOARD_DIMENSIONS.halfDistanceYMm;
assert(hardNx <= DIRECTIONAL_SAFE_BOUNDS.maxX + 1e-6, "hard lateral within safe X");
assert(hardNy <= DIRECTIONAL_SAFE_BOUNDS.maxY + 1e-6, "hard AP within safe Y");

assert(easy.durations["SHIFT FORWARD"] === 2, "easy hold 2s");
assert(hard.durations["SHIFT FORWARD"] === 4, "hard directional hold 4s");
assert(hard.durations["RETURN TO CENTER"] === 3, "hard center return 3s");

const tolEasy = buildTolerancesFromComplexity("easy");
assert(tolEasy["SHIFT FORWARD-RIGHT"] === 64, "uniform easy tolerances");
assert(tolEasy["RETURN TO CENTER"] === 64, "easy center tolerance matches");

const distHard = buildDistanceConfigFromComplexity("hard");
assert(distHard.leftDistanceMm === hard.leftDistanceMm, "distance config left");
assert(distHard.toleranceMm === 28, "distance config tolerance");

const fixedSession = getRandomizedFarDirectionalTargets(
  easy.durations,
  null,
  {
    ...buildDistanceConfigFromComplexity("easy"),
    customTolerancesMm: buildTolerancesFromComplexity("easy"),
  },
  { sequenceMode: "fixed" }
);
assert(fixedSession.length === 7, "session has 6 directionals + center");
assert(fixedSession[6]!.name === "RETURN TO CENTER", "last target is center return");
for (let i = 0; i < EASY_FIXED_DIRECTIONAL_ORDER.length; i++) {
  assert(
    fixedSession[i]!.name === EASY_FIXED_DIRECTIONAL_ORDER[i],
    `fixed order step ${i + 1} is ${EASY_FIXED_DIRECTIONAL_ORDER[i]}`
  );
  assert(fixedSession[i]!.stepNumber === i + 1, `stepNumber ${i + 1}`);
}

const shuffled = getRandomizedFarDirectionalTargets(
  hard.durations,
  null,
  {
    ...buildDistanceConfigFromComplexity("hard"),
    customTolerancesMm: buildTolerancesFromComplexity("hard"),
  },
  { sequenceMode: "full_shuffle" }
);
assert(shuffled.length === 7, "hard shuffle still 7 targets");
const names = new Set(shuffled.slice(0, 6).map((t) => t.name));
assert(names.size === 6, "hard shuffle keeps six unique directionals");
assert(shuffled.every((t) => t.toleranceMm === 28), "hard session uses 28 mm balloons");

assert(
  Object.keys(DIRECTIONAL_COMPLEXITY_PRESETS).join(",") === "easy,medium,hard",
  "three complexity presets registered"
);

console.log("PASS: Easy / Medium / Hard complexity presets");
