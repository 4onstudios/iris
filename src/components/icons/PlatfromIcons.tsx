import React from "react";

type IconProps = React.SVGProps<SVGSVGElement> & {
    className?: string;
    width?: number | string;
    height?: number | string;
    color?: string;
};

export const AppleIcon = ({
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
            d="M16.365 1.43c0 1.14-.462 2.257-1.13 3.058-.75.892-1.99 1.583-3.02 1.583-.13 0-.26-.02-.36-.033-.014-.11-.033-.24-.033-.372 0-1.1.53-2.24 1.19-2.98.75-.84 2.04-1.475 3.1-1.53.02.09.03.19.03.274zm4.263 16.11c-.44 1.01-.652 1.46-1.22 2.36-.79 1.25-1.9 2.81-3.29 2.82-1.23.02-1.55-.8-3.22-.79-1.67.01-2.02.81-3.25.79-1.39-.02-2.44-1.42-3.23-2.67-2.22-3.5-2.45-7.61-1.08-9.8.97-1.55 2.5-2.46 3.93-2.46 1.46 0 2.38.8 3.59.8 1.17 0 1.89-.8 3.59-.8 1.28 0 2.63.7 3.59 1.9-3.16 1.73-2.65 6.24.6 7.86z"
            fill={color}
        />
    </svg>
);

export const WindowsIcon = ({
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
            d="M3 5.5L10.5 4.4V11.5H3V5.5ZM11.5 4.26L21 3V11.5H11.5V4.26ZM3 12.5H10.5V19.6L3 18.5V12.5ZM11.5 12.5H21V21L11.5 19.74V12.5Z"
            fill={color}
        />
    </svg>
);

export const LinuxIcon = ({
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
            d="M12 2c-1.5 0-2.5 1.2-2.5 3 0 1.1.3 1.9.3 2.9 0 .7-.3 1.2-.8 1.9-.7.9-1.7 2-1.7 3.7 0 1.4.7 2.6 1.7 3.4-.1.4-.3.8-.3 1.3 0 1.2 1 2.1 2.3 2.1.6 0 1.1-.2 1.5-.5.4.3.9.5 1.5.5 1.3 0 2.3-.9 2.3-2.1 0-.5-.2-.9-.3-1.3 1-.8 1.7-2 1.7-3.4 0-1.7-1-2.8-1.7-3.7-.5-.7-.8-1.2-.8-1.9 0-1 .3-1.8.3-2.9 0-1.8-1-3-2.5-3z"
            fill={color}
        />
    </svg>
);