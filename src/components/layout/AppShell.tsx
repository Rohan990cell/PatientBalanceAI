import React from "react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { NavigationTab, ApplicationMode } from "../../types/navigation";

interface AppShellProps {
  currentTab: NavigationTab;
  onSelectTab: (tab: NavigationTab) => void;
  mode: ApplicationMode;
  onToggleMode: (mode: ApplicationMode) => void;
  boardConnected: boolean;
  webcamActive: boolean;
  hideSidebar?: boolean;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  currentTab,
  onSelectTab,
  mode,
  onToggleMode,
  boardConnected,
  webcamActive,
  hideSidebar = false,
  children,
}) => {
  return (
    <div
      style={{
        display: "flex",
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        backgroundColor: "var(--bg-app)",
      }}
    >
      {/* Primary Sidebar Rail (Omitted when hideSidebar is true) */}
      {!hideSidebar && (
        <Sidebar
          currentTab={currentTab}
          onSelectTab={onSelectTab}
          mode={mode}
          onToggleMode={onToggleMode}
        />
      )}

      {/* Main App Workspace */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          height: "100%",
          overflow: "hidden",
        }}
      >
        {!hideSidebar && (
          <Header
            currentTab={currentTab}
            mode={mode}
            boardConnected={boardConnected}
            webcamActive={webcamActive}
            onNavigateToDevices={() => onSelectTab(mode === "doctor" ? "doctor-devices" : "devices")}
          />
        )}

        <main
          style={
            hideSidebar
              ? {
                  flex: 1,
                  minHeight: 0,
                  overflow: "hidden",
                  padding: 0,
                  display: "flex",
                  flexDirection: "column",
                }
              : {
                  flex: 1,
                  overflowY: "auto",
                  padding: "24px 28px",
                }
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
};
