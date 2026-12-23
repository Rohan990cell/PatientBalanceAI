/**
 * Reusable Full-Screen Game Layout for Fruit Catcher and Road Master.
 *
 * Replaces the main application sidebar & header cleanly with a compact game-specific bar:
 * - Game title & icon
 * - Back to Exercises button
 * - Wii Balance Board connection status (+ Connect button when disconnected)
 * - Sound ON/OFF control (when supported)
 * - Pause/Resume control
 * - Exit button
 *
 * Expands gameplay content across 100% of available viewport width and height while
 * preventing unwanted page scrollbars during active gameplay.
 */

import React from "react";
import {
  ArrowLeft,
  Pause,
  Play,
  RefreshCw,
  Scale,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";

export interface FullScreenGameLayoutProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  accentBorderColor?: string;
  headerBgColor?: string;
  viewportBg?: string;
  headerBadge?: React.ReactNode;
  boardConnected: boolean;
  boardScanning?: boolean;
  boardStatusLabel?: string;
  boardPillVariant?: "healthy" | "warning" | "error";
  onConnectBoard?: () => void;
  showConnectBoardButton?: boolean;
  showPauseButton?: boolean;
  isPaused?: boolean;
  pauseDisabled?: boolean;
  onTogglePause?: () => void;
  showSoundButton?: boolean;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  extraHeaderActions?: React.ReactNode;
  onBackToExercises: () => void;
  onExit: () => void;
  scrollableContent?: boolean;
  contentPadding?: string;
  children: React.ReactNode;
}

