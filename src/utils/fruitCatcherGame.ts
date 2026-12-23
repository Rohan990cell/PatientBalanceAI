/**
 * Fruit Catcher — Core Fruit Generation, Falling Physics, Collision, Rotten Hazards, Difficulty & Rewards
 *
 * PHASE 4 & PHASE 5:
 * - Spawns 5 friendly fruit types: apple (10), orange (10), banana (15), strawberry (20), watermelon (25).
 * - Introduces occasional visually distinct rotten fruits with configurable score penalty when caught,
 *   and zero penalty when missed/avoided.
 * - Three clinician-bounded configurable difficulty levels: Beginner, Intermediate, Advanced.
 * - Rewards system: live star rating (0–3 stars), streak counter, unlockable achievements,
 *   positive encouraging messages, and level timer / completion state.
 * - Strictly preserves real COP control, collision geometry, fresh-fruit scoring, and hardware freeze safety.
 */

import { DEFAULT_MAX_BASKET_PERCENT, DEFAULT_MIN_BASKET_PERCENT } from "./fruitCatcherBasket";

export type FruitType = "apple" | "orange" | "banana" | "strawberry" | "watermelon";
export type CanonicalDifficulty = "easy" | "moderate" | "hard";
export type LegacyDifficultyAlias = "beginner" | "intermediate" | "advanced";
export type FruitCatcherDifficulty = CanonicalDifficulty | LegacyDifficultyAlias;
export const CANONICAL_DIFFICULTIES: readonly CanonicalDifficulty[] = ["easy", "moderate", "hard"];
export const DEFAULT_FRUIT_CATCHER_DIFFICULTY: CanonicalDifficulty = "easy";

export interface FruitSpec {
  type: FruitType;
  label: string;
  points: number;
  baseSpeedPercentPerSec: number;
  radiusPercentX: number;
  radiusPercentY: number;
  spawnWeight: number;
}

export const FRUIT_SPECS: Record<FruitType, FruitSpec> = {
  apple: {
    type: "apple",
    label: "Apple",
    points: 10,
    baseSpeedPercentPerSec: 21,
    radiusPercentX: 2.8,
    radiusPercentY: 4.5,
    spawnWeight: 26,
  },
  orange: {
    type: "orange",
    label: "Orange",
    points: 10,
    baseSpeedPercentPerSec: 22,
    radiusPercentX: 2.8,
    radiusPercentY: 4.5,
    spawnWeight: 26,
  },
  banana: {
    type: "banana",
    label: "Banana",
    points: 15,
    baseSpeedPercentPerSec: 24,
    radiusPercentX: 2.9,
    radiusPercentY: 4.5,
    spawnWeight: 20,
  },
  strawberry: {
    type: "strawberry",
    label: "Strawberry",
    points: 20,
    baseSpeedPercentPerSec: 27,
    radiusPercentX: 2.7,
    radiusPercentY: 4.4,
    spawnWeight: 16,
  },
  watermelon: {
    type: "watermelon",
    label: "Watermelon",
    points: 25,
    baseSpeedPercentPerSec: 29,
    radiusPercentX: 3.1,
    radiusPercentY: 4.8,
    spawnWeight: 12,
  },
};

export const ALL_FRUIT_TYPES: FruitType[] = [
  "apple",
  "orange",
  "banana",
  "strawberry",
  "watermelon",
];

export const DEFAULT_SPAWN_INTERVAL_MS = 1450;
export const DEFAULT_FALL_SPEED_MULTIPLIER = 1.0;
export const DEFAULT_BASKET_HALF_WIDTH_PERCENT = 7.2;
export const DEFAULT_BASKET_TOP_Y_PERCENT = 84.5;
export const DEFAULT_BASKET_BOTTOM_Y_PERCENT = 93.5;
export const DEFAULT_MAX_STEP_DT_MS = 60;
export const CATCH_EFFECT_LIFETIME_MS = 850;
export const DEFAULT_ROTTEN_PENALTY_POINTS = 15;
export const DEFAULT_ROUND_DURATION_MS = 60000;
export const MAX_BOMB_HITS = 3;
export const FRUIT_CATCHER_SESSIONS_STORAGE_KEY = "pb_fruit_catcher_sessions";

export interface DifficultyPresetConfig {
  id: CanonicalDifficulty;
  levelNumber: 1 | 2 | 3;
  label: string;
  speedLabel: string;
  description: string;
  /** Session round duration in ms (Easy: 60s, Moderate: 40s, Hard: 30s). */
  roundDurationMs: number;
  /** Interval between spawn ticks in ms (slower on Easy, faster on Hard). */
  healthySpawnIntervalMs: number;
  /** Backwards-compatible alias for healthySpawnIntervalMs. */
  spawnIntervalMs: number;
  /** Maximum simultaneous healthy fruits visible on screen. */
  maxConcurrentHealthyFruits: number;
  /** Backwards-compatible alias for maxConcurrentHealthyFruits. */
  maxConcurrentFruits: number;
  /** Fruit falling speed multiplier relative to base fruit speed. */
  fallSpeedMultiplier: number;
  /** Probability [0.0, 0.5] of spawning a bomb on a spawn tick. */
  bombSpawnChance: number;
  /** Backwards-compatible alias for bombSpawnChance. */
  rottenSpawnChance: number;
  /** Maximum simultaneous active bombs allowed on screen. */
  maxConcurrentBombs: number;
  /** Fraction [0.6..1.0] of clinician-safe horizontal range used for spawns (keeps Easy calm). */
  lateralReachScale: number;
  /** Maximum consecutive spawn horizontal delta (% of arena width) to keep transitions safe. */
  maxConsecutiveStepPercent: number;
}

/**
 * Single central difficulty configuration object for Fruit Catcher (Phase 2).
 * Governs Easy (60s), Moderate (40s), and Hard (30s) without scattering constants.
 */
