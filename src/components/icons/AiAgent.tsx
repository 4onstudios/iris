import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const AiAgent = ({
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
      <rect x="6" y="6" width="12" height="12" rx="4" stroke={color} strokeWidth="1.75" />
      <circle cx="10" cy="11" r="0.9" stroke={color} strokeWidth="1.5" />
      <circle cx="14" cy="11" r="0.9" stroke={color} strokeWidth="1.5" />
      <path d="M9.5 14.2C10.15 14.8 10.98 15.1 12 15.1C13.02 15.1 13.85 14.8 14.5 14.2" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      <path d="M12 3V5.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M4.5 10.5V13.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M19.5 10.5V13.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
};

export default AiAgent;
