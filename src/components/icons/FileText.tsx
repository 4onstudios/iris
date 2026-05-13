import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const FileText = ({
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
    <path d="M14 3H6C4.9 3 4 3.9 4 5V19C4 20.1 4.9 21 6 21H18C19.1 21 20 20.1 20 19V9L14 3Z" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
    <path d="M14 3V9H20" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
    <path d="M8 12H16" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M8 15H16" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M8 18H13" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

export default FileText;