export const FRUIT_CATCHER_DIFFICULTY_CONFIG: Record<CanonicalDifficulty, DifficultyPresetConfig> = {
  easy: {
    id: "easy",
    levelNumber: 1,
    label: "Easy",
    speedLabel: "Slow",
    description: "60s gentle introductory pace with slow fruits and very low bomb frequency.",
    roundDurationMs: 60000,
    healthySpawnIntervalMs: 1800,
    spawnIntervalMs: 1800,
    maxConcurrentHealthyFruits: 3,
    maxConcurrentFruits: 3,
    fallSpeedMultiplier: 0.72,
    bombSpawnChance: 0.08,
    rottenSpawnChance: 0.08,
    maxConcurrentBombs: 1,
    lateralReachScale: 0.78,
    maxConsecutiveStepPercent: 34,
  },
  moderate: {
    id: "moderate",
    levelNumber: 2,
    label: "Moderate",
    speedLabel: "Moderate",
    description: "40s balanced pace with steady fruit spawning and moderate bomb frequency.",
    roundDurationMs: 40000,
    healthySpawnIntervalMs: 1250,
    spawnIntervalMs: 1250,
    maxConcurrentHealthyFruits: 5,
    maxConcurrentFruits: 5,
    fallSpeedMultiplier: 1.0,
    bombSpawnChance: 0.18,
    rottenSpawnChance: 0.18,
    maxConcurrentBombs: 2,
    lateralReachScale: 0.92,
    maxConsecutiveStepPercent: 52,
  },
  hard: {
    id: "hard",
    levelNumber: 3,
    label: "Hard",
    speedLabel: "Fast",
    description: "30s fast-paced challenge with frequent fruits and higher bomb danger.",
    roundDurationMs: 30000,
    healthySpawnIntervalMs: 850,
    spawnIntervalMs: 850,
    maxConcurrentHealthyFruits: 7,
    maxConcurrentFruits: 7,
    fallSpeedMultiplier: 1.32,
    bombSpawnChance: 0.28,
    rottenSpawnChance: 0.28,
    maxConcurrentBombs: 3,
    lateralReachScale: 1.0,
    maxConsecutiveStepPercent: 100,
  },
};

export const DIFFICULTY_PRESETS: Record<FruitCatcherDifficulty, DifficultyPresetConfig> = {
  easy: FRUIT_CATCHER_DIFFICULTY_CONFIG.easy,
  moderate: FRUIT_CATCHER_DIFFICULTY_CONFIG.moderate,
  hard: FRUIT_CATCHER_DIFFICULTY_CONFIG.hard,
  beginner: FRUIT_CATCHER_DIFFICULTY_CONFIG.easy,
  intermediate: FRUIT_CATCHER_DIFFICULTY_CONFIG.moderate,
  advanced: FRUIT_CATCHER_DIFFICULTY_CONFIG.hard,
};

export function normalizeFruitCatcherDifficulty(
  difficulty: FruitCatcherDifficulty
): CanonicalDifficulty {
  switch (difficulty) {
    case "easy":
    case "beginner":
      return "easy";
    case "moderate":
    case "intermediate":
      return "moderate";
    case "hard":
    case "advanced":
      return "hard";
    default:
      return "easy";
  }
}

export function getDifficultyPreset(
  difficulty: FruitCatcherDifficulty
): DifficultyPresetConfig {
  return FRUIT_CATCHER_DIFFICULTY_CONFIG[normalizeFruitCatcherDifficulty(difficulty)];
}

// ============================================================================
// PHASE 3 — DIFFICULTY SELECTION SCREEN METADATA & SESSION LOCK GUARDS
// ============================================================================

export const BOMB_SAFETY_REMINDER =
  "Be careful! Catch fruits and avoid bombs. Three bomb hits will end the game.";

export interface DifficultySelectionCardInfo {
  id: CanonicalDifficulty;
  heading: "EASY" | "MODERATE" | "HARD";
  subtitle: string;
  bullets: readonly string[];
  config: DifficultyPresetConfig;
}

export const DIFFICULTY_SELECTION_CARDS: Record<
  CanonicalDifficulty,
  DifficultySelectionCardInfo
> = {
  easy: {
    id: "easy",
    heading: "EASY",
    subtitle: "Gentle orchard warm-up",
    bullets: [
      "60 seconds.",
      "Fewer fruits.",
      "Slower falling speed.",
      "Beginner-friendly.",
    ],
    config: FRUIT_CATCHER_DIFFICULTY_CONFIG.easy,
  },
  moderate: {
    id: "moderate",
    heading: "MODERATE",
    subtitle: "Steady balance workout",
    bullets: [
      "40 seconds.",
      "More fruits.",
      "Medium falling speed.",
      "Moderate challenge.",
    ],
    config: FRUIT_CATCHER_DIFFICULTY_CONFIG.moderate,
  },
  hard: {
    id: "hard",
    heading: "HARD",
    subtitle: "Quick reflex orchard challenge",
    bullets: [
      "30 seconds.",
      "Many fruits.",
      "Faster falling speed.",
      "Challenging gameplay.",
    ],
    config: FRUIT_CATCHER_DIFFICULTY_CONFIG.hard,
  },
};

export interface DifficultySelectionSessionState {
  selectedDifficulty: CanonicalDifficulty;
  isSessionStarted: boolean;
}

export function createInitialDifficultySelectionState(
  initial: FruitCatcherDifficulty = DEFAULT_FRUIT_CATCHER_DIFFICULTY
): DifficultySelectionSessionState {
  return {
    selectedDifficulty: normalizeFruitCatcherDifficulty(initial),
    isSessionStarted: false,
  };
}

/**
 * Prevents difficulty changes during an active gameplay session.
 */
export function selectDifficultyBeforeStart(
  state: DifficultySelectionSessionState,
  nextDifficulty: FruitCatcherDifficulty
): { state: DifficultySelectionSessionState; accepted: boolean } {
  if (state.isSessionStarted) {
    return { state, accepted: false };
  }
  return {
    state: {
      selectedDifficulty: normalizeFruitCatcherDifficulty(nextDifficulty),
      isSessionStarted: false,
    },
    accepted: true,
  };
}

/**
 * Applies the selected difficulty to the engine and starts the session (timer starts only here).
 */
export function startSelectedDifficultySession(
  engine: FruitCatchGameEngine,
  state: DifficultySelectionSessionState
): DifficultySelectionSessionState {
  const chosen = normalizeFruitCatcherDifficulty(state.selectedDifficulty);
  engine.applyDifficultyPreset(chosen);
  engine.reset();
  return {
    selectedDifficulty: chosen,
    isSessionStarted: true,
  };
}

/**
 * Stops any current session and returns cleanly to pre-start difficulty selection.
 */
export function returnToDifficultySelectionScreen(
  engine: FruitCatchGameEngine,
  state: DifficultySelectionSessionState
): DifficultySelectionSessionState {
  const current = normalizeFruitCatcherDifficulty(state.selectedDifficulty);
  engine.applyDifficultyPreset(current);
  engine.reset();
  return {
    selectedDifficulty: current,
    isSessionStarted: false,
  };
}

export interface FallingFruit {
  id: number;
  type: FruitType;
  isRotten: boolean;
  isBomb: boolean;
  /** Positive points for fresh fruit, or negative penalty magnitude when bomb. */
  points: number;
  xPercent: number;
  yPercent: number;
  speedPercentPerSec: number;
  radiusPercentX: number;
  radiusPercentY: number;
  rotationDeg: number;
  rotationSpeedDegPerSec: number;
}

export interface FruitCatchEffect {
  id: number;
  type: FruitType;
  isRotten: boolean;
  isBomb: boolean;
  /** Applied score delta (positive for fresh catch, <= 0 for bomb catch). */
  points: number;
  label: string;
  xPercent: number;
  yPercent: number;
  createdAtMs: number;
}

