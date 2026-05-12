import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Atom = ({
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
    <ellipse
      cx="12"
      cy="12"
      rx="10"
      ry="3.5"
      stroke={color}
      strokeWidth="1.75"
    />
    <ellipse
      cx="12"
      cy="12"
      rx="10"
      ry="3.5"
      stroke={color}
      strokeWidth="1.75"
      transform="rotate(60 12 12)"
    />
    <ellipse
      cx="12"
      cy="12"
      rx="10"
      ry="3.5"
      stroke={color}
      strokeWidth="1.75"
      transform="rotate(-60 12 12)"
    />
  </svg>
);

export default Atom;
