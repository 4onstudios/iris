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
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M1.5 3L0 4.5V18.5L1.5 20H22.5L24 18.5V7.5L22.5 6H12.8L11 4.2L10.2 3H1.5ZM2 5H9.8L11.6 6.8L12.4 8H22V11H2V5ZM2 13V18H20.5L22 16.5V13H2Z"
        fill={color}
      />
    </svg>
  );
};

export default FolderOpen;
