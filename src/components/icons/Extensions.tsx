import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Extensions = ({
  className = "",
  width = 24,
  height = 24,
  color = "currentColor",
  ...props
}: IconProps) => {
  return (
    <svg
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={width}
      height={height}
      fill="none"
      {...props}
    >
      {/* Top-left box */}
      <rect x="3" y="3" width="7" height="7" rx="1.5" stroke={color} strokeWidth="1.75" />
      {/* Top-right box */}
      <rect x="14" y="3" width="7" height="7" rx="1.5" stroke={color} strokeWidth="1.75" />
      {/* Bottom-left box */}
      <rect x="3" y="14" width="7" height="7" rx="1.5" stroke={color} strokeWidth="1.75" />
      {/* Plus sign — bottom-right quadrant */}
      <path d="M17.5 14v7M14 17.5h7" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
};

export default Extensions;