import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Lightbulb = ({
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
    <path d="M12 3C8.69 3 6 5.69 6 9C6 11.12 7.11 12.99 8.8 14.05C9.24 14.33 9.5 14.81 9.5 15.33V16.5H14.5V15.33C14.5 14.81 14.76 14.33 15.2 14.05C16.89 12.99 18 11.12 18 9C18 5.69 15.31 3 12 3Z" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
    <path d="M10 19H14" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M10.5 21H13.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <path d="M10 12C10.6 12.67 11.35 13 12 13C12.65 13 13.4 12.67 14 12" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);

export default Lightbulb;
