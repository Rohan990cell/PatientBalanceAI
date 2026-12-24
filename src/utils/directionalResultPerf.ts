/**
 * Directional Weight Shift — Result Screen Rendering & Geometry Utilities
 *
 * Pure performance helpers for:
 * 1. Combining COP directional chevrons (`>`) into a single SVG compound `<path>`
 *    while preserving 100% of recorded trajectory samples and visual geometry.
 * 2. Chunked / paginated per-frame table slicing without discarding any sample.
 */

export interface SvgPointPercent {
  xPercent: number;
  yPercent: number;
}

export interface PaginatedSlice<T> {
  rows: readonly T[];
  safePage: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  totalRows: number;
}

/**
 * Builds an SVG `<path>` `d` attribute connecting every recorded COP point in order
 * without dropping or modifying any sample.
 */
export function buildDirectionalTrajectoryPathD(
  pts: ReadonlyArray<SvgPointPercent>
): string {
  if (pts.length === 0) return "";
  const parts = new Array<string>(pts.length);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const cmd = i === 0 ? "M" : "L";
    parts[i] = `${cmd}${p.xPercent.toFixed(2)},${p.yPercent.toFixed(2)}`;
  }
  return parts.join(" ");
}

/**
 * Builds ONE compound SVG `<path>` `d` string containing unfilled directional chevrons (`>`)
 * sampled at constant arc-length spacing along the polyline.
 *
 * Uses the exact local chevron geometry `[(-0.85, -0.85), (0.55, 0), (-0.85, 0.85)]`
 * rotated along the travel tangent, collapsing hundreds/thousands of separate
 * `<g><polyline/></g>` SVG nodes into a single compound `<path>` node.
 */
export function buildDirectionalArrowPathD(
  points: ReadonlyArray<SvgPointPercent>,
  spacing = 7,
  maxChevrons = 72
): { pathD: string; count: number } {
  if (points.length < 2) {
    return { pathD: "", count: 0 };
  }

  const safeSpacing = Math.max(0.5, spacing);
  const commands: string[] = [];
  let distSince = safeSpacing * 0.45;

  for (let i = 1; i < points.length; i++) {
    if (commands.length >= maxChevrons) break;
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b.xPercent - a.xPercent;
    const dy = b.yPercent - a.yPercent;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1e-6) continue;

    const theta = Math.atan2(dy, dx);
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);

    // Pre-rotate local chevron vertices (-0.85,-0.85) -> (0.55,0) -> (-0.85,0.85)
    const lx1 = -0.85 * cos - -0.85 * sin;
    const ly1 = -0.85 * sin + -0.85 * cos;
    const lxm = 0.55 * cos;
    const lym = 0.55 * sin;
    const lx2 = -0.85 * cos - 0.85 * sin;
    const ly2 = -0.85 * sin + 0.85 * cos;

    let t = 0;
    while (distSince + (segLen - t) >= safeSpacing) {
      if (commands.length >= maxChevrons) break;
      const need = safeSpacing - distSince;
      t += need;
      const u = t / segLen;
      const cx = a.xPercent + dx * u;
      const cy = a.yPercent + dy * u;

      commands.push(
        `M${(cx + lx1).toFixed(2)},${(cy + ly1).toFixed(2)} L${(cx + lxm).toFixed(2)},${(cy + lym).toFixed(2)} L${(cx + lx2).toFixed(2)},${(cy + ly2).toFixed(2)}`
      );
      distSince = 0;
    }
    distSince += segLen - t;
  }

  return {
    pathD: commands.join(" "),
    count: commands.length,
  };
}

/**
 * Pure paginator for large per-frame recorded COP sample tables.
 * Preserves all underlying samples intact while bounding rendered DOM `<tr>` rows per page.
 */
export function paginateHoldSamples<T>(
  samples: ReadonlyArray<T>,
  page: number,
  pageSize: number
): PaginatedSlice<T> {
  const totalRows = samples.length;
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(totalRows / safeSize));
  const safePage = Math.max(0, Math.min(totalPages - 1, Math.floor(page)));
  const startIndex = safePage * safeSize;
  const endIndex = Math.min(totalRows, startIndex + safeSize);

  return {
    rows: samples.slice(startIndex, endIndex),
    safePage,
    totalPages,
    startIndex,
    endIndex,
    totalRows,
  };
}
