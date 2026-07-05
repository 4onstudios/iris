import React from "react";

type DiffAutoProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const DiffAuto = ({
  className = "",
  width = 12,
  height = 12,
  color = "currentColor",
  ...props
}: DiffAutoProps) => {
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path
        d="M13.2 8a5.2 5.2 0 0 0-8.9-3.68l1.25.08-.07 1.2-3.25-.2.2-3.25 1.2.07-.08 1.2A6.4 6.4 0 0 1 14.4 8h-1.2zm-10.4 0h1.2a4 4 0 0 0 6.84 2.83l-1.24-.08.07-1.2 3.25.2-.2 3.25-1.2-.07.08-1.2A5.2 5.2 0 0 1 2.8 8z"
        fill={color}
      />
    </svg>
  );
};

export default DiffAuto;
