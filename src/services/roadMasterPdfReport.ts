/**
 * Road Master — Session PDF Report Builder & Native/Browser Export
 *
 * Uses the existing jsPDF + Tauri `save_pdf_report` / browser download architecture
 * without altering any existing exercise PDF generators.
 */

import { jsPDF } from "jspdf";
import { PatientProfile } from "../types/patient";
import { mapCopToBoard } from "../utils/copMapping";
import {
  formatRoadMetricNumber,
  formatRoadSpeedKmh,
  formatRoadSummaryDistance,
  formatRoadSummaryDuration,
  ROAD_MASTER_NON_DIAGNOSTIC_NOTICE,
  RoadMasterSessionSummary,
} from "../utils/roadMasterResults";

export interface RoadMasterPdfExportResult {
  filename: string;
  filePath: string;
  success: boolean;
}

export function buildRoadMasterPdfDocument(
  summary: RoadMasterSessionSummary,
  patient?: PatientProfile
): jsPDF {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 32, "F");

  doc.setTextColor(248, 250, 252);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text("PatientBalanceAI — Road Master Session Report", 14, 15);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text(
    `Difficulty: ${summary.difficultyLabel}   |   Status: ${
      summary.sessionStatus === "completed" ? "Completed" : "Ended Early"
    }   |   Session ID: ${summary.sessionId}`,
    14,
    23
  );

  // Patient & Recording Source Info
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("Session Metadata", 14, 42);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  const completedStr = summary.completedAtIso ? new Date(summary.completedAtIso).toLocaleString() : "--";
  doc.text(`Patient: ${patient?.fullName || "--"}`, 14, 49);
  doc.text(`Date / Time: ${completedStr}`, 14, 55);
  doc.text(
    `Hardware Source: ${
      summary.wasHardwareConnected ? "Wii Balance Board (Live COP)" : "Not Connected / Unavailable"
    }`,
    14,
    61
  );

  // Metrics Table
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Session Performance Metrics", 14, 73);

  const rows: Array<[string, string]> = [
    ["Total Score", formatRoadMetricNumber(summary.totalScore)],
    ["Total Distance Travelled", formatRoadSummaryDistance(summary.totalDistanceMeters)],
    ["Total Coins Collected", formatRoadMetricNumber(summary.coinsCollected)],
    ["Checkpoints Completed", formatRoadMetricNumber(summary.checkpointsCompleted)],
    ["Obstacles Avoided", formatRoadMetricNumber(summary.obstaclesAvoided)],
    ["Collisions", formatRoadMetricNumber(summary.collisions)],
    ["Average Speed", formatRoadSpeedKmh(summary.averageSpeedKmh)],
    ["Maximum Speed", formatRoadSpeedKmh(summary.maxSpeedKmh)],
    ["Session Duration", formatRoadSummaryDuration(summary.sessionDurationMs)],
    ["Active Driving Time", formatRoadSummaryDuration(summary.activeDriveDurationMs)],
  ];

  let y = 79;
  doc.setFontSize(9.5);
  rows.forEach(([label, value], idx) => {
    doc.setFillColor(idx % 2 === 0 ? 248 : 255, idx % 2 === 0 ? 250 : 255, idx % 2 === 0 ? 252 : 255);
    doc.rect(14, y - 5, 182, 7.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setTextColor(51, 65, 85);
    doc.text(label, 17, y);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(15, 23, 42);
    doc.text(value, 115, y);
    y += 7.5;
  });

  // Recorded COP Trajectory Section
  y += 8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text("Recorded Center of Pressure (COP) Trajectory", 14, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const lateralText =
    summary.trajectoryStats.lateralSpanMm !== null
      ? `${summary.trajectoryStats.lateralSpanMm.toFixed(1)} mm`
      : "--";
  const apText =
    summary.trajectoryStats.apSpanMm !== null
      ? `${summary.trajectoryStats.apSpanMm.toFixed(1)} mm`
      : "--";
  doc.text(
    `Samples: ${
      summary.trajectoryStats.hasValidTrajectory ? summary.trajectoryStats.sampleCount : "--"
    }   |   Lateral Span: ${lateralText}   |   Anteroposterior Span: ${apText}`,
    14,
    y
  );
  y += 5;

  const boxX = 14;
  const boxY = y;
  const boxW = 182;
  const boxH = 74;
  doc.setDrawColor(148, 163, 184);
  doc.setFillColor(248, 250, 252);
  doc.rect(boxX, boxY, boxW, boxH, "FD");

  // Axis crosshairs
  doc.setDrawColor(203, 213, 225);
  doc.line(boxX + boxW / 2, boxY + 3, boxX + boxW / 2, boxY + boxH - 3);
  doc.line(boxX + 3, boxY + boxH / 2, boxX + boxW - 3, boxY + boxH / 2);

  if (summary.trajectoryStats.hasValidTrajectory && summary.copTrajectory.length >= 2) {
    doc.setDrawColor(13, 148, 136);
    doc.setLineWidth(0.5);
    const pts = summary.copTrajectory;
    for (let i = 1; i < pts.length; i++) {
      const p0 = mapCopToBoard(pts[i - 1].copX, pts[i - 1].copY);
      const p1 = mapCopToBoard(pts[i].copX, pts[i].copY);
      doc.line(
        boxX + (p0.xPercent / 100) * boxW,
        boxY + (p0.yPercent / 100) * boxH,
        boxX + (p1.xPercent / 100) * boxW,
        boxY + (p1.yPercent / 100) * boxH
      );
    }
    const startPt = mapCopToBoard(pts[0].copX, pts[0].copY);
    const endPt = mapCopToBoard(pts[pts.length - 1].copX, pts[pts.length - 1].copY);
    doc.setFillColor(22, 163, 74);
    doc.circle(boxX + (startPt.xPercent / 100) * boxW, boxY + (startPt.yPercent / 100) * boxH, 1.5, "F");
    doc.setFillColor(37, 99, 235);
    doc.circle(boxX + (endPt.xPercent / 100) * boxW, boxY + (endPt.yPercent / 100) * boxH, 1.5, "F");
  } else {
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(9.5);
    doc.text("-- No genuine Wii Balance Board COP trajectory recorded.", boxX + boxW / 2, boxY + boxH / 2, {
      align: "center",
    });
  }

  // Non-Diagnostic Disclaimer Footer
  const disclaimerY = boxY + boxH + 12;
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(147, 197, 253);
  doc.rect(14, disclaimerY, 182, 16, "FD");
  doc.setFontSize(8.5);
  doc.setTextColor(30, 64, 175);
  doc.text(ROAD_MASTER_NON_DIAGNOSTIC_NOTICE, 17, disclaimerY + 6.5, { maxWidth: 176 });

  return doc;
}

export async function generateAndSaveRoadMasterPdfReport(
  summary: RoadMasterSessionSummary,
  patient?: PatientProfile
): Promise<RoadMasterPdfExportResult> {
  const filename = `PatientBalanceAI_RoadMasterReport_${summary.sessionId}.pdf`;
  const doc = buildRoadMasterPdfDocument(summary, patient);
  let filePath = filename;

  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  if (isTauri) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const arrayBuffer = doc.output("arraybuffer");
      const uint8Array = new Uint8Array(arrayBuffer);
      filePath = await invoke<string>("save_pdf_report", {
        filename,
        pdfBytes: Array.from(uint8Array),
      });
    } catch (err) {
      console.warn("Tauri save_pdf_report native write failed, using browser download:", err);
    }
  }

  try {
    doc.save(filename);
  } catch (err) {
    console.warn("Road Master PDF doc.save fallback warning:", err);
  }

  return { filename, filePath, success: true };
}
