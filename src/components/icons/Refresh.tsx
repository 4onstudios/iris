import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Refresh = ({
  className = "",
  width = 24,
  height = 24,
  color = "currentColor",
  ...props
}: IconProps) => {
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path
        d="M20 11C19.6536 7.04511 16.3381 4 12.2914 4C10.1549 4 8.15532 4.84084 6.67353 6.33606"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M7 2.75V6.75H3" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M4 13C4.34635 16.9549 7.66189 20 11.7086 20C13.8451 20 15.8447 19.1592 17.3265 17.6639"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M17 21.25V17.25H21" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export default Refresh;
