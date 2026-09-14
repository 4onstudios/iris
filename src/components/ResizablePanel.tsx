import React, { useState, useRef, useEffect } from "react";
import "../styles/ResizablePanel.css";

/**
 * Broadcast when any panel begins a drag, so every mounted panel commits its
 * rendered (possibly flex-shrunk) width to state first. See `handleMouseDown`.
 */
const PANEL_RECONCILE_EVENT = "iris-panel-reconcile-widths";

type ResizablePanelProps = {
  children: React.ReactNode;
  minWidth?: number;
  maxWidth?: number;
  defaultWidth?: number;
  side?: "left" | "right" | "between";
  storageKey?: string | null;
  forceWidth?: number | null;
  snapThreshold?: number | null;
  onSnap?: (() => void) | null;
  onExpand?: (() => void) | null;
  style?: React.CSSProperties;
  className?: string;
  hideResizeHandle?: boolean;
};

const ResizablePanel = ({
  children,
  minWidth = 200,
  maxWidth = 800,
  defaultWidth = 300,
  side = "left",
  storageKey = null,
  forceWidth = null,
  snapThreshold = null,
  onSnap = null,
  onExpand = null,
  style = {},
  className = "",
  hideResizeHandle = false,
}: ResizablePanelProps) => {
  // Load saved width from localStorage if storageKey is provided
  const getSavedWidth = () => {
    if (storageKey) {
      const saved = localStorage.getItem(`panel-width-${storageKey}`);
      if (saved) {
        return parseInt(saved, 10);
      }
    }
    return defaultWidth;
  };

  const [width, setWidth] = useState(getSavedWidth());

  // Use forceWidth if provided
  const actualWidth = forceWidth !== null ? forceWidth : width;
  const [isDragging, setIsDragging] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Keep refs in sync so drag handlers always see the latest prop values
  const forceWidthRef = useRef(forceWidth);
  const onExpandRef = useRef(onExpand);
  const onSnapRef = useRef(onSnap);
  const snapThresholdRef = useRef(snapThreshold);
  const defaultWidthRef = useRef(defaultWidth);
  const dragStartXRef = useRef(0);
  const dragStartWidthRef = useRef(0);
  useEffect(() => {
    forceWidthRef.current = forceWidth;
  }, [forceWidth]);
  useEffect(() => {
    onExpandRef.current = onExpand;
  }, [onExpand]);
  useEffect(() => {
    onSnapRef.current = onSnap;
  }, [onSnap]);
  useEffect(() => {
    snapThresholdRef.current = snapThreshold;
  }, [snapThreshold]);
  useEffect(() => {
    defaultWidthRef.current = defaultWidth;
  }, [defaultWidth]);

  // Save width to localStorage when it changes
  useEffect(() => {
    if (storageKey) {
      try {
        localStorage.setItem(`panel-width-${storageKey}`, width.toString());
      } catch (err) {
        console.error("Error saving panel width to localStorage:", err);
      }
    }
  }, [width, storageKey]);

  /*
   * Adopt the rendered width when any panel starts a drag. A flex-shrunk panel
   * renders narrower than its requested width; committing the rendered value
   * (which also persists it) keeps state and screen in agreement so the drag
   * about to start tracks the pointer.
   */
  useEffect(() => {
    const handleReconcile = () => {
      // A collapsed panel is driven by forceWidth, not state; leave it alone
      // so it can still restore its pre-collapse width on expand.
      if (forceWidthRef.current !== null) return;

      const rendered = panelRef.current?.getBoundingClientRect().width;
      if (rendered === undefined) return;

      const roundedWidth = Math.round(rendered);
      setWidth((current) =>
        roundedWidth > 0 && roundedWidth !== current ? roundedWidth : current,
      );
    };

    window.addEventListener(PANEL_RECONCILE_EVENT, handleReconcile);
    return () => {
      window.removeEventListener(PANEL_RECONCILE_EVENT, handleReconcile);
    };
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: { clientX: number; }) => {
      if (!isDragging) return;

      /*
       * Always resize by the pointer *delta* from the drag start, never from
       * an absolute position within the container.
       *
       * `clientX - containerRect.left` only equals the width when the panel
       * starts flush against the container's left edge. In App's layouts a
       * `side="left"` sidebar is preceded by the 48px activity-bar host, so
       * that formula overstates the width by 48px and the panel jumps on the
       * first move even if the pointer has not travelled. Seeding from the
       * rendered width and applying the delta (inverted when the handle is on
       * the left of the panel) keeps the edge under the pointer for every
       * side.
       */
      const deltaX = e.clientX - dragStartXRef.current;
      let newWidth =
        dragStartWidthRef.current + (side === "right" ? -deltaX : deltaX);

      // If currently forced to collapsed width and user drags outward, expand
      const currentForceWidth = forceWidthRef.current;
      const currentOnExpand = onExpandRef.current;
      const currentOnSnap = onSnapRef.current;
      const currentSnapThreshold = snapThresholdRef.current;
      const currentDefaultWidth = defaultWidthRef.current;

      if (
        currentForceWidth !== null &&
        currentOnExpand &&
        newWidth > currentForceWidth + 20
      ) {
        setWidth(Math.max(currentDefaultWidth, newWidth));
        setIsDragging(false);
        restoreBodyStyles();
        currentOnExpand();
        return;
      }
      // Snap closed when dragged below threshold
      if (
        currentSnapThreshold !== null &&
        currentOnSnap &&
        newWidth < currentSnapThreshold
      ) {
        setIsDragging(false);
        restoreBodyStyles();
        currentOnSnap();
        return;
      }
      // Clamp width between min and max
      newWidth = Math.max(minWidth, Math.min(maxWidth, newWidth));
      setWidth(newWidth);
    };

    const previousBodyCursor = document.body.style.cursor;
    const previousBodyUserSelect = document.body.style.userSelect;

    const restoreBodyStyles = () => {
      document.body.classList.remove("resizing");
      document.body.style.cursor = previousBodyCursor;
      document.body.style.userSelect = previousBodyUserSelect;
      window.dispatchEvent(new Event("iris-panel-resize-end"));
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      restoreBodyStyles();
    };

    if (isDragging) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.classList.add("resizing");
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);

      if (isDragging) {
        restoreBodyStyles();
      } else {
        document.body.classList.remove("resizing");
      }
    };
  }, [isDragging, minWidth, maxWidth, side]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    /*
     * Reconcile every panel's stored width with what it actually renders
     * before the drag starts.
     *
     * Panels may be flex-shrunk when their combined requested widths exceed
     * the row (see `.main-content > .resizable-panel` in App.css), so
     * `actualWidth` can be wider than the box on screen. Dragging from that
     * stale value would move the handle away from the pointer: this panel
     * would jump to its requested width and flexbox would redistribute the
     * remaining overflow across its siblings. Snapping all panels to their
     * rendered widths first removes the overflow, so the rendered width is
     * the drag's source of truth and stays under the pointer.
     */
    window.dispatchEvent(new Event(PANEL_RECONCILE_EVENT));

    dragStartXRef.current = e.clientX;
    const rendered = panelRef.current?.getBoundingClientRect().width;
    dragStartWidthRef.current =
      rendered !== undefined ? Math.round(rendered) : actualWidth;
    setIsDragging(true);
  };

  const handleHandleClick = () => {
    // When panel is collapsed (forceWidth set), a click expands it
    if (forceWidthRef.current !== null && onExpandRef.current) {
      setWidth(defaultWidthRef.current);
      onExpandRef.current();
    }
  };

  const isCollapsed = forceWidth !== null;
  const isFullyCollapsed = actualWidth === 0;
  const displaySide = side === "between" ? "left" : side;

  return (
    <div
      ref={panelRef}
      className={`resizable-panel ${displaySide}${
        isFullyCollapsed ? " collapsed" : ""
      }${className ? ` ${className}` : ""}`}
      style={{
        width: `${actualWidth}px`,
        /*
         * The panel may shrink when the restored widths of all panels exceed
         * the window (see `.main-content > .resizable-panel` in App.css). Flex
         * items default to `min-width: auto`, which would block that shrinking,
         * so publish the configured minimum as the floor. A collapsed panel
         * (forced to 0) must be free to reach 0.
         */
        minWidth: isFullyCollapsed ? 0 : Math.min(minWidth, actualWidth),
        ...style,
      }}
    >
      <div className="panel-content">{children}</div>
      {!hideResizeHandle && (
        <div
          className={`resize-handle ${displaySide}${isCollapsed ? " collapsed" : ""}`}
          onMouseDown={handleMouseDown}
          onClick={handleHandleClick}
          style={{ cursor: "col-resize" }}
        >
          <div className="resize-handle-bar" />
        </div>
      )}
    </div>
  );
};

export default ResizablePanel;
