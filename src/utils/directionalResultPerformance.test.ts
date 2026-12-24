import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildDirectionalArrowPathD,
  buildDirectionalTrajectoryPathD,
  paginateHoldSamples,
} from "./directionalResultPerf";
import {
  buildHoldWindowErrorSeries,
  calculateDirectionalSessionSummary,
  DirectionalTargetTracker,
  getDirectionalTargets,
  HoldWindowErrorSeries,
  HoldWindowFrameSample,
} from "./directionalWeightShiftExercise";
import { buildSessionRewardSummary } from "./directionalRewardScores";

describe("Directional Weight Shift — Result Screen Performance & Scroll Architecture", () => {
  it("preserves 100% of recorded COP samples in trajectory path while collapsing chevrons into one compound SVG path", () => {
    const sampleCount = 3000;
    const pts = Array.from({ length: sampleCount }, (_, i) => ({
      xPercent: 50 + Math.cos(i * 0.03) * 28,
      yPercent: 50 + Math.sin(i * 0.03) * 22,
    }));

    const t0 = performance.now();
    const pathD = buildDirectionalTrajectoryPathD(pts);
    const { pathD: arrowsD, count } = buildDirectionalArrowPathD(pts, 6.5, 72);
    const elapsedMs = performance.now() - t0;

    // Every single recorded point is kept intact (1 M + 2999 L commands)
    const tokens = pathD.split(" ");
    assert.equal(tokens.length, sampleCount);
    assert.ok(tokens[0].startsWith("M"));
    assert.ok(tokens[sampleCount - 1].startsWith("L"));

    // All chevrons combined into ONE SVG path string bounded smoothly
    assert.ok(arrowsD.length > 0);
    assert.ok(count > 0 && count <= 72);
    assert.equal(arrowsD.split("M").length - 1, count);
    assert.ok(elapsedMs < 100, `Expected <100ms for 3000 samples, took ${elapsedMs.toFixed(1)}ms`);
  });

  it("paginates large hold-window frame tables without discarding or altering any underlying samples", () => {
    const totalFrames = 2500;
    const fakeFrames: HoldWindowFrameSample[] = Array.from({ length: totalFrames }, (_, idx) => ({
      frameIndex: idx + 1,
      syncTimestamp: 1700000000000 + idx * 16,
      syncEpochMs: 1700000000000,
      boardTimestampMs: 1700000000000 + idx * 16,
      visionTimestampMs: 1700000000000 + idx * 16,
      boardRelMs: idx * 16,
      visionRelMs: idx * 16,
      holdRelMs: idx * 16,
      timeSkewMs: 0,
      targetX: 0.5,
      targetY: 0.5,
      targetXMm: 111.5,
      targetYMm: 59.5,
      copX: 0.5,
      copY: 0.5,
      copXMm: 111.5,
      copYMm: 59.5,
      errorNorm: 0,
      errorMm: 0,
      dxMm: 0,
      dyMm: 0,
      isInside: true,
      weightKg: 68.4,
      hasPose: true,
      visionFps: 30,
    }));

    const p0 = paginateHoldSamples(fakeFrames, 0, 20);
    assert.equal(p0.rows.length, 20);
    assert.equal(p0.startIndex, 0);
    assert.equal(p0.endIndex, 20);
    assert.equal(p0.totalPages, 125);
    assert.equal(p0.totalRows, totalFrames);
    assert.equal(p0.rows[0].frameIndex, 1);
    assert.equal(p0.rows[19].frameIndex, 20);

    const pLast = paginateHoldSamples(fakeFrames, 999, 20);
    assert.equal(pLast.safePage, 124);
    assert.equal(pLast.rows[0].frameIndex, 2481);
    assert.equal(pLast.rows[19].frameIndex, 2500);
    // Underlying array stays untouched
    assert.equal(fakeFrames.length, totalFrames);
  });

  it("computes large-session summary and reward calculations accurately without sample loss", () => {
    const targets = getDirectionalTargets();
    const t0 = performance.now();
    const assessments = targets.map((target, tIdx) => {
      const tracker = new DirectionalTargetTracker(target);
      const samplesPerTarget = 500;
      const baseTs = 1700000000000 + tIdx * 10000;
      tracker.start(baseTs);
      for (let i = 0; i < samplesPerTarget; i++) {
        const ratio = Math.min(1, i / 120);
        const cx = target.x * ratio + Math.sin(i * 0.2) * 0.01;
        const cy = target.y * ratio + Math.cos(i * 0.2) * 0.01;
        tracker.recordSample(baseTs + i * 16, cx, cy, 68.4, true);
      }
      return tracker.finalize();
    });

    const holdSeries: HoldWindowErrorSeries[] = assessments.map((a) =>
      buildHoldWindowErrorSeries({
        targetId: a.targetId,
        stepNumber: a.stepNumber,
        targetName: a.name,
        shortLabel: a.shortLabel,
        requiredHoldDurationSeconds: a.requiredHoldDurationSeconds,
        samples: [],
      })
    );

    const summary = calculateDirectionalSessionSummary({
      sessionId: "perf-test-large",
      patientId: "pat-001",
      patientName: "Rohan",
      startTime: 1700000000000,
      endTime: 1700000060000,
      targets: assessments,
      isRealHardware: true,
    });
    summary.holdWindowErrorSeries = holdSeries;

    const rewards = buildSessionRewardSummary(summary);
    const elapsedMs = performance.now() - t0;

    assert.equal(summary.totalValidSamples, targets.length * 500);
    assert.ok(summary.meanCoordinateErrorMm != null && Number.isFinite(summary.meanCoordinateErrorMm));
    assert.equal(rewards.targets.length, targets.length);
    assert.ok(elapsedMs < 150, `Expected <150ms for ${summary.totalValidSamples} samples, got ${elapsedMs.toFixed(1)}ms`);
  });

  it("isolates Completed Results from live hardware/vision hooks and removes nested vertical scroll traps", () => {
    const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");

    const dwsSrc = read("src/components/exercise/DirectionalWeightShiftExercise.tsx");
    const holdCardSrc = read("src/components/exercise/DirectionalHoldWindowCard.tsx");
    const holdGraphSrc = read("src/components/exercise/HoldWindowMovementGraph.tsx");
    const boxPlotSrc = read("src/components/vision/TransitAngleBoxPlotPanel.tsx");
    const angleReportSrc = read("src/components/vision/Pose2DAngleSyncReport.tsx");
    const speedometerSrc = read("src/components/vision/AngleSpeedometer.tsx");
    const stanceSrc = read("src/components/vision/CenterStanceVectorPanel.tsx");

    // 1. DirectionalCompletedReport must be memoized and separated from DirectionalLiveSession
    const completedIdx = dwsSrc.indexOf("const DirectionalCompletedReport:");
    const outerIdx = dwsSrc.indexOf("export const DirectionalWeightShiftExercise:");
    assert.ok(completedIdx > 0 && outerIdx > completedIdx);

    const completedSection = dwsSrc.slice(completedIdx, outerIdx);
    const outerSection = dwsSrc.slice(outerIdx);
    assert.ok(completedSection.includes("React.memo("));
    assert.ok(!completedSection.includes("useBalanceBoard("), "Completed report must NOT subscribe to live useBalanceBoard");
    assert.ok(!completedSection.includes("useVision("), "Completed report must NOT subscribe to live useVision");
    assert.ok(!outerSection.includes("useBalanceBoard("), "Outer shell must NOT subscribe to live useBalanceBoard");
    assert.ok(!outerSection.includes("useVision("), "Outer shell must NOT subscribe to live useVision");

    // 2. Live session stops camera cleanly on finish
    assert.ok(dwsSrc.includes("stopCamera();"));

    // 3. No conflicting nested vertical frame-table scroll traps in hold tables
    assert.ok(!dwsSrc.includes("maxHeight: 260"));
    assert.ok(!holdCardSrc.includes("maxHeight: 260"));
    assert.ok(holdCardSrc.includes('overflowY: "visible"'));
    assert.ok(holdCardSrc.includes("React.memo("));
    assert.ok(holdCardSrc.includes("paginateHoldSamples"));

    // 4. All chart/vision subcomponents memoized
    assert.ok(holdGraphSrc.includes("React.memo("));
    assert.ok(boxPlotSrc.includes("React.memo("));
    assert.ok(angleReportSrc.includes("React.memo("));
    assert.ok(speedometerSrc.includes("React.memo("));
    assert.ok(stanceSrc.includes("React.memo("));

    // 5. Video IPC binary transfer & scrollbar hardening checks (prevents multi-second WebView2 freeze)
    const recorderSrc = read("src/services/exerciseRegionRecorder.ts");
    assert.ok(!recorderSrc.includes("Array.from(buf)"), "Must transfer raw Uint8Array instead of Array.from JSON bloat");
    assert.ok(recorderSrc.includes('"x-filename"'));
    assert.ok(dwsSrc.includes('className="directional-result-scroll"'));
    assert.ok(dwsSrc.includes('touchAction: "pan-y"'));
    assert.ok(dwsSrc.includes('scrollbarGutter: "stable"'));
  });
});
