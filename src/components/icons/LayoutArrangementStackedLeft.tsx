import React from "react";

type LayoutArrangementStackedLeftProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
  isActive?: boolean;
};

const LayoutArrangementStackedLeft = ({
  className = "",
  width = 16,
  height = 16,
  color = "currentColor",
  isActive = false,
  ...props
}: LayoutArrangementStackedLeftProps) => {
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox="0 0 16 16"
      fill={color}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M2.5 2H4.5C5.32843 2 6 2.67157 6 3.5V12.5C6 13.3284 5.32843 14 4.5 14H2.5C1.67157 14 1 13.3284 1 12.5V3.5C1 2.67157 1.67157 2 2.5 2ZM6.5 2H8.5C9.32843 2 10 2.67157 10 3.5V12.5C10 13.3284 9.32843 14 8.5 14H6.5C5.67157 14 5 13.3284 5 12.5V3.5C5 2.67157 5.67157 2 6.5 2ZM10.5 2H13.5C13.7761 2 14 2.22386 14 2.5V13.5C14 13.7761 13.7761 14 13.5 14H10.5C10.2239 14 10 13.7761 10 13.5V2.5C10 2.22386 10.2239 2 10.5 2Z"
        fill="none"
        stroke={color}
        strokeWidth={1.2}
        strokeOpacity={isActive ? 0.64 : 0.78}
        strokeLinejoin="round"
      />
      {isActive ? (
        <path
          d="M2.5 2H4.5C5.32843 2 6 2.67157 6 3.5V12.5C6 13.3284 5.32843 14 4.5 14H2.5C1.67157 14 1 13.3284 1 12.5V3.5C1 2.67157 1.67157 2 2.5 2ZM6.5 2H8.5C9.32843 2 10 2.67157 10 3.5V12.5C10 13.3284 9.32843 14 8.5 14H6.5C5.67157 14 5 13.3284 5 12.5V3.5C5 2.67157 5.67157 2 6.5 2ZM10.5 2H13.5C13.7761 2 14 2.22386 14 2.5V13.5C14 13.7761 13.7761 14 13.5 14H10.5C10.2239 14 10 13.7761 10 13.5V2.5C10 2.22386 10.2239 2 10.5 2Z"
          fill={color}
          fillOpacity={0.3}
        />
      ) : null}
    </svg>
  );
};

export default LayoutArrangementStackedLeft;
