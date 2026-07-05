import React from "react";

type DiffFileProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const DiffFile = ({
  className = "",
  width = 12,
  height = 12,
  color = "currentColor",
  ...props
}: DiffFileProps) => {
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
      <rect x="3" y="2.5" width="10" height="11" rx="1.2" stroke={color} strokeWidth="1.2" />
      <path d="M5.2 6h5.6M5.2 8.5h5.6M5.2 11h3.8" stroke={color} strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
};

export default DiffFile;
