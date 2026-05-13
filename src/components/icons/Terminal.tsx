import React from "react";

type TerminalProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
  size?: number | string;
};

const Terminal = ({
  className = "",
  width,
  height,
  color = "currentColor",
  size = 24,
  ...props
}: TerminalProps) => {
  const resolvedWidth = width ?? size;
  const resolvedHeight = height ?? size;

  return (
    <svg
      className={className}
      width={resolvedWidth}
      height={resolvedHeight}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <polyline points="4 17 10 11 4 5"></polyline>
      <line x1="12" y1="19" x2="20" y2="19"></line>
    </svg>
  );
};

export default Terminal;
