import React from "react";

type StarProps = React.SVGProps<SVGSVGElement> & {
  filled?: boolean;
  size?: number | string;
  className?: string;
};

const Star = ({
  filled = true,
  size = 16,
  className = "",
  ...props
}: StarProps) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      {...props}
    >
      <polygon
        points="12 4 9.22 9.27 3 10.11 7.5 14.21 6.44 20 12 17.27 17.56 20 16.5 14.21 21 10.11 14.78 9.27 12 4"
        style={{
          fill: filled ? "currentColor" : "none",
          stroke: "currentColor",
          strokeLinecap: "round",
          strokeLinejoin: "round",
          strokeWidth: 2,
        }}
      />
    </svg>
  );
};

export default Star;
