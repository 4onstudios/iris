import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Warning = ({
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
      <path d="M12 3L22 20H2L12 3Z" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M12 9V14" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="12" cy="17" r="1" stroke={color} strokeWidth="1.75" />
    </svg>
  );
};

export default Warning;
