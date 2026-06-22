import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Spinner = ({
  className = "",
  width = 20,
  height = 20,
  color = "currentColor",
  ...props
}: IconProps) => (
  <svg
    className={className}
    width={width}
    height={height}
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <circle cx="10" cy="10" r="8" stroke={color} strokeOpacity="0.2" strokeWidth="2" />
    <path
      d="M10 2a8 8 0 0 1 8 8"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      className="monaco-loading-spinner-arc"
    />
  </svg>
);

export default Spinner;
