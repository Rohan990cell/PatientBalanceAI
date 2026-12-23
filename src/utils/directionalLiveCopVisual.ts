/**
 * Directional Weight Shift — Responsive Live COP Visual Controller & Hardware Guard
 *
 * Strictly separates visual marker interpolation (60 FPS smooth DOM positioning) from
 * clinical/scientific COP calculations so target detection, hold timers, COP trajectories,
 * and biomechanical assessments always consume uninterpolated genuine sensor coordinates.
 */

import { BalanceBoardReading } from "../types/hardware";
import { calculateCopFromLoadCells } from "./directionalWeightShiftExercise";

export const DEFAULT_HARDWARE_STALE_MS = 2000;
export const DEFAULT_COP_MIN_DISPLAY_WEIGHT_KG = 10.0;
export const DEFAULT_COP_VISUAL_RESPONSE_RATE = 28.0;

export interface ResolvedCopSample {
  isValid: boolean;
  isStale: boolean;
  copX: number | null;
  copY: number | null;
  totalWeight: number | null;
  packetKey: string;
}

export interface GenuineCopResolutionInput {
  isSimulationMode: boolean;
  simCopX: number;
  simCopY: number;
  isHardwareConnected: boolean;
  reading: BalanceBoardReading | null;
  nowMs?: number;
  staleThresholdMs?: number;
}

/**
 * Resolves valid, non-stale, weight-bearing COP coordinates for real hardware or simulation.
 * Rejects disconnected streams, invalid/NaN load cells, unloaded plates (< 10 kg), and stale samples.
 */
export function resolveGenuineCopInput({
  isSimulationMode,
  simCopX,
  simCopY,
  isHardwareConnected,
  reading,
  nowMs = Date.now(),
  staleThresholdMs = DEFAULT_HARDWARE_STALE_MS,
}: GenuineCopResolutionInput): ResolvedCopSample {
  if (isSimulationMode) {
    const validSim = Number.isFinite(simCopX) && Number.isFinite(simCopY);
    if (!validSim) {
      return {
        isValid: false,
        isStale: false,
        copX: null,
        copY: null,
        totalWeight: null,
        packetKey: "sim:invalid",
      };
    }
    return {
      isValid: true,
      isStale: false,
      copX: simCopX,
      copY: simCopY,
      totalWeight: 68.4,
      packetKey: `sim:${simCopX.toFixed(4)}:${simCopY.toFixed(4)}`,
    };
  }

  if (!isHardwareConnected || !reading) {
    return {
      isValid: false,
      isStale: false,
      copX: null,
      copY: null,
      totalWeight: null,
      packetKey: "hw:disconnected",
    };
  }

  // Detect stale timestamps when wall-clock epoch ms is present (> ~2020)
  const hasEpochTs =
    typeof reading.timestamp === "number" &&
    Number.isFinite(reading.timestamp) &&
    reading.timestamp > 1_600_000_000_000;
  if (hasEpochTs && nowMs - reading.timestamp > staleThresholdMs) {
    return {
      isValid: false,
      isStale: true,
      copX: null,
      copY: null,
      totalWeight: null,
      packetKey: `hw:stale:${reading.timestamp}`,
    };
  }

  const hasLoadCellFields =
    reading.frontLeft !== undefined &&
    reading.frontRight !== undefined &&
    reading.backLeft !== undefined &&
    reading.backRight !== undefined;

  if (hasLoadCellFields) {
    const calc = calculateCopFromLoadCells(
      reading.frontLeft,
      reading.frontRight,
      reading.backLeft,
      reading.backRight
    );
    if (!calc.isValid) {
      return {
        isValid: false,
        isStale: false,
        copX: null,
        copY: null,
        totalWeight: Number.isFinite(calc.totalWeight) ? calc.totalWeight : null,
        packetKey: `hw:invalid-lc:${reading.timestamp ?? 0}`,
      };
    }
    return {
      isValid: true,
      isStale: false,
      copX: calc.copX,
      copY: calc.copY,
      totalWeight: calc.totalWeight,
      packetKey: `hw:${reading.timestamp ?? 0}:${calc.copX.toFixed(4)}:${calc.copY.toFixed(4)}:${calc.totalWeight.toFixed(2)}`,
    };
  }

  const validDirect =
    typeof reading.copX === "number" &&
    Number.isFinite(reading.copX) &&
    typeof reading.copY === "number" &&
    Number.isFinite(reading.copY) &&
    typeof reading.totalWeight === "number" &&
    Number.isFinite(reading.totalWeight) &&
    reading.totalWeight >= DEFAULT_COP_MIN_DISPLAY_WEIGHT_KG;

  if (!validDirect) {
    return {
      isValid: false,
      isStale: false,
      copX: null,
      copY: null,
      totalWeight:
        typeof reading.totalWeight === "number" && Number.isFinite(reading.totalWeight)
          ? reading.totalWeight
          : null,
      packetKey: `hw:invalid-direct:${reading.timestamp ?? 0}`,
    };
  }

  return {
    isValid: true,
    isStale: false,
    copX: Math.max(-1, Math.min(1, reading.copX)),
    copY: Math.max(-1, Math.min(1, reading.copY)),
    totalWeight: reading.totalWeight,
    packetKey: `hw:${reading.timestamp ?? 0}:${reading.copX.toFixed(4)}:${reading.copY.toFixed(4)}:${reading.totalWeight.toFixed(2)}`,
  };
}

