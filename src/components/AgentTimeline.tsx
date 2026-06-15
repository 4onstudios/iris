import React, { memo, useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Virtuoso } from "react-virtuoso";
import { CheckMark, Warning } from "./icons";
import "../styles/AgentTimeline.css";

// ─── Types ────────────────────────────────────────────────────────────────────

export type TimelineEventKind =
  | "thinking"
  | "read"
  | "edit"
  | "create"
  | "delete"
  | "search"
  | "command"
  | "diff"
  | "tool";

export type TimelineEventStatus = "pending" | "running" | "done" | "failed";

export interface TimelineEvent {
  id: string;
  kind: TimelineEventKind;
  label: string;
  detail?: string;
  badge?: string;
  status: TimelineEventStatus;
}

interface AgentTimelineProps {
  events: TimelineEvent[];
  isStreaming?: boolean;
  /** Agent reasoning steps shown as a collapsible "Thinking" row first */
  thinking?: string[];
  /** Use virtual list once this many events are present (0 = never) */
  virtualizeAfter?: number;
}

// ─── Icon / label maps ────────────────────────────────────────────────────────

const KIND_ICON: Record<TimelineEventKind, string> = {
  thinking: "◌",
  read:     "□",
  edit:     "✎",
  create:   "✚",
  delete:   "✕",
  search:   "⌕",
  command:  "❯",
  diff:     "⊕",
  tool:     "⚙",
};

// ─── Animation variants ───────────────────────────────────────────────────────

const rowVariants = {
  hidden:  { opacity: 0, x: -6 },
  visible: { opacity: 1, x: 0,  transition: { duration: 0.18, ease: "easeOut" } },
  exit:    { opacity: 0, x:  6, transition: { duration: 0.12 } },
};

// When a node transitions from running → done, give it a quick pop.
const nodeVariants = {
  running: { scale: 1,    opacity: 0.65 },
  done:    { scale: [1, 1.35, 1], opacity: 1,   transition: { duration: 0.28 } },
  failed:  { scale: 1,    opacity: 1 },
  pending: { scale: 1,    opacity: 0.45 },
};

// ─── Spinner for running nodes ────────────────────────────────────────────────

const Spinner = () => (
  <motion.span
    className="atl-spinner"
    animate={{ rotate: 360 }}
    transition={{ repeat: Infinity, duration: 1.1, ease: "linear" }}
  />
);

// ─── Single animated row ──────────────────────────────────────────────────────

const TimelineRow = memo(({
  event,
  isLast,
}: {
  event: TimelineEvent;
  isLast: boolean;
}) => {
  const { kind, label, detail, badge, status } = event;
  const isRunning = status === "running" || status === "pending";
  const isFailed  = status === "failed";
  const isDone    = status === "done";

  return (
    <motion.div
      className={[
        "atl-row",
        isRunning ? "atl-row--running" : "",
        isFailed  ? "atl-row--failed"  : "",
        isDone    ? "atl-row--done"    : "",
      ].filter(Boolean).join(" ")}
      variants={rowVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      layout
    >
      {/* ── rail ── */}
      <div className="atl-rail">
        <motion.div
          className={`atl-node atl-node--${status}`}
          variants={nodeVariants}
          animate={status}
        >
          {isFailed  ? <Warning  width={9}  height={9} /> :
           isDone    ? <CheckMark width={9} height={9} /> :
           isRunning ? <Spinner /> :
           <span className="atl-node-icon">{KIND_ICON[kind]}</span>}
        </motion.div>

        {!isLast && (
          <motion.div
            className="atl-connector"
            initial={{ scaleY: 0, originY: 0 }}
            animate={{ scaleY: 1 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          />
        )}
      </div>

      {/* ── content ── */}
      <div className="atl-content">
        <span className="atl-verb">{label}</span>
        {detail && <span className="atl-detail">{detail}</span>}
        {badge && (
          <motion.span
            className={`atl-badge${isFailed ? " atl-badge--err" : ""}`}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.18 }}
          >
            {badge}
          </motion.span>
        )}
      </div>
    </motion.div>
  );
});

// ─── Streaming tail ───────────────────────────────────────────────────────────

const StreamingTail = () => (
  <motion.div
    className="atl-row atl-row--running"
    variants={rowVariants}
    initial="hidden"
    animate="visible"
    exit="exit"
  >
    <div className="atl-rail">
      <div className="atl-node atl-node--running">
        <Spinner />
      </div>
    </div>
    <div className="atl-content">
      <span className="atl-verb">Processing</span>
      <span className="atl-dots" aria-hidden>
        <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0 }} />
        <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0.2 }} />
        <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0.4 }} />
      </span>
    </div>
  </motion.div>
);

// ─── Thinking row (collapsible reasoning, shown first) ────────────────────────

