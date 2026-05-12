import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Support = ({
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
      <path d="M4 12C4 7.58 7.58 4 12 4C16.42 4 20 7.58 20 12" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <rect x="3" y="11" width="3" height="6" rx="1.5" stroke={color} strokeWidth="1.75" />
      <rect x="18" y="11" width="3" height="6" rx="1.5" stroke={color} strokeWidth="1.75" />
      <path d="M9 19H12.8C14 19 15 18 15 16.8" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="15.8" cy="16.8" r="0.8" stroke={color} strokeWidth="1.5" />
    </svg>
  );
};

export default Support;
