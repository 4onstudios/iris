import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Broadcast = ({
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
    <circle cx="12" cy="12" r="1.5" stroke={color} strokeWidth="1.75" />
    <path d="M8.2 8.2C10.3 6.1 13.7 6.1 15.8 8.2" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M6 6C9.3 2.7 14.7 2.7 18 6" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M15.8 15.8C13.7 17.9 10.3 17.9 8.2 15.8" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M18 18C14.7 21.3 9.3 21.3 6 18" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

export default Broadcast;
