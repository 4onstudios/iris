/**
 * Session Context Manager
 * Inspired by OpenCode's session management
 * Tracks conversation context, agent state, and execution history
 */

import { eventBus, Events } from "../../library/eventBus";

type SessionMessage = Record<string, unknown> & {
  timestamp?: number;
};

type ToolCallRecord = {
  toolName: string;
  params: Record<string, unknown>;
  result: Record<string, unknown>;
  timestamp: number;
  success: boolean;
};

type FileAccessRecord = {
  path: string;
  reads: number;
  writes: number;
  firstAccess: number;
  lastAccess: number;
};

type CommandHistoryRecord = {
  command: string;
  timestamp: number;
  success: boolean;
};

type SessionTask = Record<string, unknown> & {
  startTime?: number;
  endTime?: number;
  duration?: number;
};

type SessionStats = {
  messageCount: number;
  toolCallCount: number;
  fileReads: number;
  fileWrites: number;
  commandsExecuted: number;
  tokensUsed: number;
};

type SessionContextOptions = {
  sessionId?: string;
  agentName?: string;
  model?: string | null;
};

type AIContextOptions = {
  maxMessages?: number;
  includeToolCalls?: boolean;
};

type SessionSummary = {
  sessionId: string;
  agentName: string;
  model: string | null;
  duration: number;
  lastActivity: number;
  stats: SessionStats;
  activeFiles: string[];
  relevantFiles: string[];
  recentCommands: CommandHistoryRecord[];
  activeTask: SessionTask | null;
};

type ExportedSession = {
  sessionId: string;
  created: number;
  lastActivity: number;
  agentName: string;
  model: string | null;
  messages: SessionMessage[];
  toolCalls: ToolCallRecord[];
  fileAccess: Array<[string, FileAccessRecord]>;
  commandHistory: CommandHistoryRecord[];
  workingFiles: string[];
  relevantFiles: string[];
  activeTask: SessionTask | null;
  stats: SessionStats;
};

/**
 * Session state
 */
export class SessionContext {
  sessionId: string;
  created: number;
  lastActivity: number;
  agentName: string;
  model: string | null;
  messages: SessionMessage[];
  toolCalls: ToolCallRecord[];
  fileAccess: Map<string, FileAccessRecord>;
  commandHistory: CommandHistoryRecord[];
  workingFiles: Set<string>;
  relevantFiles: Set<string>;
  activeTask: SessionTask | null;
  stats: SessionStats;

  constructor(sessionId: string, options: SessionContextOptions = {}) {
    this.sessionId = sessionId;
    this.created = Date.now();
    this.lastActivity = Date.now();

    // Agent configuration
    this.agentName = options.agentName || "build";
    this.model = options.model || null;

    // Conversation state
    this.messages = [];
    this.toolCalls = [];
    this.fileAccess = new Map(); // Track accessed files
    this.commandHistory = [];

    // Context tracking
    this.workingFiles = new Set(); // Files currently being worked on
    this.relevantFiles = new Set(); // Files relevant to conversation
    this.activeTask = null;

    // Metrics
    this.stats = {
      messageCount: 0,
      toolCallCount: 0,
      fileReads: 0,
      fileWrites: 0,
      commandsExecuted: 0,
      tokensUsed: 0,
    };
  }

  /**
   * Add a message to the session
   */
  addMessage(message: SessionMessage) {
    this.messages.push({
      ...message,
      timestamp: Date.now(),
    });
    this.stats.messageCount++;
    this.lastActivity = Date.now();

    eventBus.emit(Events.SESSION_MESSAGE, {
      sessionId: this.sessionId,
      message,
    });
  }

  /**
   * Record a tool call
   */
  recordToolCall(
    toolName: string,
    params: Record<string, unknown>,
    result: Record<string, unknown>
  ) {
    const call = {
      toolName,
      params,
      result,
      timestamp: Date.now(),
      success: result.success !== false,
    };

    this.toolCalls.push(call);
    this.stats.toolCallCount++;
    this.lastActivity = Date.now();

    // Track specific tool usage
    switch (toolName) {
      case "readFile":
        this.stats.fileReads++;
        if (typeof params.filePath === "string") {
          this.trackFileAccess(params.filePath, "read");
        }
        break;

      case "writeFile":
      case "editFile":
        this.stats.fileWrites++;
        if (typeof params.filePath === "string") {
          this.trackFileAccess(params.filePath, "write");
          this.workingFiles.add(params.filePath);
        }
        break;

      case "runTerminalCommand":
        this.stats.commandsExecuted++;
        if (typeof params.command === "string") {
          this.commandHistory.push({
            command: params.command,
            timestamp: Date.now(),
            success: result.success !== false,
          });
        }
        break;
    }

    eventBus.emit(Events.TOOL_CALL, {
      sessionId: this.sessionId,
      toolName,
      params,
      result,
    });
  }

