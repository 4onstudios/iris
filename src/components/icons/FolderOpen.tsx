import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const FolderOpen = ({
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
      <path d="M3 6C3 4.9 3.9 4 5 4H10L12 6H19C20.1 6 21 6.9 21 8V10H3V6Z" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M3 10H21L19 19H5L3 10Z" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
    </svg>
  );
};

export default FolderOpen;
