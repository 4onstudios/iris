import React from "react";
import { Close, ChevronRight, CheckMark } from "../icons";
import { ICON_SIZE } from "../../library/iconSizes";

export type TodoPanelStatus = "pending" | "in-progress" | "completed" | "failed";

export type TodoPanelItem = {
  id: string;
  title: string;
  description?: string;
  priority?: string;
  status: TodoPanelStatus;
  updatedAt: number;
};

type TodoPanelStats = {
  completed: number;
  total: number;
  inProgress: number;
  pending: number;
  failed: number;
};

type TodoPanelProps = {
  stats: TodoPanelStats;
  items: TodoPanelItem[];
  hiddenCount: number;
  isMinimized: boolean;
  onToggleMinimize: () => void;
  onClose: () => void;
  onPrefill: (todo: TodoPanelItem) => void;
};

const TodoPanel = ({
  stats,
  items,
  hiddenCount,
  isMinimized,
  onToggleMinimize,
  onClose,
  onPrefill,
}: TodoPanelProps) => {
  return (
    <section className="chatbot-todo-panel chatbot-todo-panel--composer" aria-label="Task todos">
      <div className="chatbot-todo-panel-header">
        <div className="chatbot-todo-panel-title">
          Todos ({stats.completed}/{stats.total})
        </div>
        <div className="chatbot-todo-panel-header-actions">
          <span className="chatbot-todo-panel-meta" aria-live="polite" aria-atomic="true">
            {stats.inProgress > 0 ? `${stats.inProgress} in progress` : ""}
            {stats.pending > 0
              ? `${stats.inProgress > 0 ? " · " : ""}${stats.pending} pending`
              : ""}
            {stats.failed > 0
              ? `${stats.inProgress > 0 || stats.pending > 0 ? " · " : ""}${stats.failed} failed`
              : ""}
          </span>
          <button
            type="button"
            className={`chatbot-todo-minimize-button ${isMinimized ? "minimized" : ""}`}
            onClick={onToggleMinimize}
            title={isMinimized ? "Expand todo list" : "Minimize todo list"}
            aria-label={isMinimized ? "Expand todo list" : "Minimize todo list"}
            aria-expanded={!isMinimized}
            aria-controls="chatbot-todo-list-panel"
          >
            <ChevronRight
              width={ICON_SIZE.compact}
              height={ICON_SIZE.compact}
              className="chatbot-todo-minimize-icon"
              aria-hidden="true"
              focusable="false"
            />
          </button>
          <button
            type="button"
            className="chatbot-todo-close-button"
            onClick={onClose}
            title="Close todo list"
            aria-label="Close todo list"
          >
            <Close
              width={ICON_SIZE.compact}
              height={ICON_SIZE.compact}
              aria-hidden="true"
              focusable="false"
            />
          </button>
        </div>
      </div>

      {!isMinimized ? (
        <>
          <ul className="chatbot-todo-list" id="chatbot-todo-list-panel">
            {items.map((todo) => (
              <li key={todo.id} className="chatbot-todo-item">
                <button
                  type="button"
                  className="chatbot-todo-button"
                  onClick={() => onPrefill(todo)}
                  title={`Use todo in composer: ${todo.title}`}
                  aria-label={`Use todo in composer: ${todo.title}`}
                >
                  <span
                    className={`chatbot-todo-status ${todo.status}`}
                    aria-label={`Todo status ${todo.status}`}
                  >
                    {todo.status === "completed" ? (
                      <CheckMark width={10} height={10} aria-hidden="true" focusable="false" />
                    ) : (
                      <span className="chatbot-todo-status-dot" aria-hidden="true" />
                    )}
                  </span>
                  <span className="chatbot-todo-content">
                    <span className={`chatbot-todo-title ${todo.status === "completed" ? "completed" : ""}`}>
                      {todo.title}
                    </span>
                    {typeof todo.description === "string" && todo.description.trim().length > 0 ? (
                      <span className="chatbot-todo-description">{todo.description}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hiddenCount > 0 ? (
            <div className="chatbot-todo-more">+{hiddenCount} more</div>
          ) : null}
        </>
      ) : null}
    </section>
  );
};

export default TodoPanel;
