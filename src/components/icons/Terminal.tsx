import React from "react";

type TerminalProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  size?: number | string;
};

const Terminal = ({ className = "", size = 24, ...props }: TerminalProps) => {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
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