export interface FruitCatcherAchievement {
  id: string;
  title: string;
  description: string;
  icon: "star" | "flame" | "shield" | "trophy" | "award";
}

export const ALL_ACHIEVEMENTS: Record<string, FruitCatcherAchievement> = {
  "first-catch": {
    id: "first-catch",
    title: "First Harvest",
    description: "Caught your first fresh fruit!",
    icon: "star",
  },
  "streak-3": {
    id: "streak-3",
    title: "Steady Streak",
    description: "3 fresh fruits caught in a row!",
    icon: "flame",
  },
  "streak-5": {
    id: "streak-5",
    title: "Balance Master",
    description: "5 fresh fruits caught in a row!",
    icon: "flame",
  },
  "rotten-dodger": {
    id: "rotten-dodger",
    title: "Sharp Eyes",
    description: "Safely avoided 3 rotten fruits!",
    icon: "shield",
  },
  "century-scorer": {
    id: "century-scorer",
    title: "Orchard Star",
    description: "Reached 100+ points in a session!",
    icon: "trophy",
  },
  "level-complete": {
    id: "level-complete",
    title: "Level Champion",
    description: "Completed the orchard challenge cleanly!",
    icon: "award",
  },
};

export interface FruitCatcherConfig {
  /** Selected difficulty preset. */
  difficulty: FruitCatcherDifficulty;
  /** Minimum X boundary (%) for fruit spawning (clinician limit). */
  minSpawnXPercent: number;
  /** Maximum X boundary (%) for fruit spawning (clinician limit). */
  maxSpawnXPercent: number;
  /** Configurable global fall speed multiplier [0.5, 2.0]. */
  fallSpeedMultiplier: number;
  /** Interval between healthy fruit spawn checks in ms. */
  healthySpawnIntervalMs: number;
  /** Alias for healthySpawnIntervalMs. */
  spawnIntervalMs: number;
  /** Probability [0.0, 0.6] of spawning a bomb instead of a healthy fruit. */
  bombSpawnChance: number;
  /** Alias for bombSpawnChance. */
  rottenSpawnChance: number;
  /** Configurable score penalty subtracted when catching a bomb (>= 0). */
  rottenPenaltyPoints: number;
  /** Fraction [0.5, 1.0] of clinician-safe span used by current difficulty. */
  lateralReachScale: number;
  /** Max horizontal distance between consecutive spawns in %. */
  maxConsecutiveStepPercent: number;
  /** Round duration in milliseconds for level completion. */
  roundDurationMs: number;
  /** Maximum simultaneous healthy fruits allowed on screen. */
  maxConcurrentHealthyFruits: number;
  /** Alias for maxConcurrentHealthyFruits. */
  maxConcurrentFruits: number;
  /** Maximum simultaneous bombs allowed on screen. */
  maxConcurrentBombs: number;
  /** Basket collision half-width (% of arena width). */
  basketHalfWidthPercent: number;
  /** Top edge of basket catch mouth (% of arena height). */
  basketTopYPercent: number;
  /** Bottom edge of basket catch mouth (% of arena height). */
  basketBottomYPercent: number;
}

export const DEFAULT_FRUIT_CATCHER_CONFIG: FruitCatcherConfig = {
  difficulty: "moderate",
  minSpawnXPercent: DEFAULT_MIN_BASKET_PERCENT + 1.0,
  maxSpawnXPercent: DEFAULT_MAX_BASKET_PERCENT - 1.0,
  fallSpeedMultiplier: DEFAULT_FALL_SPEED_MULTIPLIER,
  healthySpawnIntervalMs: DEFAULT_SPAWN_INTERVAL_MS,
  spawnIntervalMs: DEFAULT_SPAWN_INTERVAL_MS,
  bombSpawnChance: 0.0, // Opt-in or enabled via presets so Phase 4 pure fresh tests stay deterministic
  rottenSpawnChance: 0.0,
  rottenPenaltyPoints: DEFAULT_ROTTEN_PENALTY_POINTS,
  lateralReachScale: 1.0,
  maxConsecutiveStepPercent: 100,
  roundDurationMs: DEFAULT_ROUND_DURATION_MS,
  maxConcurrentHealthyFruits: 6,
  maxConcurrentFruits: 6,
  maxConcurrentBombs: 2,
  basketHalfWidthPercent: DEFAULT_BASKET_HALF_WIDTH_PERCENT,
  basketTopYPercent: DEFAULT_BASKET_TOP_Y_PERCENT,
  basketBottomYPercent: DEFAULT_BASKET_BOTTOM_Y_PERCENT,
};

export interface FruitGameStepResult {
  fruits: FallingFruit[];
  effects: FruitCatchEffect[];
  newlyCaught: FruitCatchEffect[];
  score: number;
  fruitsCaughtCount: number;
  fruitsMissedCount: number;
  rottenCaughtCount: number;
  rottenAvoidedCount: number;
  bombsHitCount: number;
  maxBombHits: number;
  isGameOver: boolean;
  didTriggerGameOverThisFrame: boolean;
  streak: number;
  bestStreak: number;
  starsEarned: number; // 0 to 3
  achievements: FruitCatcherAchievement[];
  newlyUnlockedAchievements: FruitCatcherAchievement[];
  feedbackMessage: string | null;
  feedbackTone: "positive" | "warning" | "neutral";
  elapsedActiveMs: number;
  timeRemainingMs: number;
  isLevelComplete: boolean;
  didCatchFreshThisFrame: boolean;
  didCatchRottenThisFrame: boolean;
  didCompleteLevelThisFrame: boolean;
  /** Kept for backwards compatibility with Phase 4 callers. */
  didCatchThisFrame: boolean;
}

const POSITIVE_CATCH_MESSAGES = [
  "Great catch!",
  "Awesome balance!",
  "Nice shift!",
  "Super steady!",
  "Right on target!",
];

/**
 * Picks a weighted random fruit type from the 5 allowed fresh fruits.
 */
export function pickFruitType(rng: () => number = Math.random): FruitType {
  const totalWeight = ALL_FRUIT_TYPES.reduce((sum, t) => sum + FRUIT_SPECS[t].spawnWeight, 0);
  let threshold = Math.max(0, Math.min(0.999999, rng())) * totalWeight;
  for (const type of ALL_FRUIT_TYPES) {
    threshold -= FRUIT_SPECS[type].spawnWeight;
    if (threshold <= 0) {
      return type;
    }
  }
  return "apple";
}

/**
 * Checks axis-aligned overlap between a falling fruit and the basket catch zone.
 */