export const FullScreenGameLayout: React.FC<FullScreenGameLayoutProps> = ({
  title,
  subtitle,
  icon,
  accentBorderColor = "#CBD5E1",
  headerBgColor = "#FFFFFF",
  viewportBg = "linear-gradient(180deg, #F8FAFC 0%, #EFF6FF 100%)",
  headerBadge,
  boardConnected,
  boardScanning = false,
  boardStatusLabel,
  boardPillVariant,
  onConnectBoard,
  showConnectBoardButton = !boardConnected,
  showPauseButton = false,
  isPaused = false,
  pauseDisabled = false,
  onTogglePause,
  showSoundButton = false,
  soundEnabled = true,
  onToggleSound,
  extraHeaderActions,
  onBackToExercises,
  onExit,
  scrollableContent = false,
  contentPadding = "10px 16px 12px 16px",
  children,
}) => {
  const pillStyleVariant =
    boardPillVariant ?? (boardConnected ? "healthy" : "warning");

  const pillColors =
    pillStyleVariant === "healthy"
      ? { bg: "#ECFDF5", border: "#6EE7B7", text: "#047857", dot: "#10B981" }
      : pillStyleVariant === "error"
      ? { bg: "#FEF2F2", border: "#FCA5A5", text: "#B91C1C", dot: "#EF4444" }
      : { bg: "#FFF7ED", border: "#FDBA74", text: "#C2410C", dot: "#F97316" };

  const statusText =
    boardStatusLabel ??
    (boardConnected ? "Connected" : boardScanning ? "Scanning..." : "Not Connected");

  return (
    <div
      data-testid="fullscreen-game-layout"
      style={{
        width: "100%",
        height: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: viewportBg,
      }}
    >
      {/* Compact Game-Specific Top Header Bar (No App Sidebar or Global Nav) */}
      <header
        style={{
          flexShrink: 0,
          padding: "8px 16px",
          backgroundColor: headerBgColor,
          borderBottom: `1.5px solid ${accentBorderColor}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "10px",
          boxShadow: "0 2px 10px -3px rgba(15, 23, 42, 0.08)",
          zIndex: 20,
        }}
      >
        {/* Left: Back to Exercises + Game Icon & Title */}
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={onBackToExercises}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
              fontSize: "0.8125rem",
              fontWeight: 700,
              color: "#0F172A",
              background: "#F8FAFC",
              border: "1px solid #CBD5E1",
              borderRadius: "10px",
              cursor: "pointer",
            }}
          >
            <ArrowLeft size={15} />
            <span>Back to Exercises</span>
          </button>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "9px",
              paddingLeft: "10px",
              borderLeft: "1px solid #E2E8F0",
            }}
          >
            {icon && (
              <div
                style={{
                  width: "34px",
                  height: "34px",
                  borderRadius: "10px",
                  background: "linear-gradient(135deg, #DBEAFE 0%, #DCFCE7 100%)",
                  border: `1.5px solid ${accentBorderColor}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {icon}
              </div>
            )}
            <div>
              <h1
                style={{
                  fontSize: "1rem",
                  fontWeight: 800,
                  color: "#0F172A",
                  margin: 0,
                  lineHeight: 1.15,
                }}
              >
                {title}
              </h1>
              {subtitle && (
                <div style={{ fontSize: "0.72rem", fontWeight: 600, color: "#475569", lineHeight: 1.2 }}>
                  {subtitle}
                </div>
              )}
            </div>
          </div>

          {headerBadge}
        </div>

        {/* Right: Board Status + Controls (Pause/Resume, Sound ON/OFF, Exit) */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <div
            aria-label="Wii Balance Board connection status"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 11px",
              borderRadius: "999px",
              fontSize: "0.75rem",
              fontWeight: 700,
              background: pillColors.bg,
              border: `1px solid ${pillColors.border}`,
              color: pillColors.text,
            }}
          >
            <span
              style={{
                width: "7px",
                height: "7px",
                borderRadius: "50%",
                background: pillColors.dot,
              }}
            />
            <Scale size={13} />
            <span>Wii Board: {statusText}</span>
          </div>

          {showConnectBoardButton && onConnectBoard && (
            <button
              type="button"
              onClick={onConnectBoard}
              disabled={boardScanning}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "6px 11px",
                borderRadius: "999px",
                fontSize: "0.75rem",
                fontWeight: 700,
                background: "#DBEAFE",
                border: "1px solid #93C5FD",
                color: "#1E40AF",
                cursor: boardScanning ? "not-allowed" : "pointer",
              }}
            >
              <RefreshCw size={12} className={boardScanning ? "spin" : ""} />
              <span>{boardScanning ? "Connecting..." : "Connect Board"}</span>
            </button>
          )}

          {extraHeaderActions}

          {showSoundButton && onToggleSound && (
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? "Turn sound off" : "Turn sound on"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "7px 11px",
                borderRadius: "10px",
                fontSize: "0.8125rem",
                fontWeight: 700,
                background: soundEnabled ? "#ECFDF5" : "#F1F5F9",
                border: `1px solid ${soundEnabled ? "#6EE7B7" : "#CBD5E1"}`,
                color: soundEnabled ? "#047857" : "#475569",
                cursor: "pointer",
              }}
            >
              {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{soundEnabled ? "Sound ON" : "Sound OFF"}</span>
            </button>
          )}

          {showPauseButton && onTogglePause && (
            <button
              type="button"
              onClick={onTogglePause}
              disabled={pauseDisabled}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 13px",
                borderRadius: "10px",
                fontSize: "0.8125rem",
                fontWeight: 800,
                border: "none",
                background: isPaused
                  ? "linear-gradient(135deg, #16A34A 0%, #059669 100%)"
                  : "linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)",
                color: "#FFFFFF",
                opacity: pauseDisabled ? 0.55 : 1,
                cursor: pauseDisabled ? "not-allowed" : "pointer",
              }}
            >
              {isPaused ? <Play size={14} fill="#FFFFFF" /> : <Pause size={14} />}
              <span>{isPaused ? "Resume" : "Pause"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onExit}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              padding: "7px 12px",
              borderRadius: "10px",
              fontSize: "0.8125rem",
              fontWeight: 700,
              background: "#FEF2F2",
              border: "1px solid #FCA5A5",
              color: "#B91C1C",
              cursor: "pointer",
            }}
          >
            <XCircle size={14} />
            <span>Exit</span>
          </button>
        </div>
      </header>

      {/* Main Full-Viewport Game Body */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          width: "100%",
          padding: contentPadding,
          display: "flex",
          flexDirection: "column",
          overflowY: scrollableContent ? "auto" : "hidden",
          overflowX: "hidden",
          boxSizing: "border-box",
        }}
      >
        {children}
      </div>
    </div>
  );
};
