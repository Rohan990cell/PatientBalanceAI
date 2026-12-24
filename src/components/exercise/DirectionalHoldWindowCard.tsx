import React, { useMemo, useState } from "react";
import { HoldWindowErrorSeries } from "../../utils/directionalWeightShiftExercise";
import { paginateHoldSamples } from "../../utils/directionalResultPerf";
import { HoldWindowMovementGraph } from "./HoldWindowMovementGraph";
import { MetricInfoButton, HOLD_FRAME_COLUMN_INFO } from "./directionalMetricInfo";

interface DirectionalHoldWindowCardProps {
  series: HoldWindowErrorSeries;
}

const DEFAULT_PAGE_SIZE = 20;

/**
 * Memoized hold-window graph + paginated per-frame table card.
 * - Eliminates nested vertical frame-table scroll traps so mouse-wheel
 *   scrolling works seamlessly across the entire Results page.
 * - Keeps 100% of recorded COP hold-window samples preserved and accessible via pagination or "Show All".
 */
export const DirectionalHoldWindowCard: React.FC<DirectionalHoldWindowCardProps> = React.memo(
  ({ series }) => {
    const [page, setPage] = useState(0);
    const [showAll, setShowAll] = useState(false);

    const pagination = useMemo(() => {
      if (showAll) {
        return {
          rows: series.samples,
          safePage: 0,
          totalPages: 1,
          startIndex: 0,
          endIndex: series.samples.length,
          totalRows: series.samples.length,
        };
      }
      return paginateHoldSamples(series.samples, page, DEFAULT_PAGE_SIZE);
    }, [series.samples, page, showAll]);

    return (
      <div
        style={{
          border: "1px solid #E2E8F0",
          borderRadius: "12px",
          overflow: "hidden",
          background: "#FFFFFF",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "12px 20px",
            alignItems: "center",
            padding: "12px 16px",
            background: "#F0FDFA",
            borderBottom: "1px solid #CCFBF1",
          }}
        >
          <div style={{ fontWeight: 800, color: "#0F172A" }}>
            Target {series.stepNumber} · {series.shortLabel}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#64748B" }}>
            {series.sampleCount} frames · hold {series.requiredHoldDurationSeconds}s
            {series.finalHoldStartFrameIndex != null &&
              series.finalHoldEndFrameIndex != null && (
                <>
                  {" "}
                  · final hold frames {series.finalHoldStartFrameIndex}–
                  {series.finalHoldEndFrameIndex}
                </>
              )}
          </div>
          <div
            style={{
              display: "inline-flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "6px 10px",
              fontSize: "0.75rem",
              fontFamily: "var(--font-mono)",
              color: "#0F766E",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center" }}>
              mean {series.meanErrorMm?.toFixed(1) ?? "--"} mm
              <MetricInfoButton
                what="Average per-frame distance error (mm) during this target’s completed hold."
                meaning="Typical miss from the target center across all recorded hold frames. Lower is better."
                how="mean = (1/N) × Σ e_mm(i) over all frames from first border hit through leave/re-enter until hold complete."
              />
            </span>
            <span style={{ display: "inline-flex", alignItems: "center" }}>
              RMS {series.rmsErrorMm?.toFixed(1) ?? "--"} mm
              <MetricInfoButton
                what="Root-mean-square of per-frame distance errors (mm)."
                meaning="Overall miss that weights larger spikes more heavily than the plain average. Usually ≥ mean."
                how="RMS = √((1/N) × Σ e_mm(i)²) over the same first-hit→completion frame window."
              />
            </span>
            <span>
              min {series.minErrorMm?.toFixed(1) ?? "--"} · max{" "}
              {series.maxErrorMm?.toFixed(1) ?? "--"}
            </span>
          </div>
        </div>

        <div style={{ padding: "8px 12px" }}>
          <HoldWindowMovementGraph series={series} />
        </div>

        {/* Non-nested recorded frames controls + inline table (only horizontal scroll if narrow) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            padding: "8px 16px",
            background: "#F8FAFC",
            borderTop: "1px solid #E2E8F0",
            borderBottom: "1px solid #E2E8F0",
          }}
        >
          <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#475569" }}>
            Recorded Hold Samples:{" "}
            {pagination.totalRows === 0
              ? "0 frames"
              : `${pagination.startIndex + 1}–${pagination.endIndex} of ${pagination.totalRows} frames`}
          </div>

          {series.samples.length > DEFAULT_PAGE_SIZE && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              {!showAll && pagination.totalPages > 1 && (
                <>
                  <button
                    type="button"
                    disabled={pagination.safePage === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 6,
                      border: "1px solid #CBD5E1",
                      background: pagination.safePage === 0 ? "#F8FAFC" : "#FFFFFF",
                      color: pagination.safePage === 0 ? "#94A3B8" : "#0F172A",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      cursor: pagination.safePage === 0 ? "default" : "pointer",
                    }}
                  >
                    Prev
                  </button>
                  <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#334155" }}>
                    Page {pagination.safePage + 1} / {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={pagination.safePage >= pagination.totalPages - 1}
                    onClick={() =>
                      setPage((p) => Math.min(pagination.totalPages - 1, p + 1))
                    }
                    style={{
                      padding: "4px 10px",
                      borderRadius: 6,
                      border: "1px solid #CBD5E1",
                      background:
                        pagination.safePage >= pagination.totalPages - 1
                          ? "#F8FAFC"
                          : "#FFFFFF",
                      color:
                        pagination.safePage >= pagination.totalPages - 1
                          ? "#94A3B8"
                          : "#0F172A",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      cursor:
                        pagination.safePage >= pagination.totalPages - 1
                          ? "default"
                          : "pointer",
                    }}
                  >
                    Next
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                style={{
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "1px solid #99F6E4",
                  background: showAll ? "#0F766E" : "#FFFFFF",
                  color: showAll ? "#FFFFFF" : "#0F766E",
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {showAll
                  ? `Compact (${DEFAULT_PAGE_SIZE}/page)`
                  : `Show All ${series.samples.length} Frames`}
              </button>
            </div>
          )}
        </div>

        <div style={{ overflowX: "auto", overflowY: "visible", width: "100%" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem" }}>
            <thead>
              <tr style={{ background: "#F8FAFC", color: "#475569" }}>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  Frame
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.frame} />
                </th>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  Target (x₁,y₁)
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.target} />
                </th>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  COP (xₜ,yₜ)
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.cop} />
                </th>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  Error mm
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.errorMm} />
                </th>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  Error norm
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.errorNorm} />
                </th>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  Pose
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.pose} align="right" />
                </th>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  Hold t (ms)
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.holdRel} align="right" />
                </th>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  Board t (ms)
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.boardRel} align="right" />
                </th>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  Cam t (ms)
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.visionRel} align="right" />
                </th>
                <th style={{ padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" }}>
                  Skew ms
                  <MetricInfoButton {...HOLD_FRAME_COLUMN_INFO.skew} align="right" />
                </th>
              </tr>
            </thead>
            <tbody>
              {pagination.rows.map((s) => {
                const inFinalHold =
                  series.finalHoldStartFrameIndex != null &&
                  series.finalHoldEndFrameIndex != null &&
                  s.frameIndex >= series.finalHoldStartFrameIndex &&
                  s.frameIndex <= series.finalHoldEndFrameIndex;
                return (
                  <tr
                    key={`${series.targetId}-${s.frameIndex}`}
                    style={{
                      borderTop: "1px solid #F1F5F9",
                      background: inFinalHold ? "rgba(16, 185, 129, 0.12)" : undefined,
                    }}
                  >
                    <td style={{ padding: "7px 10px", fontFamily: "var(--font-mono)" }}>
                      {s.frameIndex}
                      {inFinalHold ? (
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: "0.5625rem",
                            fontWeight: 800,
                            color: "#059669",
                            textTransform: "uppercase",
                          }}
                        >
                          hold
                        </span>
                      ) : null}
                    </td>
                    <td style={{ padding: "7px 10px", fontFamily: "var(--font-mono)", color: "#64748B" }}>
                      ({s.targetX.toFixed(3)}, {s.targetY.toFixed(3)})
                    </td>
                    <td style={{ padding: "7px 10px", fontFamily: "var(--font-mono)", fontWeight: 700 }}>
                      ({s.copX.toFixed(3)}, {s.copY.toFixed(3)})
                    </td>
                    <td
                      style={{
                        padding: "7px 10px",
                        fontFamily: "var(--font-mono)",
                        fontWeight: 800,
                        color: "#0F766E",
                      }}
                    >
                      {s.errorMm.toFixed(2)}
                    </td>
                    <td style={{ padding: "7px 10px", fontFamily: "var(--font-mono)", color: "#64748B" }}>
                      {s.errorNorm.toFixed(4)}
                    </td>
                    <td style={{ padding: "7px 10px", color: s.hasPose ? "#059669" : "#D97706" }}>
                      {s.hasPose ? "yes" : "no"}
                    </td>
                    <td style={{ padding: "7px 10px", fontFamily: "var(--font-mono)", fontWeight: 700, color: "#0F766E" }}>
                      {s.holdRelMs !== null && s.holdRelMs !== undefined ? s.holdRelMs : "--"}
                    </td>
                    <td style={{ padding: "7px 10px", fontFamily: "var(--font-mono)", color: "#64748B" }}>
                      {s.boardRelMs !== null && s.boardRelMs !== undefined ? s.boardRelMs : "--"}
                    </td>
                    <td style={{ padding: "7px 10px", fontFamily: "var(--font-mono)", color: "#64748B" }}>
                      {s.visionRelMs !== null && s.visionRelMs !== undefined ? s.visionRelMs : "--"}
                    </td>
                    <td style={{ padding: "7px 10px", fontFamily: "var(--font-mono)", color: "#94A3B8" }}>
                      {s.timeSkewMs !== null ? s.timeSkewMs : "--"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
);
