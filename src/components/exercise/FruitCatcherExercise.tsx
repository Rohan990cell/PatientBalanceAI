import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Flame,
  Info,
  Play,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Star,
  Target,
  Timer,
  Trophy,
  Apple,
  Gauge,
  Wind,
  XCircle,
} from "lucide-react";
import { FullScreenGameLayout } from "../layout/FullScreenGameLayout";
import { PatientProfile } from "../../types/patient";
import { useBalanceBoard } from "../../context/HardwareContext";
import { mapCopToBoard } from "../../utils/copMapping";
import {
  BasketControlEngine,
  BasketControlPauseReason,
  DEFAULT_BASKET_NEUTRAL_DEADZONE,
  DEFAULT_BASKET_SENSITIVITY,
  DEFAULT_MAX_BASKET_PERCENT,
  DEFAULT_MIN_BASKET_PERCENT,
  LateralDirectionLabel,
} from "../../utils/fruitCatcherBasket";
import {
  BOMB_SAFETY_REMINDER,
  buildFruitCatcherSessionSummary,
  CANONICAL_DIFFICULTIES,
  DEFAULT_FRUIT_CATCHER_DIFFICULTY,
  DEFAULT_ROTTEN_PENALTY_POINTS,
  DIFFICULTY_SELECTION_CARDS,
  FallingFruit,
  formatMetricDuration,
  FRUIT_CATCHER_DIFFICULTY_CONFIG,
  FruitCatchEffect,
  FruitCatcherAchievement,
  FruitCatcherDifficulty,
  FruitCatcherSessionSummary,
  FruitCatchGameEngine,
  FruitType,
  getDifficultyPreset,
  MAX_BOMB_HITS,
  normalizeFruitCatcherDifficulty,
  RecordedFruitCatcherCopPoint,
  recordGenuineCopPoint,
  saveFruitCatcherSessionResult,
} from "../../utils/fruitCatcherGame";
import { FruitCatcherAudioService } from "../../utils/fruitCatcherAudio";
import {
  OrchardSceneBackdrop,
  preloadOrchardEnvironmentImages,
  WovenOrchardBasket,
} from "./OrchardEnvironment";
import {
  BOMB_HAZARD_VISUAL_SPEC,
  getRealisticFruitDisplaySizePx,
  REALISTIC_FRUIT_VISUAL_SPECS,
} from "../../utils/fruitCatcherVisuals";
import appleFruitImg from "../../assets/fruits/apple.png";
import orangeFruitImg from "../../assets/fruits/orange.png";
import bananaFruitImg from "../../assets/fruits/banana.png";
import strawberryFruitImg from "../../assets/fruits/strawberry.png";
import watermelonFruitImg from "../../assets/fruits/watermelon.png";
import bombHazardImg from "../../assets/hazards/bomb.png";

export interface FruitCatcherExerciseProps {
  patient?: PatientProfile;
  onExit?: () => void;
  onResultFullScreenChange?: (isFullScreen: boolean) => void;
  onNavigateToDashboard?: () => void;
}

/** Colourful SVG fruit-and-basket game icon shared between exercise card and game header. */
export const FruitBasketIcon: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <circle cx="11" cy="11.5" r="5" fill="#EF4444" />
    <ellipse cx="9.4" cy="9.6" rx="1.2" ry="1.8" transform="rotate(-20 9.4 9.6)" fill="#FCA5A5" />
    <path d="M11 6.5C11 5.1 12 4 13.4 3.7" stroke="#78350F" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M12.2 6.2C13.8 4.4 16 4.7 16.5 6.4C15 7.4 13.1 7.2 12.2 6.2Z" fill="#16A34A" />

    <circle cx="20.5" cy="12" r="4.8" fill="#F97316" />
    <ellipse cx="19" cy="10.2" rx="1.1" ry="1.6" transform="rotate(-18 19 10.2)" fill="#FED7AA" />
    <path d="M20.5 7.2C20.7 6 21.4 5.2 22.4 4.8" stroke="#15803D" strokeWidth="1.4" strokeLinecap="round" />

    <circle cx="15.8" cy="12.8" r="3.4" fill="#22C55E" />

    <path
      d="M5 15.5H27L24.2 26.2C23.9 27.3 22.9 28 21.8 28H10.2C9.1 28 8.1 27.3 7.8 26.2L5 15.5Z"
      fill="#D97706"
      stroke="#92400E"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <rect x="3.5" y="13.5" width="25" height="3.4" rx="1.7" fill="#F59E0B" stroke="#92400E" strokeWidth="1.2" />
    <path d="M9.5 19.5H22.5M10.5 23.2H21.5" stroke="#FEF3C7" strokeWidth="1.2" strokeLinecap="round" opacity="0.85" />
    <path d="M13 17L13.5 27.2M19 17L18.5 27.2" stroke="#92400E" strokeWidth="1.1" opacity="0.55" />
  </svg>
);

export type FruitModelKind = FruitType;

const REALISTIC_FRUIT_IMAGE_SRC: Record<FruitModelKind, string> = {
  apple: appleFruitImg,
  orange: orangeFruitImg,
  banana: bananaFruitImg,
  strawberry: strawberryFruitImg,
  watermelon: watermelonFruitImg,
};

/**
 * High-resolution 3D studio-rendered fresh produce sprite with natural depth shadow and
 * subtle non-shifting 3D perspective tumble while falling.
 */
const RealisticFruitModel: React.FC<{
  kind: FruitModelKind;
  size?: number;
  isFalling?: boolean;
  isMotionPaused?: boolean;
  seedPhase?: number;
}> = React.memo(({
  kind,
  size,
  isFalling = false,
  isMotionPaused = false,
  seedPhase = 0,
}) => {
  const spec = REALISTIC_FRUIT_VISUAL_SPECS[kind];
  const resolvedSize = getRealisticFruitDisplaySizePx(kind, size);
  const imgSrc = REALISTIC_FRUIT_IMAGE_SRC[kind];
  const phaseDelaySec = -((seedPhase % 7) * 0.42);

  return (
    <span
      role="img"
      aria-label={spec.ariaLabel}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: `${resolvedSize}px`,
        height: `${resolvedSize}px`,
        transformOrigin: "center center",
        animation: isFalling
          ? "fruit3DFallSway 3.1s ease-in-out infinite"
          : undefined,
        animationDelay: isFalling ? `${phaseDelaySec.toFixed(2)}s` : undefined,
        animationPlayState: isMotionPaused ? "paused" : "running",
        pointerEvents: "none",
        userSelect: "none",
      }}
    >
      <img
        src={imgSrc}
        alt={spec.ariaLabel}
        width={resolvedSize}
        height={resolvedSize}
        draggable={false}
        decoding="async"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
          filter: spec.dropShadowCss,
          pointerEvents: "none",
          userSelect: "none",
        }}
      />
    </span>
  );
});

const BOMB_ANIMATION_KEYFRAMES_CSS = `
  @keyframes bombWarningAuraPulse {
    0%, 100% {
      transform: translate(-50%, -50%) scale(0.95);
      opacity: 0.45;
    }
    50% {
      transform: translate(-50%, -50%) scale(1.06);
      opacity: 0.88;
    }
  }
  @keyframes bombBeaconGlow {
    0%, 100% {
      transform: translate(-50%, -50%) scale(0.86);
      opacity: 0.42;
    }
    45% {
      transform: translate(-50%, -50%) scale(1.18);
      opacity: 1;
    }
  }
  @keyframes bombFuseFlicker {
    0%, 100% {
      transform: translate(-50%, -50%) scale(0.94) rotate(-5deg);
      opacity: 0.92;
    }
    35% {
      transform: translate(-50%, -50%) scale(1.16) rotate(7deg);
      opacity: 1;
    }
    70% {
      transform: translate(-50%, -50%) scale(1.03) rotate(-2deg);
      opacity: 0.88;
    }
  }
  @keyframes bombSparkDriftA {
    0% {
      transform: translate(0px, 0px) scale(0.4);
      opacity: 0;
    }
    15% {
      opacity: 1;
    }
    75% {
      transform: translate(8px, -11px) scale(1);
      opacity: 0.85;
    }
    100% {
      transform: translate(11px, -15px) scale(0.2);
      opacity: 0;
    }
  }
  @keyframes bombSparkDriftB {
    0% {
      transform: translate(0px, 0px) scale(0.4);
      opacity: 0;
    }
    20% {
      opacity: 0.95;
    }
    80% {
      transform: translate(-7px, -10px) scale(0.9);
      opacity: 0.75;
    }
    100% {
      transform: translate(-10px, -14px) scale(0.2);
      opacity: 0;
    }
  }
  @keyframes bombSparkDriftC {
    0% {
      transform: translate(0px, 0px) scale(0.35);
      opacity: 0;
    }
    25% {
      opacity: 0.9;
    }
    80% {
      transform: translate(10px, 3px) scale(0.95);
      opacity: 0.65;
    }
    100% {
      transform: translate(14px, 5px) scale(0.15);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .bomb-fx-anim {
      animation-play-state: paused !important;
    }
  }
`;

export interface RealisticBombModelProps {
  size?: number;
  animated?: boolean;
  isMotionPaused?: boolean;
}

/**
 * Realistic 3D dark cast-iron arcade bomb hazard with riveted armor belt,
 * pulsing red warning beacon, flickering burning rope fuse, and tiny embers.
 */
export const RealisticBombModel: React.FC<RealisticBombModelProps> = React.memo(
  ({
    size = BOMB_HAZARD_VISUAL_SPEC.gameplaySizePx,
    animated,
    isMotionPaused = false,
  }) => {
    const showFx = animated ?? size >= 34;
    const playState = isMotionPaused ? "paused" : "running";

    return (
      <span
        role="img"
        aria-label={BOMB_HAZARD_VISUAL_SPEC.ariaLabel}
        data-testid="realistic-bomb-model"
        style={{
          position: "relative",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: `${size}px`,
          height: `${size}px`,
          pointerEvents: "none",
          userSelect: "none",
        }}
      >
        {/* Subtle crimson hazard backlight halo for high orchard sky & grass contrast */}
        {showFx && (
          <span
            data-testid="bomb-warning-aura"
            className="bomb-fx-anim"
            style={{
              position: "absolute",
              left: "46%",
              top: "61%",
              width: "86%",
              height: "86%",
              borderRadius: "50%",
              background:
                "radial-gradient(circle, rgba(239, 68, 68, 0.38) 0%, rgba(220, 38, 38, 0.16) 52%, rgba(220, 38, 38, 0) 76%)",
              animation: "bombWarningAuraPulse 1.7s ease-in-out infinite",
              animationPlayState: playState,
              pointerEvents: "none",
            }}
          />
        )}

        {/* Photorealistic 3D dark metallic spherical bomb PNG */}
        <img
          src={bombHazardImg}
          alt={BOMB_HAZARD_VISUAL_SPEC.ariaLabel}
          width={size}
          height={size}
          draggable={false}
          decoding="async"
          style={{
            position: "relative",
            width: "100%",
            height: "100%",
            objectFit: "contain",
            display: "block",
            filter: "drop-shadow(0 6px 12px rgba(15, 23, 42, 0.44))",
            pointerEvents: "none",
            userSelect: "none",
          }}
        />

        {/* Animated glowing red indicator warning light anchored on front beacon */}
        {showFx && (
          <span
            data-testid="bomb-warning-beacon"
            className="bomb-fx-anim"
            style={{
              position: "absolute",
              left: "46%",
              top: "47.8%",
              width: "26%",
              height: "26%",
              borderRadius: "50%",
              background:
                "radial-gradient(circle, rgba(255, 238, 238, 0.94) 0%, rgba(239, 68, 68, 0.88) 28%, rgba(220, 38, 38, 0.36) 56%, rgba(220, 38, 38, 0) 78%)",
              mixBlendMode: "screen",
              animation: "bombBeaconGlow 1.35s ease-in-out infinite",
              animationPlayState: playState,
              pointerEvents: "none",
            }}
          />
        )}

        {/* Flickering burning fuse flame + occasional sparks anchored to fuse tip */}
        {showFx && (
          <span
            data-testid="bomb-fuse-flame"
            style={{
              position: "absolute",
              left: "63.5%",
              top: "11.8%",
              width: "36%",
              height: "36%",
              transform: "translate(-50%, -50%)",
              pointerEvents: "none",
            }}
          >
            <svg
              viewBox="0 0 36 36"
              width="100%"
              height="100%"
              className="bomb-fx-anim"
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                overflow: "visible",
                transformOrigin: "center center",
                animation: "bombFuseFlicker 0.56s ease-in-out infinite",
                animationPlayState: playState,
              }}
            >
              <defs>
                <radialGradient id="bombFlameHalo" cx="50%" cy="52%" r="50%">
                  <stop offset="0%" stopColor="#FDE047" stopOpacity="0.95" />
                  <stop offset="42%" stopColor="#F97316" stopOpacity="0.72" />
                  <stop offset="76%" stopColor="#EF4444" stopOpacity="0.30" />
                  <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle cx="18" cy="18" r="16" fill="url(#bombFlameHalo)" />
              <path
                d="M18 4 C22 10, 26 15, 22.5 22 C20.5 25.5, 15.5 25.5, 13.5 22 C10 15.5, 14 10, 18 4 Z"
                fill="#F97316"
                opacity="0.94"
              />
              <path
                d="M18 8.5 C20.5 13, 22.2 16.5, 20 20.5 C19 22.3, 17 22.3, 16 20.5 C13.8 16.5, 15.5 13, 18 8.5 Z"
                fill="#FDE047"
              />
              <circle cx="18" cy="18" r="3" fill="#FFFFFF" />
            </svg>

            <span
              className="bomb-fx-anim"
              style={{
                position: "absolute",
                left: "52%",
                top: "44%",
                width: "3px",
                height: "3px",
                borderRadius: "50%",
                backgroundColor: "#FEF08A",
                boxShadow: "0 0 4px #F97316",
                animation: "bombSparkDriftA 1.05s ease-out infinite",
                animationPlayState: playState,
              }}
            />
            <span
              className="bomb-fx-anim"
              style={{
                position: "absolute",
                left: "45%",
                top: "46%",
                width: "2.5px",
                height: "2.5px",
                borderRadius: "50%",
                backgroundColor: "#FB923C",
                boxShadow: "0 0 3px #EF4444",
                animation: "bombSparkDriftB 1.45s ease-out -0.5s infinite",
                animationPlayState: playState,
              }}
            />
            <span
              className="bomb-fx-anim"
              style={{
                position: "absolute",
                left: "56%",
                top: "52%",
                width: "2px",
                height: "2px",
                borderRadius: "50%",
                backgroundColor: "#FFFFFF",
                boxShadow: "0 0 4px #FDE047",
                animation: "bombSparkDriftC 1.85s ease-out -1.1s infinite",
                animationPlayState: playState,
              }}
            />
          </span>
        )}
      </span>
    );
  }
);

