import React, { memo, useState, useRef, useEffect, useMemo } from "react";
import { Virtuoso } from "react-virtuoso";
import { CheckMark, Warning } from "./icons";
import { TimelineKindIcon } from "./icons/TimelineKindIcon";
import {
  maybePickFunWorkingMessage,
} from "../library/chatWorkingPhrases";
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
  /** Lines added by an edit — rendered as a green "+N" stat like VS Code chat */
  diffAdded?: number;
  /** Lines removed by an edit — rendered as a red "−N" stat like VS Code chat */
  diffRemoved?: number;
  status: TimelineEventStatus;
}

interface AgentTimelineProps {
  events: TimelineEvent[];
  isStreaming?: boolean;
  /** Whether the session is fully complete (composer send indicator is back) */
  isComplete?: boolean;
  /** Agent reasoning steps shown as a collapsible "Thinking" row first */
  thinking?: string[];
  /** Use virtual list once this many events are present (0 = never) */
  virtualizeAfter?: number;
}

// ─── Icon / label maps ────────────────────────────────────────────────────────

// Kind icons are now SVG components — see icons/TimelineKindIcon.tsx
const KIND_TITLE: Record<TimelineEventKind, string> = {
  thinking: "Thinking step",
  read: "Read operation",
  edit: "Edit operation",
  create: "Create operation",
  delete: "Delete operation",
  search: "Search operation",
  command: "Command execution",
  diff: "Diff operation",
  tool: "Tool operation",
};

// ─── Spinner for running nodes ────────────────────────────────────────────────

const Spinner = ({ reducedMotion = false }: { reducedMotion?: boolean }) => (
  <span className={`atl-spinner${reducedMotion ? " atl-spinner--static" : ""}`} />
);

const AnimatedDots = ({ reducedMotion = false }: { reducedMotion?: boolean }) => (
  <span className={`atl-dots${reducedMotion ? " atl-dots--static" : ""}`} aria-hidden>
    <span />
    <span />
    <span />
  </span>
);

const LIVE_STATUS_PHRASES = ["Processing", "Working", "Resolving", "Analyzing"];
const STREAMING_SENTENCE_FLUSH_THRESHOLD = 120;

const normalizeThinkingSteps = (steps: string[]): string[] => {
  const collected: string[] = [];

  for (const raw of steps) {
    if (typeof raw !== "string") {
      continue;
    }

    const normalized = raw.replace(/\r\n/g, "\n").trim();
    if (!normalized) {
      continue;
    }

    // Convert compact markdown-style "**Step A****Step B**" into separate steps.
    const boldMatches = [...normalized.matchAll(/\*\*([^*]+)\*\*/g)]
      .map((match) => (match[1] || "").trim())
      .filter((value) => value.length > 0);

    if (boldMatches.length > 0) {
      collected.push(...boldMatches);
      continue;
    }

    const splitByLine = normalized
      .split(/\n+/)
      .map((line) => line.replace(/^[-*]\s+/, "").trim())
      .filter((line) => line.length > 0);

    if (splitByLine.length > 0) {
      collected.push(...splitByLine);
      continue;
    }

    collected.push(normalized.replace(/\*\*/g, "").trim());
  }

  return collected;
};

