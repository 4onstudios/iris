/**
 * Session Context Manager
 * Inspired by OpenCode's session management
 * Tracks conversation context, agent state, and execution history
 */

import { eventBus, Events } from '../eventBus';

/**
 * Session state
 */
export class SessionContext {
  constructor(sessionId, options = {}) {
    this.sessionId = sessionId;
    this.created = Date.now();
    this.lastActivity = Date.now();
    
    // Agent configuration
    this.agentName = options.agentName || 'build';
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
  addMessage(message) {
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
  recordToolCall(toolName, params, result) {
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
      case 'readFile':
        this.stats.fileReads++;
        if (params.filePath) {
          this.trackFileAccess(params.filePath, 'read');
        }
        break;
        
      case 'writeFile':
      case 'editFile':
        this.stats.fileWrites++;
        if (params.filePath) {
          this.trackFileAccess(params.filePath, 'write');
          this.workingFiles.add(params.filePath);
        }
        break;
        
      case 'runTerminalCommand':
        this.stats.commandsExecuted++;
        if (params.command) {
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
  trackFileAccess(filePath, accessType) {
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
    access.lastAccess = Date.now();
    
    if (accessType === 'read') {
      access.reads++;
    } else if (accessType === 'write') {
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
  setActiveTask(task) {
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
      this.activeTask.duration = this.activeTask.endTime - this.activeTask.startTime;
    }
  }
  
  /**
   * Get session summary
   */
  getSummary() {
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
  getAIContext(options = {}) {
    const { maxMessages = 10, includeToolCalls = false } = options;
    
    // Get recent messages
    const recentMessages = this.messages.slice(-maxMessages);
    
    // Build context
    const context = {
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
  export() {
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
  constructor() {
    this.sessions = new Map();
    this.activeSessionId = null;
  }
  
  /**
   * Create a new session
   */
  createSession(options = {}) {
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
  getSession(sessionId) {
    return this.sessions.get(sessionId);
  }
  
  /**
   * Get active session
   */
  getActiveSession() {
    return this.activeSessionId ? this.sessions.get(this.activeSessionId) : null;
  }
  
  /**
   * Set active session
   */
  setActiveSession(sessionId) {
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
    return Array.from(this.sessions.values()).map(s => s.getSummary());
  }
  
  /**
   * Delete a session
   */
  deleteSession(sessionId) {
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
  clearOldSessions(maxAge = 24 * 60 * 60 * 1000) { // 24 hours
    const now = Date.now();
    const toDelete = [];
    
    for (const [sessionId, session] of this.sessions.entries()) {
      if (now - session.lastActivity > maxAge) {
        toDelete.push(sessionId);
      }
    }
    
    toDelete.forEach(id => this.deleteSession(id));
    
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