export function isFruitCaughtByBasket(
  fruit: Pick<FallingFruit, "xPercent" | "yPercent" | "radiusPercentX" | "radiusPercentY">,
  basketXPercent: number,
  config: Pick<
    FruitCatcherConfig,
    "basketHalfWidthPercent" | "basketTopYPercent" | "basketBottomYPercent"
  >
): boolean {
  const fruitTop = fruit.yPercent - fruit.radiusPercentY;
  const fruitBottom = fruit.yPercent + fruit.radiusPercentY;

  const overlapsVertically =
    fruitBottom >= config.basketTopYPercent && fruitTop <= config.basketBottomYPercent;
  if (!overlapsVertically) {
    return false;
  }

  const horizontalDist = Math.abs(fruit.xPercent - basketXPercent);
  const catchHalfSpan = config.basketHalfWidthPercent + fruit.radiusPercentX * 0.65;
  return horizontalDist <= catchHalfSpan;
}

/**
 * Computes progressive 0–3 star rating from fresh catches, score, and rotten avoidance.
 */
export function computeStarsEarned(
  fruitsCaughtCount: number,
  score: number,
  isLevelComplete: boolean
): number {
  if (fruitsCaughtCount <= 0 && !isLevelComplete) return 0;
  if (score >= 150 || fruitsCaughtCount >= 11) return 3;
  if (score >= 70 || fruitsCaughtCount >= 5) return 2;
  if (fruitsCaughtCount >= 1 || isLevelComplete) return 1;
  return 0;
}

/**
 * Pure TypeScript gameplay simulation engine for Fruit Catcher (Phases 4 & 5).
 */
export class FruitCatchGameEngine {
  private config: FruitCatcherConfig;
  private rng: () => number;
  private fruits: FallingFruit[] = [];
  private effects: FruitCatchEffect[] = [];
  private scoredFruitIds: Set<number> = new Set();
  private nextFruitId = 1;
  private nextEffectId = 1;
  private timeSinceLastSpawnMs = 0;
  private lastSpawnXPercent: number | null = null;
  private score = 0;
  private fruitsCaughtCount = 0;
  private fruitsMissedCount = 0;
  private rottenCaughtCount = 0;
  private rottenAvoidedCount = 0;
  private bombsHitCount = 0;
  private isGameOver = false;
  private streak = 0;
  private bestStreak = 0;
  private unlockedAchievementIds: Set<string> = new Set();
  private unlockedAchievementsList: FruitCatcherAchievement[] = [];
  private feedbackMessage: string | null = null;
  private feedbackTone: "positive" | "warning" | "neutral" = "neutral";
  private elapsedActiveMs = 0;
  private isLevelComplete = false;
  private lastStepTimestampMs: number | null = null;
  private wasPaused = true;

  constructor(
    config: Partial<FruitCatcherConfig> = {},
    rng: () => number = Math.random
  ) {
    this.config = { ...DEFAULT_FRUIT_CATCHER_CONFIG };
    this.updateConfig(config);
    this.rng = rng;
    this.timeSinceLastSpawnMs = this.config.healthySpawnIntervalMs * 0.65;
  }

  public applyDifficultyPreset(difficulty: FruitCatcherDifficulty): void {
    const preset = getDifficultyPreset(difficulty);
    this.updateConfig({
      difficulty: preset.id,
      fallSpeedMultiplier: preset.fallSpeedMultiplier,
      healthySpawnIntervalMs: preset.healthySpawnIntervalMs,
      spawnIntervalMs: preset.healthySpawnIntervalMs,
      bombSpawnChance: preset.bombSpawnChance,
      rottenSpawnChance: preset.bombSpawnChance,
      maxConcurrentHealthyFruits: preset.maxConcurrentHealthyFruits,
      maxConcurrentFruits: preset.maxConcurrentHealthyFruits,
      maxConcurrentBombs: preset.maxConcurrentBombs,
      lateralReachScale: preset.lateralReachScale,
      maxConsecutiveStepPercent: preset.maxConsecutiveStepPercent,
      roundDurationMs: preset.roundDurationMs,
    });
  }

  public updateConfig(partial: Partial<FruitCatcherConfig>): void {
    this.config = { ...this.config, ...partial };

    // Synchronize canonical and backwards-compatible configuration aliases
    const resolvedInterval =
      partial.healthySpawnIntervalMs !== undefined
        ? partial.healthySpawnIntervalMs
        : partial.spawnIntervalMs !== undefined
          ? partial.spawnIntervalMs
          : this.config.healthySpawnIntervalMs;
    const clampedInterval = Math.max(250, resolvedInterval);
    this.config.healthySpawnIntervalMs = clampedInterval;
    this.config.spawnIntervalMs = clampedInterval;

    const resolvedMaxHealthy =
      partial.maxConcurrentHealthyFruits !== undefined
        ? partial.maxConcurrentHealthyFruits
        : partial.maxConcurrentFruits !== undefined
          ? partial.maxConcurrentFruits
          : this.config.maxConcurrentHealthyFruits;
    const clampedMaxHealthy = Math.max(1, Math.min(15, Math.round(resolvedMaxHealthy)));
    this.config.maxConcurrentHealthyFruits = clampedMaxHealthy;
    this.config.maxConcurrentFruits = clampedMaxHealthy;

    const resolvedBombChance =
      partial.bombSpawnChance !== undefined
        ? partial.bombSpawnChance
        : partial.rottenSpawnChance !== undefined
          ? partial.rottenSpawnChance
          : this.config.bombSpawnChance;
    const clampedBombChance = Math.max(0.0, Math.min(0.6, resolvedBombChance));
    this.config.bombSpawnChance = clampedBombChance;
    this.config.rottenSpawnChance = clampedBombChance;

    this.config.maxConcurrentBombs = Math.max(
      0,
      Math.min(10, Math.round(this.config.maxConcurrentBombs))
    );

    if (this.config.minSpawnXPercent > this.config.maxSpawnXPercent) {
      const mid = (this.config.minSpawnXPercent + this.config.maxSpawnXPercent) / 2;
      this.config.minSpawnXPercent = mid;
      this.config.maxSpawnXPercent = mid;
    }
    this.config.fallSpeedMultiplier = Math.max(0.5, Math.min(2.0, this.config.fallSpeedMultiplier));
    this.config.rottenPenaltyPoints = Math.max(0, Math.min(100, this.config.rottenPenaltyPoints));
    this.config.lateralReachScale = Math.max(0.5, Math.min(1.0, this.config.lateralReachScale));
  }

  public getConfig(): FruitCatcherConfig {
    return { ...this.config };
  }

  public reset(): void {
    this.fruits = [];
    this.effects = [];
    this.scoredFruitIds.clear();
    this.nextFruitId = 1;
    this.nextEffectId = 1;
    this.timeSinceLastSpawnMs = this.config.spawnIntervalMs * 0.65;
    this.lastSpawnXPercent = null;
    this.score = 0;
    this.fruitsCaughtCount = 0;
    this.fruitsMissedCount = 0;
    this.rottenCaughtCount = 0;
    this.rottenAvoidedCount = 0;
    this.bombsHitCount = 0;
    this.isGameOver = false;
    this.streak = 0;
    this.bestStreak = 0;
    this.unlockedAchievementIds.clear();
    this.unlockedAchievementsList = [];
    this.feedbackMessage = null;
    this.feedbackTone = "neutral";
    this.elapsedActiveMs = 0;
    this.isLevelComplete = false;
    this.lastStepTimestampMs = null;
    this.wasPaused = true;
  }

