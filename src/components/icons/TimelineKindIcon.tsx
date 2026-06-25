/**
 * TimelineKindIcon — SVG icons for each TimelineEventKind.
 *
 * Replaces the unicode glyphs in KIND_ICON with proper SVGs that scale
 * crisply at any size and match the project's existing icon style
 * (24x24 viewBox, stroke-based, currentColor).
 */

import React from "react";
import type { TimelineEventKind } from "../components/AgentTimeline";

type IconProps = {
  width?: number | string;
  height?: number | string;
  color?: string;
  className?: string;
};

const baseProps = (width: number | string = 14, height: number | string = 14, color = "currentColor", className = "") => ({
  width,
  height,
  viewBox: "0 0 24 24",
  fill: "none",
  xmlns: "http://www.w3.org/2000/svg",
  stroke: color,
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className,
});

const ThinkingIcon = ({ width, height, color, className }: IconProps) => (
  <svg {...baseProps(width, height, color, className)}>
    <circle cx="12" cy="12" r="2.5" fill={color} stroke="none" />
    <circle cx="5" cy="6" r="1.5" fill={color} stroke="none" opacity="0.5" />
    <circle cx="19" cy="6" r="1.5" fill={color} stroke="none" opacity="0.5" />
    <circle cx="5" cy="18" r="1.5" fill={color} stroke="none" opacity="0.5" />
    <circle cx="19" cy="18" r="1.5" fill={color} stroke="none" opacity="0.5" />
  </svg>
);

const ReadIcon = ({ width, height, color, className }: IconProps) => (
  <svg {...baseProps(width, height, color, className)}>
    <path d="M4 5C4 3.9 4.9 3 6 3H13L18 8V19C18 20.1 17.1 21 16 21H6C4.9 21 4 20.1 4 19V5Z" />
    <path d="M13 3V8H18" />
    <path d="M8 13H14" />
    <path d="M8 17H12" />
  </svg>
);

const EditIcon = ({ width, height, color, className }: IconProps) => (
  <svg {...baseProps(width, height, color, className)}>
    <path d="M3 21H7L18.5 9.5C19.3284 8.67157 19.3284 7.32843 18.5 6.5L17.5 5.5C16.6716 4.67157 15.3284 4.67157 14.5 5.5L3 17V21Z" />
    <path d="M13.5 6.5L17.5 10.5" />
  </svg>
);

const CreateIcon = ({ width, height, color, className }: IconProps) => (
  <svg {...baseProps(width, height, color, className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8V16" />
    <path d="M8 12H16" />
  </svg>
);

const DeleteIcon = ({ width, height, color, className }: IconProps) => (
  <svg {...baseProps(width, height, color, className)}>
    <path d="M4 7H20" />
    <path d="M18.5 7L17.8 18.2C17.73 19.2 16.9 20 15.9 20H8.1C7.1 20 6.27 19.2 6.2 18.2L5.5 7" />
    <path d="M9 7V5C9 4.45 9.45 4 10 4H14C14.55 4 15 4.45 15 5V7" />
    <path d="M10 11V17" />
    <path d="M14 11V17" />
  </svg>
);

const SearchIcon = ({ width, height, color, className }: IconProps) => (
  <svg {...baseProps(width, height, color, className)}>
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21L16.65 16.65" />
  </svg>
);

const CommandIcon = ({ width, height, color, className }: IconProps) => (
  <svg {...baseProps(width, height, color, className)}>
    <polyline points="4 17 10 11 4 5" />
    <line x1="12" y1="19" x2="20" y2="19" />
  </svg>
);

const DiffIcon = ({ width, height, color, className }: IconProps) => (
  <svg {...baseProps(width, height, color, className)}>
    <path d="M7 3V21" strokeDasharray="2 2" />
    <path d="M17 3V21" strokeDasharray="2 2" />
    <path d="M4 8H10" />
    <path d="M14 16H20" />
  </svg>
);

const ToolIcon = ({ width, height, color, className }: IconProps) => (
  <svg {...baseProps(width, height, color, className)}>
    <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-2.5 2.5-2.5z" />
  </svg>
);

const ICON_MAP: Record<TimelineEventKind, React.FC<IconProps>> = {
  thinking: ThinkingIcon,
  read: ReadIcon,
  edit: EditIcon,
  create: CreateIcon,
  delete: DeleteIcon,
  search: SearchIcon,
  command: CommandIcon,
  diff: DiffIcon,
  tool: ToolIcon,
};

export function TimelineKindIcon({
  kind,
  width = 12,
  height = 12,
  color = "currentColor",
  className,
}: IconProps & { kind: TimelineEventKind }) {
  const Icon = ICON_MAP[kind] || ToolIcon;
  return <Icon width={width} height={height} color={color} className={className} />;
}

export default TimelineKindIcon;
