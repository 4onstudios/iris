import React from "react";

type DiffCollapseProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const DiffCollapse = ({
  className = "",
  width = 12,
  height = 12,
  color = "currentColor",
  ...props
}: DiffCollapseProps) => {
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
        d="M8 2l2.25 2.25-.9.9L8.75 4.55V11.4l.6-.6.9.9L8 14l-2.25-2.3.9-.9.6.6V4.55l-.6.6-.9-.9L8 2z"
        fill={color}
      />
    </svg>
  );
};

export default DiffCollapse;
