/**
 * Todo Manager Tool
 * Manages structured task tracking for complex multi-step operations
 */

import { createTool } from "@mastra/core/tools";
import { z } from "zod";

type TodoStatus = "pending" | "in-progress" | "completed" | "failed";

type TodoItem = {
  id: string;
  title: string;
  description: string;
  status: TodoStatus;
  priority: number;
  createdAt: number;
  updatedAt: number;
};

type TodoList = {
  sessionId: string;
  todos: TodoItem[];
  createdAt: number;
  updatedAt: number;
};

type TodoAction =
  | "create"
  | "add"
  | "update"
  | "list"
  | "complete"
  | "remove"
  | "summary";

type TodoManagerParams = {
  action: TodoAction;
  sessionId?: string;
  title?: string;
  description?: string;
  status?: TodoStatus;
  priority?: number;
};

type TodoManagerResult = Record<string, unknown> & {
  success: boolean;
  error?: string;
};

// In-memory todo store (could be persisted later)
const todoStore = new Map<string, TodoList>();

/**
 * Generate a unique session ID for todo tracking
 */
const generateSessionId = (): string => {
  return `session_${Date.now()}_${Math.random().toString(36).substring(7)}`;
};

/**
 * Get or create a todo list for a session
 */
const getTodoList = (sessionId: string): TodoList => {
  if (!todoStore.has(sessionId)) {
    todoStore.set(sessionId, {
      sessionId,
      todos: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
  const todoList = todoStore.get(sessionId)!;
  return todoList;
};

const todoManagerTool = createTool({
  id: "todoManager",
  description: `
Manage structured task tracking for complex multi-step operations.

**Use this tool when:**
- User requests a complex task with multiple steps
- You need to break down work into smaller pieces
- Tracking progress across multiple iterations
- User asks "what's the plan?" or "what's next?"

**Actions:**
- create: Create a new todo list for a task
- add: Add a todo item to the list
- update: Update a todo's status (pending, in-progress, completed, failed)
- list: Get all todos with their current status
- complete: Mark a todo as completed
- remove: Remove a todo from the list
- summary: Get a summary of progress

**Status values:** pending, in-progress, completed, failed
  `.trim(),
  inputSchema: z.object({
    action: z.enum([
      "create",
      "add",
      "update",
      "list",
      "complete",
      "remove",
      "summary",
    ]),
    sessionId: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    status: z
      .enum(["pending", "in-progress", "completed", "failed"])
      .optional(),
    priority: z.number().min(1).max(5).optional(),
  }),

  execute: async ({
    action,
    sessionId,
    title,
    description,
    status,
    priority,
  }: TodoManagerParams): Promise<TodoManagerResult> => {

    try {
      switch (action) {
        case "create": {
          const newSessionId = sessionId || generateSessionId();
          todoStore.set(newSessionId, {
            sessionId: newSessionId,
            todos: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });

          console.log(`📋 Created new todo list: ${newSessionId}`);

          return {
            success: true,
            sessionId: newSessionId,
            message: `Todo list created with session ID: ${newSessionId}`,
          };
        }

        case "add": {
          if (!sessionId) {
            return {
              success: false,
              error: "sessionId is required for add action",
            };
          }
          if (!title) {
            return {
              success: false,
              error: "title is required for add action",
            };
          }

          const list = getTodoList(sessionId);
          const newTodo: TodoItem = {
            id: `todo_${Date.now()}_${Math.random().toString(36).substring(7)}`,
            title,
            description: description || "",
            status: "pending",
            priority: priority || 3,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };

          list.todos.push(newTodo);
          list.updatedAt = Date.now();

          console.log(`✅ Added todo: ${title} (${newTodo.id})`);

          return {
            success: true,
            sessionId,
            todo: newTodo,
            totalTodos: list.todos.length,
            message: `Added todo: ${title}`,
          };
        }

        case "update": {
          if (!sessionId || !title || !status) {
            return {
              success: false,
              error:
                "sessionId, title, and status are required for update action",
            };
          }

          const list = getTodoList(sessionId);
          const todo = list.todos.find((t) => t.title === title);

          if (!todo) {
            return {
              success: false,
              error: `Todo not found with title: ${title}`,
            };
          }

          todo.status = status;
          if (description) todo.description = description;
          if (priority) todo.priority = priority;
          todo.updatedAt = Date.now();
          list.updatedAt = Date.now();

          console.log(`📝 Updated todo: ${title} → ${status}`);

          return {
            success: true,
            sessionId,
            todo,
            message: `Updated todo: ${title} → ${status}`,
          };
        }

        case "complete": {
          if (!sessionId || !title) {
            return {
              success: false,
              error: "sessionId and title are required for complete action",
            };
          }

          const list = getTodoList(sessionId);
          const todo = list.todos.find((t) => t.title === title);

          if (!todo) {
            return {
              success: false,
              error: `Todo not found with title: ${title}`,
            };
          }

          todo.status = "completed";
          todo.updatedAt = Date.now();
          list.updatedAt = Date.now();

          console.log(`✅ Completed todo: ${title}`);

          return {
            success: true,
            sessionId,
            todo,
            message: `Completed todo: ${title}`,
          };
        }

        case "remove": {
          if (!sessionId || !title) {
            return {
              success: false,
              error: "sessionId and title are required for remove action",
            };
          }

          const list = getTodoList(sessionId);
          const index = list.todos.findIndex((t) => t.title === title);

          if (index === -1) {
            return {
              success: false,
              error: `Todo not found with title: ${title}`,
            };
          }

          const removed = list.todos.splice(index, 1)[0];
          list.updatedAt = Date.now();

          console.log(`🗑️ Removed todo: ${title}`);

          return {
            success: true,
            sessionId,
            removed,
            totalTodos: list.todos.length,
            message: `Removed todo: ${title}`,
          };
        }

        case "list": {
          if (!sessionId) {
            return {
              success: false,
              error: "sessionId is required for list action",
            };
          }

          const list = getTodoList(sessionId);

          return {
            success: true,
            sessionId,
            todos: list.todos,
            totalTodos: list.todos.length,
            createdAt: list.createdAt,
            updatedAt: list.updatedAt,
          };
        }

        case "summary": {
          if (!sessionId) {
            return {
              success: false,
              error: "sessionId is required for summary action",
            };
          }

          const list = getTodoList(sessionId);
          const pending = list.todos.filter(
            (t) => t.status === "pending"
          ).length;
          const inProgress = list.todos.filter(
            (t) => t.status === "in-progress"
          ).length;
          const completed = list.todos.filter(
            (t) => t.status === "completed"
          ).length;
          const failed = list.todos.filter((t) => t.status === "failed").length;
          const total = list.todos.length;

          const summary = {
            sessionId,
            total,
            pending,
            inProgress,
            completed,
            failed,
            percentComplete:
              total > 0 ? Math.round((completed / total) * 100) : 0,
            todos: list.todos.map((t) => ({
              title: t.title,
              status: t.status,
              priority: t.priority,
            })),
          };

          return {
            success: true,
            ...summary,
            message: `Progress: ${completed}/${total} completed (${summary.percentComplete}%)`,
          };
        }

        default:
          return {
            success: false,
            error: `Unknown action: ${action}`,
          };
      }
    } catch (error) {
      const err = error as Error;
      console.error("❌ TodoManager error:", error);
      return {
        success: false,
        error: err.message || "Failed to execute todo manager action",
      };
    }
  },
});

export default todoManagerTool;
