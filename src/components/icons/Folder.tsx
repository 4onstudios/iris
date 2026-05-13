import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Folder = ({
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
      <path d="M3 6C3 4.9 3.9 4 5 4H10L12 6H19C20.1 6 21 6.9 21 8V18C21 19.1 20.1 20 19 20H5C3.9 20 3 19.1 3 18V6Z" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
    </svg>
  );
};

export default Folder;
