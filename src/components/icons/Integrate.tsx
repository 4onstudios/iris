import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Integrate = ({
  className = "",
  width = 24,
  height = 24,
  color = "currentColor",
  ...props
}: IconProps) => {
  return (
    <svg
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={width}
      height={height}
      fill="none"
      {...props}
    >
      <circle cx="6" cy="6" r="2" stroke={color} strokeWidth="1.75" />
      <circle cx="18" cy="6" r="2" stroke={color} strokeWidth="1.75" />
      <circle cx="12" cy="18" r="2" stroke={color} strokeWidth="1.75" />
      <path d="M7.8 7.8L10.8 10.8" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M16.2 7.8L13.2 10.8" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <path d="M12 11.2V16" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
};

export default Integrate;
