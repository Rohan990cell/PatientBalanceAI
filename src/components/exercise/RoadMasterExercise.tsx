import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Flag,
  Gauge,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  XCircle,
} from "lucide-react";
import { FullScreenGameLayout } from "../layout/FullScreenGameLayout";
import { PatientProfile } from "../../types/patient";
import { useBalanceBoard } from "../../context/HardwareContext";
import { mapCopToBoard } from "../../utils/copMapping";
import { PdfReportService } from "../../services/pdfReportService";
import {
  RoadControlPauseReason,
  RoadMasterControlConfig,
  RoadMasterControlEngine,
  RoadMasterControlSnapshot,
  SpeedControlMode,
} from "../../utils/roadMasterControl";
import {
  DEFAULT_ROAD_PERSPECTIVE,
  formatRoadDistance,
  formatRoadTimer,
  LANE_LABELS,
  mapRoadUToViewportXPercent,
  projectRoadSlice,
  RoadPerspectiveConfig,
} from "../../utils/roadMasterEnvironment";
import {
  mapDistanceMetersToPerspectiveT,
  RoadMasterTrafficConfig,
  RoadMasterTrafficEngine,
  RoadMasterTrafficSnapshot,
  TrafficColorVariant,
  TrafficEntity,
} from "../../utils/roadMasterTraffic";
import {
  CoinCollectionBurst,
  CoinEntity,
  RoadMasterRewardsConfig,
  RoadMasterRewardsEngine,
  RoadMasterRewardsSnapshot,
  VisibleCheckpointGate,
} from "../../utils/roadMasterRewards";
import {
  CLINICIAN_SAFE_MOVEMENT_LIMITS,
  ClinicianMovementOverrides,
  DEFAULT_ROAD_MASTER_DIFFICULTY,
  getDifficultyPreset,
  resolveDifficultyBundle,
  resolveSessionDifficultyImmutable,
  ROAD_MASTER_DIFFICULTIES,
  ROAD_MASTER_DIFFICULTY_CONFIG,
  RoadMasterDifficulty,
} from "../../utils/roadMasterDifficulty";
import { RoadMasterAudioService } from "../../utils/roadMasterAudio";
import {
  buildRoadMasterSessionSummary,
  createFreshSpeedTracker,
  formatRoadMetricNumber,
  formatRoadSpeedKmh,
  formatRoadSummaryDistance,
  formatRoadSummaryDuration,
  recordGenuineSpeedSample,
  RecordedRoadMasterCopPoint,
  recordRoadMasterCopPoint,
  ROAD_MASTER_NON_DIAGNOSTIC_NOTICE,
  RoadMasterSessionSummary,
  RoadMasterSpeedTracker,
  saveRoadMasterSessionResult,
} from "../../utils/roadMasterResults";

export interface RoadMasterExerciseProps {
  patient?: PatientProfile;
  onExit?: () => void;
  onResultFullScreenChange?: (isFullScreen: boolean) => void;
  onNavigateToDashboard?: () => void;
}

export const RoadMasterIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="rmRoadGrad" x1="20" y1="6" x2="20" y2="38" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#3B82F6" />
        <stop offset="100%" stopColor="#10B981" />
      </linearGradient>
    </defs>
    {/* Perspective Road Base */}
    <path d="M13 7H27L36 35H4L13 7Z" fill="url(#rmRoadGrad)" opacity="0.2" />
    <path d="M14.5 9H25.5L32.5 34H7.5L14.5 9Z" fill="#1E293B" />
    {/* Center Lane Dashes */}
    <line x1="20" y1="11" x2="20" y2="15" stroke="#F8FAFC" strokeWidth="1.6" strokeLinecap="round" />
    <line x1="20" y1="18" x2="20" y2="23" stroke="#F8FAFC" strokeWidth="1.8" strokeLinecap="round" />
    {/* Stylized Arcade Car */}
    <rect x="12" y="21" width="16" height="9" rx="3" fill="#2563EB" />
    <path d="M14.5 21L16.5 16.5H23.5L25.5 21H14.5Z" fill="#10B981" />
    <rect x="14" y="24.5" width="3" height="2.2" rx="1" fill="#FEF08A" />
    <rect x="23" y="24.5" width="3" height="2.2" rx="1" fill="#FEF08A" />
    <rect x="13" y="29" width="3.2" height="3.2" rx="1" fill="#0F172A" />
    <rect x="23.8" y="29" width="3.2" height="3.2" rx="1" fill="#0F172A" />
  </svg>
);

interface CarPhysicsDomRefs {
  carBodyRef: React.MutableRefObject<HTMLDivElement | null>;
  tireTreadLRef: React.MutableRefObject<SVGGElement | null>;
  tireTreadRRef: React.MutableRefObject<SVGGElement | null>;
  brakeLampLeftRef: React.MutableRefObject<SVGRectElement | null>;
  brakeLampRightRef: React.MutableRefObject<SVGRectElement | null>;
  brakeCoreLeftRef: React.MutableRefObject<SVGRectElement | null>;
  brakeCoreRightRef: React.MutableRefObject<SVGRectElement | null>;
  brakeCenterBarRef: React.MutableRefObject<SVGRectElement | null>;
}

function computeDynamicRoadPerspective(
  state: Pick<RoadMasterControlSnapshot, "speedKmh" | "isActiveControl" | "throttleIntensity" | "brakePressure">
): RoadPerspectiveConfig {
  const speedNorm = Math.max(0, Math.min(1, state.speedKmh / 95));
  const pitchOffset = state.isActiveControl
    ? state.throttleIntensity * 0.008 - state.brakePressure * 0.01
    : 0;
  return {
    horizonYRatio: DEFAULT_ROAD_PERSPECTIVE.horizonYRatio + pitchOffset,
    roadTopHalfWidthRatio: DEFAULT_ROAD_PERSPECTIVE.roadTopHalfWidthRatio + speedNorm * 0.003,
    roadBottomHalfWidthRatio: DEFAULT_ROAD_PERSPECTIVE.roadBottomHalfWidthRatio + speedNorm * 0.015,
  };
}

const RearViewPlayerCar: React.FC<{
  bankDeg: number;
  speedMode: SpeedControlMode | null;
  brakePressure: number;
  throttleIntensity: number;
  isActiveControl: boolean;
  lateralVelocityU?: number;
  physicsRefs?: CarPhysicsDomRefs;
}> = ({
  bankDeg,
  speedMode,
  brakePressure,
  throttleIntensity,
  isActiveControl,
  lateralVelocityU = 0,
  physicsRefs,
}) => {
  const isBraking = isActiveControl && (speedMode === "BRAKING" || brakePressure > 0.02);
  const isAccelerating = isActiveControl && (speedMode === "ACCELERATING" || throttleIntensity > 0.02);
  const isTurningLeft = lateralVelocityU < -0.22;
  const isTurningRight = lateralVelocityU > 0.22;
  const brakeAlpha = isBraking ? Math.max(0.35, Math.min(1, brakePressure)) : 0;

  return (
    <div
      ref={physicsRefs?.carBodyRef}
      style={{
        transform: `translateY(0px) rotate(${bankDeg.toFixed(2)}deg) scale(1)`,
        transformOrigin: "center bottom",
      }}
    >
      <svg
        viewBox="0 0 220 156"
        style={{
          width: "100%",
          height: "auto",
          display: "block",
          overflow: "visible",
        }}
        role="img"
        aria-label="Player race car viewed from behind controlled by Wii Balance Board COP"
      >
        <defs>
          <linearGradient id="carBodyBlue" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="42%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#1E3A8A" />
          </linearGradient>
          <linearGradient id="carRoofBlue" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#60A5FA" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
          <linearGradient id="carRearGlass" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0F172A" />
            <stop offset="55%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#334155" />
          </linearGradient>
          <linearGradient id="carGreenStripe" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={isAccelerating ? "#6EE7B7" : "#34D399"} />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>
          <linearGradient id="carBumper" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
          <clipPath id="tireClipL">
            <rect x="20" y="96" width="28" height="44" rx="8" />
          </clipPath>
          <clipPath id="tireClipR">
            <rect x="172" y="96" width="28" height="44" rx="8" />
          </clipPath>
          <filter id="taillightGlow" x="-40%" y="-50%" width="180%" height="200%">
            <feGaussianBlur stdDeviation={isBraking ? "6.2" : "2.4"} result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Ground Shadow */}
        <ellipse cx="110" cy="142" rx="92" ry="12" fill="#020617" opacity="0.45" />

        {/* Wide Rear Tires with animated wheel-rotation treads locked to scrollMeters */}
        <rect x="20" y="96" width="28" height="44" rx="8" fill="#0F172A" stroke="#334155" strokeWidth="1.5" />
        <g clipPath="url(#tireClipL)">
          <g ref={physicsRefs?.tireTreadLRef}>
            {[-12, 0, 12, 24, 36, 48].map((dy) => (
              <rect key={dy} x="23" y={96 + dy} width="22" height="5" rx="1.5" fill="#334155" opacity="0.72" />
            ))}
          </g>
        </g>

        <rect x="172" y="96" width="28" height="44" rx="8" fill="#0F172A" stroke="#334155" strokeWidth="1.5" />
        <g clipPath="url(#tireClipR)">
          <g ref={physicsRefs?.tireTreadRRef}>
            {[-12, 0, 12, 24, 36, 48].map((dy) => (
              <rect key={dy} x="175" y={96 + dy} width="22" height="5" rx="1.5" fill="#334155" opacity="0.72" />
            ))}
          </g>
        </g>

        {/* Side Mirrors */}
        <path d="M36 52 L20 48 C17 48 16 55 20 58 L35 61 Z" fill="#1D4ED8" stroke="#1E3A8A" strokeWidth="1.2" />
        <path d="M184 52 L200 48 C203 48 204 55 200 58 L185 61 Z" fill="#1D4ED8" stroke="#1E3A8A" strokeWidth="1.2" />

        {/* Upper Cabin & Roof */}
        <path
          d="M52 24 C57 14 75 10 110 10 C145 10 163 14 168 24 L182 64 L38 64 Z"
          fill="url(#carRoofBlue)"
          stroke="#1E40AF"
          strokeWidth="1.5"
        />

        {/* Rear Windshield */}
        <path
          d="M59 27 C64 20 80 17 110 17 C140 17 156 20 161 27 L170 57 L50 57 Z"
          fill="url(#carRearGlass)"
          stroke="#475569"
          strokeWidth="1.5"
        />
        <path d="M68 23 L90 21 L76 52 L60 52 Z" fill="#E0F2FE" opacity="0.18" />

        {/* Main Rear Quarter Panels & Trunk */}
        <path
          d="M28 72 C28 60 40 56 54 56 L166 56 C180 56 192 60 192 72 L196 112 C196 123 186 130 174 130 L46 130 C34 130 24 123 24 112 Z"
          fill="url(#carBodyBlue)"
          stroke="#1E3A8A"
          strokeWidth="1.8"
        />

        {/* Signature Green Dual Racing Stripes */}
        <rect x="97" y="10" width="9" height="46" rx="1.5" fill="url(#carGreenStripe)" opacity="0.92" />
        <rect x="114" y="10" width="9" height="46" rx="1.5" fill="url(#carGreenStripe)" opacity="0.92" />
        <rect x="96" y="64" width="10" height="54" rx="1.5" fill="url(#carGreenStripe)" />
        <rect x="114" y="64" width="10" height="54" rx="1.5" fill="url(#carGreenStripe)" />

        {/* Aerodynamic Rear Wing / Spoiler + High-Mount Center Brake Light Bar (CHMSL) */}
        <rect x="33" y="54" width="154" height="10" rx="5" fill="#0F172A" stroke="#38BDF8" strokeWidth="1.4" />
        <rect x="44" y="56.5" width="132" height="3" rx="1.5" fill={isAccelerating ? "#34D399" : "#10B981"} opacity="0.95" />
        <rect
          ref={physicsRefs?.brakeCenterBarRef}
          x="74"
          y="55.2"
          width="72"
          height="4.6"
          rx="2.3"
          fill="#FF1E1E"
          stroke="#FEE2E2"
          strokeWidth="0.9"
          opacity={brakeAlpha}
        />
        <rect x="64" y="62" width="10" height="8" rx="2" fill="#1E293B" />
        <rect x="146" y="62" width="10" height="8" rx="2" fill="#1E293B" />

        {/* Rear License Badge */}
        <rect x="86" y="90" width="48" height="20" rx="4" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1.4" />
        <text
          x="110"
          y="103.5"
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="800"
          fill="#0F172A"
          fontFamily="system-ui, sans-serif"
          letterSpacing="0.8"
        >
          RM-01
        </text>

        {/* LED Brake & Tail Lights (illuminate bright red when braking, turn off cleanly when released) */}
        <g filter="url(#taillightGlow)">
          <rect
            ref={physicsRefs?.brakeLampLeftRef}
            x="34"
            y="75"
            width="40"
            height="15"
            rx="5"
            fill={isBraking ? "#FF1E1E" : "#B91C1C"}
            stroke={isBraking ? "#FCA5A5" : "#7F1D1D"}
            strokeWidth="1.4"
          />
          <rect
            ref={physicsRefs?.brakeCoreLeftRef}
            x="38"
            y="78.5"
            width="22"
            height="5"
            rx="2.5"
            fill="#FFFFFF"
            opacity={isBraking ? brakeAlpha : 0.16}
          />
          <rect
            x="63"
            y="78.5"
            width="7"
            height="5"
            rx="2"
            fill={isTurningLeft ? "#FEF08A" : "#CA8A04"}
            opacity={isTurningLeft ? 1 : 0.72}
          />

          <rect
            ref={physicsRefs?.brakeLampRightRef}
            x="146"
            y="75"
            width="40"
            height="15"
            rx="5"
            fill={isBraking ? "#FF1E1E" : "#B91C1C"}
            stroke={isBraking ? "#FCA5A5" : "#7F1D1D"}
            strokeWidth="1.4"
          />
          <rect
            ref={physicsRefs?.brakeCoreRightRef}
            x="160"
            y="78.5"
            width="22"
            height="5"
            rx="2.5"
            fill="#FFFFFF"
            opacity={isBraking ? brakeAlpha : 0.16}
          />
          <rect
            x="150"
            y="78.5"
            width="7"
            height="5"
            rx="2"
            fill={isTurningRight ? "#FEF08A" : "#CA8A04"}
            opacity={isTurningRight ? 1 : 0.72}
          />
        </g>

        {/* Lower Diffuser & Dual Exhaust Pipes (subtle blue glow when accelerating) */}
        <path
          d="M44 116 L176 116 L170 132 C168 135 162 136 156 136 L64 136 C58 136 52 135 50 132 Z"
          fill="url(#carBumper)"
          stroke="#334155"
          strokeWidth="1.2"
        />
        <rect x="84" y="121" width="52" height="9" rx="3" fill="#020617" />
        <line x1="97" y1="121" x2="97" y2="130" stroke="#334155" strokeWidth="2" />
        <line x1="110" y1="121" x2="110" y2="130" stroke="#334155" strokeWidth="2" />
        <line x1="123" y1="121" x2="123" y2="130" stroke="#334155" strokeWidth="2" />

        <circle cx="62" cy="127" r="7" fill="#94A3B8" stroke="#475569" strokeWidth="1.4" />
        <circle cx="62" cy="127" r="4" fill={isAccelerating ? "#38BDF8" : "#0F172A"} />
        <circle cx="158" cy="127" r="7" fill="#94A3B8" stroke="#475569" strokeWidth="1.4" />
        <circle cx="158" cy="127" r="4" fill={isAccelerating ? "#38BDF8" : "#0F172A"} />
      </svg>
    </div>
  );
};

const ROAD_SEGMENT_LENGTH_METERS = 9;
const GRASS_BAND_LENGTH_METERS = 12;
const ROADSIDE_PROP_SPACING_METERS = 24;
const MAX_SCENE_VIEW_DISTANCE_METERS = 220;
const HUD_SYNC_INTERVAL_MS = 90;

const CAR_COLOR_PALETTES: Record<
  TrafficColorVariant,
  { bodyTop: string; bodyBottom: string; trim: string }
> = {
  amber: { bodyTop: "#FBBF24", bodyBottom: "#D97706", trim: "#FEF3C7" },
  teal: { bodyTop: "#2DD4BF", bodyBottom: "#0F766E", trim: "#CCFBF1" },
  coral: { bodyTop: "#FB7185", bodyBottom: "#BE123C", trim: "#FFE4E6" },
  violet: { bodyTop: "#A78BFA", bodyBottom: "#6D28D9", trim: "#EDE9FE" },
};

