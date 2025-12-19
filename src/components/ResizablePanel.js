import React, { useState, useRef, useEffect } from "react";
import "../styles/ResizablePanel.css";

const ResizablePanel = ({
  children,
  minWidth = 200,
  maxWidth = 800,
  defaultWidth = 300,
  side = "left",
  storageKey = null,
  forceWidth = null,
}) => {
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
  const panelRef = useRef(null);

  // Save width to localStorage when it changes
  useEffect(() => {
    if (storageKey) {
      localStorage.setItem(`panel-width-${storageKey}`, width.toString());
    }
  }, [width, storageKey]);

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isDragging) return;

      const container = panelRef.current?.parentElement;
      if (!container) return;

      const containerRect = container.getBoundingClientRect();
      let newWidth;

      if (side === "left") {
        newWidth = e.clientX - containerRect.left;
      } else {
        newWidth = containerRect.right - e.clientX;
      }

      // Clamp width between min and max
      newWidth = Math.max(minWidth, Math.min(maxWidth, newWidth));
      setWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      document.body.style.cursor = "default";
      document.body.style.userSelect = "auto";
    };

    if (isDragging) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging, minWidth, maxWidth, side]);

  const handleMouseDown = (e) => {
    // Disable resizing when forceWidth is set
    if (forceWidth !== null) return;

    e.preventDefault();
    setIsDragging(true);
  };

  return (
    <div
      ref={panelRef}
      className={`resizable-panel ${side}`}
      style={{ width: `${actualWidth}px` }}
    >
      <div className="panel-content">{children}</div>
      <div
        className={`resize-handle ${side} ${
          forceWidth !== null ? "disabled" : ""
        }`}
        onMouseDown={handleMouseDown}
        style={{ cursor: forceWidth !== null ? "default" : "col-resize" }}
      >
        <div className="resize-handle-bar" />
      </div>
    </div>
  );
};

export default ResizablePanel;
