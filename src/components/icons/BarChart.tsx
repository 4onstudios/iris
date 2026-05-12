import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const BarChart = ({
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
    <path d="M4 20H20" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <rect x="5" y="10" width="3" height="8" rx="0.75" stroke={color} strokeWidth="1.75" />
    <rect x="10.5" y="6" width="3" height="12" rx="0.75" stroke={color} strokeWidth="1.75" />
    <rect x="16" y="12" width="3" height="6" rx="0.75" stroke={color} strokeWidth="1.75" />
  </svg>
);

export default BarChart;