/** Backward-compatible export preserving existing references to the upgraded 3D bomb hazard model. */
export const CartoonBombSprite = RealisticBombModel;

function formatTimerMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Realistic braided wicker harvest basket preserving exact 156x74 hitbox dimensions. */
const OrchardCatchBasket: React.FC = () => <WovenOrchardBasket />;

export const FruitCatcherExercise: React.FC<FruitCatcherExerciseProps> = ({
  patient,
  onExit,
  onResultFullScreenChange,
  onNavigateToDashboard,
}) => {
  const { status, reading, scanAndConnect } = useBalanceBoard();
  // Strictly require physical Wii Balance Board connection (never use simulated data)
  const isConnected = Boolean(status.isConnected);

  const [isGameStarted, setIsGameStarted] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isSoundEnabled, setIsSoundEnabled] = useState<boolean>(true);
  const [isAmbienceEnabled, setIsAmbienceEnabled] = useState<boolean>(true);
  const [difficulty, setDifficulty] = useState<FruitCatcherDifficulty>(
    DEFAULT_FRUIT_CATCHER_DIFFICULTY
  );
  const [sensitivity, setSensitivity] = useState<number>(DEFAULT_BASKET_SENSITIVITY);
  const [neutralDeadzone, setNeutralDeadzone] = useState<number>(DEFAULT_BASKET_NEUTRAL_DEADZONE);
  const [fallSpeedMultiplier, setFallSpeedMultiplier] = useState<number>(
    FRUIT_CATCHER_DIFFICULTY_CONFIG[DEFAULT_FRUIT_CATCHER_DIFFICULTY].fallSpeedMultiplier
  );
  const [rottenPenaltyPoints, setRottenPenaltyPoints] = useState<number>(
    DEFAULT_ROTTEN_PENALTY_POINTS
  );

  // Live Score, Rewards, Bombs Hit, Timer & Fruit Catch States
  const [score, setScore] = useState<number>(0);
  const [fruitsCaughtCount, setFruitsCaughtCount] = useState<number>(0);
  const [rottenAvoidedCount, setRottenAvoidedCount] = useState<number>(0);
  const [bombsHitCount, setBombsHitCount] = useState<number>(0);
  const [isGameOver, setIsGameOver] = useState<boolean>(false);
  const [streak, setStreak] = useState<number>(0);
  const [bestStreak, setBestStreak] = useState<number>(0);
  const [starsEarned, setStarsEarned] = useState<number>(0);
  const [timeRemainingMs, setTimeRemainingMs] = useState<number>(
    FRUIT_CATCHER_DIFFICULTY_CONFIG[DEFAULT_FRUIT_CATCHER_DIFFICULTY].roundDurationMs
  );
  const [isLevelComplete, setIsLevelComplete] = useState<boolean>(false);
  const [showResultsDashboard, setShowResultsDashboard] = useState<boolean>(false);
  const [completedSessionSummary, setCompletedSessionSummary] =
    useState<FruitCatcherSessionSummary | null>(null);
  const [achievements, setAchievements] = useState<FruitCatcherAchievement[]>([]);
  const [achievementToast, setAchievementToast] = useState<FruitCatcherAchievement | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    message: string;
    tone: "positive" | "warning" | "neutral";
  } | null>(null);
  const [activeFruits, setActiveFruits] = useState<FallingFruit[]>([]);
  const [catchEffects, setCatchEffects] = useState<FruitCatchEffect[]>([]);
  const [basketCatchPulseKey, setBasketCatchPulseKey] = useState<number>(0);

  // Throttled live telemetry state for crisp HUD readout (~10 Hz + immediate status transitions)
  const [basketTelemetry, setBasketTelemetry] = useState<{
    positionPercent: number;
    isActiveControl: boolean;
    pauseReason: BasketControlPauseReason;
    validCopX: number | null;
    validCopXMm: number | null;
    direction: LateralDirectionLabel | null;
  }>({
    positionPercent: 50.0,
    isActiveControl: false,
    pauseReason: isConnected ? "unloaded" : "disconnected",
    validCopX: null,
    validCopXMm: null,
    direction: null,
  });

  const arenaRef = useRef<HTMLDivElement | null>(null);
  const basketWrapperRef = useRef<HTMLDivElement | null>(null);
  const fruitElRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const audioRef = useRef<FruitCatcherAudioService>(new FruitCatcherAudioService(false));
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Per-session genuine COP trajectory & wall-clock timing refs (strictly reset between sessions)
  const recordedCopTrajectoryRef = useRef<RecordedFruitCatcherCopPoint[]>([]);
  const lastTrajectoryRecordMsRef = useRef<number>(0);
  const sessionStartWallMsRef = useRef<number | null>(null);
  const sessionSeqRef = useRef<number>(1);
  const sessionIdRef = useRef<string>(`fruit_catcher_${Date.now()}_1`);

  const basketEngineRef = useRef<BasketControlEngine>(
    new BasketControlEngine({
      sensitivity: DEFAULT_BASKET_SENSITIVITY,
      neutralDeadzone: DEFAULT_BASKET_NEUTRAL_DEADZONE,
    })
  );
  const gameEngineRef = useRef<FruitCatchGameEngine>(
    (() => {
      const preset = FRUIT_CATCHER_DIFFICULTY_CONFIG[DEFAULT_FRUIT_CATCHER_DIFFICULTY];
      return new FruitCatchGameEngine({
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
        rottenPenaltyPoints: DEFAULT_ROTTEN_PENALTY_POINTS,
      });
    })()
  );

  // Sync audio mute & independent wind ambience toggle + lifecycle cleanup on unmount
  useEffect(() => {
    audioRef.current.setMuted(!isSoundEnabled);
  }, [isSoundEnabled]);

  useEffect(() => {
    audioRef.current.setAmbienceEnabled(isAmbienceEnabled);
  }, [isAmbienceEnabled]);

  useEffect(() => {
    const shouldPlayWind =
      isGameStarted &&
      !isPaused &&
      !isLevelComplete &&
      !isGameOver &&
      !showResultsDashboard;
    audioRef.current.setAmbienceActive(shouldPlayWind);
  }, [isGameStarted, isPaused, isLevelComplete, isGameOver, showResultsDashboard]);

  // Keep sidebar/header hidden for the full lifetime of Fruit Catcher & warm orchard image cache
  useEffect(() => {
    onResultFullScreenChange?.(true);
    preloadOrchardEnvironmentImages([...Object.values(REALISTIC_FRUIT_IMAGE_SRC), bombHazardImg]);
  }, [onResultFullScreenChange]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio.dispose();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      onResultFullScreenChange?.(false);
    };
  }, [onResultFullScreenChange]);

  // Latest sensor & gameplay refs for continuous 60fps requestAnimationFrame loop
  const readingRef = useRef(reading);
  readingRef.current = reading;
  const isConnectedRef = useRef(isConnected);
  isConnectedRef.current = isConnected;
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;
  const isGameStartedRef = useRef(isGameStarted);
  isGameStartedRef.current = isGameStarted;
  const difficultyRef = useRef(difficulty);
  difficultyRef.current = difficulty;
  const showResultsDashboardRef = useRef(showResultsDashboard);
  showResultsDashboardRef.current = showResultsDashboard;
  const lastUiSyncMsRef = useRef<number>(0);
  const lastTelemetrySigRef = useRef<string>("");
  const lastPauseReasonRef = useRef<BasketControlPauseReason>("disconnected");
  const lastActiveControlRef = useRef<boolean>(false);
  const lastFruitIdsSignatureRef = useRef<string>("");
  const lastEffectIdsSignatureRef = useRef<string>("");
  const lastScoreRef = useRef<number>(0);
  const lastCaughtRef = useRef<number>(0);
  const lastBombsHitRef = useRef<number>(0);
  const lastStreakRef = useRef<number>(0);
  const lastStarsRef = useRef<number>(0);
  const lastSecondsDisplayRef = useRef<number>(
    Math.ceil(
      FRUIT_CATCHER_DIFFICULTY_CONFIG[DEFAULT_FRUIT_CATCHER_DIFFICULTY].roundDurationMs / 1000
    )
  );
  const lastLevelCompleteRef = useRef<boolean>(false);
  const lastGameOverRef = useRef<boolean>(false);

  // Keep engine sensitivity & deadzone synced with user controls
  useEffect(() => {
    basketEngineRef.current.updateConfig({
      sensitivity,
      neutralDeadzone,
    });
  }, [sensitivity, neutralDeadzone]);

  // Keep falling speed multiplier & rotten penalty synced with user controls
  useEffect(() => {
    gameEngineRef.current.updateConfig({
      fallSpeedMultiplier,
      rottenPenaltyPoints,
    });
  }, [fallSpeedMultiplier, rottenPenaltyPoints]);

  // Measure arena dimensions so basket and fruits stay inside boundaries and hitboxes match visuals
  useEffect(() => {
    const arenaEl = arenaRef.current;
    if (!arenaEl) return;

    const updateBounds = () => {
      const width = arenaEl.clientWidth;
      const height = arenaEl.clientHeight;
      if (width > 120) {
        // Basket width is 156px (half = 78px) + 12px visual safety margin
        const marginPct = Math.max(6.0, Math.min(24.0, (90.0 / width) * 100.0));
        basketEngineRef.current.updateConfig({
          minBoundaryPercent: marginPct,
          maxBoundaryPercent: 100.0 - marginPct,
        });

        const catchHalfPct = Math.max(4.5, Math.min(18.0, (68.0 / width) * 100.0));
        const topPct = height > 120 ? Math.max(70.0, ((height - 78.0) / height) * 100.0) : 84.5;
        const bottomPct = height > 120 ? Math.min(98.0, ((height - 32.0) / height) * 100.0) : 93.5;

        gameEngineRef.current.updateConfig({
          minSpawnXPercent: marginPct + 1.5,
          maxSpawnXPercent: 100.0 - marginPct - 1.5,
          basketHalfWidthPercent: catchHalfPct,
          basketTopYPercent: topPct,
          basketBottomYPercent: bottomPct,
        });
      } else {
        basketEngineRef.current.updateConfig({
          minBoundaryPercent: DEFAULT_MIN_BASKET_PERCENT,
          maxBoundaryPercent: DEFAULT_MAX_BASKET_PERCENT,
        });
      }
    };

    updateBounds();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateBounds);
      observer.observe(arenaEl);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", updateBounds);
    return () => window.removeEventListener("resize", updateBounds);
  }, [isGameStarted, showResultsDashboard]);

  // Unified 60 FPS game, rewards, audio, COP trajectory recording & real-time basket loop
  useEffect(() => {
    let rafId: number | null = null;

    const tick = () => {
      const now = performance.now();
      const currentReading = readingRef.current;

      // 1. Update smooth real COP basket position (halt immediately on pause, results, completion, or Game Over)
      const snap = basketEngineRef.current.update(
        {
          copX: currentReading?.copX,
          copXMm: currentReading?.copXMm,
          totalWeight: currentReading?.totalWeight,
          isConnected: isConnectedRef.current,
        },
        now,
        isPausedRef.current ||
          showResultsDashboardRef.current ||
          lastGameOverRef.current ||
          lastLevelCompleteRef.current
      );

      if (basketWrapperRef.current) {
        basketWrapperRef.current.style.left = `${snap.positionPercent.toFixed(3)}%`;
      }

      // 2. Step falling fruits, bombs, rewards & countdown (strictly paused on disconnect/unloaded/paused/results/Game Over)
      const isFruitMotionBlocked =
        !isGameStartedRef.current ||
        isPausedRef.current ||
        showResultsDashboardRef.current ||
        lastGameOverRef.current ||
        lastLevelCompleteRef.current ||
        !snap.isActiveControl;
      const gameRes = gameEngineRef.current.step(
        now,
        snap.positionPercent,
        isFruitMotionBlocked
      );

      // 3. Record genuine Wii Balance Board COP trajectory point during active gameplay
      if (
        isGameStartedRef.current &&
        !isPausedRef.current &&
        !lastGameOverRef.current &&
        !lastLevelCompleteRef.current &&
        !showResultsDashboardRef.current
      ) {
        const rec = recordGenuineCopPoint(
          recordedCopTrajectoryRef.current,
          {
            timestampMs: now,
            isConnected: isConnectedRef.current,
            isActiveControl: snap.isActiveControl,
            copX: currentReading?.copX,
            copY: currentReading?.copY,
            copXMm: currentReading?.copXMm,
            copYMm: currentReading?.copYMm,
          },
          lastTrajectoryRecordMsRef.current
        );
        if (rec.recorded) {
          lastTrajectoryRecordMsRef.current = rec.nextLastRecordedTimestampMs;
        }
      }

      // Update active fruit DOM transforms directly at 60fps
      for (const fruit of gameRes.fruits) {
        const el = fruitElRefs.current.get(fruit.id);
        if (el) {
          el.style.left = `${fruit.xPercent.toFixed(3)}%`;
          el.style.top = `${fruit.yPercent.toFixed(3)}%`;
          el.style.transform = `translate(-50%, -50%) rotate(${fruit.rotationDeg.toFixed(1)}deg)`;
        }
      }

      // Sync React DOM list ONLY when fruits are spawned, caught, or leave screen
      const fruitSig = gameRes.fruits.map((f) => f.id).join(",");
      if (fruitSig !== lastFruitIdsSignatureRef.current) {
        lastFruitIdsSignatureRef.current = fruitSig;
        setActiveFruits(gameRes.fruits);
      }

      const effectSig = gameRes.effects.map((e) => e.id).join(",");
      if (effectSig !== lastEffectIdsSignatureRef.current) {
        lastEffectIdsSignatureRef.current = effectSig;
        setCatchEffects(gameRes.effects);
      }

      // Audio cues & immediate HUD rewards / bomb-strike updates
      if (gameRes.didCatchFreshThisFrame) {
        audioRef.current.playFruitCatch(gameRes.streak);
        setBasketCatchPulseKey((k) => k + 1);
      }
      if (gameRes.didCatchRottenThisFrame && !gameRes.didTriggerGameOverThisFrame) {
        audioRef.current.playRottenWarning();
      }
      if (gameRes.didCatchThisFrame && gameRes.feedbackMessage) {
        setFeedbackBanner({ message: gameRes.feedbackMessage, tone: gameRes.feedbackTone });
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = setTimeout(() => {
          setFeedbackBanner(null);
        }, 1800);
      }
      if (gameRes.newlyUnlockedAchievements.length > 0) {
        audioRef.current.playAchievementSparkle();
        const latest = gameRes.newlyUnlockedAchievements[gameRes.newlyUnlockedAchievements.length - 1];
        setAchievements(gameRes.achievements);
        setAchievementToast(latest);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => {
          setAchievementToast(null);
        }, 2800);
      }

      if (gameRes.score !== lastScoreRef.current) {
        lastScoreRef.current = gameRes.score;
        setScore(gameRes.score);
      }
      if (gameRes.fruitsCaughtCount !== lastCaughtRef.current) {
        lastCaughtRef.current = gameRes.fruitsCaughtCount;
        setFruitsCaughtCount(gameRes.fruitsCaughtCount);
      }
      if (gameRes.bombsHitCount !== lastBombsHitRef.current) {
        lastBombsHitRef.current = gameRes.bombsHitCount;
        setBombsHitCount(gameRes.bombsHitCount);
      }
      if (gameRes.streak !== lastStreakRef.current) {
        lastStreakRef.current = gameRes.streak;
        setStreak(gameRes.streak);
        setBestStreak(gameRes.bestStreak);
      }
      if (gameRes.starsEarned !== lastStarsRef.current) {
        lastStarsRef.current = gameRes.starsEarned;
        setStarsEarned(gameRes.starsEarned);
      }

      const secRemaining = Math.ceil(gameRes.timeRemainingMs / 1000);
      if (secRemaining !== lastSecondsDisplayRef.current) {
        lastSecondsDisplayRef.current = secRemaining;
        setTimeRemainingMs(gameRes.timeRemainingMs);
      }

      // Three-Strike Bomb Failure -> Immediately halt gameplay & save actual failed session results
      if (gameRes.isGameOver && !lastGameOverRef.current) {
        lastGameOverRef.current = true;
        lastLevelCompleteRef.current = false;
        audioRef.current.playGameOverBomb();

        setIsGameOver(true);
        setIsLevelComplete(false);
        setBombsHitCount(gameRes.bombsHitCount);
        setScore(gameRes.score);
        setFruitsCaughtCount(gameRes.fruitsCaughtCount);
        setRottenAvoidedCount(gameRes.rottenAvoidedCount);
        setAchievements(gameRes.achievements);
        setBestStreak(gameRes.bestStreak);
        setStarsEarned(gameRes.starsEarned);
        setTimeRemainingMs(gameRes.timeRemainingMs);

        const wallDurationMs =
          sessionStartWallMsRef.current !== null
            ? Math.max(0, Date.now() - sessionStartWallMsRef.current)
            : null;
        const failedSummary = buildFruitCatcherSessionSummary({
          sessionId: sessionIdRef.current,
          snapshot: gameRes,
          difficulty: difficultyRef.current,
          wallDurationMs,
          wasHardwareConnected: isConnectedRef.current,
          copTrajectory: recordedCopTrajectoryRef.current,
        });
        saveFruitCatcherSessionResult(failedSummary);
        setCompletedSessionSummary(failedSummary);
      } else if (
        gameRes.isLevelComplete &&
        !lastLevelCompleteRef.current &&
        !lastGameOverRef.current
      ) {
        lastLevelCompleteRef.current = true;
        audioRef.current.playLevelComplete();
        setIsLevelComplete(true);
        setRottenAvoidedCount(gameRes.rottenAvoidedCount);
        setAchievements(gameRes.achievements);
        setBestStreak(gameRes.bestStreak);
        setStarsEarned(gameRes.starsEarned);

        const wallDurationMs =
          sessionStartWallMsRef.current !== null
            ? Math.max(0, Date.now() - sessionStartWallMsRef.current)
            : null;
        const finishedSummary = buildFruitCatcherSessionSummary({
          sessionId: sessionIdRef.current,
          snapshot: gameRes,
          difficulty: difficultyRef.current,
          wallDurationMs,
          wasHardwareConnected: isConnectedRef.current,
          copTrajectory: recordedCopTrajectoryRef.current,
        });
        saveFruitCatcherSessionResult(finishedSummary);
        setCompletedSessionSummary(finishedSummary);
      }

      // Throttled live COP telemetry readout sync
      const statusChanged =
        snap.pauseReason !== lastPauseReasonRef.current ||
        snap.isActiveControl !== lastActiveControlRef.current;

      if (statusChanged || now - lastUiSyncMsRef.current >= 90) {
        lastUiSyncMsRef.current = now;
        lastPauseReasonRef.current = snap.pauseReason;
        lastActiveControlRef.current = snap.isActiveControl;
        const nextTelemetrySig = [
          snap.isActiveControl ? 1 : 0,
          snap.pauseReason ?? "",
          snap.direction ?? "",
          snap.validCopX !== null ? snap.validCopX.toFixed(2) : "n",
          snap.validCopXMm !== null ? snap.validCopXMm.toFixed(0) : "n",
          snap.positionPercent.toFixed(1),
        ].join("|");
        if (nextTelemetrySig !== lastTelemetrySigRef.current) {
          lastTelemetrySigRef.current = nextTelemetrySig;
          setBasketTelemetry({
            positionPercent: snap.positionPercent,
            isActiveControl: snap.isActiveControl,
            pauseReason: snap.pauseReason,
            validCopX: snap.validCopX,
            validCopXMm: snap.validCopXMm,
            direction: snap.direction,
          });
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  /**
   * Resets all game, basket, trajectory, and results state cleanly so nothing carries over between sessions.
   */
  const resetRoundState = (targetDiff: FruitCatcherDifficulty) => {
    const preset = getDifficultyPreset(targetDiff);
    gameEngineRef.current.applyDifficultyPreset(preset.id);
    gameEngineRef.current.updateConfig({ rottenPenaltyPoints });
    gameEngineRef.current.reset();
    basketEngineRef.current.reset();

    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }

    fruitElRefs.current.clear();
    recordedCopTrajectoryRef.current = [];
    lastTrajectoryRecordMsRef.current = 0;
    sessionSeqRef.current += 1;
    sessionIdRef.current = `fruit_catcher_${Date.now()}_${sessionSeqRef.current}`;
    sessionStartWallMsRef.current = null;

    lastFruitIdsSignatureRef.current = "";
    lastEffectIdsSignatureRef.current = "";
    lastScoreRef.current = 0;
    lastCaughtRef.current = 0;
    lastBombsHitRef.current = 0;
    lastStreakRef.current = 0;
    lastStarsRef.current = 0;
    lastSecondsDisplayRef.current = Math.ceil(preset.roundDurationMs / 1000);
    lastLevelCompleteRef.current = false;
    lastGameOverRef.current = false;

    setScore(0);
    setFruitsCaughtCount(0);
    setRottenAvoidedCount(0);
    setBombsHitCount(0);
    setIsGameOver(false);
    setStreak(0);
    setBestStreak(0);
    setStarsEarned(0);
    setTimeRemainingMs(preset.roundDurationMs);
    setIsLevelComplete(false);
    setShowResultsDashboard(false);
    setCompletedSessionSummary(null);
    setAchievements([]);
    setAchievementToast(null);
    setFeedbackBanner(null);
    setActiveFruits([]);
    setCatchEffects([]);
    setBasketCatchPulseKey(0);
  };

  const handleStartGame = () => {
    audioRef.current.getContext();
    resetRoundState(difficulty);
    sessionStartWallMsRef.current = Date.now();
    setIsPaused(false);
    setIsGameStarted(true);
  };

  const handleRestartGame = () => {
    audioRef.current.getContext();
    resetRoundState(difficulty);
    sessionStartWallMsRef.current = Date.now();
    setIsPaused(false);
    setIsGameStarted(true);
  };

  const handleSelectDifficulty = (nextDiff: FruitCatcherDifficulty) => {
    // Strictly prevent changing difficulty while an active session is running
    if (isGameStarted) {
      return;
    }
    const preset = getDifficultyPreset(nextDiff);
    setDifficulty(preset.id);
    setFallSpeedMultiplier(preset.fallSpeedMultiplier);
    resetRoundState(preset.id);
  };

  const handleReturnToDifficultySelection = () => {
    const preset = getDifficultyPreset(difficulty);
    setIsPaused(false);
    setIsGameStarted(false);
    setFallSpeedMultiplier(preset.fallSpeedMultiplier);
    resetRoundState(preset.id);
  };

  const handleAdvanceNextLevel = () => {
    const currentNorm = normalizeFruitCatcherDifficulty(difficulty);
    const nextDiff: FruitCatcherDifficulty =
      currentNorm === "easy"
        ? "moderate"
        : currentNorm === "moderate"
          ? "hard"
          : "hard";
    const preset = getDifficultyPreset(nextDiff);
    audioRef.current.getContext();
    setDifficulty(preset.id);
    setFallSpeedMultiplier(preset.fallSpeedMultiplier);
    resetRoundState(preset.id);
    sessionStartWallMsRef.current = Date.now();
    setIsPaused(false);
    setIsGameStarted(true);
  };

  const handleFinishAndShowResults = () => {
    const existing = completedSessionSummary;
    if (existing && (lastGameOverRef.current || lastLevelCompleteRef.current)) {
      saveFruitCatcherSessionResult(existing);
      setIsPaused(true);
      setShowResultsDashboard(true);
      onResultFullScreenChange?.(true);
      return;
    }
    const snapshot = gameEngineRef.current.getSnapshot();
    const wallDurationMs =
      sessionStartWallMsRef.current !== null
        ? Math.max(0, Date.now() - sessionStartWallMsRef.current)
        : null;
    const summary = buildFruitCatcherSessionSummary({
      sessionId: sessionIdRef.current,
      snapshot,
      difficulty,
      wallDurationMs,
      wasHardwareConnected: isConnectedRef.current,
      copTrajectory: recordedCopTrajectoryRef.current,
    });
    saveFruitCatcherSessionResult(summary);
    setCompletedSessionSummary(summary);
    setIsPaused(true);
    setShowResultsDashboard(true);
    onResultFullScreenChange?.(true);
  };

  const handleBack = () => {
    audioRef.current.dispose();
    onResultFullScreenChange?.(false);
    onExit?.();
  };

  void onNavigateToDashboard;

  // ===========================================================================
  // DEDICATED SESSION RESULTS DASHBOARD SCREEN (PHASE 6)
  // ===========================================================================
  if (showResultsDashboard && completedSessionSummary) {
    const {
      difficultyLabel,
      isFailed,
      isCompletedNormally,
      totalScore,
      healthyFruitsCaught,
      healthyFruitsMissed,
      bombsHitCount: finalBombsHit,
      maxBombHits: finalMaxBombHits,
      rottenFruitsCaught,
      rottenFruitsAvoided,
      achievementPercentage,
      sessionDurationMs,
      activePlayDurationMs,
      starsEarned: finalStars,
      bestStreak: finalBestStreak,
      achievements: unlockedAchievements,
      wasHardwareConnected,
      copTrajectory,
      trajectoryStats,
    } = completedSessionSummary;

    const totalHealthyResolved = healthyFruitsCaught + healthyFruitsMissed;
    const trajectorySvgPoints =
      trajectoryStats.hasValidTrajectory && copTrajectory.length >= 2
        ? copTrajectory
            .map((pt) => {
              const coords = mapCopToBoard(pt.copX, pt.copY);
              return `${coords.xPercent.toFixed(2)},${coords.yPercent.toFixed(2)}`;
            })
            .join(" ")
        : "";

    const firstTrajectoryPoint =
      copTrajectory.length > 0 ? mapCopToBoard(copTrajectory[0].copX, copTrajectory[0].copY) : null;
    const lastTrajectoryPoint =
      copTrajectory.length > 1
        ? mapCopToBoard(
            copTrajectory[copTrajectory.length - 1].copX,
            copTrajectory[copTrajectory.length - 1].copY
          )
        : null;

    return (
      <FullScreenGameLayout
        title="Fruit Catcher — Results"
        subtitle={patient ? `${patient.fullName} • Session Summary` : "Session Summary"}
        icon={<FruitBasketIcon size={22} />}
        accentBorderColor="#FED7AA"
        viewportBg="linear-gradient(180deg, #FFF7ED 0%, #F0FDF4 100%)"
        boardConnected={isConnected}
        boardScanning={status.isScanning}
        onConnectBoard={() => scanAndConnect()}
        showSoundButton={false}
        showPauseButton={false}
        onBackToExercises={handleBack}
        onExit={handleBack}
        scrollableContent={true}
        contentPadding="18px 24px 36px 24px"
        extraHeaderActions={
          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              onClick={handleReturnToDifficultySelection}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                fontSize: "0.8125rem",
                fontWeight: 700,
                background: "#F8FAFC",
                color: "#334155",
                borderRadius: "10px",
                border: "1px solid #CBD5E1",
                cursor: "pointer",
              }}
            >
              <SlidersHorizontal size={14} />
              <span>Change Difficulty</span>
            </button>
            <button
              type="button"
              onClick={handleRestartGame}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 14px",
                fontSize: "0.8125rem",
                fontWeight: 800,
                background: "linear-gradient(135deg, #EA580C 0%, #16A34A 100%)",
                color: "#FFFFFF",
                borderRadius: "10px",
                border: "none",
                cursor: "pointer",
              }}
            >
              <RotateCcw size={14} />
              <span>Play Again</span>
            </button>
          </div>
        }
      >
        <div
          style={{
            maxWidth: "1240px",
            width: "100%",
            margin: "0 auto",
            display: "flex",
            flexDirection: "column",
            gap: "20px",
          }}
        >

        {/* 2. Hero Results Header Banner */}
        <div
          className="medical-card"
          style={{
            padding: "24px 28px",
            borderRadius: "20px",
            border: isFailed ? "1.5px solid #FCA5A5" : "1.5px solid #FED7AA",
            background: isFailed
              ? "linear-gradient(135deg, #FFFFFF 0%, #FEF2F2 60%, #FFF7ED 100%)"
              : "linear-gradient(135deg, #FFFFFF 0%, #FFF7ED 50%, #F0FDF4 100%)",
            boxShadow: isFailed
              ? "0 6px 20px -3px rgba(220, 38, 38, 0.1)"
              : "0 6px 20px -3px rgba(234, 88, 12, 0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "20px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "16px",
                background: isFailed
                  ? "linear-gradient(135deg, #FEE2E2 0%, #FECACA 100%)"
                  : "linear-gradient(135deg, #FFEDD5 0%, #DCFCE7 100%)",
                border: isFailed ? "1.5px solid #EF4444" : "1.5px solid #FDBA74",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {isFailed ? <CartoonBombSprite size={38} /> : <FruitBasketIcon size={34} />}
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <h1
                  style={{
                    fontSize: "1.45rem",
                    fontWeight: 900,
                    color: "#0F172A",
                    margin: 0,
                  }}
                >
                  {isFailed ? "Fruit Catcher — Game Over: Too Many Bombs!" : "Fruit Catcher — Session Results"}
                </h1>
                <span
                  style={{
                    fontSize: "0.75rem",
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                    color: "#9A3412",
                    background: "#FFEDD5",
                    padding: "3px 10px",
                    borderRadius: "6px",
                  }}
                >
                  {difficultyLabel} Level
                </span>
                <span
                  style={{
                    fontSize: "0.75rem",
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                    color: isFailed ? "#991B1B" : isCompletedNormally ? "#065F46" : "#475569",
                    background: isFailed ? "#FEE2E2" : isCompletedNormally ? "#D1FAE5" : "#E2E8F0",
                    padding: "3px 10px",
                    borderRadius: "6px",
                  }}
                >
                  {isFailed
                    ? `Failed (${finalBombsHit}/${finalMaxBombHits} Bombs) • Not Completed`
                    : isCompletedNormally
                      ? "Completed Normally"
                      : "Ended Early"}
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  flexWrap: "wrap",
                  marginTop: "6px",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                  {[1, 2, 3].map((idx) => (
                    <Star
                      key={idx}
                      size={16}
                      fill={idx <= finalStars ? "#FACC15" : "#E2E8F0"}
                      color={idx <= finalStars ? "#D97706" : "#CBD5E1"}
                    />
                  ))}
                </span>
                <span style={{ fontSize: "0.8125rem", fontWeight: 600, color: "#475569" }}>
                  {wasHardwareConnected
                    ? "Recorded from real Wii Balance Board COP readings"
                    : "Wii Balance Board not active throughout session"}
                </span>
              </div>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "14px",
              padding: "12px 18px",
              background: "#FFFFFF",
              borderRadius: "14px",
              border: "1.5px solid #86EFAC",
              boxShadow: "0 2px 8px rgba(0, 0, 0, 0.04)",
            }}
          >
            <div style={{ textAlign: "right" }}>
              <div
                style={{
                  fontSize: "0.6875rem",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  color: "#64748B",
                  letterSpacing: "0.05em",
                }}
              >
                Achievement %
              </div>
              <div style={{ fontSize: "1.75rem", fontWeight: 900, color: "#15803D", lineHeight: 1.1 }}>
                {achievementPercentage !== null
                  ? `${achievementPercentage.toFixed(achievementPercentage % 1 === 0 ? 0 : 1)}%`
                  : "--"}
              </div>
            </div>
            <div
              style={{
                width: "50px",
                height: "50px",
                borderRadius: "50%",
                background: "#F0FDF4",
                border: "3px solid #16A34A",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "0.8125rem",
                fontWeight: 900,
                color: "#15803D",
              }}
            >
              {totalHealthyResolved > 0 ? `${healthyFruitsCaught}/${totalHealthyResolved}` : "--"}
            </div>
          </div>
        </div>

        {/* 3. Required Session Metrics Grid (Displays "--" for unavailable data) */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "12px",
          }}
        >
          {/* Total Score */}
          <div
            className="medical-card"
            style={{
              padding: "16px 18px",
              backgroundColor: "#FFFFFF",
              borderRadius: "16px",
              border: "1px solid #FDE68A",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#92400E" }}>
                Total Score
              </span>
              <Trophy size={16} color="#D97706" />
            </div>
            <div style={{ fontSize: "1.75rem", fontWeight: 900, color: "#78350F", fontFamily: "var(--font-mono, monospace)" }}>
              {totalScore !== null ? totalScore : "--"}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
              {totalScore !== null ? `Best streak: ${finalBestStreak}x` : "No active gameplay scored"}
            </div>
          </div>

          {/* Healthy Fruits Caught */}
          <div
            className="medical-card"
            style={{
              padding: "16px 18px",
              backgroundColor: "#FFFFFF",
              borderRadius: "16px",
              border: "1px solid #BBF7D0",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#166534" }}>
                Healthy Fruits Caught
              </span>
              <CheckCircle2 size={16} color="#16A34A" />
            </div>
            <div style={{ fontSize: "1.75rem", fontWeight: 900, color: "#15803D", fontFamily: "var(--font-mono, monospace)" }}>
              {healthyFruitsCaught}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
              Fresh orchard fruits collected
            </div>
          </div>

          {/* Healthy Fruits Missed */}
          <div
            className="medical-card"
            style={{
              padding: "16px 18px",
              backgroundColor: "#FFFFFF",
              borderRadius: "16px",
              border: "1px solid #FECACA",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#991B1B" }}>
                Healthy Fruits Missed
              </span>
              <XCircle size={16} color={healthyFruitsMissed > 0 ? "#DC2626" : "#64748B"} />
            </div>
            <div
              style={{
                fontSize: "1.75rem",
                fontWeight: 900,
                color: healthyFruitsMissed > 0 ? "#DC2626" : "#0F172A",
                fontFamily: "var(--font-mono, monospace)",
              }}
            >
              {healthyFruitsMissed}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
              {healthyFruitsMissed === 0 ? "Zero fresh fruits missed" : "Passed bottom boundary"}
            </div>
          </div>

          {/* Bombs Hit */}
          <div
            className="medical-card"
            style={{
              padding: "16px 18px",
              backgroundColor: "#FFFFFF",
              borderRadius: "16px",
              border: finalBombsHit >= finalMaxBombHits ? "1.5px solid #FCA5A5" : "1px solid #FECACA",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#991B1B" }}>
                Bombs Hit
              </span>
              <CartoonBombSprite size={20} />
            </div>
            <div
              style={{
                fontSize: "1.75rem",
                fontWeight: 900,
                color: rottenFruitsCaught > 0 ? "#DC2626" : "#0F172A",
                fontFamily: "var(--font-mono, monospace)",
              }}
            >
              {rottenFruitsCaught}/{finalMaxBombHits}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
              Dodged safely: {rottenFruitsAvoided}
            </div>
          </div>

          {/* Achievement Percentage */}
          <div
            className="medical-card"
            style={{
              padding: "16px 18px",
              backgroundColor: "#FFFFFF",
              borderRadius: "16px",
              border: "1px solid #A7F3D0",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#065F46" }}>
                Achievement %
              </span>
              <Target size={16} color="#059669" />
            </div>
            <div style={{ fontSize: "1.75rem", fontWeight: 900, color: "#059669", fontFamily: "var(--font-mono, monospace)" }}>
              {achievementPercentage !== null
                ? `${achievementPercentage.toFixed(achievementPercentage % 1 === 0 ? 0 : 1)}%`
                : "--"}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
              {totalHealthyResolved > 0
                ? `${healthyFruitsCaught} of ${totalHealthyResolved} healthy fruits`
                : "Unavailable (no resolved fresh fruit)"}
            </div>
          </div>

          {/* Session Duration */}
          <div
            className="medical-card"
            style={{
              padding: "16px 18px",
              backgroundColor: "#FFFFFF",
              borderRadius: "16px",
              border: "1px solid #BAE6FD",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#075985" }}>
                Session Duration
              </span>
              <Timer size={16} color="#0284C7" />
            </div>
            <div style={{ fontSize: "1.75rem", fontWeight: 900, color: "#0C4A6E", fontFamily: "var(--font-mono, monospace)" }}>
              {formatMetricDuration(sessionDurationMs)}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
              Active board play: {formatMetricDuration(activePlayDurationMs)}
            </div>
          </div>
        </div>

        {/* 4. Actual Recorded COP Trajectory Card */}
        <div
          className="medical-card"
          style={{
            padding: "24px 26px",
            backgroundColor: "#FFFFFF",
            borderRadius: "20px",
            border: "1px solid #E2E8F0",
            boxShadow: "0 4px 16px -2px rgba(15, 23, 42, 0.04)",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "10px",
            }}
          >
            <div>
              <h2 style={{ fontSize: "1.125rem", fontWeight: 800, color: "#0F172A", margin: "0 0 2px 0" }}>
                Recorded Center of Pressure (COP) Trajectory
              </h2>
              <p style={{ fontSize: "0.8125rem", color: "#64748B", margin: 0 }}>
                Samples: {trajectoryStats.hasValidTrajectory ? trajectoryStats.sampleCount : "--"} •{" "}
                Lateral Span:{" "}
                {trajectoryStats.lateralSpanMm !== null
                  ? `${trajectoryStats.lateralSpanMm.toFixed(1)} mm`
                  : "--"}
              </p>
            </div>

            {trajectoryStats.hasValidTrajectory && (
              <div style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "0.75rem" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontWeight: 700, color: "#334155" }}>
                  <span style={{ width: "14px", height: "3px", background: "#0D9488", borderRadius: "2px" }} />
                  COP Path
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontWeight: 700, color: "#334155" }}>
                  <span style={{ width: "9px", height: "9px", borderRadius: "50%", background: "#16A34A" }} />
                  Start
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontWeight: 700, color: "#334155" }}>
                  <span style={{ width: "9px", height: "9px", borderRadius: "50%", background: "#EA580C" }} />
                  End
                </span>
              </div>
            )}
          </div>

          <div
            style={{
              width: "100%",
              maxWidth: "740px",
              margin: "0 auto",
              padding: "16px 20px",
              background: "#F8FAFC",
              borderRadius: "16px",
              border: "1px solid #E2E8F0",
            }}
          >
            {!trajectoryStats.hasValidTrajectory ? (
              <div
                style={{
                  height: "210px",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  color: "#64748B",
                  textAlign: "center",
                }}
              >
                <Activity size={30} color="#94A3B8" />
                <span style={{ fontSize: "0.875rem", fontWeight: 700 }}>
                  -- No genuine Wii Balance Board COP trajectory was recorded during this session.
                </span>
                <span style={{ fontSize: "0.75rem", color: "#94A3B8" }}>
                  Connect and stand on the Wii Balance Board while playing to record real COP movement paths.
                </span>
              </div>
            ) : (
              <div
                style={{
                  position: "relative",
                  width: "100%",
                  aspectRatio: "446 / 240",
                  borderRadius: "14px",
                  background: "linear-gradient(180deg, #FFFFFF 0%, #F1F5F9 100%)",
                  border: "2px solid #94A3B8",
                  overflow: "hidden",
                }}
              >
                {/* Physical axis labels */}
                <span style={{ position: "absolute", top: "6px", left: "50%", transform: "translateX(-50%)", fontSize: "0.625rem", fontWeight: 800, color: "#64748B" }}>
                  FRONT
                </span>
                <span style={{ position: "absolute", bottom: "6px", left: "50%", transform: "translateX(-50%)", fontSize: "0.625rem", fontWeight: 800, color: "#64748B" }}>
                  BACK
                </span>
                <span style={{ position: "absolute", top: "50%", left: "8px", transform: "translateY(-50%)", fontSize: "0.625rem", fontWeight: 800, color: "#64748B" }}>
                  LEFT
                </span>
                <span style={{ position: "absolute", top: "50%", right: "8px", transform: "translateY(-50%)", fontSize: "0.625rem", fontWeight: 800, color: "#64748B" }}>
                  RIGHT
                </span>

                {/* Center Crosshairs */}
                <div
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: "4%",
                    right: "4%",
                    borderTop: "1.5px dashed #CBD5E1",
                    pointerEvents: "none",
                  }}
                />
                <div
                  style={{
                    position: "absolute",
                    left: "50%",
                    top: "6%",
                    bottom: "6%",
                    borderLeft: "1.5px dashed #CBD5E1",
                    pointerEvents: "none",
                  }}
                />

                {/* Actual Recorded COP Path */}
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  style={{
                    position: "absolute",
                    inset: 0,
                    width: "100%",
                    height: "100%",
                    pointerEvents: "none",
                  }}
                >
                  <polyline
                    points={trajectorySvgPoints}
                    fill="none"
                    stroke="#0D9488"
                    strokeWidth="0.85"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeOpacity="0.88"
                  />
                </svg>

                {firstTrajectoryPoint && (
                  <div
                    style={{
                      position: "absolute",
                      left: `${firstTrajectoryPoint.xPercent}%`,
                      top: `${firstTrajectoryPoint.yPercent}%`,
                      transform: "translate(-50%, -50%)",
                      width: "10px",
                      height: "10px",
                      borderRadius: "50%",
                      background: "#16A34A",
                      border: "2px solid #FFFFFF",
                      boxShadow: "0 0 4px rgba(0, 0, 0, 0.35)",
                      pointerEvents: "none",
                    }}
                  />
                )}

                {lastTrajectoryPoint && (
                  <div
                    style={{
                      position: "absolute",
                      left: `${lastTrajectoryPoint.xPercent}%`,
                      top: `${lastTrajectoryPoint.yPercent}%`,
                      transform: "translate(-50%, -50%)",
                      width: "10px",
                      height: "10px",
                      borderRadius: "50%",
                      background: "#EA580C",
                      border: "2px solid #FFFFFF",
                      boxShadow: "0 0 4px rgba(0, 0, 0, 0.35)",
                      pointerEvents: "none",
                    }}
                  />
                )}
              </div>
            )}
          </div>
        </div>

        {/* 5. Unlocked Rewards Summary (when earned) */}
        {unlockedAchievements.length > 0 && (
          <div
            className="medical-card"
            style={{
              padding: "16px 22px",
              backgroundColor: "#FFFBEB",
              borderRadius: "16px",
              border: "1px solid #FDE68A",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Award size={18} color="#D97706" />
              <span style={{ fontSize: "0.875rem", fontWeight: 800, color: "#92400E" }}>
                Milestones Unlocked ({unlockedAchievements.length}):
              </span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {unlockedAchievements.map((ach) => (
                <span
                  key={ach.id}
                  style={{
                    padding: "4px 10px",
                    borderRadius: "999px",
                    background: "#FFFFFF",
                    border: "1px solid #FCD34D",
                    fontSize: "0.75rem",
                    fontWeight: 700,
                    color: "#78350F",
                  }}
                >
                  {ach.title}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* 6. Non-Diagnostic Engagement Note */}
        <div
          style={{
            padding: "12px 16px",
            borderRadius: "12px",
            background: "#F8FAFC",
            border: "1px solid #CBD5E1",
            display: "flex",
            alignItems: "flex-start",
            gap: "10px",
            fontSize: "0.8125rem",
            color: "#475569",
            lineHeight: 1.45,
          }}
        >
          <Info size={16} color="#0284C7" style={{ flexShrink: 0, marginTop: "2px" }} />
          <span>
            <strong>Activity Summary Note:</strong> Fruit Catcher scores, catch percentages, stars,
            and streak milestones measure interactive balance-game engagement only and are not
            clinical assessments or medical diagnoses.
          </span>
        </div>

        {/* 7. Results Action Footer */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
          <button
            onClick={handleBack}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "7px",
              padding: "11px 20px",
              borderRadius: "12px",
              border: "1.5px solid #CBD5E1",
              background: "#FFFFFF",
              color: "#334155",
              fontSize: "0.9375rem",
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            <ArrowLeft size={16} />
            <span>Back to Exercises</span>
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <button
              onClick={handleReturnToDifficultySelection}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "7px",
                padding: "11px 18px",
                borderRadius: "12px",
                border: "1.5px solid #CBD5E1",
                background: "#FFFFFF",
                color: "#334155",
                fontSize: "0.9375rem",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              <SlidersHorizontal size={15} />
              <span>Change Difficulty</span>
            </button>

            <button
              onClick={handleRestartGame}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "11px 24px",
                borderRadius: "12px",
                border: "none",
                background: "linear-gradient(135deg, #EA580C 0%, #16A34A 100%)",
                color: "#FFFFFF",
                fontSize: "0.9375rem",
                fontWeight: 800,
                cursor: "pointer",
                boxShadow: "0 6px 16px rgba(234, 88, 12, 0.25)",
              }}
            >
              <RotateCcw size={16} />
              <span>Play Again</span>
            </button>
          </div>
        </div>
        </div>
      </FullScreenGameLayout>
    );
  }

  // ===========================================================================
  // DEDICATED DIFFICULTY SELECTION SCREEN BEFORE GAMEPLAY STARTS (PHASE 3)
  // ===========================================================================
  if (!isGameStarted) {
    const selectedNorm = normalizeFruitCatcherDifficulty(difficulty);
    const selectedCard = DIFFICULTY_SELECTION_CARDS[selectedNorm];
    const selectedDurationSec = Math.round(selectedCard.config.roundDurationMs / 1000);

    const cardThemes: Record<
      "easy" | "moderate" | "hard",
      {
        bg: string;
        selectedBg: string;
        border: string;
        selectedBorder: string;
        badgeBg: string;
        badgeColor: string;
        btnBg: string;
        accentText: string;
        shadow: string;
        fruit: FruitType;
      }
    > = {
      easy: {
        bg: "linear-gradient(180deg, #FFFFFF 0%, #F0FDF4 100%)",
        selectedBg: "linear-gradient(180deg, #ECFDF5 0%, #DCFCE7 100%)",
        border: "#BBF7D0",
        selectedBorder: "#16A34A",
        badgeBg: "#DCFCE7",
        badgeColor: "#166534",
        btnBg: "linear-gradient(135deg, #16A34A 0%, #059669 100%)",
        accentText: "#15803D",
        shadow: "0 14px 30px rgba(22, 163, 74, 0.18)",
        fruit: "apple",
      },
      moderate: {
        bg: "linear-gradient(180deg, #FFFFFF 0%, #FFF7ED 100%)",
        selectedBg: "linear-gradient(180deg, #FFF7ED 0%, #FFEDD5 100%)",
        border: "#FED7AA",
        selectedBorder: "#EA580C",
        badgeBg: "#FFEDD5",
        badgeColor: "#9A3412",
        btnBg: "linear-gradient(135deg, #F97316 0%, #EA580C 100%)",
        accentText: "#C2410C",
        shadow: "0 14px 30px rgba(234, 88, 12, 0.18)",
        fruit: "orange",
      },
      hard: {
        bg: "linear-gradient(180deg, #FFFFFF 0%, #FEF2F2 100%)",
        selectedBg: "linear-gradient(180deg, #FEF2F2 0%, #FFE4E6 100%)",
        border: "#FECACA",
        selectedBorder: "#DC2626",
        badgeBg: "#FEE2E2",
        badgeColor: "#991B1B",
        btnBg: "linear-gradient(135deg, #EF4444 0%, #DC2626 100%)",
        accentText: "#B91C1C",
        shadow: "0 14px 30px rgba(220, 38, 38, 0.18)",
        fruit: "watermelon",
      },
    };

    return (
      <FullScreenGameLayout
        title="Fruit Catcher"
        subtitle={patient ? `${patient.fullName} • Choose Your Difficulty` : "Choose Your Difficulty"}
        icon={<FruitBasketIcon size={22} />}
        accentBorderColor="#FED7AA"
        viewportBg="linear-gradient(180deg, #FFF7ED 0%, #F0FDF4 100%)"
        boardConnected={isConnected}
        boardScanning={status.isScanning}
        onConnectBoard={() => scanAndConnect()}
        showSoundButton={true}
        soundEnabled={isSoundEnabled}
        onToggleSound={() => setIsSoundEnabled((prev) => !prev)}
        showPauseButton={false}
        onBackToExercises={handleBack}
        onExit={handleBack}
        scrollableContent={true}
        contentPadding="18px 24px 32px 24px"
      >
        <div
          style={{
            maxWidth: "1240px",
            width: "100%",
            margin: "0 auto",
            display: "flex",
            flexDirection: "column",
            gap: "18px",
          }}
        >
          <style>{`
            @keyframes fruitSelectionBob {
              0%, 100% {
                transform: translateY(0px) rotate(-2deg);
              }
              50% {
                transform: translateY(-6px) rotate(3deg);
              }
            }
            @keyframes difficultyFadeUp {
              0% {
                opacity: 0;
                transform: translateY(10px);
              }
              100% {
                opacity: 1;
                transform: translateY(0);
              }
            }
            ${BOMB_ANIMATION_KEYFRAMES_CSS}
          `}</style>

        {/* Hero Orchard Welcome & Visible Bomb Safety Reminder */}
        <div
          className="medical-card"
          style={{
            padding: "22px 26px",
            borderRadius: "20px",
            background: "linear-gradient(135deg, #FFFFFF 0%, #FFFBEB 45%, #ECFDF5 100%)",
            border: "1.5px solid #FDE68A",
            boxShadow: "0 8px 24px -6px rgba(234, 88, 12, 0.12)",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            animation: "difficultyFadeUp 0.35s ease-out",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "16px",
            }}
          >
            <div>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "4px 12px",
                  borderRadius: "999px",
                  background: "#FEF3C7",
                  color: "#B45309",
                  fontSize: "0.75rem",
                  fontWeight: 800,
                  marginBottom: "8px",
                }}
              >
                <Sparkles size={13} />
                <span>STEP 1 — SELECT DIFFICULTY LEVEL</span>
              </div>
              <h2 style={{ fontSize: "1.6rem", fontWeight: 900, color: "#0F172A", margin: "0 0 6px 0" }}>
                Choose Your Fruit Catcher Challenge
              </h2>
              <p style={{ fontSize: "0.9375rem", color: "#475569", margin: 0, maxWidth: "680px" }}>
                Pick a pace that matches your balance goal today. Shift your weight left and right
                on the Wii Balance Board to steer the basket. The timer will wait until you press Start.
              </p>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <RealisticFruitModel kind="strawberry" size={46} />
              <RealisticFruitModel kind="banana" size={48} />
              <RealisticBombModel size={54} />
            </div>
          </div>

          {/* Visible Bomb Safety Reminder Banner */}
          <div
            role="alert"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              padding: "12px 18px",
              borderRadius: "14px",
              background: "linear-gradient(135deg, #FEF2F2 0%, #FFF7ED 100%)",
              border: "1.5px solid #FCA5A5",
              color: "#991B1B",
              fontSize: "0.9375rem",
              fontWeight: 800,
            }}
          >
            <RealisticBombModel size={42} />
            <span>{BOMB_SAFETY_REMINDER}</span>
          </div>
        </div>

        {/* Three Colourful Fruit-Themed Difficulty Cards */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: "18px",
            animation: "difficultyFadeUp 0.42s ease-out",
          }}
        >
          {CANONICAL_DIFFICULTIES.map((diffKey) => {
            const card = DIFFICULTY_SELECTION_CARDS[diffKey];
            const theme = cardThemes[diffKey];
            const isSelected = selectedNorm === diffKey;

            return (
              <button
                key={diffKey}
                type="button"
                onClick={() => handleSelectDifficulty(diffKey)}
                aria-pressed={isSelected}
                style={{
                  textAlign: "left",
                  borderRadius: "22px",
                  padding: "24px 22px",
                  cursor: "pointer",
                  background: isSelected ? theme.selectedBg : theme.bg,
                  border: `${isSelected ? "3px" : "2px"} solid ${isSelected ? theme.selectedBorder : theme.border}`,
                  boxShadow: isSelected
                    ? theme.shadow
                    : "0 4px 14px rgba(15, 23, 42, 0.06)",
                  transform: isSelected ? "translateY(-4px) scale(1.01)" : "translateY(0)",
                  transition: "all 0.2s ease",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "16px",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: "14px", width: "100%" }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: "12px",
                    }}
                  >
                    <div>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "4px 11px",
                          borderRadius: "999px",
                          background: theme.badgeBg,
                          color: theme.badgeColor,
                          fontSize: "0.75rem",
                          fontWeight: 900,
                          marginBottom: "8px",
                        }}
                      >
                        <Clock size={12} />
                        <span>{Math.round(card.config.roundDurationMs / 1000)} SECONDS</span>
                      </span>
                      <h3
                        style={{
                          fontSize: "1.65rem",
                          fontWeight: 900,
                          letterSpacing: "0.02em",
                          color: "#0F172A",
                          margin: "0 0 2px 0",
                        }}
                      >
                        {card.heading}
                      </h3>
                      <div style={{ fontSize: "0.8125rem", fontWeight: 700, color: theme.accentText }}>
                        {card.subtitle}
                      </div>
                    </div>

                    <div
                      style={{
                        animation: isSelected ? "fruitSelectionBob 2.2s ease-in-out infinite" : undefined,
                        flexShrink: 0,
                      }}
                    >
                      <RealisticFruitModel kind={theme.fruit} size={64} />
                    </div>
                  </div>

                  <ul
                    style={{
                      listStyle: "none",
                      padding: 0,
                      margin: 0,
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    {card.bullets.map((bullet) => (
                      <li
                        key={bullet}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          fontSize: "0.9375rem",
                          fontWeight: 700,
                          color: "#1E293B",
                        }}
                      >
                        <CheckCircle2 size={17} color={theme.selectedBorder} style={{ flexShrink: 0 }} />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div
                  style={{
                    width: "100%",
                    padding: "11px 16px",
                    borderRadius: "12px",
                    textAlign: "center",
                    fontSize: "0.9375rem",
                    fontWeight: 900,
                    color: isSelected ? "#FFFFFF" : theme.accentText,
                    background: isSelected ? theme.btnBg : "#FFFFFF",
                    border: isSelected ? "none" : `1.5px solid ${theme.border}`,
                    boxShadow: isSelected ? "0 4px 12px rgba(15, 23, 42, 0.14)" : "none",
                  }}
                >
                  {isSelected ? `Selected: ${card.heading}` : `Select ${card.heading}`}
                </div>
              </button>
            );
          })}
        </div>

        {/* Bottom Selection Summary, Clinical Tuning & Large Start Action */}
        <div
          className="medical-card"
          style={{
            padding: "20px 24px",
            borderRadius: "20px",
            backgroundColor: "#FFFFFF",
            border: "1.5px solid #FED7AA",
            boxShadow: "0 6px 20px -4px rgba(15, 23, 42, 0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "16px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <div style={{ fontSize: "1rem", fontWeight: 800, color: "#0F172A" }}>
              Selected Difficulty:{" "}
              <span style={{ color: cardThemes[selectedNorm].accentText }}>
                {selectedCard.heading}
              </span>{" "}
              <span style={{ color: "#64748B", fontWeight: 700 }}>
                ({selectedDurationSec}s • Max {MAX_BOMB_HITS} Bomb Hits)
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "14px" }}>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "0.8125rem",
                  fontWeight: 700,
                  color: "#334155",
                }}
              >
                <SlidersHorizontal size={14} color="#EA580C" />
                <span>Sensitivity: {sensitivity.toFixed(1)}×</span>
                <input
                  type="range"
                  min="0.8"
                  max="2.2"
                  step="0.1"
                  value={sensitivity}
                  onChange={(e) => setSensitivity(parseFloat(e.target.value))}
                  aria-label="Basket movement sensitivity"
                  style={{ width: "92px", accentColor: "#EA580C", cursor: "pointer" }}
                />
              </label>

              <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                <span style={{ fontSize: "0.8125rem", fontWeight: 700, color: "#334155" }}>Neutral Zone:</span>
                {[
                  { label: "2%", value: 0.02 },
                  { label: "4%", value: 0.04 },
                  { label: "7%", value: 0.07 },
                ].map((opt) => {
                  const active = Math.abs(neutralDeadzone - opt.value) < 0.005;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setNeutralDeadzone(opt.value)}
                      style={{
                        padding: "4px 9px",
                        borderRadius: "7px",
                        fontSize: "0.75rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        border: active ? "1px solid #16A34A" : "1px solid #CBD5E1",
                        background: active ? "#ECFDF5" : "#FFFFFF",
                        color: active ? "#15803D" : "#475569",
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <button
            onClick={handleStartGame}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "10px",
              padding: "14px 30px",
              borderRadius: "14px",
              border: "none",
              cursor: "pointer",
              fontSize: "1.0625rem",
              fontWeight: 900,
              color: "#FFFFFF",
              background: cardThemes[selectedNorm].btnBg,
              boxShadow: "0 8px 20px rgba(22, 163, 74, 0.25)",
            }}
          >
            <Play size={18} fill="#FFFFFF" />
            <span>
              Start {selectedCard.heading} ({selectedDurationSec}s)
            </span>
          </button>
        </div>
        </div>
      </FullScreenGameLayout>
    );
  }

  return (
    <FullScreenGameLayout
      title="Fruit Catcher"
      subtitle={patient ? `${patient.fullName} • Orchard Balance Game` : "Orchard Balance Game"}
      icon={<FruitBasketIcon size={20} />}
      accentBorderColor="#FED7AA"
      viewportBg="linear-gradient(180deg, #FFF7ED 0%, #F0FDF4 100%)"
      boardConnected={isConnected}
      boardScanning={status.isScanning}
      onConnectBoard={() => scanAndConnect()}
      showSoundButton={true}
      soundEnabled={isSoundEnabled}
      onToggleSound={() => setIsSoundEnabled((prev) => !prev)}
      showPauseButton={true}
      isPaused={isPaused}
      pauseDisabled={isLevelComplete || isGameOver}
      onTogglePause={() => setIsPaused((prev) => !prev)}
      onBackToExercises={handleBack}
      onExit={handleBack}
      scrollableContent={false}
      contentPadding="10px 14px 12px 14px"
      extraHeaderActions={
        <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            onClick={() => setIsAmbienceEnabled((prev) => !prev)}
            title="Independently mute or enable peaceful orchard breeze ambience"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              padding: "7px 10px",
              borderRadius: "10px",
              fontSize: "0.8125rem",
              fontWeight: 700,
              border: isAmbienceEnabled && isSoundEnabled ? "1px solid #86EFAC" : "1px solid #CBD5E1",
              cursor: "pointer",
              color: isAmbienceEnabled && isSoundEnabled ? "#15803D" : "#64748B",
              background: isAmbienceEnabled && isSoundEnabled ? "#F0FDF4" : "#FFFFFF",
            }}
          >
            <Wind size={13} />
            <span>{isAmbienceEnabled ? "Breeze ON" : "Breeze Off"}</span>
          </button>

          <button
            type="button"
            onClick={handleReturnToDifficultySelection}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 11px",
              borderRadius: "10px",
              fontSize: "0.8125rem",
              fontWeight: 700,
              border: "1px solid #CBD5E1",
              cursor: "pointer",
              color: "#334155",
              background: "#FFFFFF",
            }}
          >
            <SlidersHorizontal size={13} />
            <span>Change Difficulty</span>
          </button>

          <button
            type="button"
            onClick={handleFinishAndShowResults}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
              borderRadius: "10px",
              fontSize: "0.8125rem",
              fontWeight: 800,
              border: "1px solid #99F6E4",
              cursor: "pointer",
              color: "#0F766E",
              background: "#F0FDFA",
            }}
          >
            <BarChart3 size={14} />
            <span>Finish & Results</span>
          </button>

          <button
            type="button"
            onClick={handleRestartGame}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              padding: "7px 11px",
              borderRadius: "10px",
              fontSize: "0.8125rem",
              fontWeight: 700,
              border: "1px solid #CBD5E1",
              cursor: "pointer",
              color: "#334155",
              background: "#FFFFFF",
            }}
          >
            <RotateCcw size={13} />
            <span>Restart</span>
          </button>
        </div>
      }
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          gap: "10px",
        }}
      >

      {/* 2. Sleek Game HUD Strip (Score & Streak, Fruits Caught & Stars, Timer, Level) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
          gap: "10px",
        }}
      >
        {/* Score + Streak */}
        <div
          style={{
            padding: "10px 16px",
            borderRadius: "14px",
            background: "linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)",
            border: "1.5px solid #FCD34D",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "9px",
                background: "#F59E0B",
                color: "#FFFFFF",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Trophy size={16} />
            </div>
            <div>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#92400E", display: "block" }}>
                Score
              </span>
              {streak >= 2 && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "0.6875rem", fontWeight: 800, color: "#EA580C" }}>
                  <Flame size={11} />
                  {streak}x Streak
                </span>
              )}
            </div>
          </div>
          <span
            style={{
              fontSize: "1.375rem",
              fontWeight: 900,
              color: "#78350F",
              fontFamily: "var(--font-mono, monospace)",
            }}
          >
            {score}
          </span>
        </div>

        {/* Fruits Caught + Stars */}
        <div
          style={{
            padding: "10px 16px",
            borderRadius: "14px",
            background: "linear-gradient(135deg, #F0FDF4 0%, #DCFCE7 100%)",
            border: "1.5px solid #86EFAC",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "9px",
                background: "#16A34A",
                color: "#FFFFFF",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Apple size={16} />
            </div>
            <div>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#166534", display: "block" }}>
                Fruits Caught
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "2px" }}>
                {[1, 2, 3].map((idx) => (
                  <Star
                    key={idx}
                    size={12}
                    fill={idx <= starsEarned ? "#F59E0B" : "transparent"}
                    color={idx <= starsEarned ? "#D97706" : "#94A3B8"}
                  />
                ))}
              </span>
            </div>
          </div>
          <span
            style={{
              fontSize: "1.375rem",
              fontWeight: 900,
              color: "#14532D",
              fontFamily: "var(--font-mono, monospace)",
            }}
          >
            {fruitsCaughtCount}
          </span>
        </div>

        {/* Bombs Hit Strike Counter (0/3 .. 3/3) */}
        <div
          style={{
            padding: "10px 16px",
            borderRadius: "14px",
            background:
              bombsHitCount >= 2
                ? "linear-gradient(135deg, #FEF2F2 0%, #FEE2E2 100%)"
                : "linear-gradient(135deg, #FFF1F2 0%, #FFE4E6 100%)",
            border: bombsHitCount >= 2 ? "1.5px solid #EF4444" : "1.5px solid #FDA4AF",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "9px",
                background: bombsHitCount >= MAX_BOMB_HITS ? "#B91C1C" : "#1E293B",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <CartoonBombSprite size={22} />
            </div>
            <div>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#991B1B", display: "block" }}>
                Bombs Hit
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                {[1, 2, 3].map((strikeIdx) => {
                  const hit = strikeIdx <= bombsHitCount;
                  return (
                    <span
                      key={strikeIdx}
                      style={{
                        width: "10px",
                        height: "10px",
                        borderRadius: "50%",
                        background: hit ? "#DC2626" : "#E2E8F0",
                        border: hit ? "1.5px solid #7F1D1D" : "1.5px solid #94A3B8",
                        display: "inline-block",
                      }}
                    />
                  );
                })}
              </span>
            </div>
          </div>
          <span
            style={{
              fontSize: "1.375rem",
              fontWeight: 900,
              color: bombsHitCount >= MAX_BOMB_HITS ? "#B91C1C" : bombsHitCount > 0 ? "#DC2626" : "#334155",
              fontFamily: "var(--font-mono, monospace)",
            }}
          >
            {bombsHitCount}/{MAX_BOMB_HITS}
          </span>
        </div>

        {/* Game Timer */}
        <div
          style={{
            padding: "10px 16px",
            borderRadius: "14px",
            background: "linear-gradient(135deg, #F0F9FF 0%, #E0F2FE 100%)",
            border: "1.5px solid #7DD3FC",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "9px",
                background: "#0284C7",
                color: "#FFFFFF",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Clock size={16} />
            </div>
            <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#075985" }}>
              Timer
            </span>
          </div>
          <span
            style={{
              fontSize: "1.375rem",
              fontWeight: 900,
              color: timeRemainingMs <= 10000 && isGameStarted ? "#DC2626" : "#0C4A6E",
              fontFamily: "var(--font-mono, monospace)",
            }}
          >
            {formatTimerMs(timeRemainingMs)}
          </span>
        </div>

        {/* Level */}
        <div
          style={{
            padding: "10px 16px",
            borderRadius: "14px",
            background: "linear-gradient(135deg, #FFF7ED 0%, #FFEDD5 100%)",
            border: "1.5px solid #FDBA74",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "9px",
                background: "#EA580C",
                color: "#FFFFFF",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Sparkles size={16} />
            </div>
            <div>
              <span style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", color: "#9A3412", display: "block" }}>
                Level {getDifficultyPreset(difficulty).levelNumber}
              </span>
              <span style={{ fontSize: "0.6875rem", fontWeight: 700, color: "#C2410C" }}>
                {getDifficultyPreset(difficulty).label} •{" "}
                {Math.round(getDifficultyPreset(difficulty).roundDurationMs / 1000)}s
              </span>
            </div>
          </div>
          <span
            style={{
              fontSize: "1.375rem",
              fontWeight: 900,
              color: "#7C2D12",
              fontFamily: "var(--font-mono, monospace)",
            }}
          >
            {getDifficultyPreset(difficulty).levelNumber}
          </span>
        </div>
      </div>

      {/* 2b. Compact Real COP Telemetry, Difficulty Levels & Clinical Tuning Bar */}
      <div
        className="medical-card"
        style={{
          padding: "10px 16px",
          borderRadius: "12px",
          backgroundColor: "#FFFFFF",
          border: "1px solid #E2E8F0",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
          {/* Live COP X Readout (Strict hardware telemetry only; shows -- if inactive/unloaded) */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 800, color: "#475569", textTransform: "uppercase" }}>
              Live COP X:
            </span>
            <span
              style={{
                fontFamily: "var(--font-mono, monospace)",
                fontSize: "0.875rem",
                fontWeight: 800,
                color: basketTelemetry.isActiveControl ? "#0F172A" : "#94A3B8",
                background: "#F8FAFC",
                padding: "3px 9px",
                borderRadius: "6px",
                border: "1px solid #E2E8F0",
              }}
            >
              {basketTelemetry.isActiveControl && basketTelemetry.validCopX !== null
                ? `${basketTelemetry.validCopX >= 0 ? "+" : ""}${basketTelemetry.validCopX.toFixed(2)}${
                    basketTelemetry.validCopXMm !== null
                      ? ` (${basketTelemetry.validCopXMm >= 0 ? "+" : ""}${basketTelemetry.validCopXMm.toFixed(0)} mm)`
                      : ""
                  }`
                : "--"}
            </span>
            <span
              style={{
                fontSize: "0.75rem",
                fontWeight: 800,
                padding: "3px 9px",
                borderRadius: "6px",
                background:
                  basketTelemetry.direction === "LEFT"
                    ? "#FFEDD5"
                    : basketTelemetry.direction === "RIGHT"
                      ? "#FFEDD5"
                      : basketTelemetry.direction === "CENTER"
                        ? "#ECFDF5"
                        : "#F1F5F9",
                color:
                  basketTelemetry.direction === "LEFT" || basketTelemetry.direction === "RIGHT"
                    ? "#C2410C"
                    : basketTelemetry.direction === "CENTER"
                      ? "#047857"
                      : "#64748B",
              }}
            >
              {basketTelemetry.direction ? basketTelemetry.direction : "--"}
            </span>
          </div>

          {/* Difficulty Locked During Active Session */}
          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 800, color: "#334155" }}>Difficulty:</span>
            {CANONICAL_DIFFICULTIES.map((diffKey) => {
              const preset = FRUIT_CATCHER_DIFFICULTY_CONFIG[diffKey];
              const active = normalizeFruitCatcherDifficulty(difficulty) === diffKey;
              return (
                <button
                  key={diffKey}
                  disabled={true}
                  title="Difficulty is locked while a session is active. Click Change Difficulty to select another level before starting."
                  style={{
                    padding: "4px 10px",
                    borderRadius: "8px",
                    fontSize: "0.75rem",
                    fontWeight: 800,
                    cursor: "not-allowed",
                    opacity: active ? 1 : 0.45,
                    border: active ? "1.5px solid #EA580C" : "1px solid #CBD5E1",
                    background: active ? "linear-gradient(135deg, #FFF7ED 0%, #FFEDD5 100%)" : "#F8FAFC",
                    color: active ? "#C2410C" : "#64748B",
                  }}
                >
                  {preset.label} ({Math.round(preset.roundDurationMs / 1000)}s)
                </button>
              );
            })}
            <span
              style={{
                fontSize: "0.6875rem",
                fontWeight: 700,
                color: "#64748B",
                background: "#F1F5F9",
                padding: "3px 8px",
                borderRadius: "999px",
              }}
            >
              Locked in session
            </span>
          </div>
        </div>

        {/* Fine-Tuning Row: Sensitivity, Neutral Zone, Fall Speed, Rotten Penalty */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
            paddingTop: "6px",
            borderTop: "1px dashed #E2E8F0",
          }}
        >
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "0.75rem",
              fontWeight: 700,
              color: "#334155",
            }}
          >
            <SlidersHorizontal size={13} color="#EA580C" />
            <span>Sensitivity: {sensitivity.toFixed(1)}×</span>
            <input
              type="range"
              min="0.8"
              max="2.2"
              step="0.1"
              value={sensitivity}
              onChange={(e) => setSensitivity(parseFloat(e.target.value))}
              aria-label="Basket movement sensitivity"
              style={{ width: "86px", accentColor: "#EA580C", cursor: "pointer" }}
            />
          </label>

          <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>Neutral:</span>
            {[
              { label: "2%", value: 0.02 },
              { label: "4%", value: 0.04 },
              { label: "7%", value: 0.07 },
            ].map((opt) => {
              const active = Math.abs(neutralDeadzone - opt.value) < 0.005;
              return (
                <button
                  key={opt.value}
                  onClick={() => setNeutralDeadzone(opt.value)}
                  style={{
                    padding: "3px 8px",
                    borderRadius: "6px",
                    fontSize: "0.6875rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    border: active ? "1px solid #16A34A" : "1px solid #CBD5E1",
                    background: active ? "#ECFDF5" : "#FFFFFF",
                    color: active ? "#15803D" : "#475569",
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <Gauge size={13} color="#0284C7" />
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>Speed Preset:</span>
            <span
              style={{
                padding: "3px 9px",
                borderRadius: "6px",
                fontSize: "0.6875rem",
                fontWeight: 800,
                background: "#E0F2FE",
                color: "#0369A1",
                border: "1px solid #7DD3FC",
              }}
            >
              {getDifficultyPreset(difficulty).speedLabel} ({fallSpeedMultiplier.toFixed(2)}×)
            </span>
          </div>

          <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <ShieldAlert size={13} color="#DC2626" />
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>Bomb Penalty:</span>
            {[10, 15, 25].map((pts) => {
              const active = rottenPenaltyPoints === pts;
              return (
                <button
                  key={pts}
                  onClick={() => setRottenPenaltyPoints(pts)}
                  style={{
                    padding: "3px 8px",
                    borderRadius: "6px",
                    fontSize: "0.6875rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    border: active ? "1px solid #DC2626" : "1px solid #CBD5E1",
                    background: active ? "#FEF2F2" : "#FFFFFF",
                    color: active ? "#B91C1C" : "#475569",
                  }}
                >
                  -{pts}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Animations for catch points popup, bomb fuse spark flicker, basket glow, stars & confetti */}
      <style>{`
        ${BOMB_ANIMATION_KEYFRAMES_CSS}
        @keyframes fruitCatchFloat {
          0% {
            transform: translate(-50%, 0) scale(0.7);
            opacity: 0;
          }
          20% {
            transform: translate(-50%, -14px) scale(1.15);
            opacity: 1;
          }
          100% {
            transform: translate(-50%, -56px) scale(0.95);
            opacity: 0;
          }
        }
        @keyframes basketCollectRing {
          0% {
            transform: translate(-50%, -50%) scale(0.65);
            opacity: 0.9;
          }
          100% {
            transform: translate(-50%, -50%) scale(1.45);
            opacity: 0;
          }
        }
        @keyframes starPopIn {
          0% {
            transform: scale(0.3) rotate(-25deg);
            opacity: 0;
          }
          65% {
            transform: scale(1.22) rotate(8deg);
            opacity: 1;
          }
          100% {
            transform: scale(1) rotate(0deg);
            opacity: 1;
          }
        }
        @keyframes toastSlideDown {
          0% {
            transform: translate(-50%, -16px) scale(0.92);
            opacity: 0;
          }
          100% {
            transform: translate(-50%, 0) scale(1);
            opacity: 1;
          }
        }
        @keyframes confettiBurst {
          0% {
            transform: translateY(-10px) rotate(0deg);
            opacity: 1;
          }
          100% {
            transform: translateY(150px) rotate(320deg);
            opacity: 0;
          }
        }
        @keyframes fruit3DFallSway {
          0%, 100% {
            transform: perspective(280px) rotateY(-10deg) rotateX(4deg) scale(1);
          }
          50% {
            transform: perspective(280px) rotateY(10deg) rotateX(-4deg) scale(1.02);
          }
        }
      `}</style>

      {/* 3. Full-Viewport Realistic Sunlit Fruit Orchard Playable Area */}
      <div
        ref={arenaRef}
        style={{
          position: "relative",
          width: "100%",
          flex: 1,
          minHeight: "340px",
          borderRadius: "20px",
          overflow: "hidden",
          border: "3px solid #86EFAC",
          boxShadow: "0 14px 36px -8px rgba(22, 163, 74, 0.22), inset 0 0 0 2px rgba(255, 255, 255, 0.5)",
          background: "#8FD2FA",
          userSelect: "none",
        }}
      >
        <OrchardSceneBackdrop
          isPaused={isPaused || isLevelComplete || isGameOver || showResultsDashboard}
        />

        {/* Top-Center Live Encouraging Feedback & Achievement Toast */}
        {isGameStarted && feedbackBanner && !isLevelComplete && !isGameOver && (
          <div
            style={{
              position: "absolute",
              top: "14px",
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 8,
              pointerEvents: "none",
              animation: "toastSlideDown 0.28s ease-out",
            }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "7px 16px",
                borderRadius: "999px",
                fontSize: "0.875rem",
                fontWeight: 800,
                whiteSpace: "nowrap",
                boxShadow: "0 8px 20px rgba(15, 23, 42, 0.14)",
                background:
                  feedbackBanner.tone === "warning"
                    ? "linear-gradient(135deg, #FEF2F2 0%, #FFEDD5 100%)"
                    : feedbackBanner.tone === "positive"
                      ? "linear-gradient(135deg, #ECFDF5 0%, #FFF7ED 100%)"
                      : "rgba(255, 255, 255, 0.94)",
                color:
                  feedbackBanner.tone === "warning"
                    ? "#991B1B"
                    : feedbackBanner.tone === "positive"
                      ? "#15803D"
                      : "#334155",
                border:
                  feedbackBanner.tone === "warning"
                    ? "1.5px solid #F87171"
                    : feedbackBanner.tone === "positive"
                      ? "1.5px solid #4ADE80"
                      : "1.5px solid #CBD5E1",
              }}
            >
              {feedbackBanner.tone === "warning" ? (
                <CartoonBombSprite size={20} />
              ) : (
                <Star size={16} fill="#F59E0B" color="#D97706" />
              )}
              <span>{feedbackBanner.message}</span>
            </div>
          </div>
        )}

        {achievementToast && !isLevelComplete && !isGameOver && (
          <div
            style={{
              position: "absolute",
              top: "58px",
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 9,
              pointerEvents: "none",
              animation: "toastSlideDown 0.35s ease-out",
            }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "7px 15px",
                borderRadius: "999px",
                background: "linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)",
                border: "1.5px solid #F59E0B",
                color: "#92400E",
                fontSize: "0.8125rem",
                fontWeight: 800,
                boxShadow: "0 10px 24px rgba(245, 158, 11, 0.25)",
                whiteSpace: "nowrap",
              }}
            >
              <Award size={16} color="#D97706" />
              <span>Achievement Unlocked: {achievementToast.title}</span>
            </div>
          </div>
        )}

        {/* Active Falling Fruits Layer (60 FPS smooth transform updates via fruitElRefs) */}
        {isGameStarted &&
          activeFruits.map((fruit) => (
            <div
              key={fruit.id}
              ref={(el) => {
                if (el) {
                  fruitElRefs.current.set(fruit.id, el);
                } else {
                  fruitElRefs.current.delete(fruit.id);
                }
              }}
              style={{
                position: "absolute",
                left: `${fruit.xPercent.toFixed(3)}%`,
                top: `${fruit.yPercent.toFixed(3)}%`,
                transform: `translate(-50%, -50%) rotate(${fruit.rotationDeg.toFixed(1)}deg)`,
                willChange: "top, left, transform",
                pointerEvents: "none",
                zIndex: 4,
              }}
            >
              {fruit.isRotten ? (
                <RealisticBombModel
                  size={BOMB_HAZARD_VISUAL_SPEC.gameplaySizePx}
                  animated={true}
                  isMotionPaused={
                    isPaused ||
                    !basketTelemetry.isActiveControl ||
                    isLevelComplete ||
                    isGameOver
                  }
                />
              ) : (
                <RealisticFruitModel
                  kind={fruit.type}
                  isFalling={true}
                  isMotionPaused={
                    isPaused ||
                    !basketTelemetry.isActiveControl ||
                    isLevelComplete ||
                    isGameOver
                  }
                  seedPhase={fruit.id}
                />
              )}
            </div>
          ))}

        {/* Floating Collection Score Popups (+10/+15/+20/+25 or Bomb Strike) */}
        {catchEffects.map((effect) => (
          <div
            key={effect.id}
            style={{
              position: "absolute",
              left: `${effect.xPercent.toFixed(2)}%`,
              top: `${effect.yPercent.toFixed(2)}%`,
              animation: "fruitCatchFloat 0.75s ease-out forwards",
              pointerEvents: "none",
              zIndex: 7,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
          >
            <span
              style={{
                fontSize: "1.125rem",
                fontWeight: 900,
                color: "#FFFFFF",
                background: effect.isRotten
                  ? "linear-gradient(135deg, #DC2626 0%, #991B1B 100%)"
                  : effect.points >= 25
                    ? "linear-gradient(135deg, #EA580C 0%, #DC2626 100%)"
                    : effect.points >= 20
                      ? "linear-gradient(135deg, #E11D48 0%, #F97316 100%)"
                      : "linear-gradient(135deg, #16A34A 0%, #059669 100%)",
                padding: "3px 12px",
                borderRadius: "999px",
                border: "2px solid #FFFFFF",
                boxShadow: "0 4px 12px rgba(15, 23, 42, 0.22)",
              }}
            >
              {effect.label}
            </span>
          </div>
        ))}

        {/* Live Hardware Safety / Weight-Shift Guidance Chip */}
        <div
          style={{
            position: "absolute",
            bottom: "106px",
            left: "50%",
            transform: "translateX(-50%)",
            maxWidth: "calc(100% - 32px)",
            padding: "8px 18px",
            borderRadius: "999px",
            background:
              basketTelemetry.isActiveControl
                ? "rgba(255, 255, 255, 0.9)"
                : "rgba(255, 251, 235, 0.95)",
            border:
              basketTelemetry.isActiveControl
                ? "1.5px solid #86EFAC"
                : "1.5px solid #FDBA74",
            boxShadow: "0 4px 14px rgba(15, 23, 42, 0.08)",
            fontSize: "0.8125rem",
            fontWeight: 700,
            color: basketTelemetry.isActiveControl ? "#14532D" : "#9A3412",
            textAlign: "center",
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            pointerEvents: "none",
            zIndex: 5,
          }}
        >
          {!basketTelemetry.isActiveControl && <AlertCircle size={15} color="#EA580C" />}
          <span>
            {basketTelemetry.pauseReason === "disconnected"
              ? "Paused — Connect Wii Balance Board to play"
              : basketTelemetry.pauseReason === "unloaded"
                ? "Step onto the Wii Balance Board (> 2 kg) to play"
                : basketTelemetry.pauseReason === "invalid-reading"
                  ? "Paused — Waiting for valid COP sensor readings"
                  : basketTelemetry.pauseReason === "user-paused"
                    ? "Game paused — Movement held safely"
                    : basketTelemetry.direction === "LEFT"
                      ? "Leaning Left — Moving basket left"
                      : basketTelemetry.direction === "RIGHT"
                        ? "Leaning Right — Moving basket right"
                        : "Balanced at Centre — Basket centered"}
          </span>
        </div>

        {/* Basket Driven by Real-Time Wii Balance Board COP X (Smoothed & Bounded) */}
        <div
          ref={basketWrapperRef}
          style={{
            position: "absolute",
            bottom: "18px",
            left: "50%",
            transform: "translateX(-50%)",
            willChange: "left",
            pointerEvents: "none",
            zIndex: 5,
          }}
        >
          {basketCatchPulseKey > 0 && (
            <div
              key={basketCatchPulseKey}
              style={{
                position: "absolute",
                left: "50%",
                top: "26%",
                width: "120px",
                height: "44px",
                borderRadius: "999px",
                border: "3px solid #FDE047",
                boxShadow: "0 0 14px rgba(250, 204, 21, 0.7)",
                animation: "basketCollectRing 0.45s ease-out forwards",
                pointerEvents: "none",
              }}
            />
          )}
          <OrchardCatchBasket />
        </div>

        {/* Three-Bomb Game Over Overlay */}
        {isGameOver && !showResultsDashboard && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(15, 23, 42, 0.56)",
              backdropFilter: "blur(4px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "20px",
              zIndex: 12,
            }}
          >
            <div
              style={{
                background: "linear-gradient(180deg, #FFFFFF 0%, #FEF2F2 100%)",
                borderRadius: "24px",
                padding: "26px 30px",
                textAlign: "center",
                border: "2.5px solid #EF4444",
                boxShadow: "0 24px 48px rgba(15, 23, 42, 0.34)",
                maxWidth: "430px",
                width: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "14px",
              }}
            >
              <div
                style={{
                  width: "76px",
                  height: "76px",
                  borderRadius: "20px",
                  background: "#FEE2E2",
                  border: "2px solid #FCA5A5",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <RealisticBombModel size={66} />
              </div>

              <div>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "4px 12px",
                    borderRadius: "999px",
                    background: "#FEE2E2",
                    color: "#991B1B",
                    fontSize: "0.75rem",
                    fontWeight: 900,
                    marginBottom: "6px",
                  }}
                >
                  <span>GAME OVER • BOMBS HIT: {bombsHitCount}/{MAX_BOMB_HITS}</span>
                </div>
                <h2
                  style={{
                    fontSize: "1.5rem",
                    fontWeight: 900,
                    color: "#991B1B",
                    margin: "0 0 6px 0",
                  }}
                >
                  Too Many Bombs!
                </h2>
                <p style={{ fontSize: "0.8125rem", color: "#475569", margin: 0, lineHeight: 1.45 }}>
                  You caught {bombsHitCount} bombs and the session ended safely. Your results have
                  been saved as failed (not completed).
                </p>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: "10px",
                  width: "100%",
                }}
              >
                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #FECACA",
                    borderRadius: "12px",
                    padding: "10px 8px",
                  }}
                >
                  <div style={{ fontSize: "0.6875rem", fontWeight: 800, color: "#64748B", textTransform: "uppercase" }}>
                    Final Score
                  </div>
                  <div style={{ fontSize: "1.25rem", fontWeight: 900, color: "#EA580C" }}>
                    {score}
                  </div>
                </div>
                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #FECACA",
                    borderRadius: "12px",
                    padding: "10px 8px",
                  }}
                >
                  <div style={{ fontSize: "0.6875rem", fontWeight: 800, color: "#64748B", textTransform: "uppercase" }}>
                    Bombs Hit
                  </div>
                  <div style={{ fontSize: "1.25rem", fontWeight: 900, color: "#DC2626" }}>
                    {bombsHitCount}/{MAX_BOMB_HITS}
                  </div>
                </div>
                <div
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #E2E8F0",
                    borderRadius: "12px",
                    padding: "10px 8px",
                  }}
                >
                  <div style={{ fontSize: "0.6875rem", fontWeight: 800, color: "#64748B", textTransform: "uppercase" }}>
                    Fruits Caught
                  </div>
                  <div style={{ fontSize: "1.25rem", fontWeight: 900, color: "#16A34A" }}>
                    {fruitsCaughtCount}
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                  marginTop: "4px",
                }}
              >
                <button
                  onClick={handleRestartGame}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "11px 22px",
                    borderRadius: "12px",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.9375rem",
                    fontWeight: 800,
                    color: "#FFFFFF",
                    background: "linear-gradient(135deg, #DC2626 0%, #EA580C 100%)",
                    boxShadow: "0 6px 16px rgba(220, 38, 38, 0.28)",
                  }}
                >
                  <RotateCcw size={16} />
                  <span>Play Again</span>
                </button>
                <button
                  onClick={handleReturnToDifficultySelection}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "11px 18px",
                    borderRadius: "12px",
                    border: "1.5px solid #CBD5E1",
                    cursor: "pointer",
                    fontSize: "0.875rem",
                    fontWeight: 800,
                    color: "#334155",
                    background: "#FFFFFF",
                  }}
                >
                  <SlidersHorizontal size={15} />
                  <span>Change Difficulty</span>
                </button>
                <button
                  onClick={handleFinishAndShowResults}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "11px 18px",
                    borderRadius: "12px",
                    border: "1.5px solid #CBD5E1",
                    cursor: "pointer",
                    fontSize: "0.875rem",
                    fontWeight: 800,
                    color: "#334155",
                    background: "#FFFFFF",
                  }}
                >
                  <BarChart3 size={15} />
                  <span>View Results</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Level Complete Celebration & Rewards Overlay */}
        {isLevelComplete && !isGameOver && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(15, 23, 42, 0.42)",
              backdropFilter: "blur(4px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "20px",
              zIndex: 11,
              overflow: "hidden",
            }}
          >
            {/* Gentle Festive Confetti Accents */}
            {[
              { left: "14%", top: "16%", color: "#F97316", delay: "0s" },
              { left: "26%", top: "22%", color: "#22C55E", delay: "0.08s" },
              { left: "74%", top: "20%", color: "#FACC15", delay: "0.05s" },
              { left: "86%", top: "14%", color: "#EC4899", delay: "0.12s" },
              { left: "20%", top: "76%", color: "#38BDF8", delay: "0.1s" },
              { left: "80%", top: "78%", color: "#A855F7", delay: "0.14s" },
            ].map((dot, idx) => (
              <span
                key={idx}
                style={{
                  position: "absolute",
                  left: dot.left,
                  top: dot.top,
                  width: "12px",
                  height: "12px",
                  borderRadius: idx % 2 === 0 ? "999px" : "3px",
                  background: dot.color,
                  animation: `confettiBurst 0.9s ease-out ${dot.delay} forwards`,
                  pointerEvents: "none",
                }}
              />
            ))}

            <div
              style={{
                background: "linear-gradient(180deg, #FFFFFF 0%, #FFFBEB 100%)",
                borderRadius: "24px",
                padding: "24px 28px",
                textAlign: "center",
                border: "2.5px solid #F59E0B",
                boxShadow: "0 24px 48px rgba(15, 23, 42, 0.28)",
                maxWidth: "440px",
                width: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "14px",
              }}
            >
              {/* Animated 3-Star Rating */}
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                {[1, 2, 3].map((starNum) => {
                  const earned = starNum <= starsEarned;
                  return (
                    <div
                      key={starNum}
                      style={{
                        animation: earned
                          ? `starPopIn 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) ${(starNum - 1) * 0.12}s both`
                          : undefined,
                      }}
                    >
                      <Star
                        size={starNum === 2 ? 42 : 34}
                        color={earned ? "#D97706" : "#CBD5E1"}
                        fill={earned ? "#FACC15" : "#E2E8F0"}
                      />
                    </div>
                  );
                })}
              </div>

              <div>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "3px 12px",
                    borderRadius: "999px",
                    background: "#FEF3C7",
                    color: "#B45309",
                    fontSize: "0.75rem",
                    fontWeight: 800,
                    marginBottom: "6px",
                  }}
                >
                  <Trophy size={13} color="#D97706" />
                  <span>
                    {getDifficultyPreset(difficulty).label.toUpperCase()} LEVEL COMPLETE
                  </span>
                </div>
                <h2
                  style={{
                    fontSize: "1.375rem",
                    fontWeight: 900,
                    color: "#0F172A",
                    margin: "0 0 4px 0",
                  }}
                >
                  Great Balance Session!
                </h2>
                <p style={{ fontSize: "0.8125rem", color: "#475569", margin: 0, lineHeight: 1.45 }}>
                  {starsEarned === 3
                    ? "Outstanding balance control and quick reflexes — you earned all 3 stars!"
                    : starsEarned === 2
                      ? "Awesome weight shifting and steady focus across the orchard!"
                      : "Well done completing the round! Every reach strengthens your balance."}
                </p>
              </div>

              {/* Round Summary Metrics */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                  gap: "8px",
                  width: "100%",
                }}
              >
                {[
                  { label: "Score", value: String(score), color: "#EA580C" },
                  { label: "Caught", value: String(fruitsCaughtCount), color: "#16A34A" },
                  { label: "Best Streak", value: `${bestStreak}x`, color: "#D97706" },
                  { label: "Dodged", value: String(rottenAvoidedCount), color: "#7E22CE" },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    style={{
                      background: "#FFFFFF",
                      border: "1px solid #E2E8F0",
                      borderRadius: "12px",
                      padding: "8px 6px",
                    }}
                  >
                    <div style={{ fontSize: "0.6875rem", fontWeight: 700, color: "#64748B" }}>
                      {stat.label}
                    </div>
                    <div style={{ fontSize: "1.0625rem", fontWeight: 900, color: stat.color }}>
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* Unlocked Achievements */}
              {achievements.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "center",
                    gap: "6px",
                    width: "100%",
                  }}
                >
                  {achievements.map((ach) => (
                    <span
                      key={ach.id}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "4px 10px",
                        borderRadius: "999px",
                        background: "#FFFBEB",
                        border: "1px solid #FDE68A",
                        color: "#92400E",
                        fontSize: "0.75rem",
                        fontWeight: 700,
                      }}
                    >
                      <Award size={12} color="#D97706" />
                      <span>{ach.title}</span>
                    </span>
                  ))}
                </div>
              )}

              {/* Actions */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexWrap: "wrap",
                  gap: "10px",
                  marginTop: "4px",
                }}
              >
                <button
                  onClick={handleFinishAndShowResults}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "10px 20px",
                    borderRadius: "12px",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.9375rem",
                    fontWeight: 800,
                    color: "#FFFFFF",
                    background: "linear-gradient(135deg, #0D9488 0%, #16A34A 100%)",
                    boxShadow: "0 6px 16px rgba(13, 148, 136, 0.28)",
                  }}
                >
                  <BarChart3 size={16} />
                  <span>View Results Dashboard</span>
                </button>
                {normalizeFruitCatcherDifficulty(difficulty) !== "hard" && (
                  <button
                    onClick={handleAdvanceNextLevel}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "7px",
                      padding: "10px 18px",
                      borderRadius: "12px",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "0.875rem",
                      fontWeight: 800,
                      color: "#FFFFFF",
                      background: "linear-gradient(135deg, #EA580C 0%, #D97706 100%)",
                      boxShadow: "0 6px 16px rgba(234, 88, 12, 0.26)",
                    }}
                  >
                    <span>Next Level</span>
                    <ArrowRight size={15} />
                  </button>
                )}
                <button
                  onClick={handleRestartGame}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "10px 18px",
                    borderRadius: "12px",
                    border: "1.5px solid #CBD5E1",
                    cursor: "pointer",
                    fontSize: "0.875rem",
                    fontWeight: 800,
                    color: "#334155",
                    background: "#FFFFFF",
                  }}
                >
                  <RotateCcw size={15} />
                  <span>Play Again</span>
                </button>
                <button
                  onClick={handleReturnToDifficultySelection}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "10px 16px",
                    borderRadius: "12px",
                    border: "1.5px solid #CBD5E1",
                    cursor: "pointer",
                    fontSize: "0.875rem",
                    fontWeight: 800,
                    color: "#334155",
                    background: "#FFFFFF",
                  }}
                >
                  <SlidersHorizontal size={14} />
                  <span>Change Difficulty</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Clean Pause State Overlay */}
        {isPaused && !isLevelComplete && !isGameOver && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(15, 23, 42, 0.36)",
              backdropFilter: "blur(3px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "20px",
              zIndex: 10,
            }}
          >
            <div
              style={{
                background: "#FFFFFF",
                borderRadius: "20px",
                padding: "28px 34px",
                textAlign: "center",
                border: "2px solid #FDBA74",
                boxShadow: "0 20px 40px rgba(15, 23, 42, 0.22)",
                maxWidth: "340px",
                width: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "14px",
              }}
            >
              <div
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "14px",
                  background: "linear-gradient(135deg, #FFEDD5 0%, #DCFCE7 100%)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <FruitBasketIcon size={32} />
              </div>
              <div>
                <h2 style={{ fontSize: "1.25rem", fontWeight: 800, color: "#0F172A", margin: "0 0 4px 0" }}>
                  Game Paused
                </h2>
                <p style={{ fontSize: "0.875rem", color: "#64748B", margin: 0 }}>
                  Take a rest whenever needed. Click Resume when ready.
                </p>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", width: "100%" }}>
                <button
                  onClick={() => setIsPaused(false)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "8px",
                    padding: "10px 22px",
                    borderRadius: "10px",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.9375rem",
                    fontWeight: 800,
                    color: "#FFFFFF",
                    background: "linear-gradient(135deg, #16A34A 0%, #059669 100%)",
                    boxShadow: "0 4px 12px rgba(22, 163, 74, 0.3)",
                  }}
                >
                  <Play size={15} fill="#FFFFFF" />
                  <span>Resume Game</span>
                </button>
                <button
                  onClick={handleReturnToDifficultySelection}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "7px",
                    padding: "8px 18px",
                    borderRadius: "10px",
                    border: "1px solid #CBD5E1",
                    cursor: "pointer",
                    fontSize: "0.8125rem",
                    fontWeight: 700,
                    color: "#475569",
                    background: "#F8FAFC",
                  }}
                >
                  <SlidersHorizontal size={14} />
                  <span>Change Difficulty</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      </div>
    </FullScreenGameLayout>
  );
};
