import React, { useState, useRef, useEffect } from "react";
import "../styles/ResizablePanel.css";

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
  const betweenStartXRef = useRef(0);
  const betweenStartWidthRef = useRef(0);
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
      localStorage.setItem(`panel-width-${storageKey}`, width.toString());
    }
  }, [width, storageKey]);

  useEffect(() => {
    const handleMouseMove = (e: { clientX: number; }) => {
      if (!isDragging) return;

      const container = panelRef.current?.parentElement;
      if (!container) return;

      const containerRect = container.getBoundingClientRect();
      let newWidth;

      if (side === "left") {
        newWidth = e.clientX - containerRect.left;
      } else if (side === "right") {
        newWidth = containerRect.right - e.clientX;
      } else {
        newWidth = betweenStartWidthRef.current + (e.clientX - betweenStartXRef.current);
      }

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
    if (side === "between") {
      betweenStartXRef.current = e.clientX;
      betweenStartWidthRef.current = actualWidth;
    }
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
