import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Palette = ({
  className = "",
  width = 24,
  height = 24,
  color = "currentColor",
  ...props
}: IconProps) => (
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
      d="M12 3C7.03 3 3 7.03 3 12s4.03 9 9 9c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.38-1.01-.23-.26-.37-.61-.37-.99 0-.83.67-1.5 1.5-1.5H16c2.76 0 5-2.24 5-5 0-4.42-4.03-8-9-8z"
      stroke={color}
      strokeWidth="1.75"
    />
    <circle cx="6.5" cy="11.5" r="1.3" stroke={color} strokeWidth="1.75" />
    <circle cx="9" cy="7.5" r="1.3" stroke={color} strokeWidth="1.75" />
    <circle cx="13" cy="6.5" r="1.3" stroke={color} strokeWidth="1.75" />
    <circle cx="17" cy="9" r="1.3" stroke={color} strokeWidth="1.75" />
  </svg>
);

export default Palette;