function drawTrafficEntities(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  entities: ReadonlyArray<TrafficEntity>,
  perspective: RoadPerspectiveConfig = DEFAULT_ROAD_PERSPECTIVE
): void {
  if (entities.length === 0) return;

  const sorted = [...entities].sort(
    (a, b) => b.relativeDistanceMeters - a.relativeDistanceMeters
  );

  for (const entity of sorted) {
    if (entity.relativeDistanceMeters < -2.2 || entity.relativeDistanceMeters > 105) {
      continue;
    }

    const t = mapDistanceMetersToPerspectiveT(entity.relativeDistanceMeters);
    if (t < 0.02 || t > 1.08) continue;

    const slice = projectRoadSlice(
      Math.max(0, Math.min(1.06, t)),
      width,
      height,
      perspective
    );
    const x = slice.centerX + slice.halfWidth * entity.roadU;
    const baseY = slice.y;
    const laneWidthPx = (slice.halfWidth * 2) / 3;

    const horizonFade =
      entity.relativeDistanceMeters > 84
        ? Math.max(0.28, 1 - (entity.relativeDistanceMeters - 84) / 22)
        : 1.0;

    ctx.save();
    ctx.globalAlpha = (entity.hasCollided ? 0.65 : 1.0) * horizonFade;

    if (entity.kind === "passenger-car") {
      const w = Math.max(10, laneWidthPx * 0.56);
      const h = w * 0.72;
      const palette = CAR_COLOR_PALETTES[entity.colorVariant] ?? CAR_COLOR_PALETTES.amber;

      // Ground shadow
      ctx.fillStyle = "rgba(2, 6, 23, 0.36)";
      ctx.beginPath();
      ctx.ellipse(x, baseY + h * 0.02, w * 0.52, h * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rear wheels
      const wheelW = w * 0.16;
      const wheelH = h * 0.32;
      ctx.fillStyle = "#0F172A";
      ctx.fillRect(x - w * 0.46, baseY - wheelH, wheelW, wheelH);
      ctx.fillRect(x + w * 0.3, baseY - wheelH, wheelW, wheelH);

      // Cabin & rear windshield
      ctx.fillStyle = palette.bodyTop;
      ctx.beginPath();
      ctx.roundRect(x - w * 0.34, baseY - h, w * 0.68, h * 0.56, Math.max(2, w * 0.12));
      ctx.fill();

      ctx.fillStyle = "#1E293B";
      ctx.beginPath();
      ctx.roundRect(x - w * 0.27, baseY - h * 0.9, w * 0.54, h * 0.34, Math.max(1.5, w * 0.07));
      ctx.fill();

      // Main rear body
      ctx.fillStyle = palette.bodyBottom;
      ctx.beginPath();
      ctx.roundRect(x - w * 0.48, baseY - h * 0.56, w * 0.96, h * 0.44, Math.max(2, w * 0.09));
      ctx.fill();

      // Trunk stripe accent
      ctx.fillStyle = palette.trim;
      ctx.fillRect(x - w * 0.28, baseY - h * 0.51, w * 0.56, Math.max(1.5, h * 0.06));

      // Taillights
      const lightW = w * 0.2;
      const lightH = h * 0.12;
      ctx.fillStyle = "#EF4444";
      ctx.fillRect(x - w * 0.43, baseY - h * 0.44, lightW, lightH);
      ctx.fillRect(x + w * 0.23, baseY - h * 0.44, lightW, lightH);

      // Lower bumper
      ctx.fillStyle = "#1E293B";
      ctx.fillRect(x - w * 0.44, baseY - h * 0.2, w * 0.88, h * 0.11);
    } else if (entity.kind === "truck") {
      const w = Math.max(12, laneWidthPx * 0.66);
      const h = w * 1.12;

      // Ground shadow
      ctx.fillStyle = "rgba(2, 6, 23, 0.42)";
      ctx.beginPath();
      ctx.ellipse(x, baseY + h * 0.02, w * 0.54, h * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();

      // Heavy dual rear wheels
      const wheelW = w * 0.19;
      const wheelH = h * 0.2;
      ctx.fillStyle = "#0F172A";
      ctx.fillRect(x - w * 0.47, baseY - wheelH, wheelW, wheelH);
      ctx.fillRect(x + w * 0.28, baseY - wheelH, wheelW, wheelH);

      // Tall white/silver cargo container box
      ctx.fillStyle = "#F8FAFC";
      ctx.strokeStyle = "#64748B";
      ctx.lineWidth = Math.max(1, w * 0.022);
      ctx.beginPath();
      ctx.roundRect(x - w * 0.48, baseY - h, w * 0.96, h * 0.82, Math.max(2, w * 0.05));
      ctx.fill();
      ctx.stroke();

      // Blue/emerald company header band along cargo top
      ctx.fillStyle = "#1D4ED8";
      ctx.fillRect(x - w * 0.47, baseY - h * 0.98, w * 0.94, h * 0.14);

      // Roll-up rear door panel lines
      ctx.fillStyle = "#E2E8F0";
      ctx.fillRect(x - w * 0.38, baseY - h * 0.78, w * 0.76, h * 0.52);
      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = Math.max(0.8, w * 0.015);
      for (let r = 1; r <= 4; r++) {
        const lineY = baseY - h * (0.78 - r * 0.1);
        ctx.beginPath();
        ctx.moveTo(x - w * 0.38, lineY);
        ctx.lineTo(x + w * 0.38, lineY);
        ctx.stroke();
      }

      // Red/white high-visibility DOT reflector bar
      ctx.fillStyle = "#EF4444";
      ctx.fillRect(x - w * 0.44, baseY - h * 0.24, w * 0.88, h * 0.05);
      ctx.fillStyle = "#FFFFFF";
      for (let s = 0; s < 4; s++) {
        ctx.fillRect(x - w * 0.36 + s * w * 0.22, baseY - h * 0.24, w * 0.1, h * 0.05);
      }

      // Steel rear step bumper & brake lights
      ctx.fillStyle = "#334155";
      ctx.fillRect(x - w * 0.48, baseY - h * 0.18, w * 0.96, h * 0.09);
      ctx.fillStyle = "#EF4444";
      ctx.fillRect(x - w * 0.44, baseY - h * 0.165, w * 0.15, h * 0.055);
      ctx.fillRect(x + w * 0.29, baseY - h * 0.165, w * 0.15, h * 0.055);
      ctx.fillStyle = "#F59E0B";
      ctx.fillRect(x - w * 0.26, baseY - h * 0.165, w * 0.08, h * 0.055);
      ctx.fillRect(x + w * 0.18, baseY - h * 0.165, w * 0.08, h * 0.055);
    } else {
      // Stationary Road Obstacle: High-Visibility Striped Highway Barricade + Safety Cones
      const w = Math.max(12, laneWidthPx * 0.64);
      const h = w * 0.48;

      ctx.fillStyle = "rgba(2, 6, 23, 0.35)";
      ctx.beginPath();
      ctx.ellipse(x, baseY + h * 0.04, w * 0.52, h * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Steel A-frame legs
      ctx.fillStyle = "#475569";
      ctx.fillRect(x - w * 0.34, baseY - h * 0.85, w * 0.08, h * 0.85);
      ctx.fillRect(x + w * 0.26, baseY - h * 0.85, w * 0.08, h * 0.85);

      // Orange & white striped barricade plank
      ctx.fillStyle = "#F97316";
      ctx.strokeStyle = "#7C2D12";
      ctx.lineWidth = Math.max(1, w * 0.02);
      ctx.beginPath();
      ctx.roundRect(x - w * 0.42, baseY - h * 0.86, w * 0.84, h * 0.42, Math.max(2, w * 0.04));
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#FFFFFF";
      for (let s = -1; s <= 1; s++) {
        ctx.fillRect(x + s * w * 0.24 - w * 0.06, baseY - h * 0.84, w * 0.12, h * 0.38);
      }

      // Flanking Orange/White Traffic Cones
      for (const side of [-1, 1] as const) {
        const coneX = x + side * w * 0.42;
        const coneW = w * 0.19;
        const coneH = h * 0.72;
        ctx.fillStyle = "#EA580C";
        ctx.fillRect(coneX - coneW * 0.65, baseY - coneH * 0.16, coneW * 1.3, coneH * 0.16);
        ctx.beginPath();
        ctx.moveTo(coneX, baseY - coneH);
        ctx.lineTo(coneX - coneW * 0.5, baseY - coneH * 0.12);
        ctx.lineTo(coneX + coneW * 0.5, baseY - coneH * 0.12);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#F8FAFC";
        ctx.beginPath();
        ctx.moveTo(coneX - coneW * 0.22, baseY - coneH * 0.6);
        ctx.lineTo(coneX + coneW * 0.22, baseY - coneH * 0.6);
        ctx.lineTo(coneX + coneW * 0.3, baseY - coneH * 0.4);
        ctx.lineTo(coneX - coneW * 0.3, baseY - coneH * 0.4);
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.restore();
  }
}

function drawCheckpointGate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  gate: VisibleCheckpointGate | null,
  celebrationStrength: number,
  perspective: RoadPerspectiveConfig = DEFAULT_ROAD_PERSPECTIVE
): void {
  if (!gate || gate.relativeDistanceMeters < -2.0 || gate.relativeDistanceMeters > 98) {
    return;
  }

  const t = mapDistanceMetersToPerspectiveT(gate.relativeDistanceMeters);
  if (t < 0.02 || t > 1.04) return;

  const slice = projectRoadSlice(
    Math.max(0, Math.min(1.02, t)),
    width,
    height,
    perspective
  );
  const leftEdge = slice.centerX - slice.halfWidth;
  const rightEdge = slice.centerX + slice.halfWidth;
  const roadWidth = slice.halfWidth * 2;
  const lineH = Math.max(3, 10 * slice.scale);

  ctx.save();

  // Checkered Finish/Checkpoint Strip across all 3 lanes on asphalt
  const squares = 12;
  const sqW = roadWidth / squares;
  for (let i = 0; i < squares; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#F8FAFC" : "#10B981";
    ctx.fillRect(leftEdge + i * sqW, slice.y - lineH * 0.5, sqW + 0.5, lineH);
  }

  // Left & Right Overhead Arch Pylons + Cross Banner
  const pillarW = Math.max(4, 14 * slice.scale);
  const archHeight = Math.max(24, 122 * slice.scale);
  const bannerH = Math.max(12, 34 * slice.scale);

  ctx.fillStyle = "#1D4ED8";
  ctx.fillRect(leftEdge - pillarW * 1.15, slice.y - archHeight, pillarW, archHeight);
  ctx.fillRect(rightEdge + pillarW * 0.15, slice.y - archHeight, pillarW, archHeight);

  // Arch Cross Banner
  const bannerX = leftEdge - pillarW * 1.15;
  const bannerW = roadWidth + pillarW * 2.3;
  ctx.fillStyle = celebrationStrength > 0 ? "#059669" : "#0F172A";
  ctx.strokeStyle = "#FACC15";
  ctx.lineWidth = Math.max(1.2, 2.5 * slice.scale);
  ctx.beginPath();
  ctx.roundRect(bannerX, slice.y - archHeight - bannerH * 0.15, bannerW, bannerH, Math.max(3, 8 * slice.scale));
  ctx.fill();
  ctx.stroke();

  if (slice.scale >= 0.18) {
    ctx.fillStyle = "#FEF08A";
    ctx.font = `800 ${Math.max(8, Math.round(17 * slice.scale))}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `CHECKPOINT ${gate.checkpointNumber}`,
      slice.centerX,
      slice.y - archHeight + bannerH * 0.35
    );
  }

  ctx.restore();
}

function drawCollectibleCoins(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  coins: ReadonlyArray<CoinEntity>,
  perspective: RoadPerspectiveConfig = DEFAULT_ROAD_PERSPECTIVE
): void {
  if (coins.length === 0) return;

  const sorted = [...coins].sort(
    (a, b) => b.relativeDistanceMeters - a.relativeDistanceMeters
  );

  for (const coin of sorted) {
    if (coin.hasCollected || coin.relativeDistanceMeters < -2 || coin.relativeDistanceMeters > 96) {
      continue;
    }

    const t = mapDistanceMetersToPerspectiveT(coin.relativeDistanceMeters);
    if (t < 0.02 || t > 1.05) continue;

    const slice = projectRoadSlice(
      Math.max(0, Math.min(1.04, t)),
      width,
      height,
      perspective
    );
    const x = slice.centerX + slice.halfWidth * coin.roadU;
    const laneW = (slice.halfWidth * 2) / 3;
    const radius = Math.max(5, laneW * 0.155);
    const hoverOffset = Math.max(6, radius * 1.45 + Math.sin(coin.spinPhaseRad * 2) * radius * 0.18);
    const cy = slice.y - hoverOffset;
    const spinScale = 0.38 + 0.62 * Math.abs(Math.cos(coin.spinPhaseRad));

    ctx.save();

    // Soft golden floor shadow
    ctx.fillStyle = "rgba(250, 204, 21, 0.35)";
    ctx.beginPath();
    ctx.ellipse(x, slice.y, radius * 0.9, Math.max(2, radius * 0.25), 0, 0, Math.PI * 2);
    ctx.fill();

    // Outer metallic gold rim
    ctx.fillStyle = "#D97706";
    ctx.beginPath();
    ctx.ellipse(x, cy, Math.max(2.5, radius * spinScale), radius, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bright gold coin face
    ctx.fillStyle = "#FACC15";
    ctx.beginPath();
    ctx.ellipse(x, cy, Math.max(2, radius * 0.84 * spinScale), radius * 0.86, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp shine stripe
    ctx.fillStyle = "#FEF9C3";
    ctx.beginPath();
    ctx.ellipse(
      x - radius * 0.18 * spinScale,
      cy - radius * 0.15,
      Math.max(1, radius * 0.25 * spinScale),
      radius * 0.45,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    ctx.restore();
  }
}

function drawCoinBursts(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bursts: ReadonlyArray<CoinCollectionBurst>,
  perspective: RoadPerspectiveConfig = DEFAULT_ROAD_PERSPECTIVE
): void {
  if (bursts.length === 0) return;

  const slice = projectRoadSlice(0.84, width, height, perspective);
  for (const burst of bursts) {
    const tElapsed = 1.0 - Math.max(0, Math.min(1, burst.progressRemaining));
    const alpha = Math.max(0, 1.0 - tElapsed);
    const x = slice.centerX + slice.halfWidth * burst.roadU;
    const baseY = slice.y - 38 - tElapsed * 56;
    const ringRadius = 18 + tElapsed * 34;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = "#FACC15";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, slice.y - 26, ringRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Rising gold sparkles
    ctx.fillStyle = "#FEF08A";
    for (let k = 0; k < 5; k++) {
      const ang = (Math.PI * 2 * k) / 5 + tElapsed * 1.4;
      const sx = x + Math.cos(ang) * ringRadius * 0.9;
      const sy = slice.y - 26 + Math.sin(ang) * ringRadius * 0.65 - tElapsed * 20;
      ctx.beginPath();
      ctx.arc(sx, sy, 4 * alpha + 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#FACC15";
    ctx.strokeStyle = "#78350F";
    ctx.lineWidth = 3;
    ctx.font = "800 18px system-ui, sans-serif";
    ctx.textAlign = "center";
    const label = `+${burst.pointsAwarded}`;
    ctx.strokeText(label, x, baseY);
    ctx.fillText(label, x, baseY);
    ctx.restore();
  }
}

function drawHighwayScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: Pick<
    RoadMasterControlSnapshot,
    "scrollMeters" | "currentLane" | "speedKmh" | "isActiveControl" | "throttleIntensity" | "brakePressure"
  >,
  trafficEntities: ReadonlyArray<TrafficEntity> = [],
  rewardsSnapshot?: Pick<
    RoadMasterRewardsSnapshot,
    "coins" | "coinBursts" | "visibleCheckpoint" | "checkpointCelebrationStrength"
  >
): void {
  const perspective = computeDynamicRoadPerspective(state);
  const horizonY = Math.round(height * perspective.horizonYRatio);
  const scroll = state.scrollMeters;

  // 1. Daylight Sky Gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, "#38BDF8");
  skyGrad.addColorStop(0.55, "#BAE6FD");
  skyGrad.addColorStop(1, "#E0F2FE");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, horizonY + 2);

  // Soft Warm Sun & Halo
  const sunX = width * 0.82;
  const sunY = horizonY * 0.32;
  const sunHalo = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, Math.min(width, height) * 0.14);
  sunHalo.addColorStop(0, "rgba(254, 240, 138, 0.95)");
  sunHalo.addColorStop(0.35, "rgba(253, 224, 71, 0.32)");
  sunHalo.addColorStop(1, "rgba(253, 224, 71, 0)");
  ctx.fillStyle = sunHalo;
  ctx.beginPath();
  ctx.arc(sunX, sunY, Math.min(width, height) * 0.14, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#FEF9C3";
  ctx.beginPath();
  ctx.arc(sunX, sunY, Math.max(14, Math.min(width, height) * 0.036), 0, Math.PI * 2);
  ctx.fill();

  // Gentle Drifting Clouds
  const cloudDrift = (scroll * 0.35) % (width + 260);
  const drawCloud = (baseX: number, y: number, scale: number) => {
    const cx = ((baseX - cloudDrift + width + 260) % (width + 260)) - 130;
    ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
    ctx.beginPath();
    ctx.arc(cx, y, 16 * scale, 0, Math.PI * 2);
    ctx.arc(cx + 17 * scale, y - 5 * scale, 21 * scale, 0, Math.PI * 2);
    ctx.arc(cx + 36 * scale, y, 15 * scale, 0, Math.PI * 2);
    ctx.fill();
  };
  drawCloud(width * 0.22, horizonY * 0.3, 1.0);
  drawCloud(width * 0.56, horizonY * 0.44, 0.85);
  drawCloud(width * 0.94, horizonY * 0.25, 0.72);

  // Distant Rolling Blue-Green Hills along Horizon
  ctx.fillStyle = "#6EE7B7";
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.quadraticCurveTo(width * 0.18, horizonY - 28, width * 0.36, horizonY - 4);
  ctx.quadraticCurveTo(width * 0.56, horizonY - 22, width * 0.78, horizonY - 6);
  ctx.quadraticCurveTo(width * 0.9, horizonY - 18, width, horizonY);
  ctx.lineTo(width, horizonY + 2);
  ctx.lineTo(0, horizonY + 2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#34D399";
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.quadraticCurveTo(width * 0.12, horizonY - 14, width * 0.28, horizonY);
  ctx.quadraticCurveTo(width * 0.48, horizonY - 17, width * 0.68, horizonY);
  ctx.quadraticCurveTo(width * 0.86, horizonY - 15, width, horizonY - 2);
  ctx.lineTo(width, horizonY + 2);
  ctx.lineTo(0, horizonY + 2);
  ctx.closePath();
  ctx.fill();

  // 2. Meadow Grass Base below Horizon (perspective-locked to scrollMeters)
  const grassGrad = ctx.createLinearGradient(0, horizonY, 0, height);
  grassGrad.addColorStop(0, "#34D399");
  grassGrad.addColorStop(0.45, "#10B981");
  grassGrad.addColorStop(1, "#059669");
  ctx.fillStyle = grassGrad;
  ctx.fillRect(0, horizonY, width, height - horizonY);

  const nearSlice = projectRoadSlice(1, width, height, perspective);
  const farSlice = projectRoadSlice(0, width, height, perspective);

  const baseGrassIndex = Math.floor((scroll - 2) / GRASS_BAND_LENGTH_METERS);
  for (let k = 0; k < 20; k++) {
    const worldGrassIndex = baseGrassIndex + k;
    if (((worldGrassIndex % 2) + 2) % 2 !== 0) continue;
    const dNear = worldGrassIndex * GRASS_BAND_LENGTH_METERS - scroll;
    const dFar = dNear + GRASS_BAND_LENGTH_METERS;
    if (dFar <= -1.0 || dNear >= MAX_SCENE_VIEW_DISTANCE_METERS) continue;

    const t0 = Math.max(
      0.01,
      Math.min(1, mapDistanceMetersToPerspectiveT(Math.min(MAX_SCENE_VIEW_DISTANCE_METERS, dFar)))
    );
    const t1 = Math.max(
      0.01,
      Math.min(1, mapDistanceMetersToPerspectiveT(Math.max(-1.0, dNear)))
    );
    if (t1 <= t0) continue;

    const s0 = projectRoadSlice(t0, width, height, perspective);
    const s1 = projectRoadSlice(t1, width, height, perspective);
    ctx.fillStyle = "rgba(4, 120, 87, 0.24)";
    ctx.fillRect(0, s0.y, width, Math.max(1, s1.y - s0.y + 0.5));
  }

  // 3. Highway Shoulder Rumble Base & Smooth Asphalt Polygon
  const outerFarLeft = farSlice.centerX - farSlice.halfWidth - farSlice.shoulderWidth;
  const outerFarRight = farSlice.centerX + farSlice.halfWidth + farSlice.shoulderWidth;
  const outerNearLeft = nearSlice.centerX - nearSlice.halfWidth - nearSlice.shoulderWidth;
  const outerNearRight = nearSlice.centerX + nearSlice.halfWidth + nearSlice.shoulderWidth;

  ctx.fillStyle = "#E2E8F0";
  ctx.beginPath();
  ctx.moveTo(outerFarLeft, farSlice.y);
  ctx.lineTo(outerFarRight, farSlice.y);
  ctx.lineTo(outerNearRight, nearSlice.y);
  ctx.lineTo(outerNearLeft, nearSlice.y);
  ctx.closePath();
  ctx.fill();

  const asphaltGrad = ctx.createLinearGradient(0, horizonY, 0, height);
  asphaltGrad.addColorStop(0, "#475569");
  asphaltGrad.addColorStop(0.3, "#334155");
  asphaltGrad.addColorStop(1, "#1E293B");

  ctx.fillStyle = asphaltGrad;
  ctx.beginPath();
  ctx.moveTo(farSlice.centerX - farSlice.halfWidth, farSlice.y);
  ctx.lineTo(farSlice.centerX + farSlice.halfWidth, farSlice.y);
  ctx.lineTo(nearSlice.centerX + nearSlice.halfWidth, nearSlice.y);
  ctx.lineTo(nearSlice.centerX - nearSlice.halfWidth, nearSlice.y);
  ctx.closePath();
  ctx.fill();

  // Subtle longitudinal tire-wear tracks in all three lanes for extra speed/depth perception
  ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
  for (const laneCenterU of [-2 / 3, 0, 2 / 3] as const) {
    for (const trackOffset of [-0.11, 0.11] as const) {
      const trackU = laneCenterU + trackOffset;
      ctx.beginPath();
      ctx.moveTo(farSlice.centerX + farSlice.halfWidth * (trackU - 0.025), farSlice.y);
      ctx.lineTo(farSlice.centerX + farSlice.halfWidth * (trackU + 0.025), farSlice.y);
      ctx.lineTo(nearSlice.centerX + nearSlice.halfWidth * (trackU + 0.03), nearSlice.y);
      ctx.lineTo(nearSlice.centerX + nearSlice.halfWidth * (trackU - 0.03), nearSlice.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Dynamic Active Lane Highlight (Left [-1, -1/3], Center [-1/3, +1/3], Right [+1/3, +1])
  const laneULeft = state.currentLane === 0 ? -1 : state.currentLane === 1 ? -1 / 3 : 1 / 3;
  const laneURight = laneULeft + 2 / 3;
  ctx.fillStyle = state.isActiveControl ? "rgba(56, 189, 248, 0.14)" : "rgba(148, 163, 184, 0.08)";
  ctx.beginPath();
  ctx.moveTo(farSlice.centerX + farSlice.halfWidth * laneULeft, farSlice.y);
  ctx.lineTo(farSlice.centerX + farSlice.halfWidth * laneURight, farSlice.y);
  ctx.lineTo(nearSlice.centerX + nearSlice.halfWidth * laneURight, nearSlice.y);
  ctx.lineTo(nearSlice.centerX + nearSlice.halfWidth * laneULeft, nearSlice.y);
  ctx.closePath();
  ctx.fill();

  // Alternating Shoulder Curb Blocks + Dashed Lane Dividers (same 1/z perspective as obstacles)
  const baseSegIndex = Math.floor((scroll - 2) / ROAD_SEGMENT_LENGTH_METERS);
  for (let k = 0; k < 26; k++) {
    const worldSegIndex = baseSegIndex + k;
    const dNear = worldSegIndex * ROAD_SEGMENT_LENGTH_METERS - scroll;
    const dFar = dNear + ROAD_SEGMENT_LENGTH_METERS * 0.56;
    if (dFar <= -1.0 || dNear >= MAX_SCENE_VIEW_DISTANCE_METERS) continue;

    const t0 = Math.max(
      0.01,
      Math.min(1, mapDistanceMetersToPerspectiveT(Math.min(MAX_SCENE_VIEW_DISTANCE_METERS, dFar)))
    );
    const t1 = Math.max(
      0.01,
      Math.min(1, mapDistanceMetersToPerspectiveT(Math.max(-1.0, dNear)))
    );
    if (t1 <= t0) continue;

    const s0 = projectRoadSlice(t0, width, height, perspective);
    const s1 = projectRoadSlice(t1, width, height, perspective);

    ctx.fillStyle = ((worldSegIndex % 2) + 2) % 2 === 0 ? "#EF4444" : "#3B82F6";
    ctx.beginPath();
    ctx.moveTo(s0.centerX - s0.halfWidth - s0.shoulderWidth, s0.y);
    ctx.lineTo(s0.centerX - s0.halfWidth, s0.y);
    ctx.lineTo(s1.centerX - s1.halfWidth, s1.y);
    ctx.lineTo(s1.centerX - s1.halfWidth - s1.shoulderWidth, s1.y);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(s0.centerX + s0.halfWidth, s0.y);
    ctx.lineTo(s0.centerX + s0.halfWidth + s0.shoulderWidth, s0.y);
    ctx.lineTo(s1.centerX + s1.halfWidth + s1.shoulderWidth, s1.y);
    ctx.lineTo(s1.centerX + s1.halfWidth, s1.y);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(248, 250, 252, 0.92)";
    const dashHalfW0 = Math.max(1.2, 4.4 * s0.scale);
    const dashHalfW1 = Math.max(1.4, 4.4 * s1.scale);
    for (const dividerIndex of [0, 1] as const) {
      const x0 = s0.centerX + s0.laneDividerOffsets[dividerIndex];
      const x1 = s1.centerX + s1.laneDividerOffsets[dividerIndex];
      ctx.beginPath();
      ctx.moveTo(x0 - dashHalfW0, s0.y);
      ctx.lineTo(x0 + dashHalfW0, s0.y);
      ctx.lineTo(x1 + dashHalfW1, s1.y);
      ctx.lineTo(x1 - dashHalfW1, s1.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Solid White Outer Edge Lines
  ctx.strokeStyle = "#F8FAFC";
  ctx.lineCap = "butt";
  ctx.lineWidth = Math.max(2.5, width * 0.0045);
  ctx.beginPath();
  ctx.moveTo(farSlice.centerX - farSlice.halfWidth + 1, farSlice.y);
  ctx.lineTo(nearSlice.centerX - nearSlice.halfWidth + 2, nearSlice.y);
  ctx.moveTo(farSlice.centerX + farSlice.halfWidth - 1, farSlice.y);
  ctx.lineTo(nearSlice.centerX + nearSlice.halfWidth - 2, nearSlice.y);
  ctx.stroke();

  // 4. Roadside Scenery: Scaling Marker Posts & Trees (perspective-locked far-to-near)
  const basePropIndex = Math.floor((scroll - 1) / ROADSIDE_PROP_SPACING_METERS);
  for (let step = 9; step >= 0; step--) {
    const worldPropId = basePropIndex + step;
    const d = worldPropId * ROADSIDE_PROP_SPACING_METERS - scroll;
    if (d < -1.0 || d > MAX_SCENE_VIEW_DISTANCE_METERS) continue;

    const t = Math.max(0.02, Math.min(1.0, mapDistanceMetersToPerspectiveT(d)));
    const slice = projectRoadSlice(t, width, height, perspective);
    const scale = Math.max(0.14, slice.scale);

    for (const side of [-1, 1] as const) {
      const postX =
        slice.centerX + side * (slice.halfWidth + slice.shoulderWidth + Math.max(8, 22 * scale));
      const postW = Math.max(2, 6.5 * scale);
      const postH = Math.max(7, 30 * scale);
      ctx.fillStyle = "#F8FAFC";
      ctx.fillRect(postX - postW * 0.5, slice.y - postH, postW, postH);
      ctx.fillStyle = side < 0 ? "#F59E0B" : "#38BDF8";
      ctx.fillRect(postX - postW * 0.5, slice.y - postH + 2 * scale, postW, Math.max(2, 5 * scale));

      const lateralSpread = 78 + (((Math.abs(worldPropId) + (side > 0 ? 3 : 0)) & 1) * 34);
      const treeX = slice.centerX + side * (slice.halfWidth + slice.shoulderWidth + lateralSpread * scale);
      if (treeX < -80 || treeX > width + 80) continue;

      const isPine = Math.abs(worldPropId + (side > 0 ? 1 : 0)) % 2 === 0;
      const trunkW = Math.max(3, 11 * scale);
      const trunkH = Math.max(8, 28 * scale);

      ctx.fillStyle = "rgba(6, 78, 59, 0.25)";
      ctx.beginPath();
      ctx.ellipse(treeX, slice.y + 1, 20 * scale, 5.5 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#78350F";
      ctx.fillRect(treeX - trunkW * 0.5, slice.y - trunkH, trunkW, trunkH);

      if (isPine) {
        ctx.fillStyle = "#047857";
        ctx.beginPath();
        ctx.moveTo(treeX, slice.y - trunkH - 58 * scale);
        ctx.lineTo(treeX - 27 * scale, slice.y - trunkH + 4 * scale);
        ctx.lineTo(treeX + 27 * scale, slice.y - trunkH + 4 * scale);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#10B981";
        ctx.beginPath();
        ctx.moveTo(treeX, slice.y - trunkH - 70 * scale);
        ctx.lineTo(treeX - 20 * scale, slice.y - trunkH - 22 * scale);
        ctx.lineTo(treeX + 20 * scale, slice.y - trunkH - 22 * scale);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = "#059669";
        ctx.beginPath();
        ctx.arc(treeX, slice.y - trunkH - 18 * scale, 26 * scale, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#34D399";
        ctx.beginPath();
        ctx.arc(treeX - 7 * scale, slice.y - trunkH - 25 * scale, 16 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Horizon Softening Blend
  const hazeGrad = ctx.createLinearGradient(0, horizonY - 12, 0, horizonY + 18);
  hazeGrad.addColorStop(0, "rgba(224, 242, 254, 0)");
  hazeGrad.addColorStop(0.5, "rgba(224, 242, 254, 0.45)");
  hazeGrad.addColorStop(1, "rgba(224, 242, 254, 0)");
  ctx.fillStyle = hazeGrad;
  ctx.fillRect(0, horizonY - 12, width, 30);

  // 5. Phase 5 Road Checkpoints & Collectible Gold Coins
  if (rewardsSnapshot) {
    drawCheckpointGate(
      ctx,
      width,
      height,
      rewardsSnapshot.visibleCheckpoint,
      rewardsSnapshot.checkpointCelebrationStrength,
      perspective
    );
    drawCollectibleCoins(ctx, width, height, rewardsSnapshot.coins, perspective);
  }

  // 6. Phase 4 Traffic Vehicles & Road Obstacles (scaled far-to-near on highway lanes)
  drawTrafficEntities(ctx, width, height, trafficEntities, perspective);

  // 7. Foreground Coin Pickup Animations
  if (rewardsSnapshot && rewardsSnapshot.coinBursts.length > 0) {
    drawCoinBursts(ctx, width, height, rewardsSnapshot.coinBursts, perspective);
  }

  // 8. Subtle Speed Wind-Streaks when driving above brisk pace & Checkpoint Celebration Sparkles
  if (state.isActiveControl && state.speedKmh > 52) {
    const streakAlpha = Math.min(0.28, (state.speedKmh - 52) / 140);
    const streakShift = (state.scrollMeters * 14) % 90;
    ctx.save();
    ctx.strokeStyle = `rgba(186, 230, 253, ${streakAlpha.toFixed(3)})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const y = height * 0.42 + ((i * 75 + streakShift) % (height * 0.52));
      ctx.beginPath();
      ctx.moveTo(16 + i * 18, y);
      ctx.lineTo(10 + i * 16, y + 26);
      ctx.moveTo(width - 16 - i * 18, y);
      ctx.lineTo(width - 10 - i * 16, y + 26);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (rewardsSnapshot && rewardsSnapshot.checkpointCelebrationStrength > 0) {
    const strength = rewardsSnapshot.checkpointCelebrationStrength;
    ctx.save();
    ctx.globalAlpha = Math.min(0.9, strength * 1.15);
    const confettiColors = ["#FACC15", "#34D399", "#38BDF8", "#F472B6"];
    for (let i = 0; i < 14; i++) {
      const cx = width * (0.14 + (i / 13) * 0.72);
      const lift = (1.0 - strength) * (42 + (i % 4) * 14);
      const cy = height * (0.28 - (i % 3) * 0.04) - lift;
      ctx.fillStyle = confettiColors[i % confettiColors.length];
      ctx.beginPath();
      ctx.arc(cx, cy, 4 + (i % 2) * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function describeSafetyReason(reason: RoadControlPauseReason): {
  title: string;
  detail: string;
  showConnectAction: boolean;
} {
  switch (reason) {
    case "disconnected":
      return {
        title: "Wii Balance Board Disconnected",
        detail:
          "Movement, speed, and timer are paused safely. Reconnect your Wii Balance Board and step on with valid COP readings to resume.",
        showConnectAction: true,
      };
    case "simulated-rejected":
      return {
        title: "Real Wii Balance Board Required",
        detail:
          "Simulated sensor values are disabled. Connect and stand on a physical Wii Balance Board to control Road Master.",
        showConnectAction: true,
      };
    case "unloaded":
      return {
        title: "Step Onto the Wii Balance Board",
        detail:
          "Waiting for active patient weight (> 2.0 kg). Driving begins cleanly once steady readings arrive.",
        showConnectAction: false,
      };
    case "invalid-reading":
      return {
        title: "Waiting for Valid COP Readings",
        detail:
          "Sensor telemetry is currently incomplete or invalid. Movement remains safely paused until valid readings return.",
        showConnectAction: false,
      };
    default:
      return {
        title: "Driving Paused",
        detail: "Session is paused.",
        showConnectAction: false,
      };
  }
}

export const RoadMasterExercise: React.FC<RoadMasterExerciseProps> = ({
  patient,
  onExit,
  onResultFullScreenChange,
  onNavigateToDashboard,
}) => {
  const { status, reading, isSimulated, scanAndConnect } = useBalanceBoard();
  const [selectedDifficulty, setSelectedDifficulty] = useState<RoadMasterDifficulty>(
    DEFAULT_ROAD_MASTER_DIFFICULTY
  );
  const [lockedDifficulty, setLockedDifficulty] = useState<RoadMasterDifficulty>(
    DEFAULT_ROAD_MASTER_DIFFICULTY
  );
  const [clinicianLimits, setClinicianLimits] = useState<ClinicianMovementOverrides>({});
  const [isSessionStarted, setIsSessionStarted] = useState(false);
  const [isSessionComplete, setIsSessionComplete] = useState(false);
  const [showResultsDashboard, setShowResultsDashboard] = useState(false);
  const [completedSummary, setCompletedSummary] = useState<RoadMasterSessionSummary | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfExportNotice, setPdfExportNotice] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [isSoundMuted, setIsSoundMuted] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const initialBundle = useMemo(
    () => resolveDifficultyBundle(DEFAULT_ROAD_MASTER_DIFFICULTY, {}),
    []
  );
  const [sessionDurationMs, setSessionDurationMs] = useState<number>(
    initialBundle.sessionDurationMs
  );
  const [controlConfig, setControlConfig] = useState<RoadMasterControlConfig>(
    initialBundle.controlConfig
  );
  const [trafficConfig, setTrafficConfig] = useState<RoadMasterTrafficConfig>(
    initialBundle.trafficConfig
  );
  const [rewardsConfig, setRewardsConfig] = useState<RoadMasterRewardsConfig>(
    initialBundle.rewardsConfig
  );

  const engineRef = useRef<RoadMasterControlEngine>(
    new RoadMasterControlEngine(initialBundle.controlConfig)
  );
  const trafficEngineRef = useRef<RoadMasterTrafficEngine>(
    new RoadMasterTrafficEngine(initialBundle.trafficConfig)
  );
  const rewardsEngineRef = useRef<RoadMasterRewardsEngine>(
    new RoadMasterRewardsEngine(initialBundle.rewardsConfig)
  );
  const [hudState, setHudState] = useState<RoadMasterControlSnapshot>(() =>
    engineRef.current.reset()
  );
  const [trafficState, setTrafficState] = useState<RoadMasterTrafficSnapshot>(() =>
    trafficEngineRef.current.reset()
  );
  const [rewardsState, setRewardsState] = useState<RoadMasterRewardsSnapshot>(() =>
    rewardsEngineRef.current.reset()
  );
  const [totalScore, setTotalScore] = useState<number>(0);

  // Refs synced every render so the 60 FPS animation loop reads fresh telemetry cleanly
  const isConnectedRef = useRef(status.isConnected);
  isConnectedRef.current = status.isConnected;
  const isSimulatedRef = useRef(isSimulated);
  isSimulatedRef.current = isSimulated;
  const readingRef = useRef(reading);
  readingRef.current = reading;
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;
  const isSoundMutedRef = useRef(isSoundMuted);
  isSoundMutedRef.current = isSoundMuted;
  const audioRef = useRef<RoadMasterAudioService | null>(null);
  const isSessionStartedRef = useRef(isSessionStarted);
  isSessionStartedRef.current = isSessionStarted;
  const isSessionCompleteRef = useRef(isSessionComplete);
  isSessionCompleteRef.current = isSessionComplete;
  const lockedDifficultyRef = useRef<RoadMasterDifficulty>(lockedDifficulty);
  lockedDifficultyRef.current = lockedDifficulty;
  const sessionDurationMsRef = useRef<number>(sessionDurationMs);
  sessionDurationMsRef.current = sessionDurationMs;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const carWrapperRef = useRef<HTMLDivElement | null>(null);
  const carBodyRef = useRef<HTMLDivElement | null>(null);
  const tireTreadLRef = useRef<SVGGElement | null>(null);
  const tireTreadRRef = useRef<SVGGElement | null>(null);
  const brakeLampLeftRef = useRef<SVGRectElement | null>(null);
  const brakeLampRightRef = useRef<SVGRectElement | null>(null);
  const brakeCoreLeftRef = useRef<SVGRectElement | null>(null);
  const brakeCoreRightRef = useRef<SVGRectElement | null>(null);
  const brakeCenterBarRef = useRef<SVGRectElement | null>(null);

  const carPhysicsRefs = useMemo<CarPhysicsDomRefs>(
    () => ({
      carBodyRef,
      tireTreadLRef,
      tireTreadRRef,
      brakeLampLeftRef,
      brakeLampRightRef,
      brakeCoreLeftRef,
      brakeCoreRightRef,
      brakeCenterBarRef,
    }),
    []
  );

  const speedValueRef = useRef<HTMLSpanElement | null>(null);
  const speedFillRef = useRef<HTMLDivElement | null>(null);
  const throttleValueRef = useRef<HTMLSpanElement | null>(null);
  const throttleFillRef = useRef<HTMLDivElement | null>(null);
  const brakeValueRef = useRef<HTMLSpanElement | null>(null);
  const brakeFillRef = useRef<HTMLDivElement | null>(null);
  const canvasSizeRef = useRef<{ width: number; height: number }>({ width: 960, height: 540 });

  const syncSpeedometerDom = useCallback(
    (snap: Pick<RoadMasterControlSnapshot, "speedKmh" | "throttleIntensity" | "brakePressure" | "isActiveControl">, maxSpeedKmh: number) => {
      const safeSpeed = Math.max(0, Number.isFinite(snap.speedKmh) ? snap.speedKmh : 0);
      if (speedValueRef.current) {
        speedValueRef.current.textContent = String(Math.round(safeSpeed));
      }
      if (speedFillRef.current) {
        const pct = Math.max(0, Math.min(100, (safeSpeed / Math.max(1, maxSpeedKmh)) * 100));
        speedFillRef.current.style.width = `${pct.toFixed(1)}%`;
      }
      const throttlePct = snap.isActiveControl
        ? Math.round(Math.max(0, Math.min(1, snap.throttleIntensity)) * 100)
        : 0;
      if (throttleValueRef.current) {
        throttleValueRef.current.textContent = `${throttlePct}%`;
      }
      if (throttleFillRef.current) {
        throttleFillRef.current.style.width = `${throttlePct}%`;
      }
      const brakePct = snap.isActiveControl
        ? Math.round(Math.max(0, Math.min(1, snap.brakePressure)) * 100)
        : 0;
      if (brakeValueRef.current) {
        brakeValueRef.current.textContent = `${brakePct}%`;
      }
      if (brakeFillRef.current) {
        brakeFillRef.current.style.width = `${brakePct}%`;
      }
    },
    []
  );

  const syncCarPositionDom = useCallback(
    (
      snap: Pick<
        RoadMasterControlSnapshot,
        "carRoadU" | "lateralVelocityU" | "speedKmh" | "scrollMeters" | "throttleIntensity" | "brakePressure" | "isActiveControl" | "speedMode"
      >,
      swayPx: number = 0
    ) => {
      const activePerspective = computeDynamicRoadPerspective(snap);
      if (carWrapperRef.current) {
        const xPct = mapRoadUToViewportXPercent(snap.carRoadU, 0.9, activePerspective);
        carWrapperRef.current.style.left = `calc(${xPct.toFixed(3)}% + ${swayPx.toFixed(1)}px)`;
      }

      // Synchronize 60 FPS realistic car body roll, pitch, suspension heave, wheel rotation, and brake lamps
      if (carBodyRef.current) {
        const bankDeg = snap.isActiveControl
          ? Math.max(-6.0, Math.min(6.0, snap.lateralVelocityU * 1.65))
          : 0;
        const movingAmplitude =
          snap.isActiveControl && snap.speedKmh > 0.2
            ? Math.min(2.2, (snap.speedKmh / 65) * 2.0)
            : 0;
        const suspensionHeavePx =
          movingAmplitude * Math.sin(snap.scrollMeters * 1.15) +
          (snap.isActiveControl ? snap.brakePressure * 2.4 - snap.throttleIntensity * 1.4 : 0);
        const pitchScale = snap.isActiveControl
          ? 1 + snap.throttleIntensity * 0.022 - snap.brakePressure * 0.022
          : 1;
        carBodyRef.current.style.transform = `translateY(${suspensionHeavePx.toFixed(2)}px) rotate(${bankDeg.toFixed(2)}deg) scale(${pitchScale.toFixed(4)})`;
      }

      const treadShiftPx = (snap.scrollMeters * 26) % 12;
      const treadTransform = `translate(0, ${treadShiftPx.toFixed(2)})`;
      tireTreadLRef.current?.setAttribute("transform", treadTransform);
      tireTreadRRef.current?.setAttribute("transform", treadTransform);

      const brakingActive =
        snap.isActiveControl && (snap.speedMode === "BRAKING" || snap.brakePressure > 0.02);
      const brakeIntensity = brakingActive
        ? Math.max(0.35, Math.min(1, snap.brakePressure))
        : 0;
      const lampFill = brakingActive ? "#FF1E1E" : "#B91C1C";
      const lampStroke = brakingActive ? "#FCA5A5" : "#7F1D1D";
      const coreOpacity = brakingActive ? brakeIntensity.toFixed(2) : "0.16";
      brakeLampLeftRef.current?.setAttribute("fill", lampFill);
      brakeLampLeftRef.current?.setAttribute("stroke", lampStroke);
      brakeLampRightRef.current?.setAttribute("fill", lampFill);
      brakeLampRightRef.current?.setAttribute("stroke", lampStroke);
      brakeCoreLeftRef.current?.setAttribute("opacity", coreOpacity);
      brakeCoreRightRef.current?.setAttribute("opacity", coreOpacity);
      brakeCenterBarRef.current?.setAttribute("opacity", brakingActive ? brakeIntensity.toFixed(2) : "0");
    },
    []
  );
  const latestSnapRef = useRef<RoadMasterControlSnapshot>(hudState);
  latestSnapRef.current = hudState;
  const latestTrafficRef = useRef<RoadMasterTrafficSnapshot>(trafficState);
  latestTrafficRef.current = trafficState;
  const latestRewardsRef = useRef<RoadMasterRewardsSnapshot>(rewardsState);
  latestRewardsRef.current = rewardsState;
  const sessionScoreRef = useRef<number>(0);
  const copTrajectoryRef = useRef<RecordedRoadMasterCopPoint[]>([]);
  const lastTrajectoryRecordMsRef = useRef<number>(0);
  const speedTrackerRef = useRef<RoadMasterSpeedTracker>(createFreshSpeedTracker());
  const sessionWallStartMsRef = useRef<number | null>(null);
  const wasHardwareConnectedRef = useRef<boolean>(false);
  const sessionCounterRef = useRef<number>(1);
  const activeSessionIdRef = useRef<string>(`rm_${Date.now()}_1`);

  useEffect(() => {
    onResultFullScreenChange?.(true);
  }, [onResultFullScreenChange]);

  useEffect(() => {
    return () => {
      onResultFullScreenChange?.(false);
    };
  }, [onResultFullScreenChange]);

  // StrictMode-safe Web Audio lifecycle cleanup on exit/unmount
  useEffect(() => {
    if (!audioRef.current || audioRef.current.getIsDisposed()) {
      audioRef.current = new RoadMasterAudioService({ isMuted: isSoundMutedRef.current });
    }
    return () => {
      audioRef.current?.dispose();
    };
  }, []);

  const handleToggleSound = useCallback(() => {
    setIsSoundMuted((prev) => {
      const next = !prev;
      isSoundMutedRef.current = next;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const applyBundleToEngines = useCallback(
    (difficulty: RoadMasterDifficulty, limits: ClinicianMovementOverrides, resetEngines: boolean) => {
      const bundle = resolveDifficultyBundle(difficulty, limits);
      engineRef.current.updateConfig(bundle.controlConfig);
      trafficEngineRef.current.updateConfig(bundle.trafficConfig);
      rewardsEngineRef.current.updateConfig(bundle.rewardsConfig);
      setControlConfig(engineRef.current.getConfig());
      setTrafficConfig(trafficEngineRef.current.getConfig());
      setRewardsConfig(rewardsEngineRef.current.getConfig());
      setSessionDurationMs(bundle.sessionDurationMs);
      sessionDurationMsRef.current = bundle.sessionDurationMs;

      if (resetEngines) {
        const freshC = engineRef.current.reset();
        const freshT = trafficEngineRef.current.reset();
        const freshR = rewardsEngineRef.current.reset();
        sessionScoreRef.current = 0;
        setTotalScore(0);
        setHudState(freshC);
        syncSpeedometerDom(freshC, bundle.controlConfig.maxSpeedKmh);
        syncCarPositionDom(freshC, 0);
        setTrafficState(freshT);
        setRewardsState(freshR);
      }
      return bundle;
    },
    [syncCarPositionDom, syncSpeedometerDom]
  );

  const handleSelectDifficulty = useCallback(
    (difficulty: RoadMasterDifficulty) => {
      // Never allow difficulty change while a session is active
      if (isSessionStartedRef.current && !isSessionCompleteRef.current) return;
      setSelectedDifficulty(difficulty);
      applyBundleToEngines(difficulty, clinicianLimits, false);
    },
    [applyBundleToEngines, clinicianLimits]
  );

  const resetAllRecordingData = useCallback(() => {
    sessionCounterRef.current += 1;
    activeSessionIdRef.current = `rm_${Date.now()}_${sessionCounterRef.current}`;
    copTrajectoryRef.current = [];
    lastTrajectoryRecordMsRef.current = 0;
    speedTrackerRef.current = createFreshSpeedTracker();
    sessionWallStartMsRef.current = performance.now();
    wasHardwareConnectedRef.current = isConnectedRef.current && !isSimulatedRef.current;
    setCompletedSummary(null);
    setShowResultsDashboard(false);
    setPdfExportNotice(null);
  }, []);

  const finalizeSessionResults = useCallback(
    (
      completedNormally: boolean,
      nowMs: number,
      snap: RoadMasterControlSnapshot,
      tSnap: RoadMasterTrafficSnapshot,
      rSnap: RoadMasterRewardsSnapshot
    ) => {
      const wallDurationMs =
        sessionWallStartMsRef.current !== null
          ? Math.max(0, nowMs - sessionWallStartMsRef.current)
          : null;

      const summary = buildRoadMasterSessionSummary({
        sessionId: activeSessionIdRef.current,
        difficulty: lockedDifficultyRef.current,
        isCompletedNormally: completedNormally,
        totalScore: sessionScoreRef.current,
        distanceMeters: snap.distanceMeters,
        coinsCollected: rSnap.coinsCollected,
        checkpointsPassed: rSnap.checkpointsPassed,
        avoidedCount: tSnap.avoidedCount,
        collisionCount: tSnap.collisionCount,
        trafficSpawnedCount: tSnap.spawnedCount,
        activeElapsedMs: snap.elapsedMs,
        wallDurationMs,
        speedTracker: speedTrackerRef.current,
        wasHardwareConnected:
          wasHardwareConnectedRef.current ||
          (isConnectedRef.current && !isSimulatedRef.current),
        copTrajectory: copTrajectoryRef.current,
      });

      saveRoadMasterSessionResult(summary);
      isSessionCompleteRef.current = true;
      setIsSessionComplete(true);
      setCompletedSummary(summary);
      setShowResultsDashboard(true);
    },
    []
  );

  const handleStartSession = useCallback(() => {
    const chosen = selectedDifficulty;
    setLockedDifficulty(chosen);
    lockedDifficultyRef.current = chosen;
    applyBundleToEngines(chosen, clinicianLimits, true);
    resetAllRecordingData();
    audioRef.current?.resetSessionTracking();
    isPausedRef.current = false;
    isSessionCompleteRef.current = false;
    isSessionStartedRef.current = true;
    setIsPaused(false);
    setIsSessionComplete(false);
    setIsSessionStarted(true);
  }, [applyBundleToEngines, clinicianLimits, resetAllRecordingData, selectedDifficulty]);

  const handleChangeDifficulty = useCallback(() => {
    audioRef.current?.resetSessionTracking();
    isSessionStartedRef.current = false;
    isSessionCompleteRef.current = false;
    isPausedRef.current = false;
    setIsSessionStarted(false);
    setIsSessionComplete(false);
    setIsPaused(false);
    resetAllRecordingData();
    applyBundleToEngines(selectedDifficulty, clinicianLimits, true);
  }, [applyBundleToEngines, clinicianLimits, resetAllRecordingData, selectedDifficulty]);

  const updateClinicianLimit = useCallback(
    <K extends keyof ClinicianMovementOverrides>(
      key: K,
      value: ClinicianMovementOverrides[K]
    ) => {
      setClinicianLimits((prev) => {
        const updated = { ...prev, [key]: value };
        const activeMode = isSessionStartedRef.current
          ? lockedDifficultyRef.current
          : selectedDifficulty;
        applyBundleToEngines(activeMode, updated, false);
        return updated;
      });
    },
    [applyBundleToEngines, selectedDifficulty]
  );

  const updateControlSetting = useCallback(
    <K extends keyof RoadMasterControlConfig>(key: K, value: RoadMasterControlConfig[K]) => {
      setControlConfig((prev) => {
        const merged = { ...prev, [key]: value };
        engineRef.current.updateConfig(merged);
        return engineRef.current.getConfig();
      });
    },
    []
  );

  const updateTrafficSetting = useCallback(
    <K extends keyof RoadMasterTrafficConfig>(key: K, value: RoadMasterTrafficConfig[K]) => {
      setTrafficConfig((prev) => {
        const merged = { ...prev, [key]: value };
        trafficEngineRef.current.updateConfig(merged);
        return trafficEngineRef.current.getConfig();
      });
    },
    []
  );

  const updateRewardsSetting = useCallback(
    <K extends keyof RoadMasterRewardsConfig>(key: K, value: RoadMasterRewardsConfig[K]) => {
      setRewardsConfig((prev) => {
        const merged = { ...prev, [key]: value };
        rewardsEngineRef.current.updateConfig(merged);
        return rewardsEngineRef.current.getConfig();
      });
    },
    []
  );

  const handleResetSettings = useCallback(() => {
    const cleanLimits: ClinicianMovementOverrides = {};
    setClinicianLimits(cleanLimits);
    const activeMode = isSessionStartedRef.current
      ? lockedDifficultyRef.current
      : selectedDifficulty;
    applyBundleToEngines(activeMode, cleanLimits, false);
  }, [applyBundleToEngines, selectedDifficulty]);

  // Immediately synchronize user pause / session gate transitions into engine, HUD & Audio
  useEffect(() => {
    isPausedRef.current = isPaused;
    const stopMotion = !isSessionStarted || isSessionComplete || isPaused;
    const synced = engineRef.current.update(
      {
        copX: readingRef.current?.copX,
        copY: readingRef.current?.copY,
        copXMm: readingRef.current?.copXMm,
        copYMm: readingRef.current?.copYMm,
        totalWeight: readingRef.current?.totalWeight,
        isConnected: isConnectedRef.current,
        isSimulated: isSimulatedRef.current,
      },
      performance.now(),
      stopMotion
    );
    setHudState(synced);

    const cCfg = engineRef.current.getConfig();
    syncSpeedometerDom(synced, cCfg.maxSpeedKmh);
    syncCarPositionDom(synced, 0);
    audioRef.current?.syncFrameState({
      isSessionStarted,
      isSessionComplete,
      isPaused,
      isActiveControl: synced.isActiveControl,
      speedKmh: synced.speedKmh,
      minSpeedKmh: cCfg.minSpeedKmh,
      maxSpeedKmh: cCfg.maxSpeedKmh,
      speedMode: synced.speedMode,
      coinsCollected: latestRewardsRef.current.coinsCollected,
      checkpointsPassed: latestRewardsRef.current.checkpointsPassed,
      collisionCount: latestTrafficRef.current.collisionCount,
    });
  }, [isPaused, isSessionStarted, isSessionComplete, syncCarPositionDom, syncSpeedometerDom]);

  useLayoutEffect(() => {
    if (isSessionStarted && !showResultsDashboard) {
      syncCarPositionDom(latestSnapRef.current, 0);
    }
  }, [isSessionStarted, showResultsDashboard, syncCarPositionDom]);

  const handleBack = useCallback(() => {
    audioRef.current?.dispose();
    onResultFullScreenChange?.(false);
    if (onExit) onExit();
  }, [onExit, onResultFullScreenChange]);

  void onNavigateToDashboard;

  const handleTogglePause = useCallback(() => {
    setIsPaused((prev) => !prev);
  }, []);

  const handleResetSession = useCallback(() => {
    applyBundleToEngines(lockedDifficultyRef.current, clinicianLimits, true);
    resetAllRecordingData();
    audioRef.current?.resetSessionTracking();
    isPausedRef.current = false;
    isSessionCompleteRef.current = false;
    isSessionStartedRef.current = true;
    setIsPaused(false);
    setIsSessionComplete(false);
    setIsSessionStarted(true);
  }, [applyBundleToEngines, clinicianLimits, resetAllRecordingData]);

  const handleFinishSessionToResults = useCallback(() => {
    audioRef.current?.silenceEngine();
    finalizeSessionResults(
      isSessionCompleteRef.current || latestSnapRef.current.elapsedMs >= sessionDurationMsRef.current,
      performance.now(),
      latestSnapRef.current,
      latestTrafficRef.current,
      latestRewardsRef.current
    );
  }, [finalizeSessionResults]);

  const handleExportPdf = useCallback(async () => {
    if (!completedSummary || isExportingPdf) return;
    setIsExportingPdf(true);
    setPdfExportNotice(null);
    try {
      const result = await PdfReportService.generateAndSaveRoadMasterReport(
        completedSummary,
        patient
      );
      setPdfExportNotice(`PDF report saved: ${result.filename}`);
    } catch (err) {
      console.error("Failed to generate Road Master PDF report:", err);
      setPdfExportNotice("Could not generate PDF report.");
    } finally {
      setIsExportingPdf(false);
    }
  }, [completedSummary, isExportingPdf, patient]);

  // Measure canvas stage cleanly on resize and whenever driving viewport mounts
  useEffect(() => {
    if (!isSessionStarted || showResultsDashboard) return;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const updateCanvasResolution = () => {
      const rect = stage.getBoundingClientRect();
      const cssWidth = Math.max(320, Math.round(rect.width));
      const cssHeight = Math.max(360, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
      canvasSizeRef.current = { width: cssWidth, height: cssHeight };

      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawHighwayScene(
          ctx,
          cssWidth,
          cssHeight,
          latestSnapRef.current,
          latestTrafficRef.current.entities,
          latestRewardsRef.current
        );
      }
    };

    updateCanvasResolution();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateCanvasResolution);
      observer.observe(stage);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", updateCanvasResolution);
    return () => window.removeEventListener("resize", updateCanvasResolution);
  }, [isSessionStarted, showResultsDashboard]);

  // 60 FPS driving loop + highway traffic + coins/checkpoints driven strictly by real COP telemetry
  useEffect(() => {
    if (!isSessionStarted || showResultsDashboard) return;

    let rafId = 0;
    let lastHudSync = performance.now();
    let lastTrafficNow = performance.now();
    let prevWasActive = false;
    let prevLane = latestSnapRef.current.currentLane;
    let prevReason: RoadControlPauseReason = latestSnapRef.current.pauseReason;
    let prevSpeedMode: SpeedControlMode | null = latestSnapRef.current.speedMode;
    let prevAvoidedCount = latestTrafficRef.current.avoidedCount;
    let prevCollisionCount = latestTrafficRef.current.collisionCount;
    let prevCoinsCollected = latestRewardsRef.current.coinsCollected;
    let prevCheckpointsPassed = latestRewardsRef.current.checkpointsPassed;
    let prevTrafficBannerId = latestTrafficRef.current.activeFeedbackBanner?.id ?? 0;
    let prevRewardBannerId = latestRewardsRef.current.activeRewardBanner?.id ?? 0;

    const frame = (now: number) => {
      const motionPaused =
        !isSessionStartedRef.current || isSessionCompleteRef.current || isPausedRef.current;

      const currentReading = readingRef.current;
      const snap = engineRef.current.update(
        {
          copX: currentReading?.copX,
          copY: currentReading?.copY,
          copXMm: currentReading?.copXMm,
          copYMm: currentReading?.copYMm,
          totalWeight: currentReading?.totalWeight,
          isConnected: isConnectedRef.current,
          isSimulated: isSimulatedRef.current,
        },
        now,
        motionPaused
      );
      latestSnapRef.current = snap;

      const simDtMs =
        snap.isActiveControl && prevWasActive ? Math.max(0, now - lastTrafficNow) : 0;
      lastTrafficNow = now;
      prevWasActive = snap.isActiveControl;

      const tSnap = trafficEngineRef.current.step(simDtMs, snap);
      latestTrafficRef.current = tSnap;

      const rSnap = rewardsEngineRef.current.step(simDtMs, snap, tSnap.entities);
      latestRewardsRef.current = rSnap;

      // Guarantee locked session difficulty never auto-escalates mid-session
      void resolveSessionDifficultyImmutable(
        lockedDifficultyRef.current,
        snap.elapsedMs,
        sessionScoreRef.current,
        rSnap.checkpointsPassed
      );

      // Record genuine physical COP trajectory & speed telemetry only during active control
      if (isSessionStartedRef.current && !isSessionCompleteRef.current && !isPausedRef.current) {
        if (isConnectedRef.current && !isSimulatedRef.current) {
          wasHardwareConnectedRef.current = true;
        }
        recordGenuineSpeedSample(speedTrackerRef.current, snap.speedKmh, snap.isActiveControl);
        const rec = recordRoadMasterCopPoint(
          copTrajectoryRef.current,
          {
            timestampMs: now,
            isConnected: isConnectedRef.current,
            isSimulated: isSimulatedRef.current,
            isActiveControl: snap.isActiveControl,
            copX: currentReading?.copX,
            copY: currentReading?.copY,
            copXMm: currentReading?.copXMm,
            copYMm: currentReading?.copYMm,
          },
          lastTrajectoryRecordMsRef.current
        );
        lastTrajectoryRecordMsRef.current = rec.nextLastRecordedTimestampMs;
      }

      // Accumulate unified score cleanly across rewards and traffic penalties
      const dAvoided = Math.max(0, tSnap.avoidedCount - prevAvoidedCount);
      const dCollided = Math.max(0, tSnap.collisionCount - prevCollisionCount);
      const dCoins = Math.max(0, rSnap.coinsCollected - prevCoinsCollected);
      const dCheckpoints = Math.max(0, rSnap.checkpointsPassed - prevCheckpointsPassed);

      if (dAvoided || dCollided || dCoins || dCheckpoints) {
        const tCfg = trafficEngineRef.current.getConfig();
        const rCfg = rewardsEngineRef.current.getConfig();
        const delta =
          dAvoided * tCfg.avoidanceRewardPoints +
          dCoins * rCfg.coinRewardPoints +
          dCheckpoints * rCfg.checkpointBonusPoints -
          dCollided * tCfg.collisionPenaltyPoints;
        const nextTotal = sessionScoreRef.current + delta;
        sessionScoreRef.current = tCfg.allowNegativeScore ? nextTotal : Math.max(0, nextTotal);

        prevAvoidedCount = tSnap.avoidedCount;
        prevCollisionCount = tSnap.collisionCount;
        prevCoinsCollected = rSnap.coinsCollected;
        prevCheckpointsPassed = rSnap.checkpointsPassed;
      }

      // Complete timed session cleanly once duration reaches zero & open Results Dashboard
      const reachedSessionEnd =
        !isSessionCompleteRef.current &&
        snap.elapsedMs >= sessionDurationMsRef.current;
      if (reachedSessionEnd) {
        finalizeSessionResults(true, now, snap, tSnap, rSnap);
      }

      // Sync Speedometer DOM, continuous engine hum, & strictly deduplicated event SFX on the exact same frame
      const activeControlCfg = engineRef.current.getConfig();
      syncSpeedometerDom(snap, activeControlCfg.maxSpeedKmh);
      audioRef.current?.syncFrameState({
        isSessionStarted: isSessionStartedRef.current,
        isSessionComplete: isSessionCompleteRef.current,
        isPaused: isPausedRef.current,
        isActiveControl: snap.isActiveControl,
        speedKmh: snap.speedKmh,
        minSpeedKmh: activeControlCfg.minSpeedKmh,
        maxSpeedKmh: activeControlCfg.maxSpeedKmh,
        speedMode: snap.speedMode,
        coinsCollected: rSnap.coinsCollected,
        checkpointsPassed: rSnap.checkpointsPassed,
        collisionCount: tSnap.collisionCount,
      });

      // Update rear-view car lateral position + body dynamics + wheel rotation + brake lamps
      const swayPx =
        tSnap.collisionEffectStrength > 0
          ? Math.sin(tSnap.collisionEffectStrength * Math.PI * 3.5) *
            tSnap.collisionEffectStrength *
            7
          : 0;
      syncCarPositionDom(snap, swayPx);

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const { width, height } = canvasSizeRef.current;
          drawHighwayScene(ctx, width, height, snap, tSnap.entities, rSnap);
        }
      }

      const curTrafficBannerId = tSnap.activeFeedbackBanner?.id ?? 0;
      const curRewardBannerId = rSnap.activeRewardBanner?.id ?? 0;
      const discreteChanged =
        reachedSessionEnd ||
        snap.currentLane !== prevLane ||
        snap.pauseReason !== prevReason ||
        snap.speedMode !== prevSpeedMode ||
        Boolean(dAvoided || dCollided || dCoins || dCheckpoints) ||
        curTrafficBannerId !== prevTrafficBannerId ||
        curRewardBannerId !== prevRewardBannerId;

      if (discreteChanged || now - lastHudSync >= HUD_SYNC_INTERVAL_MS) {
        prevLane = snap.currentLane;
        prevReason = snap.pauseReason;
        prevSpeedMode = snap.speedMode;
        prevTrafficBannerId = curTrafficBannerId;
        prevRewardBannerId = curRewardBannerId;
        lastHudSync = now;
        setHudState(snap);
        setTrafficState(tSnap);
        setRewardsState(rSnap);
        setTotalScore(sessionScoreRef.current);
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [finalizeSessionResults, isSessionStarted, showResultsDashboard, syncCarPositionDom, syncSpeedometerDom]);

  const carBankDeg = useMemo(() => {
    if (!hudState.isActiveControl) return 0;
    return Math.max(-5.5, Math.min(5.5, hudState.lateralVelocityU * 1.4));
  }, [hudState.isActiveControl, hudState.lateralVelocityU]);

  const isHardwareReady = status.isConnected && !isSimulated;
  const laneDisplay = `${LANE_LABELS[hudState.currentLane]} (${hudState.currentLane + 1}/3)`;
  const safetyBanner = describeSafetyReason(hudState.pauseReason);
  const activePreset = getDifficultyPreset(
    isSessionStarted ? lockedDifficulty : selectedDifficulty
  );
  const timeRemainingMs = Math.max(0, sessionDurationMs - hudState.elapsedMs);

  const speedCueText =
    !hudState.isActiveControl
      ? "Paused"
      : hudState.speedKmh <= 0.05
      ? hudState.speedMode === "BRAKING"
        ? "Braking • Stopped (0 km/h)"
        : "Stopped (0 km/h) • Lean Forward to Drive"
      : hudState.speedMode === "ACCELERATING"
      ? "Forward Lean • Accelerating"
      : hudState.speedMode === "BRAKING"
      ? "Back Lean • Braking"
      : "Centered • Cruise Speed";

  const copXText =
    hudState.validCopX !== null
      ? `${hudState.validCopX >= 0 ? "+" : ""}${hudState.validCopX.toFixed(2)}`
      : "--";
  const copYText =
    hudState.validCopY !== null
      ? `${hudState.validCopY >= 0 ? "+" : ""}${hudState.validCopY.toFixed(2)}`
      : "--";

  // Dedicated Phase 8 Results Dashboard View
  if (showResultsDashboard && completedSummary) {
    const {
      difficultyLabel,
      sessionStatus,
      totalScore: summaryScore,
      totalDistanceMeters,
      coinsCollected: finalCoins,
      checkpointsCompleted,
      obstaclesAvoided,
      collisions,
      averageSpeedKmh,
      maxSpeedKmh,
      sessionDurationMs: recordedDurationMs,
      activeDriveDurationMs,
      wasHardwareConnected,
      copTrajectory,
      trajectoryStats,
    } = completedSummary;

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
        title="Road Master — Results"
        subtitle={patient ? `${patient.fullName} • Session Summary` : "Session Summary"}
        icon={<RoadMasterIcon size={22} />}
        accentBorderColor="#BFDBFE"
        viewportBg="linear-gradient(180deg, #F8FAFC 0%, #EFF6FF 100%)"
        boardConnected={isHardwareReady}
        boardScanning={status.isScanning}
        boardStatusLabel={
          isSimulated
            ? "Simulated Blocked"
            : status.isConnected
            ? "Connected"
            : status.isScanning
            ? "Scanning..."
            : "Disconnected"
        }
        boardPillVariant={isHardwareReady ? "healthy" : "error"}
        showConnectBoardButton={!status.isConnected}
        onConnectBoard={() => scanAndConnect()}
        showSoundButton={false}
        showPauseButton={false}
        onBackToExercises={handleBack}
        onExit={handleBack}
        scrollableContent={true}
        contentPadding="18px 24px 36px 24px"
        extraHeaderActions={
          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                fontSize: "0.8125rem",
                fontWeight: 700,
                background: "#EFF6FF",
                color: "#1D4ED8",
                borderRadius: "10px",
                border: "1px solid #93C5FD",
                cursor: isExportingPdf ? "not-allowed" : "pointer",
              }}
            >
              <Download size={14} />
              <span>{isExportingPdf ? "Generating PDF..." : "Export PDF Report"}</span>
            </button>

            <button
              type="button"
              onClick={handleChangeDifficulty}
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
              onClick={handleResetSession}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 14px",
                fontSize: "0.8125rem",
                fontWeight: 800,
                background: "linear-gradient(135deg, #2563EB 0%, #10B981 100%)",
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

        {pdfExportNotice && (
          <div
            style={{
              padding: "10px 16px",
              borderRadius: "12px",
              background: "#ECFDF5",
              border: "1px solid #6EE7B7",
              color: "#047857",
              fontSize: "0.85rem",
              fontWeight: 700,
            }}
          >
            {pdfExportNotice}
          </div>
        )}

        {/* Hero Session Banner */}
        <div
          className="medical-card"
          style={{
            padding: "24px 28px",
            borderRadius: "20px",
            border: "1.5px solid #93C5FD",
            background: "linear-gradient(135deg, #FFFFFF 0%, #EFF6FF 55%, #ECFDF5 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "54px",
                height: "54px",
                borderRadius: "16px",
                background: "linear-gradient(135deg, #DBEAFE 0%, #D1FAE5 100%)",
                border: "1.5px solid #6EE7B7",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <RoadMasterIcon size={34} />
            </div>
            <div>
              <h1 style={{ margin: "0 0 4px 0", fontSize: "1.45rem", fontWeight: 800, color: "#0F172A" }}>
                Road Master — Session Results Dashboard
              </h1>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", fontSize: "0.875rem", color: "#475569" }}>
                <span>
                  Mode: <strong style={{ color: "#1D4ED8" }}>{difficultyLabel}</strong>
                </span>
                <span>•</span>
                <span>
                  Status:{" "}
                  <strong style={{ color: sessionStatus === "completed" ? "#047857" : "#B45309" }}>
                    {sessionStatus === "completed" ? "Session Completed" : "Ended Early"}
                  </strong>
                </span>
                <span>•</span>
                <span>
                  Hardware:{" "}
                  <strong>{wasHardwareConnected ? "Wii Balance Board Verified" : "Not Connected (--)"}</strong>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 9 Required Metrics Grid ("--" displayed when unavailable) */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "14px",
          }}
        >
          <div className="medical-card" style={{ padding: "18px 20px", borderRadius: "16px", background: "#FFFFFF", border: "1px solid #FDE68A" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#92400E", textTransform: "uppercase" }}>
              Total Score
            </div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0F172A", marginTop: "4px" }}>
              {formatRoadMetricNumber(summaryScore)}
            </div>
          </div>

          <div className="medical-card" style={{ padding: "18px 20px", borderRadius: "16px", background: "#FFFFFF", border: "1px solid #BFDBFE" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#1D4ED8", textTransform: "uppercase" }}>
              Total Distance Travelled
            </div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0F172A", marginTop: "4px" }}>
              {formatRoadSummaryDistance(totalDistanceMeters)}
            </div>
          </div>

          <div className="medical-card" style={{ padding: "18px 20px", borderRadius: "16px", background: "#FFFFFF", border: "1px solid #FDE047" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#A16207", textTransform: "uppercase" }}>
              Coins Collected
            </div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0F172A", marginTop: "4px" }}>
              {formatRoadMetricNumber(finalCoins)}
            </div>
          </div>

          <div className="medical-card" style={{ padding: "18px 20px", borderRadius: "16px", background: "#FFFFFF", border: "1px solid #A7F3D0" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#047857", textTransform: "uppercase" }}>
              Checkpoints Completed
            </div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0F172A", marginTop: "4px" }}>
              {formatRoadMetricNumber(checkpointsCompleted)}
            </div>
          </div>

          <div className="medical-card" style={{ padding: "18px 20px", borderRadius: "16px", background: "#FFFFFF", border: "1px solid #CBD5E1" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#334155", textTransform: "uppercase" }}>
              Obstacles Avoided
            </div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0F172A", marginTop: "4px" }}>
              {formatRoadMetricNumber(obstaclesAvoided)}
            </div>
            <div style={{ fontSize: "0.72rem", color: "#64748B", marginTop: "2px" }}>
              {obstaclesAvoided !== null ? "Reliably recorded from active traffic" : "Insufficient traffic data"}
            </div>
          </div>

          <div className="medical-card" style={{ padding: "18px 20px", borderRadius: "16px", background: "#FFFFFF", border: "1px solid #FCA5A5" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#B91C1C", textTransform: "uppercase" }}>
              Collisions
            </div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0F172A", marginTop: "4px" }}>
              {formatRoadMetricNumber(collisions)}
            </div>
          </div>

          <div className="medical-card" style={{ padding: "18px 20px", borderRadius: "16px", background: "#FFFFFF", border: "1px solid #BAE6FD" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#0369A1", textTransform: "uppercase" }}>
              Average Speed
            </div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0F172A", marginTop: "4px" }}>
              {formatRoadSpeedKmh(averageSpeedKmh)}
            </div>
          </div>

          <div className="medical-card" style={{ padding: "18px 20px", borderRadius: "16px", background: "#FFFFFF", border: "1px solid #BAE6FD" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#0369A1", textTransform: "uppercase" }}>
              Maximum Speed
            </div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0F172A", marginTop: "4px" }}>
              {formatRoadSpeedKmh(maxSpeedKmh)}
            </div>
          </div>

          <div className="medical-card" style={{ padding: "18px 20px", borderRadius: "16px", background: "#FFFFFF", border: "1px solid #DDD6FE" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#6D28D9", textTransform: "uppercase" }}>
              Session Duration
            </div>
            <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0F172A", marginTop: "4px" }}>
              {formatRoadSummaryDuration(recordedDurationMs)}
            </div>
            <div style={{ fontSize: "0.72rem", color: "#64748B", marginTop: "2px" }}>
              Active driving: {formatRoadSummaryDuration(activeDriveDurationMs)}
            </div>
          </div>
        </div>

        {/* Recorded COP Trajectory Card */}
        <div
          className="medical-card"
          style={{
            padding: "24px 26px",
            backgroundColor: "#FFFFFF",
            borderRadius: "20px",
            border: "1px solid #E2E8F0",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
            <div>
              <h2 style={{ fontSize: "1.125rem", fontWeight: 800, color: "#0F172A", margin: "0 0 2px 0", display: "flex", alignItems: "center", gap: "8px" }}>
                <BarChart3 size={18} color="#0D9488" />
                <span>Recorded Center of Pressure (COP) Trajectory</span>
              </h2>
              <p style={{ fontSize: "0.8125rem", color: "#64748B", margin: 0 }}>
                Samples: {trajectoryStats.hasValidTrajectory ? trajectoryStats.sampleCount : "--"} •{" "}
                Lateral Span:{" "}
                {trajectoryStats.lateralSpanMm !== null
                  ? `${trajectoryStats.lateralSpanMm.toFixed(1)} mm`
                  : "--"}{" "}
                • Anterior-Posterior Span:{" "}
                {trajectoryStats.apSpanMm !== null
                  ? `${trajectoryStats.apSpanMm.toFixed(1)} mm`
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
                  <span style={{ width: "9px", height: "9px", borderRadius: "50%", background: "#2563EB" }} />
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
                  Connect and stand on a physical Wii Balance Board during driving to capture real COP movement paths.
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

                <div style={{ position: "absolute", top: "50%", left: "4%", right: "4%", height: "1px", background: "#CBD5E1" }} />
                <div style={{ position: "absolute", left: "50%", top: "6%", bottom: "6%", width: "1px", background: "#CBD5E1" }} />

                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
                >
                  <polyline
                    fill="none"
                    stroke="#0D9488"
                    strokeWidth="1.2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={trajectorySvgPoints}
                  />
                  {firstTrajectoryPoint && (
                    <circle cx={firstTrajectoryPoint.xPercent} cy={firstTrajectoryPoint.yPercent} r="2.1" fill="#16A34A" />
                  )}
                  {lastTrajectoryPoint && (
                    <circle cx={lastTrajectoryPoint.xPercent} cy={lastTrajectoryPoint.yPercent} r="2.1" fill="#2563EB" />
                  )}
                </svg>
              </div>
            )}
          </div>
        </div>

        {/* Non-Diagnostic Disclaimer Banner */}
        <div
          style={{
            padding: "14px 18px",
            borderRadius: "14px",
            background: "#EFF6FF",
            border: "1px solid #BFDBFE",
            color: "#1E40AF",
            fontSize: "0.8125rem",
            lineHeight: 1.5,
          }}
        >
          <strong>Clinical Note:</strong> {ROAD_MASTER_NON_DIAGNOSTIC_NOTICE}
        </div>
        </div>
      </FullScreenGameLayout>
    );
  }

  return (
    <FullScreenGameLayout
      title="Road Master — Balance Driving Challenge"
      subtitle={
        patient
          ? `${patient.fullName} • Lean Left/Right for Lanes • Forward/Back for Speed`
          : "Lean Left/Right for Lanes • Forward/Back for Speed"
      }
      icon={<RoadMasterIcon size={22} />}
      accentBorderColor="#BFDBFE"
      viewportBg="linear-gradient(180deg, #F8FAFC 0%, #EFF6FF 100%)"
      boardConnected={isHardwareReady}
      boardScanning={status.isScanning}
      boardStatusLabel={
        isSimulated
          ? "Simulated Blocked"
          : status.isConnected
          ? hudState.isActiveControl
            ? "Live Active"
            : "Waiting Weight"
          : status.isScanning
          ? "Scanning..."
          : "Disconnected"
      }
      boardPillVariant={isHardwareReady ? "healthy" : "error"}
      showConnectBoardButton={!status.isConnected}
      onConnectBoard={() => scanAndConnect()}
      showSoundButton={true}
      soundEnabled={!isSoundMuted}
      onToggleSound={handleToggleSound}
      showPauseButton={isSessionStarted && !isSessionComplete}
      isPaused={isPaused}
      onTogglePause={handleTogglePause}
      onBackToExercises={handleBack}
      onExit={handleBack}
      scrollableContent={!isSessionStarted || showSettings}
      contentPadding={isSessionStarted && !showSettings ? "10px 14px 12px 14px" : "18px 24px 28px 24px"}
      headerBadge={
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "5px 11px",
            borderRadius: "20px",
            fontSize: "0.75rem",
            fontWeight: 800,
            background: activePreset.accentBg,
            border: `1px solid ${activePreset.accentBorder}`,
            color: activePreset.accentColor,
          }}
        >
          <span>
            {activePreset.label} ({Math.round(activePreset.sessionDurationMs / 1000)}s)
            {isSessionStarted && !isSessionComplete ? " • Locked" : ""}
          </span>
        </div>
      }
      extraHeaderActions={
        <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            onClick={() => setShowSettings((prev) => !prev)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 11px",
              borderRadius: "10px",
              fontSize: "0.8125rem",
              fontWeight: 700,
              background: showSettings ? "#1D4ED8" : "#F8FAFC",
              border: "1px solid #CBD5E1",
              color: showSettings ? "#FFFFFF" : "#334155",
              cursor: "pointer",
            }}
          >
            <SlidersHorizontal size={14} />
            <span>Clinician Limits</span>
          </button>

          {isSessionStarted && !isSessionComplete && (
            <button
              type="button"
              onClick={handleFinishSessionToResults}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 11px",
                borderRadius: "10px",
                fontSize: "0.8125rem",
                fontWeight: 700,
                background: "#F0FDF4",
                border: "1px solid #86EFAC",
                color: "#15803D",
                cursor: "pointer",
              }}
            >
              <BarChart3 size={14} />
              <span>End & Results</span>
            </button>
          )}
        </div>
      }
    >
      <div
        style={{
          width: "100%",
          height: !isSessionStarted || showSettings ? "auto" : "100%",
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <style>{`
          @keyframes rmCarCruise {
            0%, 100% { transform: translateY(0px); }
            50% { transform: translateY(-2px); }
          }
          .rm-car-cruise {
            animation: rmCarCruise 0.42s ease-in-out infinite;
          }
        `}</style>

      {/* Clinician-Configurable Movement Safety Limits Drawer */}
      {showSettings && (
        <div
          className="medical-card"
          style={{
            padding: "14px 18px",
            background: "#F8FAFC",
            border: "1px solid #CBD5E1",
            borderRadius: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <span style={{ fontSize: "0.875rem", fontWeight: 800, color: "#0F172A" }}>
              Clinician Movement Limits & Difficulty Tuning ({activePreset.label} Preset Locked Within Safe Bounds)
            </span>
            <button
              type="button"
              onClick={handleResetSettings}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "5px 10px",
                borderRadius: "8px",
                border: "1px solid #CBD5E1",
                background: "#FFFFFF",
                fontSize: "0.75rem",
                fontWeight: 700,
                color: "#334155",
                cursor: "pointer",
              }}
            >
              <RotateCcw size={12} />
              <span>Reset Defaults</span>
            </button>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))",
              gap: "12px",
            }}
          >
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Lane Trigger Threshold: {controlConfig.laneTriggerThreshold.toFixed(2)}</span>
              <input
                type="range"
                min={CLINICIAN_SAFE_MOVEMENT_LIMITS.minLaneThreshold}
                max={CLINICIAN_SAFE_MOVEMENT_LIMITS.maxLaneThreshold}
                step={0.01}
                value={controlConfig.laneTriggerThreshold}
                onChange={(e) => updateClinicianLimit("laneTriggerThreshold", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Lateral Neutral Zone: ±{controlConfig.lateralNeutralZone.toFixed(2)}</span>
              <input
                type="range"
                min={CLINICIAN_SAFE_MOVEMENT_LIMITS.minLateralNeutralZone}
                max={0.2}
                step={0.01}
                value={controlConfig.lateralNeutralZone}
                onChange={(e) => updateClinicianLimit("lateralNeutralZone", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Min Speed: {Math.round(controlConfig.minSpeedKmh)} km/h</span>
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                value={controlConfig.minSpeedKmh}
                onChange={(e) => updateControlSetting("minSpeedKmh", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Cruise Speed: {Math.round(controlConfig.cruiseSpeedKmh)} km/h</span>
              <input
                type="range"
                min={25}
                max={60}
                step={1}
                value={controlConfig.cruiseSpeedKmh}
                onChange={(e) => updateControlSetting("cruiseSpeedKmh", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Max Speed: {Math.round(controlConfig.maxSpeedKmh)} km/h</span>
              <input
                type="range"
                min={50}
                max={110}
                step={1}
                value={controlConfig.maxSpeedKmh}
                onChange={(e) => updateControlSetting("maxSpeedKmh", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Speed Neutral Zone: ±{controlConfig.speedNeutralZone.toFixed(2)}</span>
              <input
                type="range"
                min={CLINICIAN_SAFE_MOVEMENT_LIMITS.minSpeedNeutralZone}
                max={0.18}
                step={0.01}
                value={controlConfig.speedNeutralZone}
                onChange={(e) => updateClinicianLimit("speedNeutralZone", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Forward/Back Sensitivity: {controlConfig.speedSensitivity.toFixed(2)}x</span>
              <input
                type="range"
                min={CLINICIAN_SAFE_MOVEMENT_LIMITS.minSpeedSensitivity}
                max={CLINICIAN_SAFE_MOVEMENT_LIMITS.maxSpeedSensitivity}
                step={0.05}
                value={controlConfig.speedSensitivity}
                onChange={(e) => updateClinicianLimit("speedSensitivity", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Braking Sensitivity: {controlConfig.brakingSensitivity.toFixed(2)}x</span>
              <input
                type="range"
                min={0.5}
                max={2.5}
                step={0.05}
                value={controlConfig.brakingSensitivity}
                onChange={(e) => updateControlSetting("brakingSensitivity", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Max Braking Strength: {Math.round(controlConfig.maxBrakingStrengthKmhPerSec)} km/h/s</span>
              <input
                type="range"
                min={18}
                max={100}
                step={2}
                value={controlConfig.maxBrakingStrengthKmhPerSec}
                onChange={(e) => updateControlSetting("maxBrakingStrengthKmhPerSec", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Traffic Spawn Interval: {trafficConfig.spawnIntervalSec.toFixed(1)}s</span>
              <input
                type="range"
                min={1.1}
                max={4.5}
                step={0.1}
                value={trafficConfig.spawnIntervalSec}
                onChange={(e) => updateTrafficSetting("spawnIntervalSec", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Max Blocked Lanes / Wave: {trafficConfig.maxBlockedLanesPerWave}</span>
              <input
                type="range"
                min={1}
                max={2}
                step={1}
                value={trafficConfig.maxBlockedLanesPerWave}
                onChange={(e) =>
                  updateTrafficSetting("maxBlockedLanesPerWave", Number(e.target.value) <= 1 ? 1 : 2)
                }
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Avoidance Reward: +{trafficConfig.avoidanceRewardPoints} pts</span>
              <input
                type="range"
                min={5}
                max={30}
                step={5}
                value={trafficConfig.avoidanceRewardPoints}
                onChange={(e) => updateTrafficSetting("avoidanceRewardPoints", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Collision Penalty: -{trafficConfig.collisionPenaltyPoints} pts</span>
              <input
                type="range"
                min={0}
                max={40}
                step={5}
                value={trafficConfig.collisionPenaltyPoints}
                onChange={(e) => updateTrafficSetting("collisionPenaltyPoints", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Gold Coin Value: +{rewardsConfig.coinRewardPoints} pts</span>
              <input
                type="range"
                min={10}
                max={50}
                step={5}
                value={rewardsConfig.coinRewardPoints}
                onChange={(e) => updateRewardsSetting("coinRewardPoints", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Checkpoint Bonus: +{rewardsConfig.checkpointBonusPoints} pts</span>
              <input
                type="range"
                min={20}
                max={100}
                step={10}
                value={rewardsConfig.checkpointBonusPoints}
                onChange={(e) => updateRewardsSetting("checkpointBonusPoints", Number(e.target.value))}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>Checkpoint Spacing: {rewardsConfig.checkpointIntervalMeters} m</span>
              <input
                type="range"
                min={60}
                max={240}
                step={20}
                value={rewardsConfig.checkpointIntervalMeters}
                onChange={(e) => updateRewardsSetting("checkpointIntervalMeters", Number(e.target.value))}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
              <span>
                Clinician Speed Cap:{" "}
                {Math.round(clinicianLimits.maxSpeedCapKmh ?? CLINICIAN_SAFE_MOVEMENT_LIMITS.maxSpeedCeilingKmh)}{" "}
                km/h
              </span>
              <input
                type="range"
                min={45}
                max={CLINICIAN_SAFE_MOVEMENT_LIMITS.maxSpeedCeilingKmh}
                step={2}
                value={clinicianLimits.maxSpeedCapKmh ?? CLINICIAN_SAFE_MOVEMENT_LIMITS.maxSpeedCeilingKmh}
                onChange={(e) => updateClinicianLimit("maxSpeedCapKmh", Number(e.target.value))}
              />
            </label>
          </div>
        </div>
      )}

      {/* Difficulty Selection Screen before Starting Driving */}
      {!isSessionStarted && (
        <div
          className="medical-card"
          style={{
            padding: "24px",
            borderRadius: "20px",
            background: "linear-gradient(135deg, #F8FAFC 0%, #EFF6FF 55%, #ECFDF5 100%)",
            border: "1.5px solid #BFDBFE",
            display: "flex",
            flexDirection: "column",
            gap: "20px",
          }}
        >
          <div style={{ textAlign: "center", maxWidth: "680px", margin: "0 auto" }}>
            <h2 style={{ margin: "0 0 6px 0", fontSize: "1.35rem", fontWeight: 800, color: "#0F172A" }}>
              Select Driving Difficulty
            </h2>
            <p style={{ margin: 0, fontSize: "0.9rem", color: "#475569", lineHeight: 1.5 }}>
              Choose a comfort-calibrated highway level. Difficulty locks once driving starts and will
              not increase automatically during your session.
            </p>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "16px",
            }}
          >
            {ROAD_MASTER_DIFFICULTIES.map((diffKey) => {
              const preset = ROAD_MASTER_DIFFICULTY_CONFIG[diffKey];
              const isSelected = selectedDifficulty === diffKey;
              return (
                <button
                  key={diffKey}
                  type="button"
                  onClick={() => handleSelectDifficulty(diffKey)}
                  style={{
                    textAlign: "left",
                    padding: "20px",
                    borderRadius: "18px",
                    background: isSelected ? "#FFFFFF" : "rgba(255,255,255,0.82)",
                    border: isSelected
                      ? `2.5px solid ${preset.accentColor}`
                      : `1.5px solid ${preset.accentBorder}`,
                    boxShadow: isSelected
                      ? "0 12px 26px -8px rgba(37, 99, 235, 0.2)"
                      : "0 4px 12px -4px rgba(15, 23, 42, 0.06)",
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                    transition: "transform 120ms ease, box-shadow 120ms ease",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: "1.15rem", fontWeight: 800, color: "#0F172A" }}>
                      {preset.label}
                    </span>
                    <span
                      style={{
                        padding: "4px 10px",
                        borderRadius: "999px",
                        fontSize: "0.75rem",
                        fontWeight: 800,
                        background: preset.accentBg,
                        border: `1px solid ${preset.accentBorder}`,
                        color: preset.accentColor,
                      }}
                    >
                      {preset.speedBadge}
                    </span>
                  </div>

                  <p style={{ margin: 0, fontSize: "0.8125rem", color: "#475569", lineHeight: 1.45 }}>
                    {preset.description}
                  </p>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "6px",
                      paddingTop: "8px",
                      borderTop: "1px solid #E2E8F0",
                      fontSize: "0.75rem",
                      color: "#334155",
                      fontWeight: 600,
                    }}
                  >
                    <span>Speed: {preset.minSpeedKmh}–{preset.maxSpeedKmh} km/h</span>
                    <span>Cruise: {preset.cruiseSpeedKmh} km/h</span>
                    <span>Checkpoints: {preset.checkpointIntervalMeters} m</span>
                    <span>Penalty: -{preset.collisionPenaltyPoints} pts</span>
                  </div>

                  <div
                    style={{
                      marginTop: "auto",
                      paddingTop: "4px",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      color: isSelected ? preset.accentColor : "#64748B",
                    }}
                  >
                    {isSelected ? "✓ Selected Configuration" : "Click to Select"}
                  </div>
                </button>
              );
            })}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "12px",
              padding: "14px 18px",
              borderRadius: "14px",
              background: "#FFFFFF",
              border: "1px solid #CBD5E1",
            }}
          >
            <div style={{ fontSize: "0.8125rem", color: "#334155", lineHeight: 1.45 }}>
              <strong>Safe Balance Boundaries:</strong> Mild weight shifts switch lanes without requiring
              extreme leaning. Timer starts at{" "}
              <strong>{formatRoadTimer(activePreset.sessionDurationMs)}</strong> only when you click Start.
            </div>

            <button
              type="button"
              onClick={handleStartSession}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "12px 24px",
                borderRadius: "12px",
                border: "none",
                background: "linear-gradient(135deg, #2563EB 0%, #10B981 100%)",
                color: "#FFFFFF",
                fontSize: "0.95rem",
                fontWeight: 800,
                cursor: "pointer",
                boxShadow: "0 8px 18px -6px rgba(37, 99, 235, 0.45)",
              }}
            >
              <Play size={16} />
              <span>
                Start Driving — {activePreset.label} ({Math.round(activePreset.sessionDurationMs / 1000)}s)
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Three-Lane Highway Viewport + HUD + Real-Time COP Feedback (Active / Completed Session) */}
      {isSessionStarted && (
        <div
          style={{
            position: "relative",
            flex: 1,
            minHeight: "360px",
            borderRadius: "20px",
            overflow: "hidden",
            border:
              trafficState.collisionEffectStrength > 0.05
                ? "2px solid #F59E0B"
                : rewardsState.checkpointCelebrationStrength > 0.05
                ? "2px solid #10B981"
                : "2px solid #93C5FD",
            background: "#0F172A",
            boxShadow: "0 16px 36px -12px rgba(15, 23, 42, 0.25)",
            transition: "border-color 220ms ease-out",
            display: "flex",
            flexDirection: "column",
          }}
        >
        {/* Top Arcade HUD Strip */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(132px, 1fr))",
            gap: "10px",
            padding: "12px 16px",
            background: "linear-gradient(90deg, #0F172A 0%, #1E293B 60%, #0F172A 100%)",
            borderBottom: "1px solid rgba(148, 163, 184, 0.24)",
            zIndex: 2,
          }}
        >
          {/* Responsive Speedometer */}
          <div
            style={{
              background: "rgba(30, 41, 59, 0.9)",
              border: "1px solid rgba(56, 189, 248, 0.35)",
              borderRadius: "12px",
              padding: "8px 12px",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: "0.6875rem", fontWeight: 700, color: "#93C5FD", textTransform: "uppercase" }}>
                  Speedometer
                </div>
                <div style={{ fontSize: "1.125rem", fontWeight: 800, color: "#F8FAFC" }}>
                  <span ref={speedValueRef}>{Math.round(hudState.speedKmh)}</span>{" "}
                  <span style={{ fontSize: "0.75rem", color: "#94A3B8" }}>km/h</span>
                </div>
              </div>
              <Gauge
                size={20}
                color={
                  hudState.speedMode === "ACCELERATING"
                    ? "#34D399"
                    : hudState.isBraking || hudState.speedMode === "BRAKING"
                    ? "#F87171"
                    : "#38BDF8"
                }
              />
            </div>
            <div
              style={{
                width: "100%",
                height: "5px",
                borderRadius: "999px",
                background: "rgba(15, 23, 42, 0.9)",
                overflow: "hidden",
              }}
            >
              <div
                ref={speedFillRef}
                style={{
                  height: "100%",
                  width: `${Math.max(
                    0,
                    Math.min(
                      100,
                      (Math.max(0, hudState.speedKmh) / Math.max(1, controlConfig.maxSpeedKmh)) * 100
                    )
                  ).toFixed(1)}%`,
                  borderRadius: "999px",
                  background:
                    hudState.speedMode === "ACCELERATING"
                      ? "linear-gradient(90deg, #38BDF8, #34D399)"
                      : hudState.isBraking || hudState.speedMode === "BRAKING"
                      ? "#EF4444"
                      : "#38BDF8",
                }}
              />
            </div>
          </div>

          {/* Synchronized Accelerator & Brake Pressure Pedals */}
          <div
            style={{
              background: "rgba(30, 41, 59, 0.9)",
              border:
                hudState.isBraking || hudState.speedMode === "BRAKING"
                  ? "1px solid rgba(248, 113, 113, 0.65)"
                  : hudState.speedMode === "ACCELERATING"
                  ? "1px solid rgba(52, 211, 153, 0.55)"
                  : "1px solid rgba(148, 163, 184, 0.3)",
              borderRadius: "12px",
              padding: "7px 11px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: "5px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.6875rem", fontWeight: 700 }}>
              <span style={{ color: "#6EE7B7" }}>ACCEL</span>
              <span ref={throttleValueRef} style={{ color: "#F8FAFC" }}>
                {hudState.isActiveControl ? `${Math.round(hudState.throttleIntensity * 100)}%` : "0%"}
              </span>
            </div>
            <div style={{ width: "100%", height: "4px", borderRadius: "999px", background: "rgba(15, 23, 42, 0.9)", overflow: "hidden" }}>
              <div
                ref={throttleFillRef}
                style={{
                  height: "100%",
                  width: `${hudState.isActiveControl ? Math.round(hudState.throttleIntensity * 100) : 0}%`,
                  borderRadius: "999px",
                  background: "linear-gradient(90deg, #10B981, #34D399)",
                }}
              />
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.6875rem", fontWeight: 700, marginTop: "1px" }}>
              <span style={{ color: hudState.isBraking ? "#FCA5A5" : "#CBD5E1" }}>
                {hudState.isBraking ? "BRAKING" : "BRAKE"}
              </span>
              <span ref={brakeValueRef} style={{ color: hudState.isBraking ? "#FEE2E2" : "#F8FAFC" }}>
                {hudState.isActiveControl ? `${Math.round(hudState.brakePressure * 100)}%` : "0%"}
              </span>
            </div>
            <div style={{ width: "100%", height: "4px", borderRadius: "999px", background: "rgba(15, 23, 42, 0.9)", overflow: "hidden" }}>
              <div
                ref={brakeFillRef}
                style={{
                  height: "100%",
                  width: `${hudState.isActiveControl ? Math.round(hudState.brakePressure * 100) : 0}%`,
                  borderRadius: "999px",
                  background: "linear-gradient(90deg, #F59E0B, #EF4444)",
                }}
              />
            </div>
          </div>

          {/* Distance Travelled */}
          <div
            style={{
              background: "rgba(30, 41, 59, 0.9)",
              border: "1px solid rgba(52, 211, 153, 0.35)",
              borderRadius: "12px",
              padding: "8px 12px",
            }}
          >
            <div style={{ fontSize: "0.6875rem", fontWeight: 700, color: "#6EE7B7", textTransform: "uppercase" }}>
              Distance
            </div>
            <div style={{ fontSize: "1.125rem", fontWeight: 800, color: "#F8FAFC" }}>
              {formatRoadDistance(hudState.distanceMeters)}
            </div>
          </div>

          {/* Score */}
          <div
            style={{
              background: "rgba(30, 41, 59, 0.9)",
              border: "1px solid rgba(251, 191, 36, 0.35)",
              borderRadius: "12px",
              padding: "8px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div>
              <div style={{ fontSize: "0.6875rem", fontWeight: 700, color: "#FDE68A", textTransform: "uppercase" }}>
                Score
              </div>
              <div style={{ fontSize: "1.125rem", fontWeight: 800, color: "#F8FAFC" }}>
                {totalScore}
              </div>
              <div style={{ fontSize: "0.65rem", fontWeight: 700, color: "#94A3B8" }}>
                {rewardsState.coinsCollected} coins • {trafficState.avoidedCount} passed • {trafficState.collisionCount} hits
              </div>
            </div>
            <Trophy size={19} color="#FBBF24" />
          </div>

          {/* Next Checkpoint Distance */}
          <div
            style={{
              background: "rgba(30, 41, 59, 0.9)",
              border: "1px solid rgba(16, 185, 129, 0.4)",
              borderRadius: "12px",
              padding: "8px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div>
              <div style={{ fontSize: "0.6875rem", fontWeight: 700, color: "#6EE7B7", textTransform: "uppercase" }}>
                Next CP #{rewardsState.nextCheckpointNumber}
              </div>
              <div style={{ fontSize: "1.125rem", fontWeight: 800, color: "#F8FAFC" }}>
                {formatRoadDistance(rewardsState.distanceToNextCheckpointMeters)}
              </div>
              <div style={{ fontSize: "0.65rem", fontWeight: 700, color: "#94A3B8" }}>
                {rewardsState.checkpointsPassed} passed
              </div>
            </div>
            <Flag size={18} color="#34D399" />
          </div>

          {/* Current Lane */}
          <div
            style={{
              background: "rgba(30, 41, 59, 0.9)",
              border: "1px solid rgba(96, 165, 250, 0.35)",
              borderRadius: "12px",
              padding: "8px 12px",
            }}
          >
            <div style={{ fontSize: "0.6875rem", fontWeight: 700, color: "#BFDBFE", textTransform: "uppercase" }}>
              Current Lane
            </div>
            <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "#F8FAFC" }}>
              {laneDisplay}
            </div>
          </div>

          {/* Session Timer Countdown */}
          <div
            style={{
              background: "rgba(30, 41, 59, 0.9)",
              border:
                timeRemainingMs <= 10_000
                  ? "1px solid rgba(251, 191, 36, 0.7)"
                  : "1px solid rgba(167, 139, 250, 0.35)",
              borderRadius: "12px",
              padding: "8px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div>
              <div style={{ fontSize: "0.6875rem", fontWeight: 700, color: "#DDD6FE", textTransform: "uppercase" }}>
                Time Left
              </div>
              <div
                style={{
                  fontSize: "1.125rem",
                  fontWeight: 800,
                  color: timeRemainingMs <= 10_000 ? "#FDE047" : "#F8FAFC",
                }}
              >
                {formatRoadTimer(timeRemainingMs)}
              </div>
            </div>
            <Clock size={19} color={timeRemainingMs <= 10_000 ? "#FBBF24" : "#C4B5FD"} />
          </div>
        </div>

        {/* Third-Person Highway Canvas + Live 4-Direction COP Mini-Radar + Player Car */}
        <div
          ref={stageRef}
          style={{
            position: "relative",
            width: "100%",
            flex: 1,
            minHeight: "320px",
            overflow: "hidden",
            userSelect: "none",
          }}
        >
          <canvas
            ref={canvasRef}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              display: "block",
            }}
          />

          {/* Compact Live Physical COP Pad Mini-Indicator (top-right inside viewport) */}
          <div
            style={{
              position: "absolute",
              top: "12px",
              right: "12px",
              padding: "8px 10px",
              borderRadius: "14px",
              background: "rgba(15, 23, 42, 0.78)",
              border: "1px solid rgba(148, 163, 184, 0.3)",
              display: "flex",
              alignItems: "center",
              gap: "10px",
              zIndex: 4,
              pointerEvents: "none",
            }}
          >
            <div
              style={{
                position: "relative",
                width: "56px",
                height: "46px",
                borderRadius: "8px",
                background: "#020617",
                border: "1px solid #334155",
              }}
            >
              {/* Crosshairs */}
              <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: "1px", background: "rgba(148,163,184,0.28)" }} />
              <div style={{ position: "absolute", top: "50%", left: 0, right: 0, height: "1px", background: "rgba(148,163,184,0.28)" }} />
              {/* Neutral Zone indicator */}
              <div
                style={{
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  width: `${Math.round(controlConfig.lateralNeutralZone * 100)}%`,
                  height: `${Math.round(controlConfig.speedNeutralZone * 100)}%`,
                  transform: "translate(-50%, -50%)",
                  border: "1px dashed rgba(52, 211, 153, 0.6)",
                  borderRadius: "3px",
                }}
              />
              {/* Live physical COP dot mapped via mapCopToBoard */}
              {hudState.isActiveControl &&
                hudState.boardXPercent !== null &&
                hudState.boardYPercent !== null && (
                  <div
                    style={{
                      position: "absolute",
                      left: `${hudState.boardXPercent}%`,
                      top: `${hudState.boardYPercent}%`,
                      width: "9px",
                      height: "9px",
                      borderRadius: "50%",
                      background: "#34D399",
                      border: "2px solid #FFFFFF",
                      transform: "translate(-50%, -50%)",
                      boxShadow: "0 0 8px rgba(52, 211, 153, 0.85)",
                    }}
                  />
                )}
            </div>

            <div style={{ fontSize: "0.7rem", lineHeight: 1.35, color: "#E2E8F0", minWidth: "126px" }}>
              <div style={{ fontWeight: 800, color: hudState.isActiveControl ? "#6EE7B7" : "#FCA5A5" }}>
                {speedCueText}
              </div>
              <div>
                COP X: <strong>{copXText}</strong> | Y: <strong>{copYText}</strong>
              </div>
              <div style={{ color: "#93C5FD" }}>
                Steer: {hudState.lateralLatch === "ARMED" ? "Ready" : "Recenter to Step Again"}
              </div>
            </div>
          </div>

          {/* Lane Guide Pills */}
          <div
            style={{
              position: "absolute",
              bottom: "10px",
              left: "50%",
              transform: "translateX(-50%)",
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "5px 12px",
              borderRadius: "999px",
              background: "rgba(15, 23, 42, 0.75)",
              border: "1px solid rgba(148, 163, 184, 0.32)",
              color: "#E2E8F0",
              fontSize: "0.75rem",
              fontWeight: 700,
              zIndex: 2,
              pointerEvents: "none",
            }}
          >
            <span>Lane:</span>
            {([0, 1, 2] as const).map((laneIdx) => {
              const active = hudState.currentLane === laneIdx;
              return (
                <span
                  key={laneIdx}
                  style={{
                    padding: "2px 8px",
                    borderRadius: "999px",
                    background: active ? "#10B981" : "rgba(255,255,255,0.08)",
                    color: active ? "#FFFFFF" : "#CBD5E1",
                  }}
                >
                  {LANE_LABELS[laneIdx]}
                </span>
              );
            })}
          </div>

          {/* Gentle Non-Startling Collision / Checkpoint / Coin Feedback */}
          {trafficState.collisionEffectStrength > 0 && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                boxShadow: `inset 0 0 32px rgba(245, 158, 11, ${(
                  trafficState.collisionEffectStrength * 0.42
                ).toFixed(3)})`,
                zIndex: 4,
              }}
            />
          )}

          {rewardsState.checkpointCelebrationStrength > 0 && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                boxShadow: `inset 0 0 34px rgba(16, 185, 129, ${(
                  rewardsState.checkpointCelebrationStrength * 0.38
                ).toFixed(3)})`,
                zIndex: 4,
              }}
            />
          )}

          {hudState.isActiveControl &&
            (rewardsState.activeRewardBanner ? (
              <div
                style={{
                  position: "absolute",
                  top: "14px",
                  left: "50%",
                  transform: "translateX(-50%)",
                  padding: "8px 18px",
                  borderRadius: "999px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "7px",
                  background:
                    rewardsState.activeRewardBanner.kind === "checkpoint"
                      ? "linear-gradient(135deg, rgba(16, 185, 129, 0.95), rgba(37, 99, 235, 0.95))"
                      : "rgba(217, 119, 6, 0.94)",
                  border: "1.5px solid #FEF08A",
                  color: "#FFFFFF",
                  fontSize: "0.875rem",
                  fontWeight: 800,
                  boxShadow: "0 10px 22px -6px rgba(15, 23, 42, 0.4)",
                  zIndex: 6,
                  pointerEvents: "none",
                }}
              >
                <Sparkles size={15} color="#FEF08A" />
                <span>
                  +{rewardsState.activeRewardBanner.pointsAwarded} pts •{" "}
                  {rewardsState.activeRewardBanner.title}
                </span>
              </div>
            ) : trafficState.activeFeedbackBanner ? (
              <div
                style={{
                  position: "absolute",
                  top: "14px",
                  left: "50%",
                  transform: "translateX(-50%)",
                  padding: "7px 16px",
                  borderRadius: "999px",
                  background:
                    trafficState.activeFeedbackBanner.kind === "collision"
                      ? "rgba(217, 119, 6, 0.92)"
                      : "rgba(5, 150, 105, 0.92)",
                  border:
                    trafficState.activeFeedbackBanner.kind === "collision"
                      ? "1.5px solid #FDE68A"
                      : "1.5px solid #A7F3D0",
                  color: "#FFFFFF",
                  fontSize: "0.875rem",
                  fontWeight: 800,
                  boxShadow: "0 8px 18px -6px rgba(15, 23, 42, 0.35)",
                  zIndex: 5,
                  pointerEvents: "none",
                }}
              >
                {trafficState.activeFeedbackBanner.pointsDelta >= 0
                  ? `+${trafficState.activeFeedbackBanner.pointsDelta}`
                  : trafficState.activeFeedbackBanner.pointsDelta}{" "}
                pts • {trafficState.activeFeedbackBanner.label}
              </div>
            ) : null)}

          {/* Rear-View Player Car positioned inside road & current lane */}
          <div
            ref={carWrapperRef}
            style={{
              position: "absolute",
              bottom: "7%",
              transform: "translateX(-50%)",
              width: "clamp(116px, 18.5%, 248px)",
              zIndex: 3,
              pointerEvents: "none",
            }}
          >
            <RearViewPlayerCar
              bankDeg={carBankDeg}
              speedMode={hudState.speedMode}
              brakePressure={hudState.brakePressure}
              throttleIntensity={hudState.throttleIntensity}
              isActiveControl={hudState.isActiveControl}
              lateralVelocityU={hudState.lateralVelocityU}
              physicsRefs={carPhysicsRefs}
            />
          </div>

          {/* User Paused Dialog */}
          {isPaused && (
            <div
              role="dialog"
              aria-label="Driving session paused"
              style={{
                position: "absolute",
                inset: 0,
                background: "rgba(15, 23, 42, 0.62)",
                backdropFilter: "blur(4px)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "24px",
                zIndex: 10,
              }}
            >
              <div
                style={{
                  background: "#FFFFFF",
                  borderRadius: "20px",
                  padding: "26px 28px",
                  maxWidth: "380px",
                  width: "100%",
                  textAlign: "center",
                  boxShadow: "0 20px 44px -10px rgba(15, 23, 42, 0.35)",
                  border: "2px solid #BFDBFE",
                }}
              >
                <div
                  style={{
                    width: "48px",
                    height: "48px",
                    borderRadius: "14px",
                    margin: "0 auto 12px auto",
                    background: "#EFF6FF",
                    border: "1.5px solid #93C5FD",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Pause size={24} color="#1D4ED8" />
                </div>
                <h2 style={{ margin: "0 0 6px 0", fontSize: "1.25rem", fontWeight: 800, color: "#0F172A" }}>
                  Driving Paused
                </h2>
                <p style={{ margin: "0 0 20px 0", fontSize: "0.875rem", color: "#475569", lineHeight: 1.5 }}>
                  Current lane: <strong>{LANE_LABELS[hudState.currentLane]}</strong> • Distance:{" "}
                  <strong>{formatRoadDistance(hudState.distanceMeters)}</strong>
                </p>

                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "8px",
                      padding: "11px 18px",
                      borderRadius: "12px",
                      border: "none",
                      background: "linear-gradient(135deg, #2563EB 0%, #10B981 100%)",
                      color: "#FFFFFF",
                      fontSize: "0.9375rem",
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    <Play size={16} />
                    <span>Resume Driving</span>
                  </button>

                  <div style={{ display: "flex", gap: "10px" }}>
                    <button
                      type="button"
                      onClick={handleResetSession}
                      style={{
                        flex: 1,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        padding: "10px 12px",
                        borderRadius: "12px",
                        border: "1px solid #CBD5E1",
                        background: "#F8FAFC",
                        color: "#334155",
                        fontSize: "0.875rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <RotateCcw size={14} />
                      <span>Restart</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleFinishSessionToResults}
                      style={{
                        flex: 1,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        padding: "10px 12px",
                        borderRadius: "12px",
                        border: "1px solid #86EFAC",
                        background: "#F0FDF4",
                        color: "#15803D",
                        fontSize: "0.875rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <BarChart3 size={14} />
                      <span>View Results</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleBack}
                      style={{
                        flex: 1,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        padding: "10px 12px",
                        borderRadius: "12px",
                        border: "1px solid #FCA5A5",
                        background: "#FEF2F2",
                        color: "#B91C1C",
                        fontSize: "0.875rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <XCircle size={14} />
                      <span>Exit</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Timed Session Complete Summary Overlay */}
          {isSessionComplete && (
            <div
              role="dialog"
              aria-label="Driving session complete"
              style={{
                position: "absolute",
                inset: 0,
                background: "rgba(15, 23, 42, 0.72)",
                backdropFilter: "blur(5px)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "24px",
                zIndex: 11,
              }}
            >
              <div
                style={{
                  background: "#FFFFFF",
                  borderRadius: "22px",
                  padding: "26px 28px",
                  maxWidth: "440px",
                  width: "100%",
                  textAlign: "center",
                  boxShadow: "0 24px 48px -12px rgba(15, 23, 42, 0.4)",
                  border: "2px solid #6EE7B7",
                }}
              >
                <div
                  style={{
                    width: "52px",
                    height: "52px",
                    borderRadius: "16px",
                    margin: "0 auto 12px auto",
                    background: "linear-gradient(135deg, #DBEAFE 0%, #D1FAE5 100%)",
                    border: "1.5px solid #34D399",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Trophy size={26} color="#059669" />
                </div>

                <h2 style={{ margin: "0 0 4px 0", fontSize: "1.35rem", fontWeight: 800, color: "#0F172A" }}>
                  {activePreset.label} Drive Complete!
                </h2>
                <p style={{ margin: "0 0 18px 0", fontSize: "0.875rem", color: "#475569" }}>
                  Great balance control throughout your{" "}
                  {Math.round(activePreset.sessionDurationMs / 1000)}-second highway session.
                </p>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "10px",
                    marginBottom: "20px",
                    textAlign: "left",
                  }}
                >
                  <div style={{ padding: "10px 12px", borderRadius: "12px", background: "#FFFBEB", border: "1px solid #FDE68A" }}>
                    <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#92400E" }}>TOTAL SCORE</div>
                    <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "#0F172A" }}>{totalScore}</div>
                  </div>
                  <div style={{ padding: "10px 12px", borderRadius: "12px", background: "#EFF6FF", border: "1px solid #BFDBFE" }}>
                    <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#1E40AF" }}>DISTANCE</div>
                    <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "#0F172A" }}>{formatRoadDistance(hudState.distanceMeters)}</div>
                  </div>
                  <div style={{ padding: "10px 12px", borderRadius: "12px", background: "#ECFDF5", border: "1px solid #A7F3D0" }}>
                    <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#065F46" }}>COINS & CHECKPOINTS</div>
                    <div style={{ fontSize: "1rem", fontWeight: 800, color: "#0F172A" }}>
                      {rewardsState.coinsCollected} coins • {rewardsState.checkpointsPassed} CP
                    </div>
                  </div>
                  <div style={{ padding: "10px 12px", borderRadius: "12px", background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
                    <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#475569" }}>TRAFFIC AVOIDED / HITS</div>
                    <div style={{ fontSize: "1rem", fontWeight: 800, color: "#0F172A" }}>
                      {trafficState.avoidedCount} / {trafficState.collisionCount}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={handleResetSession}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "8px",
                      padding: "11px 18px",
                      borderRadius: "12px",
                      border: "none",
                      background: "linear-gradient(135deg, #2563EB 0%, #10B981 100%)",
                      color: "#FFFFFF",
                      fontSize: "0.9375rem",
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    <RotateCcw size={15} />
                    <span>Drive Again ({activePreset.label})</span>
                  </button>

                  <div style={{ display: "flex", gap: "10px" }}>
                    <button
                      type="button"
                      onClick={handleChangeDifficulty}
                      style={{
                        flex: 1,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        padding: "10px 12px",
                        borderRadius: "12px",
                        border: "1px solid #CBD5E1",
                        background: "#F8FAFC",
                        color: "#334155",
                        fontSize: "0.85rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <span>Change Difficulty</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleBack}
                      style={{
                        flex: 1,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "6px",
                        padding: "10px 12px",
                        borderRadius: "12px",
                        border: "1px solid #FCA5A5",
                        background: "#FEF2F2",
                        color: "#B91C1C",
                        fontSize: "0.85rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <XCircle size={14} />
                      <span>Exit</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Hardware Safety Pause Overlay (Disconnect / Invalid Readings / Unloaded / Simulated Rejected) */}
          {!isPaused && !isSessionComplete && !hudState.isActiveControl && (
            <div
              role="status"
              aria-live="polite"
              style={{
                position: "absolute",
                inset: 0,
                background: "rgba(15, 23, 42, 0.56)",
                backdropFilter: "blur(3px)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "24px",
                zIndex: 9,
              }}
            >
              <div
                style={{
                  background: "#FFFFFF",
                  borderRadius: "20px",
                  padding: "24px 26px",
                  maxWidth: "410px",
                  width: "100%",
                  textAlign: "center",
                  boxShadow: "0 20px 44px -10px rgba(15, 23, 42, 0.35)",
                  border: "2px solid #FCA5A5",
                }}
              >
                <div
                  style={{
                    width: "48px",
                    height: "48px",
                    borderRadius: "14px",
                    margin: "0 auto 12px auto",
                    background: "#FEF2F2",
                    border: "1.5px solid #FCA5A5",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {status.isConnected ? (
                    <CheckCircle2 size={24} color="#2563EB" />
                  ) : (
                    <ShieldAlert size={24} color="#DC2626" />
                  )}
                </div>

                <h2 style={{ margin: "0 0 6px 0", fontSize: "1.1875rem", fontWeight: 800, color: "#0F172A" }}>
                  {safetyBanner.title}
                </h2>
                <p style={{ margin: "0 0 18px 0", fontSize: "0.875rem", color: "#475569", lineHeight: 1.5 }}>
                  {safetyBanner.detail}
                </p>

                <div style={{ display: "flex", justifyContent: "center", gap: "10px", flexWrap: "wrap" }}>
                  {safetyBanner.showConnectAction && !status.isConnected && (
                    <button
                      type="button"
                      onClick={() => scanAndConnect()}
                      disabled={status.isScanning}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "10px 16px",
                        borderRadius: "12px",
                        border: "none",
                        background: "linear-gradient(135deg, #2563EB 0%, #10B981 100%)",
                        color: "#FFFFFF",
                        fontSize: "0.875rem",
                        fontWeight: 800,
                        cursor: status.isScanning ? "not-allowed" : "pointer",
                      }}
                    >
                      <RefreshCw size={14} className={status.isScanning ? "spin" : ""} />
                      <span>{status.isScanning ? "Connecting..." : "Connect Wii Board"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleBack}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "10px 16px",
                      borderRadius: "12px",
                      border: "1px solid #FCA5A5",
                      background: "#FEF2F2",
                      color: "#B91C1C",
                      fontSize: "0.875rem",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    <XCircle size={14} />
                    <span>Exit</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        </div>
      )}
      </div>
    </FullScreenGameLayout>
  );
};
