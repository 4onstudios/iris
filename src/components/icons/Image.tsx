import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Image = ({
  className = "",
  width = 24,
  height = 24,
  color = "currentColor",
  ...props
}: IconProps) => (
  <svg
    className={className}
    width={width}
    height={height}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <rect x="3" y="4" width="18" height="16" rx="2" stroke={color} strokeWidth="1.75" />
    <circle cx="8" cy="9" r="1.5" stroke={color} strokeWidth="1.75" />
    <path d="M5 17L9.5 12L13 16L15 13.5L19 18" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export default Image;
