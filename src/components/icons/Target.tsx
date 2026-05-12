import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Target = ({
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
    <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.75" />
    <circle cx="12" cy="12" r="5" stroke={color} strokeWidth="1.75" />
    <circle cx="12" cy="12" r="1.25" stroke={color} strokeWidth="1.75" />
  </svg>
);

export default Target;
