import React from "react";

type AIAssistantProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
};

const AIAssistant = ({ className = "", ...props }: AIAssistantProps) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...props}
  >
    {/* Head */}
    <circle cx="12" cy="8" r="4" />

    {/* Body */}
    <rect x="9" y="13" width="6" height="8" />

    {/* Left arm */}
    <line x1="9" y1="14" x2="3" y2="14" />
    <circle cx="2" cy="14" r="1" />

    {/* Right arm */}
    <line x1="15" y1="14" x2="21" y2="14" />
    <circle cx="22" cy="14" r="1" />

    {/* Left leg */}
    <line x1="10" y1="21" x2="8" y2="24" />

    {/* Right leg */}
    <line x1="14" y1="21" x2="16" y2="24" />
  </svg>
);

export default AIAssistant;
