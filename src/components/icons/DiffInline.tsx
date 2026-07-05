import React from "react";

type DiffInlineProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const DiffInline = ({
  className = "",
  width = 12,
  height = 12,
  color = "currentColor",
  ...props
}: DiffInlineProps) => {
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
      <path d="M3 4h10M3 8h10M3 12h10" stroke={color} strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
};

export default DiffInline;
