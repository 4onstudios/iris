import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
  className?: string;
  width?: number | string;
  height?: number | string;
  color?: string;
};

const Search = ({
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
        d="M10.5 3C6.36 3 3 6.36 3 10.5C3 14.64 6.36 18 10.5 18C12.23 18 13.82 17.39 15.06 16.35L19.29 20.58C19.68 20.97 20.31 20.97 20.7 20.58C21.09 20.19 21.09 19.56 20.7 19.17L16.47 14.94C17.51 13.7 18.12 12.11 18.12 10.38C18.12 6.36 14.64 3 10.5 3ZM5 10.5C5 7.46 7.46 5 10.5 5C13.54 5 16 7.46 16 10.5C16 13.54 13.54 16 10.5 16C7.46 16 5 13.54 5 10.5Z"
        fill={color}
      />
    </svg>
  );
};

export default Search;
