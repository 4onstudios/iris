import React from "react";

type DiffMovesProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const DiffMoves = ({
  className = "",
  width = 12,
  height = 12,
  color = "currentColor",
  ...props
}: DiffMovesProps) => {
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
        d="M2 5h8.2L8.8 3.6l.85-.85L12.5 5.6 9.65 8.45 8.8 7.6 10.2 6.2H2V5zm12 6H5.8l1.4 1.4-.85.85L3.5 10.4l2.85-2.85.85.85-1.4 1.4H14V11z"
        fill={color}
      />
    </svg>
  );
};

export default DiffMoves;
