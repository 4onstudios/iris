/**
 * Context Store for explicit knowledge accumulation
 * Tracks discoveries and learnings across conversation turns
 */

type ContextMetadata = Record<string, unknown> & {
  reportedBy?: string;
  taskId?: string | null;
  updatedAt?: number;
};

export type StoredContext = ContextMetadata & {
  id: string;
  content: string;
  reportedBy: string;
  taskId: string | null;
  timestamp: number;
};

type ExportedContextStore = {
  sessionId: string;
  contextCount: number;
  contexts: Record<string, StoredContext>;
  exportedAt: string;
};

type IterationStatus = {
  current: number;
  max: number;
  remaining: number;
};

type ForceCompletionStatus =
  | {
      shouldForce: true;
      reason: "max_iterations_reached" | "consecutive_errors";
      message: string;
    }
  | {
      shouldForce: false;
    };

export class ContextStore {
  contexts: Map<string, StoredContext>;
  sessionId: string;

  constructor() {
    this.contexts = new Map(); // id -> {content, reportedBy, taskId, timestamp}
    this.sessionId = Date.now().toString();
  }

  /**
   * Add a context to the store
   * @param {string} id - Context identifier (e.g., 'database_schema', 'api_endpoints')
   * @param {string} content - Context content
   * @param {object} metadata - Additional metadata
   */
  add(id: string, content: string, metadata: ContextMetadata = {}) {
    if (!id || !content) {
      console.warn("ContextStore.add: id and content are required");
      return;
    }

    this.contexts.set(id, {
      id,
      content,
      reportedBy: metadata.reportedBy || "agent",
      taskId: metadata.taskId || null,
      timestamp: Date.now(),
      ...metadata,
    });

    console.log(`📦 Context added: ${id} (${content.length} chars)`);
  }

  /**
   * Get a context by ID
   * @param {string} id - Context identifier
   * @returns {object|null} Context object or null if not found
   */
  get(id: string): StoredContext | null {
    return this.contexts.get(id) || null;
  }

  /**
   * Query multiple contexts by IDs
   * @param {string[]} ids - Array of context identifiers
   * @returns {object[]} Array of context objects
   */
  query(ids: string[]): StoredContext[] {
    if (!Array.isArray(ids)) {
      console.warn("ContextStore.query: ids must be an array");
      return [];
    }
    return ids.map((id) => this.contexts.get(id)).filter(Boolean);
  }

  /**
   * Get all context IDs
   * @returns {string[]} Array of all context IDs
   */
  getAllIds(): string[] {
    return Array.from(this.contexts.keys());
  }

  /**
   * Get all contexts
   * @returns {object[]} Array of all context objects
   */
  getAllContexts(): StoredContext[] {
    return Array.from(this.contexts.values());
  }

  /**
   * Update an existing context
   * @param {string} id - Context identifier
   * @param {string} content - New content
   * @param {object} metadata - Additional metadata to merge
   */
  update(id: string, content: string, metadata: ContextMetadata = {}) {
    const existing = this.contexts.get(id);
    if (!existing) {
      console.warn(`ContextStore.update: context '${id}' not found`);
      return;
    }

    this.contexts.set(id, {
      ...existing,
      content,
      ...metadata,
      updatedAt: Date.now(),
    });

    console.log(`📝 Context updated: ${id}`);
  }

  /**
   * Delete a context
   * @param {string} id - Context identifier
   * @returns {boolean} True if deleted, false if not found
   */
  delete(id: string) {
    const deleted = this.contexts.delete(id);
    if (deleted) {
      console.log(`🗑️ Context deleted: ${id}`);
    }
    return deleted;
  }

  /**
   * Clear all contexts
   */
  clear() {
    this.contexts.clear();
    console.log("🧹 All contexts cleared");
  }

  /**
   * Get context count
   * @returns {number} Number of contexts
   */
  size() {
    return this.contexts.size;
  }

  /**
   * Export all contexts as JSON object
   * @returns {object} JSON-serializable object
   */
  export(): ExportedContextStore {
    return {
      sessionId: this.sessionId,
      contextCount: this.contexts.size,
      contexts: Object.fromEntries(this.contexts),
      exportedAt: new Date().toISOString(),
    };
  }

  /**
   * Import contexts from JSON object
   * @param {object} data - Data from export()
   */
  import(data: ExportedContextStore | null | undefined) {
    if (!data || !data.contexts) {
      console.warn("ContextStore.import: invalid data");
      return;
    }

    this.contexts.clear();
    Object.entries(data.contexts).forEach(([id, context]) => {
      this.contexts.set(id, context);
    });

    console.log(`📥 Imported ${this.contexts.size} contexts`);
  }

