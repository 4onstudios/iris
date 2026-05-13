import React from "react";

/** Simpler gear icon used for config/data files (JSON, YAML).
 *  Distinct from Settings.js which is used in the nav sidebar. */
type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Gear = ({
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
    <circle cx="12" cy="12" r="3" stroke={color} strokeWidth="1.75" />
    <circle cx="12" cy="12" r="6.25" stroke={color} strokeWidth="1.75" />
    <path d="M12 2.5V5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M12 19V21.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M2.5 12H5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M19 12H21.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M5.28 5.28L7.05 7.05" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M16.95 16.95L18.72 18.72" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M18.72 5.28L16.95 7.05" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M7.05 16.95L5.28 18.72" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

export default Gear;
