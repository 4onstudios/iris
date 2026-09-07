import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";

import { eventBus, Events } from "../library/eventBus";
import { isTauri } from "../library/tauri";
import { tauriImport } from "../library/tauriImport";
import { getRecentWorkspaces } from "../library/workspaceRecents";

const menuEvents: Array<[string, string]> = [
  ["airis-menu-open-folder", Events.OPEN_WORKSPACE_DIALOG],
  ["airis-menu-new-file", Events.NEW_FILE],
  ["airis-menu-new-folder", Events.NEW_FOLDER],
  ["airis-menu-open-recent", Events.OPEN_WORKSPACE_DIALOG],
  ["airis-menu-close-workspace", Events.CLOSE_WORKSPACE],
  ["airis-menu-refresh-workspace", Events.REFRESH_WORKSPACE],
  ["airis-menu-search", Events.OPEN_SEARCH_PANEL],
  ["airis-menu-navigate-back", Events.NAVIGATE_BACK],
  ["airis-menu-navigate-forward", Events.NAVIGATE_FORWARD],
];

const NativeMenuEventBridge = () => {
  useEffect(() => {
    if (!isTauri()) {
      return;
    }

    const registrations = menuEvents.map(([eventName, appEvent]) =>
      listen(eventName, () => {
        eventBus.emit(appEvent);
      }).catch((error) => {
        console.warn(`Failed to register ${eventName} menu listener:`, error);
        return () => undefined;
      }),
    );

    const syncRecentWorkspaces = async () => {
      const recents = await getRecentWorkspaces(8);
      const { invoke } = await tauriImport("@tauri-apps/api/tauri");
      await invoke("update_recent_workspace_menu", {
        workspaces: recents.map((workspace) => ({
          name: workspace.name || workspace.path,
          path: workspace.path,
        })),
      });
    };
    const handleWorkspaceChanged = () => {
      void syncRecentWorkspaces().catch((error) => {
        console.warn("Failed to sync native recent workspaces:", error);
      });
    };
    void syncRecentWorkspaces().catch((error) => {
      console.warn("Failed to sync native recent workspaces:", error);
    });
    window.addEventListener("workspaceChanged", handleWorkspaceChanged);

    return () => {
      window.removeEventListener("workspaceChanged", handleWorkspaceChanged);
      void Promise.all(registrations).then((cleanups) => {
        cleanups.forEach((cleanup) => cleanup());
      });
    };
  }, []);

  return null;
};

export default NativeMenuEventBridge;
