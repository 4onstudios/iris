import React, { useEffect, useRef, useState } from "react";
import cliSpinners from "cli-spinners";

import "../styles/CliDotsSpinner.css";

const { frames, interval } = cliSpinners.dots;

type CliDotsSpinnerProps = {
  className?: string;
  label?: string;
};

/**
 * Renders the "dots" braille spinner from the `cli-spinners` library,
 * matching the animation used by VS Code's chat in-progress indicator.
 */
export default function CliDotsSpinner({ className, label }: CliDotsSpinnerProps) {
  const [frameIndex, setFrameIndex] = useState(0);
  const frameIndexRef = useRef(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      frameIndexRef.current = (frameIndexRef.current + 1) % frames.length;
      setFrameIndex(frameIndexRef.current);
    }, interval);

    return () => window.clearInterval(timer);
  }, []);

  return (
    <span
      className={`cli-dots-spinner${className ? ` ${className}` : ""}`}
      role={label ? "status" : undefined}
      aria-live={label ? "polite" : undefined}
      aria-hidden={label ? undefined : true}
    >
      <span aria-hidden="true">{frames[frameIndex]}</span>
      {label ? <span className="cli-dots-spinner-sr-label">{label}</span> : null}
    </span>
  );
}
