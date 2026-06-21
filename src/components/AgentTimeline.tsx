import React, { memo, useState, useRef, useEffect } from "react";
import { motion } from "framer-motion";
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

const Spinner = ({ reducedMotion = false }: { reducedMotion?: boolean }) => (
  <motion.span
    className="atl-spinner"
    animate={reducedMotion ? undefined : { rotate: 360 }}
    transition={
      reducedMotion
        ? undefined
        : { repeat: Infinity, duration: 1.1, ease: "linear" }
    }
  />
);

const AnimatedDots = ({ reducedMotion = false }: { reducedMotion?: boolean }) => {
  if (reducedMotion) {
    return (
      <span className="atl-dots" aria-hidden>
        <span />
        <span />
        <span />
      </span>
    );
  }

  return (
    <span className="atl-dots" aria-hidden>
      <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0 }} />
      <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0.2 }} />
      <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1.2, delay: 0.4 }} />
    </span>
  );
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
          className={`atl-node atl-node--${status} atl-node--kind-${kind}`}
          variants={nodeVariants}
          animate={status}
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

const StreamingTail = () => {
  const prefersReducedMotion = usePrefersReducedMotion();

  return (
    <motion.div
      className="atl-row atl-row--running"
      variants={rowVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
    >
      <div className="atl-rail">
        <div className="atl-node atl-node--running">
          <Spinner reducedMotion={prefersReducedMotion} />
        </div>
      </div>
      <div className="atl-content">
        <span className="atl-verb">Processing</span>
        <AnimatedDots reducedMotion={prefersReducedMotion} />
      </div>
    </motion.div>
  );
};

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
  const [open, setOpen] = useState(active);
  const [funLabel, setFunLabel] = useState<string | undefined>(undefined);
  const [showTopFade, setShowTopFade] = useState(false);
  const [showBottomFade, setShowBottomFade] = useState(false);
  const thinkLinesRef = useRef<HTMLDivElement | null>(null);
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
    if (!active) {
      setFunLabel(undefined);
      return;
    }

    setFunLabel(maybePickFunWorkingMessage());
  }, [active]);

  useEffect(() => {
    // VS Code-like behavior: expand while actively thinking, collapse when done.
    setOpen(active);
  }, [active]);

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
    >
      <div className="atl-rail">
        <motion.div
          className={`atl-node atl-node--${status} atl-node--kind-thinking`}
          variants={nodeVariants}
          animate={status}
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
          <span className="atl-verb">
            {active
              ? funLabel
                ? `Thinking · ${funLabel}`
                : "Thinking"
              : summary}
          </span>
          {active && (
            <AnimatedDots reducedMotion={prefersReducedMotion} />
          )}
          {steps.length > 0 && (
            <span className={`atl-chevron${open ? " atl-chevron--open" : ""}`}>›</span>
          )}
        </button>

        {steps.length > 0 && (
          <div
            ref={open ? thinkLinesRef : null}
            className={`atl-think-lines-wrap${open ? " atl-think-lines-wrap--open" : ""}${active ? " atl-think-lines--active" : ""}${showTopFade ? " atl-think-lines--fade-top" : ""}${showBottomFade ? " atl-think-lines--fade-bottom" : ""}`}
            onScroll={scheduleThinkScrollFades}
          >
            <div className="atl-think-lines-inner">
              {steps.map((s, i) => (
                <div key={`think-${i}`} className="atl-think-line">{s}</div>
              ))}
            </div>
          </div>
        )}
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
  const mergedEvents: TimelineEvent[] = [...events];

  // Safety: if isStreaming is true but all events are done/failed, the
  // stream has effectively finished — don't show the streaming tail.
  const allEventsResolved =
    mergedEvents.length > 0 &&
    mergedEvents.every((e) => e.status === "done" || e.status === "failed");
  const effectiveStreaming = isStreaming && !allEventsResolved;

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
  // Only virtualize large, settled feeds. While streaming we always use the
  // animated path so the connector "rail" links rows and Framer Motion layout
  // animations run smoothly in real time (Virtuoso absolutely-positions each
  // row, which breaks the connecting line and entrance animations).
  const useVirtual =
    !effectiveStreaming && virtualizeAfter > 0 && mergedEvents.length >= virtualizeAfter;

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
      {useVirtual ? (
        <Virtuoso
          ref={virtuosoRef}
          style={{ height: Math.min(events.length * 32 + 8, 320) }}
          totalCount={allItems.length}
          itemContent={(index) => renderItem(index, allItems[index])}
          followOutput="smooth"
        />
      ) : (
        <div className="atl-items">
          {allItems.map((item, i) => renderItem(i, item))}
        </div>
      )}
    </div>
  );
});