/** Checks if local packet arrival time exceeded staleness threshold. */
export function isHardwareStreamStale(
  lastPacketArrivalMs: number | null,
  nowMs: number,
  staleMs: number = DEFAULT_HARDWARE_STALE_MS
): boolean {
  if (lastPacketArrivalMs === null || !Number.isFinite(lastPacketArrivalMs)) {
    return false;
  }
  return nowMs - lastPacketArrivalMs > staleMs;
}

/** Clamps normalized board overlay coordinates cleanly inside visual board boundaries. */
export function clampCopBoardPercent(coords: {
  xPercent: number;
  yPercent: number;
}): { xPercent: number; yPercent: number } {
  return {
    xPercent: Math.max(5, Math.min(95, Number.isFinite(coords.xPercent) ? coords.xPercent : 50)),
    yPercent: Math.max(8, Math.min(92, Number.isFinite(coords.yPercent) ? coords.yPercent : 50)),
  };
}

/**
 * High-responsiveness 60 FPS exponential visual interpolator for the COP marker.
 * Visually smooths sensor transitions without dropping incoming updates or altering clinical COP.
 */
export class LiveCopVisualInterpolator {
  private currentX = 50.0;
  private currentY = 50.0;
  private hasActiveVisual = false;
  private readonly responseRatePerSec: number;

  constructor(responseRatePerSec: number = DEFAULT_COP_VISUAL_RESPONSE_RATE) {
    this.responseRatePerSec = Math.max(8.0, Math.min(60.0, responseRatePerSec));
  }

  public reset(): void {
    this.currentX = 50.0;
    this.currentY = 50.0;
    this.hasActiveVisual = false;
  }

  public isActive(): boolean {
    return this.hasActiveVisual;
  }

  public getPosition(): { xPercent: number; yPercent: number } {
    return { xPercent: this.currentX, yPercent: this.currentY };
  }

  /**
   * Advances interpolated marker coordinates toward `target`.
   * Snaps immediately on first activation so stepping onto the board feels instantaneous.
   */
  public step(
    dtSeconds: number,
    target: { xPercent: number; yPercent: number },
    isActive: boolean
  ): { xPercent: number; yPercent: number; visible: boolean } {
    if (!isActive) {
      this.reset();
      return { xPercent: 50.0, yPercent: 50.0, visible: false };
    }

    const clamped = clampCopBoardPercent(target);

    if (!this.hasActiveVisual) {
      this.currentX = clamped.xPercent;
      this.currentY = clamped.yPercent;
      this.hasActiveVisual = true;
      return { xPercent: this.currentX, yPercent: this.currentY, visible: true };
    }

    const safeDt = Math.max(0.001, Math.min(0.06, Number.isFinite(dtSeconds) ? dtSeconds : 0.016));
    const alpha = 1 - Math.exp(-safeDt * this.responseRatePerSec);
    const dx = clamped.xPercent - this.currentX;
    const dy = clamped.yPercent - this.currentY;

    if (Math.hypot(dx, dy) <= 0.025) {
      this.currentX = clamped.xPercent;
      this.currentY = clamped.yPercent;
    } else {
      this.currentX += dx * alpha;
      this.currentY += dy * alpha;
    }

    return {
      xPercent: this.currentX,
      yPercent: this.currentY,
      visible: true,
    };
  }
}
