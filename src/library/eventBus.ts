/**
 * Event Bus - Core Event Emitter with Buffering
 * Reusable event system for decoupled component communication
 */

// eslint-disable-next-line no-unused-vars
type EventListener = (data?: unknown) => void;

const ONE_SHOT_EVENTS = new Set([
  "ui:workspace:open_path",
  "ui:workspace:open_dialog",
  "ui:workspace:new_file",
  "ui:workspace:new_folder",
  "ui:workspace:refresh",
  "ui:workspace:close",
  "ui:search:open",
  "ui:navigate:back",
  "ui:navigate:forward",
]);

class EventBus {
  listeners: Map<string, Set<EventListener>>;
  buffer: Map<string, unknown>;
  eventHistory: Array<{ event: string; timestamp: number; dataSize: number }>;
  maxHistorySize: number;

  constructor() {
    this.listeners = new Map(); // event -> Set of listeners
    this.buffer = new Map(); // event -> buffered data
    this.eventHistory = []; // For telemetry
    this.maxHistorySize = 100;
  }

  /**
   * Subscribe to an event
   * @param {string} event - Event name
   * @param {Function} listener - Callback function
   * @returns {Function} Unsubscribe function
   */
  subscribe(event: string, listener: EventListener) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }

    this.listeners.get(event)!.add(listener);

    // Workspace commands target the current UI state and must not be replayed
    // after the owning component remounts.
    if (!ONE_SHOT_EVENTS.has(event) && this.buffer.has(event)) {
      try {
        listener(this.buffer.get(event));
      } catch (error) {
        console.error(`Error in buffered event delivery for ${event}:`, error);
      }
    }

    // Return cleanup function
    return () => {
      const listeners = this.listeners.get(event);
      if (listeners) {
        listeners.delete(listener);
        if (listeners.size === 0) {
          this.listeners.delete(event);
        }
      }
    };
  }

  /**
   * Emit an event
   * @param {string} event - Event name
   * @param {*} data - Event data
   */
  emit(event: string, data: unknown = undefined) {
    // Track for telemetry
    this.trackEvent(event, data);

    const listeners = this.listeners.get(event);

    if (!listeners || listeners.size === 0) {
      if (ONE_SHOT_EVENTS.has(event)) {
        return;
      }
      // Buffer event for late subscribers
      this.buffer.set(event, data);
      return;
    }

    // Clear buffer after successful delivery
    this.buffer.delete(event);

    // Broadcast to all listeners
    listeners.forEach((listener) => {
      try {
        listener(data);
      } catch (error) {
        console.error(`Error in listener for event ${event}:`, error);
      }
    });
  }

  /**
    * Track events for telemetry
   */
  trackEvent(event: string, data: unknown) {
    const timestamp = Date.now();
    this.eventHistory.push({
      event,
      timestamp,
      dataSize: data ? JSON.stringify(data).length : 0,
    });

    // Keep history bounded
    if (this.eventHistory.length > this.maxHistorySize) {
      this.eventHistory.shift();
    }
  }

  /**
    * Get event statistics for telemetry
   */
  getStatistics() {
    const stats: Record<string, number> = {};
    this.eventHistory.forEach(({ event }) => {
      stats[event] = (stats[event] || 0) + 1;
    });
    return stats;
  }

  /**
   * Clear all listeners and buffers
   */
  clear() {
    this.listeners.clear();
    this.buffer.clear();
  }
}

// Singleton instance
export const eventBus = new EventBus();

// Event constants for type safety
export const Events = {
  // Code events
  CODE_CHANGE: "code:change",
  CODE_SUGGEST: "code:suggest",
  CODE_APPLY: "code:apply",
  CODE_REVERT: "code:revert",

  // File events
  FILE_OPEN: "file:open",
  FILE_CLOSE: "file:close",
  FILE_SAVE: "file:save",
  FILE_SCAN: "file:scan",
  FILE_SELECT: "file:select", // Select file in explorer
  FILE_LOADED: "file:loaded", // File content has been loaded and is ready
  WORKSPACE_FILES_CHANGED: "file:workspace_changed", // File tree changed (create/delete/rename)

  // Chat events
  CHAT_MESSAGE: "chat:message",
  CHAT_RESPONSE: "chat:response",
  CHAT_ERROR: "chat:error",
  CHAT_CLEAR: "chat:clear",
  CHAT_KEEP_ALL_CHANGES: "chat:changes:keep_all",
  CHAT_UNDO_ALL_CHANGES: "chat:changes:undo_all",
  CHAT_HUNK_RESOLVED: "chat:changes:hunk_resolved",
  CHAT_FILE_RESOLVED: "chat:changes:file_resolved",

  // Knowledge Graph events
  CONTEXT_UPDATE: "kg:context:update",
  CONTEXT_QUERY: "kg:context:query",
  TOKEN_USAGE: "kg:token:usage",
  CACHE_HIT: "kg:cache:hit",
  CACHE_MISS: "kg:cache:miss",

  // UI events
  THEME_CHANGE: "ui:theme:change",
  PANEL_TOGGLE: "ui:panel:toggle",
  TAB_SWITCH: "ui:tab:switch",
  CLEAR_ALL_TABS: "ui:tabs:clear_all",
  CHANGES_ACCEPTED: "ui:changes:accepted",
  CHANGES_UNDONE: "ui:changes:undone",
  REQUEST_FILE_CONTENTS: "ui:request_file_contents",
  FILE_CONTENTS_RESPONSE: "ui:file_contents_response",
  OPEN_SEARCH_PANEL: "ui:search:open",
  OPEN_FILE_BY_PATH: "ui:file:open_by_path",
  OPEN_DIFF_TAB: "ui:diff:open",
  OPEN_WORKSPACE_PATH: "ui:workspace:open_path",
  OPEN_WORKSPACE_DIALOG: "ui:workspace:open_dialog",
  NEW_FILE: "ui:workspace:new_file",
  NEW_FOLDER: "ui:workspace:new_folder",
  REFRESH_WORKSPACE: "ui:workspace:refresh",
  CLOSE_WORKSPACE: "ui:workspace:close",
  FOCUS_FILE_QUICK_OPEN: "ui:file:quick_open_focus",
  NAVIGATE_BACK: "ui:navigate:back",
  NAVIGATE_FORWARD: "ui:navigate:forward",
  NAVIGATION_STATE: "ui:navigate:state",
  ADD_FILE_TO_CHAT: "ui:file:add_to_chat",
  OPEN_EXTENSION_TAB: "ui:extension:open_tab",

  // Editor events
  EDITOR_SCROLL_TO_LINE: "editor:scroll_to_line",
  EDITOR_ALERT: "editor:alert",

  // Agent events
  AGENT_START: "agent:start",
  AGENT_COMPLETE: "agent:complete",
  AGENT_ERROR: "agent:error",
  AGENT_STEP: "agent:step",

  // Session events
  SESSION_CREATED: "session:created",
  SESSION_DELETED: "session:deleted",
  SESSION_MESSAGE: "session:message",
  TOOL_CALL: "session:tool_call",
  TIMELINE_CHECKPOINT_CREATED: "session:timeline:checkpoint_created",
  TIMELINE_UNDO: "session:timeline:undo",
  TIMELINE_REDO: "session:timeline:redo",
  TIMELINE_NAVIGATE: "session:timeline:navigate",
  TIMELINE_ACTION_UNDO: "session:timeline:action:undo",
  TIMELINE_ACTION_REDO: "session:timeline:action:redo",
  TIMELINE_ACTION_NAVIGATE: "session:timeline:action:navigate",
};

export default EventBus;