const ThinkingRow = memo(({
  steps,
  active,
  hasFollowing,
}: {
  steps: string[];
  active: boolean;
  hasFollowing: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const status: TimelineEventStatus = active ? "running" : "done";
  const summary =
    steps.length === 1
      ? "Thought for a moment"
      : `Thought through ${steps.length} steps`;

  return (
    <motion.div
      className={`atl-row atl-row--thinking ${active ? "atl-row--running" : "atl-row--done"}`}
      variants={rowVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      layout
    >
      <div className="atl-rail">
        <motion.div
          className={`atl-node atl-node--${status}`}
          variants={nodeVariants}
          animate={status}
        >
          {active ? <Spinner /> : <span className="atl-node-icon">✦</span>}
        </motion.div>
        {hasFollowing && (
          <motion.div
            className="atl-connector"
            initial={{ scaleY: 0, originY: 0 }}
            animate={{ scaleY: 1 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          />
        )}
      </div>

      <div className="atl-content atl-content--thinking">
        <button
          type="button"
          className="atl-think-toggle"
          onClick={() => setOpen((p) => !p)}
          aria-expanded={open}
        >
          <span className="atl-verb">{active ? "Thinking" : summary}</span>
          {active && (
            <span className="atl-dots" aria-hidden>
              <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0 }} />
              <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0.2 }} />
              <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0.4 }} />
            </span>
          )}
          {steps.length > 0 && (
            <span className={`atl-chevron${open ? " atl-chevron--open" : ""}`}>›</span>
          )}
        </button>

        <AnimatePresence initial={false}>
          {open && steps.length > 0 && (
            <motion.ol
              className="atl-think-list"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
            >
              {steps.map((s, i) => (
                <li key={`think-${i}`} className="atl-think-item">{s}</li>
              ))}
            </motion.ol>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
});

// ─── Main component ───────────────────────────────────────────────────────────

export const AgentTimeline = memo(({
  events,
  isStreaming = false,
  thinking = [],
  virtualizeAfter = 30,
}: AgentTimelineProps) => {
  const virtuosoRef = useRef<any>(null);
  const prevLen = useRef(events.length);

  // Auto-scroll to bottom whenever a new event appears.
  useEffect(() => {
    if (events.length > prevLen.current && virtuosoRef.current) {
      virtuosoRef.current.scrollToIndex({
        index: events.length - 1,
        behavior: "smooth",
      });
    }
    prevLen.current = events.length;
  }, [events.length]);

  const cleanThinking = thinking
    .map((t) => (typeof t === "string" ? t.trim() : ""))
    .filter((t) => t.length > 0);
  const hasThinking = cleanThinking.length > 0;
  // Thinking is "active" while streaming with no tool events yet.
  const thinkingActive = isStreaming && events.length === 0;

  if ((!events || events.length === 0) && !hasThinking) {
    if (!isStreaming) return null;
    return (
      <div className="atl-root">
        <AnimatePresence>
          <StreamingTail key="tail" />
        </AnimatePresence>
      </div>
    );
  }

  // Items include events + optional streaming tail
  const allItems: Array<TimelineEvent | "tail"> = [
    ...events,
    ...(isStreaming ? (["tail"] as const) : []),
  ];
  // Only virtualize large, settled feeds. While streaming we always use the
  // animated path so the connector "rail" links rows and Framer Motion layout
  // animations run smoothly in real time (Virtuoso absolutely-positions each
  // row, which breaks the connecting line and entrance animations).
  const useVirtual =
    !isStreaming && virtualizeAfter > 0 && events.length >= virtualizeAfter;

  const renderItem = (index: number, item: TimelineEvent | "tail") => {
    if (item === "tail") return <StreamingTail key="tail" />;
    return (
      <TimelineRow
        key={item.id}
        event={item}
        isLast={index === allItems.length - 1}
      />
    );
  };

  return (
    <div className="atl-root">
      {hasThinking && (
        <ThinkingRow
          steps={cleanThinking}
          active={thinkingActive}
          hasFollowing={allItems.length > 0}
        />
      )}
      {useVirtual ? (
        <Virtuoso
          ref={virtuosoRef}
          style={{ height: Math.min(events.length * 32 + 8, 320) }}
          totalCount={allItems.length}
          itemContent={(index) => renderItem(index, allItems[index])}
          followOutput="smooth"
        />
      ) : (
        <AnimatePresence initial={false}>
          {allItems.map((item, i) => renderItem(i, item))}
        </AnimatePresence>
      )}
    </div>
  );
});

// ─── Adapter: LegacyTool → TimelineEvent ─────────────────────────────────────

type LegacyTool = {
  name?: string;
  tool?: string;
  args?: Record<string, unknown>;
  isExecuting?: boolean;
  status?: string;
  result?: {
    success?: boolean;
    is_error?: boolean;
    linesAdded?: number;
    linesRemoved?: number;
  };
};

const sameTool = (a: LegacyTool, b: LegacyTool): boolean => {
  const aName = a.name || a.tool || "";
  const bName = b.name || b.tool || "";
  if (aName !== bName) return false;
  if ((a.status || "") !== (b.status || "")) return false;
  if (Boolean(a.isExecuting) !== Boolean(b.isExecuting)) return false;
  const aArgs = a.args || {};
  const bArgs = b.args || {};
  for (const k of ["filePath","path","dirPath","includePattern","query","command","startLine","endLine"] as const) {
    if (aArgs[k] !== bArgs[k]) return false;
  }
  const aRes = a.result || {};
  const bRes = b.result || {};
  return (
    aRes.success === bRes.success &&
    aRes.is_error === bRes.is_error &&
    aRes.linesAdded === bRes.linesAdded &&
    aRes.linesRemoved === bRes.linesRemoved
  );
};

const toolKind = (name: string): TimelineEventKind => {
  switch (name) {
    case "readFile": case "read_file": return "read";
    case "writeFile": case "create_file": return "create";
    case "editFile": case "replace_string_in_file": return "edit";
    case "deleteFile": return "delete";
    case "searchFiles": case "grep_search": case "semantic_search":
    case "grepSearch": case "regexSearch": return "search";
    case "runTerminalCommand": case "run_in_terminal": return "command";
    case "applyDiff": return "diff";
    default: return "tool";
  }
};

const toolLabel = (name: string): string => {
  switch (name) {
    case "readFile": case "read_file": return "Read";
    case "writeFile": case "create_file": return "Created";
    case "editFile": case "replace_string_in_file": return "Edited";
    case "deleteFile": return "Deleted";
    case "searchFiles": case "grep_search": case "semantic_search":
    case "grepSearch": case "regexSearch": return "Searched for text in";
    case "runTerminalCommand": case "run_in_terminal": return "Ran";
    case "applyDiff": return "Applied diff to";
    default: return "Executed";
  }
};

const toolDetail = (name: string, args?: Record<string, unknown>): string => {
  const filePath =
    (typeof args?.filePath === "string" && args.filePath) ||
    (typeof args?.path === "string" && args.path) ||
    (typeof args?.dirPath === "string" && args.dirPath) || "";
  const base = filePath.split("/").pop() ?? "";

  const toNum = (v: unknown) =>
    typeof v === "number" ? v : typeof v === "string" ? parseInt(v, 10) : undefined;
  const start = toNum(args?.startLine);
  const end   = toNum(args?.endLine);

  if ((name === "readFile" || name === "read_file") && base) {
    return Number.isFinite(start) && Number.isFinite(end)
      ? `${base}, lines ${start} to ${end}`
      : base;
  }
  if (name === "runTerminalCommand" || name === "run_in_terminal") {
    return typeof args?.command === "string" ? args.command : "";
  }
  if (["searchFiles","grep_search","semantic_search","grepSearch","regexSearch"].includes(name)) {
    return (typeof args?.includePattern === "string" && args.includePattern) ||
           (typeof args?.query === "string" && args.query) || "";
  }
  return base;
};

const toolBadge = (name: string, result?: LegacyTool["result"]): string | undefined => {
  if (!result) return undefined;
  if (name === "editFile" || name === "replace_string_in_file") {
    if (result.linesAdded !== undefined || result.linesRemoved !== undefined) {
      return `+${result.linesAdded ?? 0} -${result.linesRemoved ?? 0}`;
    }
  }
  if ((name === "writeFile" || name === "create_file") && result.linesAdded) {
    return `+${result.linesAdded}`;
  }
  return undefined;
};

const toolStatus = (t: LegacyTool): TimelineEventStatus => {
  const s = (t.status ?? "").toLowerCase();
  if (s === "failed" || t.result?.success === false || t.result?.is_error) return "failed";
  if (t.isExecuting || s === "pending" || s === "running" || s === "in_progress") return "running";
  if (t.result) return "done";
  return "pending";
};

export const AgentTimelineFromTools = memo(({
  tools,
  isStreaming,
  thinking,
}: {
  tools: LegacyTool[];
  isStreaming?: boolean;
  thinking?: string[];
}) => {
  const events: TimelineEvent[] = tools.map((t, i) => {
    const name = t.name || t.tool || "unknown";
    return {
      id:     `${name}-${i}`,
      kind:   toolKind(name),
      label:  toolLabel(name),
      detail: toolDetail(name, t.args),
      badge:  toolBadge(name, t.result),
      status: toolStatus(t),
    };
  });
  return <AgentTimeline events={events} isStreaming={isStreaming} thinking={thinking} />;
}, (prev, next) => {
  if (Boolean(prev.isStreaming) !== Boolean(next.isStreaming)) return false;
  if (prev.tools.length !== next.tools.length) return false;
  const prevThink = (prev.thinking || []).join("||");
  const nextThink = (next.thinking || []).join("||");
  if (prevThink !== nextThink) return false;
  for (let i = 0; i < prev.tools.length; i++) {
    if (!sameTool(prev.tools[i], next.tools[i])) return false;
  }
  return true;
});