  /**
   * Track file access
   */
  trackFileAccess(filePath: string, accessType: "read" | "write") {
    if (!this.fileAccess.has(filePath)) {
      this.fileAccess.set(filePath, {
        path: filePath,
        reads: 0,
        writes: 0,
        firstAccess: Date.now(),
        lastAccess: Date.now(),
      });
    }

    const access = this.fileAccess.get(filePath);
    if (!access) {
      return;
    }

    access.lastAccess = Date.now();

    if (accessType === "read") {
      access.reads++;
    } else if (accessType === "write") {
      access.writes++;
    }

    // Mark as relevant if accessed multiple times
    if (access.reads + access.writes > 1) {
      this.relevantFiles.add(filePath);
    }
  }

  /**
   * Set active task
   */
  setActiveTask(task: SessionTask) {
    this.activeTask = {
      ...task,
      startTime: Date.now(),
    };
  }

  /**
   * Complete active task
   */
  completeTask() {
    if (this.activeTask) {
      this.activeTask.endTime = Date.now();
      this.activeTask.duration =
        this.activeTask.endTime - this.activeTask.startTime;
    }
  }

  /**
   * Get session summary
   */
  getSummary(): SessionSummary {
    return {
      sessionId: this.sessionId,
      agentName: this.agentName,
      model: this.model,
      duration: Date.now() - this.created,
      lastActivity: this.lastActivity,
      stats: this.stats,
      activeFiles: Array.from(this.workingFiles),
      relevantFiles: Array.from(this.relevantFiles),
      recentCommands: this.commandHistory.slice(-5),
      activeTask: this.activeTask,
    };
  }

  /**
   * Get context for AI
   */
  getAIContext(options: AIContextOptions = {}) {
    const { maxMessages = 10, includeToolCalls = false } = options;

    // Get recent messages
    const recentMessages = this.messages.slice(-maxMessages);

    // Build context
    const context: {
      session: {
        id: string;
        agent: string;
        duration: number;
      };
      conversation: SessionMessage[];
      workingFiles: string[];
      relevantFiles: string[];
      recentToolCalls?: ToolCallRecord[];
      activeTask?: SessionTask;
    } = {
      session: {
        id: this.sessionId,
        agent: this.agentName,
        duration: Date.now() - this.created,
      },
      conversation: recentMessages,
      workingFiles: Array.from(this.workingFiles),
      relevantFiles: Array.from(this.relevantFiles),
    };

    if (includeToolCalls) {
      context.recentToolCalls = this.toolCalls.slice(-10);
    }

    if (this.activeTask) {
      context.activeTask = this.activeTask;
    }

    return context;
  }

  /**
   * Export session data
   */
  export(): ExportedSession {
    return {
      sessionId: this.sessionId,
      created: this.created,
      lastActivity: this.lastActivity,
      agentName: this.agentName,
      model: this.model,
      messages: this.messages,
      toolCalls: this.toolCalls,
      fileAccess: Array.from(this.fileAccess.entries()),
      commandHistory: this.commandHistory,
      workingFiles: Array.from(this.workingFiles),
      relevantFiles: Array.from(this.relevantFiles),
      activeTask: this.activeTask,
      stats: this.stats,
    };
  }
}

/**
 * Session Manager
 */
export class SessionManager {
  sessions: Map<string, SessionContext>;
  activeSessionId: string | null;

  constructor() {
    this.sessions = new Map();
    this.activeSessionId = null;
  }

  /**
   * Create a new session
   */
  createSession(options: SessionContextOptions = {}) {
    const sessionId = options.sessionId || this.generateSessionId();
    const session = new SessionContext(sessionId, options);

    this.sessions.set(sessionId, session);
    this.activeSessionId = sessionId;

    eventBus.emit(Events.SESSION_CREATED, { sessionId });

    return session;
  }

  /**
   * Get a session
   */
  getSession(sessionId: string) {
    return this.sessions.get(sessionId);
  }

  /**
   * Get active session
   */
  getActiveSession() {
    return this.activeSessionId
      ? this.sessions.get(this.activeSessionId)
      : null;
  }

  /**
   * Set active session
   */
  setActiveSession(sessionId: string) {
    if (this.sessions.has(sessionId)) {
      this.activeSessionId = sessionId;
      return true;
    }
    return false;
  }

  /**
   * List all sessions
   */
  listSessions() {
    return Array.from(this.sessions.values()).map((s) => s.getSummary());
  }

  /**
   * Delete a session
   */
  deleteSession(sessionId: string) {
    const deleted = this.sessions.delete(sessionId);

    if (deleted && this.activeSessionId === sessionId) {
      this.activeSessionId = null;
    }

    if (deleted) {
      eventBus.emit(Events.SESSION_DELETED, { sessionId });
    }

    return deleted;
  }

  /**
   * Clear old sessions
   */
  clearOldSessions(maxAge = 24 * 60 * 60 * 1000) {
    // 24 hours
    const now = Date.now();
    const toDelete: string[] = [];

    for (const [sessionId, session] of this.sessions.entries()) {
      if (now - session.lastActivity > maxAge) {
        toDelete.push(sessionId);
      }
    }

    toDelete.forEach((id) => this.deleteSession(id));

    return toDelete.length;
  }

  /**
   * Generate session ID
   */
  generateSessionId() {
    return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

// Singleton instance
export const sessionManager = new SessionManager();

export default SessionManager;
