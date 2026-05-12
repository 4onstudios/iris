import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Files = ({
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
      <rect x="3" y="7" width="12" height="14" rx="1.5" stroke={color} strokeWidth="1.75" />
      <path d="M9 3H17L21 7V17H17" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M17 3V7H21" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
    </svg>
  );
};

export default Files;
