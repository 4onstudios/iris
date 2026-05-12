import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Settings = ({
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
      <circle cx="12" cy="12" r="3" stroke={color} strokeWidth="1.75" />
      <circle cx="12" cy="12" r="6.5" stroke={color} strokeWidth="1.75" />
      <path d="M12 2.5V4.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M12 19.5V21.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M2.5 12H4.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M19.5 12H21.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M5.64 5.64L7.05 7.05" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M16.95 16.95L18.36 18.36" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M18.36 5.64L16.95 7.05" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M7.05 16.95L5.64 18.36" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
};

export default Settings;
