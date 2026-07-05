import React from "react";

type DiffSplitProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const DiffSplit = ({
  className = "",
  width = 12,
  height = 12,
  color = "currentColor",
  ...props
}: DiffSplitProps) => {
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
      <rect x="2" y="3" width="12" height="10" rx="1.25" stroke={color} strokeWidth="1.2" />
      <path d="M8 3.2v9.6" stroke={color} strokeWidth="1.2" />
    </svg>
  );
};

export default DiffSplit;