  private getEffectiveSpawnBounds(): { minX: number; maxX: number } {
    const rawMin = this.config.minSpawnXPercent;
    const rawMax = this.config.maxSpawnXPercent;
    const center = (rawMin + rawMax) / 2;
    const halfSpan = ((rawMax - rawMin) / 2) * this.config.lateralReachScale;
    return {
      minX: Math.max(rawMin, center - halfSpan),
      maxX: Math.min(rawMax, center + halfSpan),
    };
  }

  /**
   * Manually or automatically spawns a fresh or rotten fruit strictly within clinician boundaries.
   */
  public spawnFruit(
    explicitType?: FruitType,
    explicitXPercent?: number,
    options?: { isRotten?: boolean; isBomb?: boolean }
  ): FallingFruit {
    const isBomb =
      typeof options?.isBomb === "boolean"
        ? options.isBomb
        : typeof options?.isRotten === "boolean"
          ? options.isRotten
          : this.rng() < this.config.rottenSpawnChance;

    const type = isBomb ? "apple" : (explicitType ?? pickFruitType(this.rng));
    const spec = FRUIT_SPECS[type];

    const { minX, maxX } = this.getEffectiveSpawnBounds();
    const span = Math.max(0, maxX - minX);

    let xPercent: number;
    if (typeof explicitXPercent === "number" && Number.isFinite(explicitXPercent)) {
      xPercent = Math.max(this.config.minSpawnXPercent, Math.min(this.config.maxSpawnXPercent, explicitXPercent));
    } else {
      xPercent = minX + this.rng() * span;
      if (this.lastSpawnXPercent !== null && span > 20) {
        // Advanced varied patterns vs Beginner/Intermediate step limit
        if (Math.abs(xPercent - this.lastSpawnXPercent) < 10) {
          xPercent = minX + ((xPercent - minX + span * 0.45) % span);
        }
        const delta = xPercent - this.lastSpawnXPercent;
        const maxStep = this.config.maxConsecutiveStepPercent;
        if (Math.abs(delta) > maxStep) {
          xPercent = this.lastSpawnXPercent + Math.sign(delta) * maxStep;
        }
      }
      xPercent = Math.max(minX, Math.min(maxX, xPercent));
    }
    this.lastSpawnXPercent = xPercent;

    // Slight natural speed variation scaled by difficulty/configurable multiplier
    const speedJitter = 0.92 + this.rng() * 0.18;
    const baseSpeed = isBomb ? 23 : spec.baseSpeedPercentPerSec;
    const speedPercentPerSec =
      baseSpeed * this.config.fallSpeedMultiplier * speedJitter;

    const fruit: FallingFruit = {
      id: this.nextFruitId++,
      type,
      isRotten: isBomb,
      isBomb,
      points: isBomb ? -this.config.rottenPenaltyPoints : spec.points,
      xPercent,
      yPercent: -5.0,
      speedPercentPerSec,
      radiusPercentX: spec.radiusPercentX,
      radiusPercentY: spec.radiusPercentY,
      rotationDeg: (this.rng() - 0.5) * 18,
      rotationSpeedDegPerSec: (this.rng() - 0.5) * 28,
    };

    this.fruits.push(fruit);
    return fruit;
  }

  private tryUnlockAchievement(id: string, targetList: FruitCatcherAchievement[]): void {
    if (this.unlockedAchievementIds.has(id)) return;
    const ach = ALL_ACHIEVEMENTS[id];
    if (!ach) return;
    this.unlockedAchievementIds.add(id);
    this.unlockedAchievementsList.push(ach);
    targetList.push(ach);
  }

  public getSnapshot(): FruitGameStepResult {
    const timeRemainingMs = Math.max(0, this.config.roundDurationMs - this.elapsedActiveMs);
    return {
      fruits: [...this.fruits],
      effects: [...this.effects],
      newlyCaught: [],
      score: this.score,
      fruitsCaughtCount: this.fruitsCaughtCount,
      fruitsMissedCount: this.fruitsMissedCount,
      rottenCaughtCount: this.rottenCaughtCount,
      rottenAvoidedCount: this.rottenAvoidedCount,
      bombsHitCount: this.bombsHitCount,
      maxBombHits: MAX_BOMB_HITS,
      isGameOver: this.isGameOver,
      didTriggerGameOverThisFrame: false,
      streak: this.streak,
      bestStreak: this.bestStreak,
      starsEarned: computeStarsEarned(this.fruitsCaughtCount, this.score, this.isLevelComplete),
      achievements: [...this.unlockedAchievementsList],
      newlyUnlockedAchievements: [],
      feedbackMessage: this.feedbackMessage,
      feedbackTone: this.feedbackTone,
      elapsedActiveMs: this.elapsedActiveMs,
      timeRemainingMs,
      isLevelComplete: this.isLevelComplete,
      didCatchFreshThisFrame: false,
      didCatchRottenThisFrame: false,
      didCompleteLevelThisFrame: false,
      didCatchThisFrame: false,
    };
  }