const toSentenceLikeSteps = (steps: string[], streaming: boolean): string[] => {
  if (!Array.isArray(steps) || steps.length === 0) {
    return [];
  }

  const text = steps
    .map((step) => (typeof step === "string" ? step.trim() : ""))
    .filter((step) => step.length > 0)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  if (!text) {
    return [];
  }

  const chunks: string[] = [];
  let buffer = "";

  for (const char of text) {
    buffer += char;

    if (/[.!?]\s$/.test(buffer) || /[.!?]$/.test(buffer)) {
      const completed = buffer.trim();
      if (completed) {
        chunks.push(completed);
      }
      buffer = "";
      continue;
    }

    // During streaming we don't want very long unbroken fragments to stall.
    if (streaming && buffer.length >= STREAMING_SENTENCE_FLUSH_THRESHOLD && /\s/.test(char)) {
      const flush = buffer.trim();
      if (flush) {
        chunks.push(flush);
      }
      buffer = "";
    }
  }

  const trailing = buffer.trim();
  if (trailing) {
    if (streaming) {
      chunks.push(trailing);
    } else if (chunks.length === 0) {
      chunks.push(trailing);
    } else {
      // On completion, merge the final fragment into the previous sentence.
      chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${trailing}`.trim();
    }
  }

  return chunks;
};

const usePrefersReducedMotion = (): boolean => {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPrefersReducedMotion(mediaQuery.matches);

    update();

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", update);
      return () => mediaQuery.removeEventListener("change", update);
    }

    mediaQuery.addListener(update);
    return () => mediaQuery.removeListener(update);
  }, []);

  return prefersReducedMotion;
};

const LiveStatusLabel = () => {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [phraseIndex, setPhraseIndex] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion) {
      setPhraseIndex(0);
      return;
    }

    const intervalId = window.setInterval(() => {
      setPhraseIndex((previous) => (previous + 1) % LIVE_STATUS_PHRASES.length);
    }, 2200);

    return () => window.clearInterval(intervalId);
  }, [prefersReducedMotion]);

  return (
    <span className="atl-live-status" role="status" aria-live="polite">
      <span className="atl-live-status-text">{LIVE_STATUS_PHRASES[phraseIndex]}</span>
      <AnimatedDots reducedMotion={prefersReducedMotion} />
    </span>
  );
};

// ─── Single animated row ──────────────────────────────────────────────────────

const TimelineRow = memo(({
  event,
  isLast,
}: {
  event: TimelineEvent;
  isLast: boolean;
}) => {
  const { kind, label, detail, badge, diffAdded, diffRemoved, status } = event;
  const isRunning = status === "running" || status === "pending";
  const isFailed  = status === "failed";
  const isDone    = status === "done";
  const hasDiffStat =
    (typeof diffAdded === "number" && diffAdded > 0) ||
    (typeof diffRemoved === "number" && diffRemoved > 0);

  return (
    <div
      className={[
        "atl-row",
        isRunning ? "atl-row--running" : "",
        isFailed  ? "atl-row--failed"  : "",
        isDone    ? "atl-row--done"    : "",
      ].filter(Boolean).join(" ")}
    >
      {/* ── rail ── */}
      <div className="atl-rail">
        <div
          className={`atl-node atl-node--${status} atl-node--kind-${kind}`}
          title={KIND_TITLE[kind]}
          aria-label={`${KIND_TITLE[kind]} (${status})`}
        >
          {/* Always show the kind icon so users can distinguish tool types */}
          <span className="atl-node-icon" aria-hidden="true">
            <TimelineKindIcon kind={kind} width={11} height={11} />
          </span>
          {/* Spinner overlay while running */}
          {isRunning && !isFailed && <Spinner />}
          {/* Checkmark badge when done */}
          {isDone && (
            <span className="atl-node-check" aria-hidden="true">
              <CheckMark width={8} height={8} />
            </span>
          )}
          {/* Warning overlay when failed */}
          {isFailed && (
            <span className="atl-node-warn" aria-hidden="true">
              <Warning width={9} height={9} />
            </span>
          )}
        </div>

        {!isLast && (
          <div className="atl-connector atl-connector--visible" />
        )}
      </div>

      {/* ── content ── */}
      <div className="atl-content">
        <span className="atl-verb">{label}</span>
        {detail && <span className="atl-detail">{detail}</span>}
        {hasDiffStat && (
          <span className="atl-diff-stat" aria-label={`${diffAdded ?? 0} lines added, ${diffRemoved ?? 0} lines removed`}>
            <span className="atl-diff-stat-added">+{diffAdded ?? 0}</span>
            <span className="atl-diff-stat-removed">−{diffRemoved ?? 0}</span>
          </span>
        )}
        {badge && (
          <span className={`atl-badge${isFailed ? " atl-badge--err" : ""}`}>
            {badge}
          </span>
        )}
      </div>
    </div>
  );
});

// ─── Streaming tail ───────────────────────────────────────────────────────────

const StreamingTail = () => {
  return (
    <div className="atl-row atl-row--running">
      <div className="atl-rail">
        <div className="atl-node atl-node--running">
          <Spinner />
        </div>
      </div>
      <div className="atl-content">
        <LiveStatusLabel />
      </div>
    </div>
  );
};

// ─── Action group row (collapsible wrapper for all action rows) ─────────────

const ActionGroupRow = memo(({
  count,
  active,
  complete,
  summary,
  showTopFade,
  showBottomFade,
  children,
}: {
  count: number;
  active: boolean;
  complete: boolean;
  summary?: string;
  showTopFade: boolean;
  showBottomFade: boolean;
  children: React.ReactNode;
}) => {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (active) {
      setOpen(true);
      return;
    }

    if (complete) {
      setOpen(false);
    }
  }, [active, complete]);

  return (
    <div className={`atl-task-group${open ? " atl-task-group--open" : " atl-task-group--collapsed"}`}>
      <div className={`atl-row atl-row--task ${active ? "atl-row--running" : "atl-row--done"}`}>
        <div className="atl-rail">
          <div className={`atl-node atl-node--${active ? "running" : "done"} atl-node--kind-tool`}>
            <span className="atl-node-icon" aria-hidden="true">
              <TimelineKindIcon kind="tool" width={11} height={11} />
            </span>
            {active ? (
              <Spinner />
            ) : (
              <span className="atl-node-check" aria-hidden="true">
                <CheckMark width={8} height={8} />
              </span>
            )}
          </div>
          <div className="atl-connector atl-connector--visible" />
        </div>

        <div className="atl-content atl-content--task">
          <button
            type="button"
            className="atl-task-toggle"
            onClick={() => setOpen((p) => !p)}
            aria-expanded={open}
          >
            <span className="atl-verb">
              {active ? "Working" : `Used ${count} tool action${count === 1 ? "" : "s"}`}
            </span>
            {active && (
              <span className="atl-detail">
                {summary || `${count} action${count === 1 ? "" : "s"}`}
              </span>
            )}
            <span className={`atl-chevron${open ? " atl-chevron--open" : ""}`}>›</span>
          </button>
        </div>
      </div>

      {open && (
        <div
          className={`atl-task-items${showTopFade ? " atl-task-items--fade-top" : ""}${showBottomFade ? " atl-task-items--fade-bottom" : ""}`}
        >
          {children}
        </div>
      )}
    </div>
  );
});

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
  const normalizedSteps = useMemo(() => normalizeThinkingSteps(steps), [steps]);
  const displaySteps = useMemo(
    () => toSentenceLikeSteps(normalizedSteps, active),
    [active, normalizedSteps],
  );
  const [open, setOpen] = useState(active);
  const startTimeRef = useRef<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(null);
  const [funLabel, setFunLabel] = useState<string | undefined>(undefined);
  const [showTopFade, setShowTopFade] = useState(false);
  const [showBottomFade, setShowBottomFade] = useState(false);
  const thinkLinesRef = useRef<HTMLDivElement | null>(null);
  const thinkStickToBottomRef = useRef(true);
  const pendingFadeRafRef = useRef<number | null>(null);
  const topFadeRef = useRef(false);
  const bottomFadeRef = useRef(false);
  const prefersReducedMotion = usePrefersReducedMotion();

  const updateThinkScrollFades = () => {
    const el = thinkLinesRef.current;
    if (!el) {
      if (topFadeRef.current) {
        topFadeRef.current = false;
        setShowTopFade(false);
      }
      if (bottomFadeRef.current) {
        bottomFadeRef.current = false;
        setShowBottomFade(false);
      }
      return;
    }

    const maxScrollTop = el.scrollHeight - el.clientHeight;
    if (maxScrollTop <= 0) {
      if (topFadeRef.current) {
        topFadeRef.current = false;
        setShowTopFade(false);
      }
      if (bottomFadeRef.current) {
        bottomFadeRef.current = false;
        setShowBottomFade(false);
      }
      return;
    }

    const threshold = 4;
    const nextTopFade = el.scrollTop > threshold;
    const nextBottomFade = el.scrollTop < maxScrollTop - threshold;

    if (nextTopFade !== topFadeRef.current) {
      topFadeRef.current = nextTopFade;
      setShowTopFade(nextTopFade);
    }
    if (nextBottomFade !== bottomFadeRef.current) {
      bottomFadeRef.current = nextBottomFade;
      setShowBottomFade(nextBottomFade);
    }
  };

  const scheduleThinkScrollFades = () => {
    if (pendingFadeRafRef.current !== null) {
      return;
    }

    pendingFadeRafRef.current = window.requestAnimationFrame(() => {
      pendingFadeRafRef.current = null;
      updateThinkScrollFades();
    });
  };

  useEffect(() => {
    if (active) {
      startTimeRef.current = Date.now();
      setElapsedSeconds(null);
    } else if (startTimeRef.current !== null) {
      const secs = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
      setElapsedSeconds(secs);
      startTimeRef.current = null;
    }
  }, [active]);

  useEffect(() => {
    if (!active) {
      setFunLabel(undefined);
      return;
    }

    setFunLabel(maybePickFunWorkingMessage());
  }, [active]);

  // Auto-scroll to the last added thinking line while actively streaming.
  // This keeps the cursor pinned to the newest content, like a terminal.
  useEffect(() => {
    if (!active || !open || displaySteps.length === 0) return;
    if (!thinkStickToBottomRef.current) return;

    const rafId = requestAnimationFrame(() => {
      const el = thinkLinesRef.current;
      if (!el) return;

      // Keep the visible window pinned to the latest thought while streaming.
      el.scrollTop = el.scrollHeight;
      // Update fade indicators after programmatic scroll.
      scheduleThinkScrollFades();
    });

    return () => cancelAnimationFrame(rafId);
  }, [active, open, displaySteps]);

  useEffect(() => {
    // Auto-open when thinking starts, but keep user collapse/expand control.
    if (active) {
      setOpen(true);
    }
  }, [active]);

  useEffect(() => {
    if (!active || !open) {
      thinkStickToBottomRef.current = true;
      return;
    }

    thinkStickToBottomRef.current = true;

    const rafId = window.requestAnimationFrame(() => {
      const el = thinkLinesRef.current;
      if (!el) {
        return;
      }

      el.scrollTop = el.scrollHeight;
      scheduleThinkScrollFades();
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [active, open]);

  useEffect(() => {
    if (!open) {
      if (pendingFadeRafRef.current !== null) {
        window.cancelAnimationFrame(pendingFadeRafRef.current);
        pendingFadeRafRef.current = null;
      }
      topFadeRef.current = false;
      bottomFadeRef.current = false;
      setShowTopFade(false);
      setShowBottomFade(false);
      return;
    }

    scheduleThinkScrollFades();

    const el = thinkLinesRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      return () => {
        if (pendingFadeRafRef.current !== null) {
          window.cancelAnimationFrame(pendingFadeRafRef.current);
          pendingFadeRafRef.current = null;
        }
      };
    }

    const observer = new ResizeObserver(() => {
      scheduleThinkScrollFades();
    });
    observer.observe(el);

    return () => {
      if (pendingFadeRafRef.current !== null) {
        window.cancelAnimationFrame(pendingFadeRafRef.current);
        pendingFadeRafRef.current = null;
      }
      observer.disconnect();
    };
  }, [open, active]);
  const status: TimelineEventStatus = active ? "running" : "done";
  const summary = active
    ? "Thinking"
    : elapsedSeconds !== null && elapsedSeconds > 0
      ? `Thought for ${elapsedSeconds}s`
      : "Thought for a moment";

  return (
    <div
      className={`atl-row atl-row--thinking ${active ? "atl-row--running" : "atl-row--done"}`}
    >
      <div className="atl-rail">
        <div
          className={`atl-node atl-node--${status} atl-node--kind-thinking`}
        >
          <span className="atl-node-icon" aria-hidden="true">
            <TimelineKindIcon kind="thinking" width={11} height={11} />
          </span>
          {active && <Spinner reducedMotion={prefersReducedMotion} />}
          {!active && (
            <span className="atl-node-check" aria-hidden="true">
              <CheckMark width={8} height={8} />
            </span>
          )}
        </div>
        {hasFollowing && (
          <div className="atl-connector atl-connector--visible" />
        )}
      </div>

      <div className="atl-content atl-content--thinking">
        <button
          type="button"
          className="atl-think-toggle"
          onClick={() => setOpen((p) => !p)}
          aria-expanded={open}
        >
          <span className="atl-verb">
            {active
              ? funLabel
                ? `${funLabel}`
                : "Thinking"
              : summary}
          </span>
          {active && (
            <AnimatedDots reducedMotion={prefersReducedMotion} />
          )}
          {displaySteps.length > 0 && (
            <span className={`atl-chevron${open ? " atl-chevron--open" : ""}`}>›</span>
          )}
        </button>

        {displaySteps.length > 0 && (
          <div
            ref={open ? thinkLinesRef : null}
            className={`atl-think-lines-wrap${open ? " atl-think-lines-wrap--open" : ""}${active ? " atl-think-lines--active" : ""}${showTopFade ? " atl-think-lines--fade-top" : ""}${showBottomFade ? " atl-think-lines--fade-bottom" : ""}`}
            onScroll={(event) => {
              const el = event.currentTarget;
              const maxTop = el.scrollHeight - el.clientHeight;
              const threshold = 4;
              thinkStickToBottomRef.current =
                maxTop <= 0 || el.scrollTop >= maxTop - threshold;
              scheduleThinkScrollFades();
            }}
          >
            <div className="atl-think-lines-inner">
              <ol className="atl-think-step-list">
                {displaySteps.map((s: any, i: number) => (
                  <li
                    key={`think-${i}`}
                    className={`atl-think-line ${active && i === displaySteps.length - 1 ? "atl-think-line--latest" : ""}`.trim()}
                  >
                    <span className="atl-think-step-index" aria-hidden="true">
                      {i + 1}.
                    </span>
                    <span className="atl-think-step-text">{s}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

// ─── Main component ───────────────────────────────────────────────────────────

export const AgentTimeline = memo(({
  events,
  isStreaming = false,
  isComplete = false,
  thinking = [],
  virtualizeAfter = 30,
}: AgentTimelineProps) => {
  const virtuosoRef = useRef<any>(null);
  const itemsRef = useRef<HTMLDivElement | null>(null);
  const prevLen = useRef(events.length);
  const prevStreaming = useRef(isStreaming);
  const stickToBottomRef = useRef(true);
  const [showTaskTopFade, setShowTaskTopFade] = useState(false);
  const [showTaskBottomFade, setShowTaskBottomFade] = useState(false);

  const cleanThinking = thinking
    .map((t) => (typeof t === "string" ? t.trim() : ""))
    .filter((t) => t.length > 0);
  const hasThinking = cleanThinking.length > 0;
  const mergedEvents: TimelineEvent[] = [...events];

  // Safety: if isStreaming is true but all events are done/failed, the
  // stream has effectively finished — don't show the streaming tail.
  const allEventsResolved =
    mergedEvents.length > 0 &&
    mergedEvents.every((e) => e.status === "done" || e.status === "failed");
  const effectiveStreaming = isStreaming && !allEventsResolved;

  // Auto-scroll to latest when list grows or tail toggles, while user is at bottom.
  useEffect(() => {
    const grew = events.length > prevLen.current;
    const streamingChanged = effectiveStreaming !== prevStreaming.current;
    prevLen.current = events.length;
    prevStreaming.current = effectiveStreaming;

    if (!grew && !streamingChanged) return;
    if (!stickToBottomRef.current) return;

    const lastIndex = effectiveStreaming ? events.length : events.length - 1;
    if (lastIndex < 0) return;

    // Defer to next frame so new rows are committed to DOM before scrolling.
    // Use instant (auto) scroll during streaming to avoid competing smooth
    // animations that cause jank when events arrive in rapid succession.
    const rafId = requestAnimationFrame(() => {
      if (virtuosoRef.current) {
        virtuosoRef.current.scrollToIndex({
          index: lastIndex,
          behavior: "auto",
        });
        return;
      }

      const el = itemsRef.current;
      if (el && typeof el.scrollTo === "function") {
        el.scrollTo({ top: el.scrollHeight, behavior: "auto" });
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [events.length, effectiveStreaming]);

  if (mergedEvents.length === 0 && !hasThinking) {
    if (!effectiveStreaming) return null;
    return (
      <div className="atl-root">
        <StreamingTail key="tail" />
      </div>
    );
  }

  // Items include tool events + optional streaming tail.
  // Thinking is rendered as its own leading collapsible row.
  const allItems: Array<TimelineEvent | "tail"> = [
    ...events,
    ...(effectiveStreaming ? (["tail"] as const) : []),
  ];
  const activeAction = [...events]
    .reverse()
    .find((e) => e.status === "running" || e.status === "pending");
  const taskSummary = activeAction?.label;
  // Only virtualize large, settled feeds. While streaming we always use the
  // animated path so the connector "rail" links rows and Framer Motion layout
  // animations run smoothly in real time (Virtuoso absolutely-positions each
  // row, which breaks the connecting line and entrance animations).
  const useVirtual =
    !effectiveStreaming && virtualizeAfter > 0 && mergedEvents.length >= virtualizeAfter;

  // Keep the task list pinned to the latest step while streaming.
  // Re-runs whenever events grow or streaming state changes.
  useEffect(() => {
    if (!effectiveStreaming || allItems.length === 0) return;
    if (!stickToBottomRef.current) return;

    const rafId = requestAnimationFrame(() => {
      if (virtuosoRef.current) {
        virtuosoRef.current.scrollToIndex({
          index: allItems.length - 1,
          behavior: "auto",
        });
        return;
      }

      const el = itemsRef.current;
      if (el && typeof el.scrollTo === "function") {
        el.scrollTo({ top: el.scrollHeight, behavior: "auto" });
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [effectiveStreaming, allItems.length]);

  useEffect(() => {
    if (useVirtual) {
      // Virtuoso provides top/bottom state callbacks; initialize with bottom fade.
      setShowTaskTopFade(false);
      setShowTaskBottomFade(allItems.length > 0);
      return;
    }

    const el = itemsRef.current;
    if (!el) {
      setShowTaskTopFade(false);
      setShowTaskBottomFade(false);
      return;
    }

    const maxTop = el.scrollHeight - el.clientHeight;
    const threshold = 4;
    setShowTaskTopFade(el.scrollTop > threshold);
    setShowTaskBottomFade(maxTop > 0 && el.scrollTop < maxTop - threshold);
  }, [useVirtual, allItems.length]);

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
          active={effectiveStreaming}
          hasFollowing={allItems.length > 0}
        />
      )}
      {allItems.length > 0 && (
        <ActionGroupRow
          count={events.length}
          active={effectiveStreaming}
          complete={isComplete}
          summary={taskSummary}
          showTopFade={showTaskTopFade}
          showBottomFade={showTaskBottomFade}
        >
          {useVirtual ? (
            <Virtuoso
              ref={virtuosoRef}
              style={{ height: "100%" }}
              totalCount={allItems.length}
              itemContent={(index) => renderItem(index, allItems[index])}
              followOutput="smooth"
              increaseViewportBy={{ top: 64, bottom: 64 }}
              atTopStateChange={(atTop) => {
                setShowTaskTopFade(!atTop);
              }}
              atBottomStateChange={(atBottom) => {
                stickToBottomRef.current = atBottom;
                setShowTaskBottomFade(!atBottom);
              }}
            />
          ) : (
            <div
              className="atl-items"
              ref={itemsRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const maxTop = el.scrollHeight - el.clientHeight;
                const threshold = 4;
                stickToBottomRef.current = maxTop <= 0 || el.scrollTop >= maxTop - 4;
                setShowTaskTopFade(el.scrollTop > threshold);
                setShowTaskBottomFade(maxTop > 0 && el.scrollTop < maxTop - threshold);
              }}
            >
              {allItems.map((item, i) => renderItem(i, item))}
            </div>
          )}
        </ActionGroupRow>
      )}
    </div>
  );
});