  /**
   * Get contexts as formatted markdown
   * @returns {string} Markdown string
   */
  toMarkdown() {
    if (this.contexts.size === 0) {
      return "## Context Store\n\nNo contexts stored yet.";
    }

    let markdown = `## Context Store\n\nSession: ${this.sessionId}\nContexts: ${this.contexts.size}\n\n`;

    this.contexts.forEach((context, id) => {
      markdown += `### ${id}\n\n`;
      markdown += `**Reported by:** ${context.reportedBy}\n`;
      markdown += `**Timestamp:** ${new Date(
        context.timestamp
      ).toISOString()}\n\n`;
      markdown += `${context.content}\n\n---\n\n`;
    });

    return markdown;
  }
}

/**
 * Completion Tracker for mandatory completion pattern
 * Tracks progress and forces completion when needed
 */
export class CompletionTracker {
  maxIterations: number;
  currentIteration: number;
  consecutiveErrorsWithoutAction: number;
  completedTasks: string[];
  pendingTasks: string[];
  lastActionType: string | null;
  startTime: number;

  constructor(maxIterations = 25) {
    this.maxIterations = maxIterations;
    this.currentIteration = 0;
    this.consecutiveErrorsWithoutAction = 0;
    this.completedTasks = [];
    this.pendingTasks = [];
    this.lastActionType = null;
    this.startTime = Date.now();
  }

  /**
   * Increment iteration counter
   * @returns {object} Status info
   */
  incrementIteration(): IterationStatus {
    this.currentIteration++;
    return {
      current: this.currentIteration,
      max: this.maxIterations,
      remaining: this.maxIterations - this.currentIteration,
    };
  }

  /**
   * Record successful action
   * @param {string} actionType - Type of action performed
   */
  recordAction(actionType: string) {
    this.lastActionType = actionType;
    this.consecutiveErrorsWithoutAction = 0;
  }

  /**
   * Record error without action
   */
  recordError() {
    this.consecutiveErrorsWithoutAction++;
  }

  /**
   * Check if should force completion
   * @returns {object} {shouldForce, reason}
   */
  shouldForceCompletion(): ForceCompletionStatus {
    if (this.currentIteration >= this.maxIterations) {
      return {
        shouldForce: true,
        reason: "max_iterations_reached",
        message: `Maximum of ${this.maxIterations} iterations reached. Stopping to prevent an unbounded tool loop.`,
      };
    }

    // Force if too many consecutive errors
    if (this.consecutiveErrorsWithoutAction >= 3) {
      return {
        shouldForce: true,
        reason: "consecutive_errors",
        message: `${this.consecutiveErrorsWithoutAction} consecutive errors without progress.`,
      };
    }

    return { shouldForce: false };
  }

  /**
   * Generate completion report
   * @returns {string} Formatted completion report
   */
  generateReport() {
    const elapsed = Date.now() - this.startTime;
    const minutes = Math.floor(elapsed / 60000);
    const seconds = Math.floor((elapsed % 60000) / 1000);

    let report = "## Task Completion Summary\n\n";
    report += `**Iterations:** ${this.currentIteration}/${this.maxIterations}\n`;
    report += `**Time elapsed:** ${minutes}m ${seconds}s\n`;
    report += `**Last action:** ${this.lastActionType || "None"}\n\n`;

    if (this.completedTasks.length > 0) {
      report += `### ✅ Completed (${this.completedTasks.length})\n`;
      this.completedTasks.forEach((task) => {
        report += `- ${task}\n`;
      });
      report += "\n";
    }

    if (this.pendingTasks.length > 0) {
      report += `### ⏳ Pending (${this.pendingTasks.length})\n`;
      this.pendingTasks.forEach((task) => {
        report += `- ${task}\n`;
      });
      report += "\n";
    }

    if (this.consecutiveErrorsWithoutAction > 0) {
      report += "### ⚠️ Issues\n";
      report += `- ${this.consecutiveErrorsWithoutAction} consecutive errors without progress\n\n`;
    }

    return report;
  }

  /**
   * Mark task as completed
   * @param {string} task - Task description
   */
  completeTask(task: string) {
    this.completedTasks.push(task);
    // Remove from pending if exists
    const index = this.pendingTasks.indexOf(task);
    if (index > -1) {
      this.pendingTasks.splice(index, 1);
    }
  }

  /**
   * Add pending task
   * @param {string} task - Task description
   */
  addPendingTask(task: string) {
    if (!this.pendingTasks.includes(task)) {
      this.pendingTasks.push(task);
    }
  }
}