  /**
   * Advances fruit spawning, falling, single-count catch/rotten collisions, rewards, and timer.
   * Freezes safely when paused, disconnected, unloaded, or after level completion.
   */
  public step(
    nowMs: number,
    basketXPercent: number,
    isPausedOrBlocked: boolean
  ): FruitGameStepResult {
    // Expire old floating visual effects cleanly
    this.effects = this.effects.filter(
      (ef) => nowMs - ef.createdAtMs < CATCH_EFFECT_LIFETIME_MS
    );

    if (isPausedOrBlocked || this.isLevelComplete || this.isGameOver) {
      this.wasPaused = true;
      this.lastStepTimestampMs = nowMs;
      return this.getSnapshot();
    }

    let dtMs = 0;
    if (!this.wasPaused && this.lastStepTimestampMs !== null) {
      dtMs = Math.max(0, Math.min(DEFAULT_MAX_STEP_DT_MS, nowMs - this.lastStepTimestampMs));
    }
    this.wasPaused = false;
    this.lastStepTimestampMs = nowMs;

    const dtSec = dtMs / 1000.0;
    this.elapsedActiveMs += dtMs;

    // 1. Spawn healthy fruits & bombs respecting separate per-difficulty concurrency limits
    this.timeSinceLastSpawnMs += dtMs;
    if (this.timeSinceLastSpawnMs >= this.config.healthySpawnIntervalMs) {
      const activeHealthyCount = this.fruits.filter((f) => !f.isBomb).length;
      const activeBombCount = this.fruits.length - activeHealthyCount;
      const wantsBomb = this.rng() < this.config.bombSpawnChance;

      if (wantsBomb && activeBombCount < this.config.maxConcurrentBombs) {
        this.timeSinceLastSpawnMs = 0;
        this.spawnFruit(undefined, undefined, { isBomb: true });
      } else if (activeHealthyCount < this.config.maxConcurrentHealthyFruits) {
        this.timeSinceLastSpawnMs = 0;
        this.spawnFruit(undefined, undefined, { isBomb: false });
      }
    }

    // 2. Advance fruits/bombs, resolve collisions once, and halt immediately on 3rd bomb
    const remaining: FallingFruit[] = [];
    const newlyCaught: FruitCatchEffect[] = [];
    const newlyUnlocked: FruitCatcherAchievement[] = [];
    let didCatchFreshThisFrame = false;
    let didCatchRottenThisFrame = false;
    let didTriggerGameOverThisFrame = false;

    for (let idx = 0; idx < this.fruits.length; idx++) {
      const fruit = this.fruits[idx];
      if (this.isGameOver) {
        // Freeze remaining unvisited items in place; allow zero collisions after 3rd bomb
        remaining.push(fruit);
        continue;
      }
      if (this.scoredFruitIds.has(fruit.id)) {
        continue;
      }

      const nextY = fruit.yPercent + fruit.speedPercentPerSec * dtSec;
      const nextRot = fruit.rotationDeg + fruit.rotationSpeedDegPerSec * dtSec;
      const clampedX = Math.max(
        this.config.minSpawnXPercent,
        Math.min(this.config.maxSpawnXPercent, fruit.xPercent)
      );

      const updatedFruit: FallingFruit = {
        ...fruit,
        xPercent: clampedX,
        yPercent: nextY,
        rotationDeg: nextRot,
      };

      if (isFruitCaughtByBasket(updatedFruit, basketXPercent, this.config)) {
        this.scoredFruitIds.add(updatedFruit.id);

        if (updatedFruit.isRotten) {
          // Bomb strike counter & penalty (strictly 1 increment per bomb, max 3 hits -> Game Over)
          const penalty = Math.max(0, this.config.rottenPenaltyPoints);
          this.score = Math.max(0, this.score - penalty);
          this.bombsHitCount = Math.min(MAX_BOMB_HITS, this.bombsHitCount + 1);
          this.rottenCaughtCount = this.bombsHitCount;
          this.streak = 0;
          didCatchRottenThisFrame = true;

          const effect: FruitCatchEffect = {
            id: this.nextEffectId++,
            type: updatedFruit.type,
            isRotten: true,
            isBomb: true,
            points: penalty > 0 ? -penalty : 0,
            label:
              this.bombsHitCount >= MAX_BOMB_HITS
                ? `BOMB ${this.bombsHitCount}/${MAX_BOMB_HITS}!`
                : penalty > 0
                  ? `-${penalty} • ${this.bombsHitCount}/${MAX_BOMB_HITS}`
                  : `Bomb ${this.bombsHitCount}/${MAX_BOMB_HITS}`,
            xPercent: basketXPercent,
            yPercent: Math.max(65, this.config.basketTopYPercent - 2.0),
            createdAtMs: nowMs,
          };
          this.effects.push(effect);
          newlyCaught.push(effect);

          if (this.bombsHitCount >= MAX_BOMB_HITS) {
            this.isGameOver = true;
            this.isLevelComplete = false;
            didTriggerGameOverThisFrame = true;
            this.feedbackMessage = "Too Many Bombs!";
            this.feedbackTone = "warning";
          } else {
            this.feedbackMessage =
              penalty > 0
                ? `Bomb Hit! (${this.bombsHitCount}/${MAX_BOMB_HITS}) -${penalty} pts`
                : `Bomb Hit! (${this.bombsHitCount}/${MAX_BOMB_HITS})`;
            this.feedbackTone = "warning";
          }
        } else {
          // Fresh fruit catch reward
          const gained = FRUIT_SPECS[updatedFruit.type].points;
          this.score += gained;
          this.fruitsCaughtCount += 1;
          this.streak += 1;
          this.bestStreak = Math.max(this.bestStreak, this.streak);
          didCatchFreshThisFrame = true;

          const bonusMsg =
            updatedFruit.type === "watermelon"
              ? "Watermelon Bonus! +25"
              : this.streak >= 3 && this.streak % 3 === 0
                ? `${this.streak}x Streak! Keep going!`
                : POSITIVE_CATCH_MESSAGES[
                    (this.fruitsCaughtCount - 1) % POSITIVE_CATCH_MESSAGES.length
                  ];
          this.feedbackMessage = bonusMsg;
          this.feedbackTone = "positive";

          const effect: FruitCatchEffect = {
            id: this.nextEffectId++,
            type: updatedFruit.type,
            isRotten: false,
            isBomb: false,
            points: gained,
            label: `+${gained}`,
            xPercent: basketXPercent,
            yPercent: Math.max(65, this.config.basketTopYPercent - 2.0),
            createdAtMs: nowMs,
          };
          this.effects.push(effect);
          newlyCaught.push(effect);

          // Unlock fresh-catch achievements
          if (this.fruitsCaughtCount >= 1) {
            this.tryUnlockAchievement("first-catch", newlyUnlocked);
          }
          if (this.streak >= 3) {
            this.tryUnlockAchievement("streak-3", newlyUnlocked);
          }
          if (this.streak >= 5) {
            this.tryUnlockAchievement("streak-5", newlyUnlocked);
          }
          if (this.score >= 100) {
            this.tryUnlockAchievement("century-scorer", newlyUnlocked);
          }
        }
        continue;
      }

      // Check bottom exit
      if (updatedFruit.yPercent - updatedFruit.radiusPercentY > 103.0) {
        if (updatedFruit.isRotten) {
          // Missing a bomb gives NO strike/penalty and increments dodged count
          this.rottenAvoidedCount += 1;
          if (this.rottenAvoidedCount >= 3) {
            this.tryUnlockAchievement("rotten-dodger", newlyUnlocked);
          }
        } else {
          this.fruitsMissedCount += 1;
        }
        continue;
      }

      remaining.push(updatedFruit);
    }

    this.fruits = remaining;

    // 3. Check round timer for normal completion (NEVER allowed if 3-bomb Game Over triggered)
    let didCompleteLevelThisFrame = false;
    const timeRemainingMs = Math.max(0, this.config.roundDurationMs - this.elapsedActiveMs);
    if (
      !this.isGameOver &&
      this.config.roundDurationMs > 0 &&
      timeRemainingMs <= 0 &&
      !this.isLevelComplete
    ) {
      this.isLevelComplete = true;
      didCompleteLevelThisFrame = true;
      const finalStars = computeStarsEarned(this.fruitsCaughtCount, this.score, true);
      if (finalStars >= 2) {
        this.tryUnlockAchievement("level-complete", newlyUnlocked);
      }
      this.feedbackMessage = "Level Complete! Well done!";
      this.feedbackTone = "positive";
    }

    return {
      fruits: [...this.fruits],
      effects: [...this.effects],
      newlyCaught,
      score: this.score,
      fruitsCaughtCount: this.fruitsCaughtCount,
      fruitsMissedCount: this.fruitsMissedCount,
      rottenCaughtCount: this.rottenCaughtCount,
      rottenAvoidedCount: this.rottenAvoidedCount,
      bombsHitCount: this.bombsHitCount,
      maxBombHits: MAX_BOMB_HITS,
      isGameOver: this.isGameOver,
      didTriggerGameOverThisFrame,
      streak: this.streak,
      bestStreak: this.bestStreak,
      starsEarned: computeStarsEarned(
        this.fruitsCaughtCount,
        this.score,
        this.isLevelComplete
      ),
      achievements: [...this.unlockedAchievementsList],
      newlyUnlockedAchievements: newlyUnlocked,
      feedbackMessage: this.feedbackMessage,
      feedbackTone: this.feedbackTone,
      elapsedActiveMs: this.elapsedActiveMs,
      timeRemainingMs,
      isLevelComplete: this.isLevelComplete,
      didCatchFreshThisFrame,
      didCatchRottenThisFrame,
      didCompleteLevelThisFrame,
      didCatchThisFrame: didCatchFreshThisFrame || didCatchRottenThisFrame,
    };
  }
}

