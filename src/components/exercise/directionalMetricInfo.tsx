import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

/** Compact (i) control — tooltip portaled to body so table overflow/sticky header cannot clip it */
export const MetricInfoButton: React.FC<{
  what: string;
  meaning: string;
  how: string;
  align?: "left" | "right";
}> = React.memo(({ what, meaning, how, align = "left" }) => {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) {
      setCoords(null);
      return;
    }
    const place = () => {
      const rect = btnRef.current!.getBoundingClientRect();
      const tipW = 280;
      const gap = 6;
      let left = align === "right" ? rect.right - tipW : rect.left;
      left = Math.max(8, Math.min(left, window.innerWidth - tipW - 8));
      let top = rect.bottom + gap;
      const estimatedH = 140;
      if (top + estimatedH > window.innerHeight - 8) {
        top = Math.max(8, rect.top - estimatedH - gap);
      }
      setCoords({ top, left });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || tipRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span style={{ display: "inline-flex", verticalAlign: "middle", marginLeft: 4 }}>
      <button
        ref={btnRef}
        type="button"
        aria-label="Metric info"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        style={{
          width: 16,
          height: 16,
          borderRadius: "50%",
          border: "1px solid #94A3B8",
          background: open ? "#0F766E" : "#FFFFFF",
          color: open ? "#FFFFFF" : "#64748B",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 0,
          cursor: "pointer",
          lineHeight: 1,
          position: "relative",
          zIndex: 2,
        }}
      >
        <Info size={10} strokeWidth={2.5} />
      </button>
      {open &&
        coords &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              zIndex: 99999,
              width: 280,
              padding: "10px 12px",
              borderRadius: 8,
              background: "#0F172A",
              color: "#E2E8F0",
              fontSize: "0.6875rem",
              fontWeight: 500,
              lineHeight: 1.45,
              boxShadow: "0 12px 32px rgba(15, 23, 42, 0.45)",
              textAlign: "left",
              textTransform: "none",
              letterSpacing: "normal",
              pointerEvents: "auto",
            }}
          >
            <div style={{ marginBottom: 6 }}>
              <span style={{ color: "#5EEAD4", fontWeight: 800 }}>What: </span>
              {what}
            </div>
            <div style={{ marginBottom: 6 }}>
              <span style={{ color: "#5EEAD4", fontWeight: 800 }}>Number means: </span>
              {meaning}
            </div>
            <div>
              <span style={{ color: "#5EEAD4", fontWeight: 800 }}>How calculated: </span>
              {how}
            </div>
          </div>,
          document.body
        )}
    </span>
  );
});

export const HOLD_FRAME_COLUMN_INFO = {
  frame: {
    what: "Sample index inside this target’s successful hold window.",
    meaning: "1 = first frame after you hit the border; increases each sync tick until hold completes.",
    how: "Frame 1 is the first border hit. Counting continues through leave/re-enter until the required continuous hold finishes. Approach travel before first hit is excluded.",
  },
  target: {
    what: "Fixed target center coordinates (x₁, y₁) for this step.",
    meaning: "Where the patient is asked to keep their weight. (0,0) is board center; +X right, +Y forward.",
    how: "Taken from the prescribed target in normalized COP space [−1, +1]. Same for every frame of that target.",
  },
  cop: {
    what: "Measured Center of Pressure (xₜ, yₜ) at this sync frame.",
    meaning: "Where the patient’s weight actually was on the board at that instant.",
    how: "From Wii Balance Board load cells (relative COP), soft-synced with the camera tick. Stored from first border hit until hold complete (inside and outside).",
  },
  errorMm: {
    what: "Euclidean distance error between target and COP in millimetres.",
    meaning: "How far off-center the patient was from the target at that frame. Lower is better.",
    how: "e_mm = √((x₁_mm − xₜ_mm)² + (y₁_mm − yₜ_mm)²), converting normalized COP with board half-widths (223 mm X, 119 mm Y).",
  },
  errorNorm: {
    what: "Same distance error in normalized COP units [−1, +1] board space.",
    meaning: "Unitless miss distance; useful to compare without mm scaling. Lower is better.",
    how: "e_norm = √((x₁ − xₜ)² + (y₁ − yₜ)²) using the same normalized coordinates as the targets.",
  },
  pose: {
    what: "Whether the live camera had a MediaPipe body pose at this board tick.",
    meaning: "yes = skeleton/pose was locked when the board sample was stored; no = camera had no pose that tick.",
    how: "Read from the latest VisionEngine state at the same soft-sync timestamp as the board sample (hasPose && pose).",
  },
  boardRel: {
    what: "Board sample time relative to the shared session clock T0.",
    meaning: "Milliseconds after Target 1 start (when the 3s center hold ended). Used for board↔camera sync, not the movement graph X-axis.",
    how: "board_rel_ms = boardTimestamp − syncEpochMs. T0 is stamped when center hold completes and Target 1 begins.",
  },
  visionRel: {
    what: "Camera frame time relative to the shared session clock T0.",
    meaning: "Milliseconds after Target 1 start for the pose frame paired with this board sample.",
    how: "cam_rel_ms = visionFrameTimestamp − syncEpochMs. Same session T0 as the board column.",
  },
  holdRel: {
    what: "Time since this target’s first stored coordinate (first border hit).",
    meaning: "Same gate as coordinate storing. Graph t=0 here. Only exists for frames that were stored.",
    how: "hold_rel_ms = sampleTime − firstBorderHitTime for this target. Starts at 0 on first stored point; stops when hold completes.",
  },
  skew: {
    what: "Time skew between board sample time and camera frame time on the shared session clock.",
    meaning: "How many ms apart the paired board + pose samples were. Near 0 = tight sync; large = one stream was stale.",
    how: "Session T0 locks when the 3s center hold ends and Target 1 starts. skew_ms = |boardTimestamp − visionFrameTimestamp| (wall-clock ms).",
  },
} as const;
