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
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M1 9l2 2c2.88-2.88 6.79-4.08 10.53-3.62l1.19-2.55C10.07 4.09 4.98 5.6 1 9zm20 2-2-2c-2.25 2.25-5.07 3.16-7.86 2.77l-1.2 2.55c3.86.6 7.97-.6 11.06-3.32zM11 17c0 .55.45 1 1 1s1-.45 1-1-.45-1-1-1-1 .45-1 1zm-4-7.07-2-2C3.81 10.13 3 12 3 14h3c0-1.49.6-2.84 1-4.07zM18 14h3c0-2-.81-3.87-1.98-5.07l-2 2C17.4 11.16 18 12.51 18 14z"
      fill={color}
    />
  </svg>
);

export default Broadcast;