// ============================================================================
// PHASE 6 — SESSION RESULTS, COP TRAJECTORY RECORDING & DATA INTEGRITY
// ============================================================================

export interface RecordedFruitCatcherCopPoint {
  timestampMs: number;
  copX: number;
  copY: number;
  copXMm: number | null;
  copYMm: number | null;
}

export interface FruitCatcherCopTrajectoryStats {
  sampleCount: number;
  hasValidTrajectory: boolean;
  minCopX: number | null;
  maxCopX: number | null;
  minCopXMm: number | null;
  maxCopXMm: number | null;
  lateralSpanMm: number | null;
}

export type FruitCatcherSessionOutcome =
  | "completed"
  | "failed-bombs"
  | "ended-early";

export interface FruitCatcherSessionSummary {
  sessionId: string;
  difficulty: FruitCatcherDifficulty;
  difficultyLabel: string;
  sessionStatus: FruitCatcherSessionOutcome;
  isFailed: boolean;
  isCompletedNormally: boolean;
  failureReason: string | null;
  /** Actual total score (null if no valid gameplay activity occurred -> renders "--"). */
  totalScore: number | null;
  /** Number of healthy (fresh) fruits caught. */
  healthyFruitsCaught: number;
  /** Number of healthy (fresh) fruits missed. */
  healthyFruitsMissed: number;
  /** Number of bombs caught (kept in sync with rottenFruitsCaught for compatibility). */
  bombsHitCount: number;
  maxBombHits: number;
  /** Number of bombs caught. */
  rottenFruitsCaught: number;
  /** Number of bombs safely avoided. */
  rottenFruitsAvoided: number;
  /** Catch accuracy across resolved healthy fruits (null if 0 resolved -> renders "--"). */
  achievementPercentage: number | null;
  /** Measured session wall duration in ms (null when unavailable -> renders "--"). */
  sessionDurationMs: number | null;
  /** Measured active loaded-board play duration in ms (null when unavailable -> renders "--"). */
  activePlayDurationMs: number | null;
  starsEarned: number;
  bestStreak: number;
  achievements: FruitCatcherAchievement[];
  wasHardwareConnected: boolean;
  copTrajectory: RecordedFruitCatcherCopPoint[];
  trajectoryStats: FruitCatcherCopTrajectoryStats;
  completedAtIso: string;
}

export const DEFAULT_COP_RECORD_MIN_INTERVAL_MS = 50;
export const MAX_RECORDED_COP_POINTS = 4000;

/**
 * Records a genuine Wii Balance Board COP point only when hardware is connected,
 * loaded with active patient weight, and providing finite COP X/Y values.
 * Never fabricates or interpolates missing readings.
 */
export function recordGenuineCopPoint(
  buffer: RecordedFruitCatcherCopPoint[],
  candidate: {
    timestampMs: number;
    isConnected: boolean;
    isActiveControl: boolean;
    copX: number | null | undefined;
    copY: number | null | undefined;
    copXMm?: number | null | undefined;
    copYMm?: number | null | undefined;
  },
  lastRecordedTimestampMs: number,
  minIntervalMs: number = DEFAULT_COP_RECORD_MIN_INTERVAL_MS
): { recorded: boolean; nextLastRecordedTimestampMs: number } {
  if (!candidate.isConnected || !candidate.isActiveControl) {
    return { recorded: false, nextLastRecordedTimestampMs: lastRecordedTimestampMs };
  }

  if (
    typeof candidate.copX !== "number" ||
    !Number.isFinite(candidate.copX) ||
    typeof candidate.copY !== "number" ||
    !Number.isFinite(candidate.copY) ||
    typeof candidate.timestampMs !== "number" ||
    !Number.isFinite(candidate.timestampMs)
  ) {
    return { recorded: false, nextLastRecordedTimestampMs: lastRecordedTimestampMs };
  }

  if (
    lastRecordedTimestampMs > 0 &&
    candidate.timestampMs - lastRecordedTimestampMs < minIntervalMs
  ) {
    return { recorded: false, nextLastRecordedTimestampMs: lastRecordedTimestampMs };
  }

  if (buffer.length >= MAX_RECORDED_COP_POINTS) {
    return { recorded: false, nextLastRecordedTimestampMs: lastRecordedTimestampMs };
  }

  buffer.push({
    timestampMs: candidate.timestampMs,
    copX: Math.max(-1.0, Math.min(1.0, candidate.copX)),
    copY: Math.max(-1.0, Math.min(1.0, candidate.copY)),
    copXMm:
      typeof candidate.copXMm === "number" && Number.isFinite(candidate.copXMm)
        ? candidate.copXMm
        : null,
    copYMm:
      typeof candidate.copYMm === "number" && Number.isFinite(candidate.copYMm)
        ? candidate.copYMm
        : null,
  });

  return { recorded: true, nextLastRecordedTimestampMs: candidate.timestampMs };
}

/**
 * Computes real COP range summary strictly from recorded hardware points.
 * Returns null metrics when fewer than 2 valid samples were captured.
 */
