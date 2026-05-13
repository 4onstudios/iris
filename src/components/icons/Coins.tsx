import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Coins = ({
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
    <ellipse cx="9.5" cy="8" rx="4.5" ry="2.2" stroke={color} strokeWidth="1.75" />
    <path d="M5 8V12.6C5 13.9 7.02 15 9.5 15C11.98 15 14 13.9 14 12.6V8" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <ellipse cx="14.5" cy="13" rx="4.5" ry="2.2" stroke={color} strokeWidth="1.75" />
    <path d="M10 13V17.6C10 18.9 12.02 20 14.5 20C16.98 20 19 18.9 19 17.6V13" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

export default Coins;