export function computeCopTrajectoryStats(
  points: RecordedFruitCatcherCopPoint[]
): FruitCatcherCopTrajectoryStats {
  const valid = points.filter(
    (p) =>
      typeof p.copX === "number" &&
      Number.isFinite(p.copX) &&
      typeof p.copY === "number" &&
      Number.isFinite(p.copY)
  );

  if (valid.length < 2) {
    return {
      sampleCount: valid.length,
      hasValidTrajectory: false,
      minCopX: null,
      maxCopX: null,
      minCopXMm: null,
      maxCopXMm: null,
      lateralSpanMm: null,
    };
  }

  let minCopX = valid[0].copX;
  let maxCopX = valid[0].copX;
  let minCopXMm: number | null = null;
  let maxCopXMm: number | null = null;

  for (const p of valid) {
    if (p.copX < minCopX) minCopX = p.copX;
    if (p.copX > maxCopX) maxCopX = p.copX;
    if (typeof p.copXMm === "number" && Number.isFinite(p.copXMm)) {
      minCopXMm = minCopXMm === null ? p.copXMm : Math.min(minCopXMm, p.copXMm);
      maxCopXMm = maxCopXMm === null ? p.copXMm : Math.max(maxCopXMm, p.copXMm);
    }
  }

  const lateralSpanMm =
    minCopXMm !== null && maxCopXMm !== null ? Math.max(0, maxCopXMm - minCopXMm) : null;

  return {
    sampleCount: valid.length,
    hasValidTrajectory: true,
    minCopX,
    maxCopX,
    minCopXMm,
    maxCopXMm,
    lateralSpanMm,
  };
}

/**
 * Builds an immutable session results summary strictly from actual gameplay and hardware readings.
 * Uses null for unavailable metrics so the UI displays "--" without fabrication.
 */
export function buildFruitCatcherSessionSummary(params: {
  sessionId: string;
  snapshot: FruitGameStepResult;
  difficulty: FruitCatcherDifficulty;
  wallDurationMs: number | null;
  wasHardwareConnected: boolean;
  copTrajectory: RecordedFruitCatcherCopPoint[];
  completedAtIso?: string;
}): FruitCatcherSessionSummary {
  const {
    sessionId,
    snapshot,
    difficulty,
    wallDurationMs,
    wasHardwareConnected,
    copTrajectory,
    completedAtIso = new Date().toISOString(),
  } = params;

  const isFailed = Boolean(snapshot.isGameOver);
  const isCompletedNormally = !isFailed && Boolean(snapshot.isLevelComplete);
  const sessionStatus: FruitCatcherSessionOutcome = isFailed
    ? "failed-bombs"
    : isCompletedNormally
      ? "completed"
      : "ended-early";

  const healthyCaught = Math.max(0, snapshot.fruitsCaughtCount);
  const healthyMissed = Math.max(0, snapshot.fruitsMissedCount);
  const bombsHitCount = Math.max(0, snapshot.bombsHitCount ?? snapshot.rottenCaughtCount);
  const maxBombHits = Math.max(1, snapshot.maxBombHits ?? MAX_BOMB_HITS);
  const rottenCaught = bombsHitCount;
  const rottenAvoided = Math.max(0, snapshot.rottenAvoidedCount);
  const healthyResolved = healthyCaught + healthyMissed;

  const hasGameplayActivity =
    healthyResolved > 0 ||
    rottenCaught > 0 ||
    rottenAvoided > 0 ||
    snapshot.elapsedActiveMs > 0;

  const achievementPercentage =
    healthyResolved > 0
      ? Math.round((healthyCaught / healthyResolved) * 1000) / 10
      : null;

  const activePlayDurationMs =
    typeof snapshot.elapsedActiveMs === "number" &&
    Number.isFinite(snapshot.elapsedActiveMs) &&
    snapshot.elapsedActiveMs > 0
      ? snapshot.elapsedActiveMs
      : null;

  const sessionDurationMs =
    typeof wallDurationMs === "number" &&
    Number.isFinite(wallDurationMs) &&
    wallDurationMs > 0
      ? wallDurationMs
      : activePlayDurationMs;

  const cleanTrajectory = copTrajectory
    .filter(
      (p) =>
        typeof p.copX === "number" &&
        Number.isFinite(p.copX) &&
        typeof p.copY === "number" &&
        Number.isFinite(p.copY)
    )
    .map((p) => ({ ...p }));

  return {
    sessionId,
    difficulty: normalizeFruitCatcherDifficulty(difficulty),
    difficultyLabel: getDifficultyPreset(difficulty).label,
    sessionStatus,
    isFailed,
    isCompletedNormally,
    failureReason: isFailed ? `Too Many Bombs! (${bombsHitCount}/${maxBombHits})` : null,
    totalScore: hasGameplayActivity ? snapshot.score : null,
    healthyFruitsCaught: healthyCaught,
    healthyFruitsMissed: healthyMissed,
    bombsHitCount,
    maxBombHits,
    rottenFruitsCaught: rottenCaught,
    rottenFruitsAvoided: rottenAvoided,
    achievementPercentage,
    sessionDurationMs,
    activePlayDurationMs,
    starsEarned: snapshot.starsEarned,
    bestStreak: snapshot.bestStreak,
    achievements: snapshot.achievements.map((a) => ({ ...a })),
    wasHardwareConnected,
    copTrajectory: cleanTrajectory,
    trajectoryStats: computeCopTrajectoryStats(cleanTrajectory),
    completedAtIso,
  };
}

export interface SimpleKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Saves an immutable Fruit Catcher session summary (completed, failed, or ended early),
 * deduplicating by sessionId without mutating other exercises' storage.
 */
export function saveFruitCatcherSessionResult(
  summary: FruitCatcherSessionSummary,
  storageOverride?: SimpleKeyValueStorage | null
): boolean {
  try {
    const store =
      storageOverride !== undefined
        ? storageOverride
        : typeof localStorage !== "undefined"
          ? localStorage
          : null;
    if (!store) return false;

    const existing = loadSavedFruitCatcherSessions(store);
    const deduped = existing.filter((item) => item.sessionId !== summary.sessionId);
    const nextList = [summary, ...deduped].slice(0, 50);
    store.setItem(FRUIT_CATCHER_SESSIONS_STORAGE_KEY, JSON.stringify(nextList));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads saved Fruit Catcher session summaries safely from storage.
 */
export function loadSavedFruitCatcherSessions(
  storageOverride?: SimpleKeyValueStorage | null
): FruitCatcherSessionSummary[] {
  try {
    const store =
      storageOverride !== undefined
        ? storageOverride
        : typeof localStorage !== "undefined"
          ? localStorage
          : null;
    if (!store) return [];

    const raw = store.getItem(FRUIT_CATCHER_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FruitCatcherSessionSummary[]) : [];
  } catch {
    return [];
  }
}

/**
 * Formats millisecond durations concisely for Results Dashboard, displaying "--" when unavailable.
 */
export function formatMetricDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) {
    return "--";
  }
  if (ms < 60000) {
    return `${(ms / 1000).toFixed(1)} s`;
  }
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}
