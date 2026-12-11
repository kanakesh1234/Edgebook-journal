"use client";

import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

const base: IconProps = {
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

/** Sync / refresh icon for broker bridge */
export function IconSync(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M13 8a5 5 0 1 1-1.35-3.4" />
      <path d="M13 2.75v2.6h-2.6" />
    </svg>
  );
}

/** Trailing stop step path icon */
export function IconTrail(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M2.5 11.5h3.5l3.5-7h4" />
      <circle cx="2.5" cy="11.5" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="13.5" cy="4.5" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Minimal clock icon for hold time */
export function IconClock(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v3.2l2 1.2" />
    </svg>
  );
}

/** Minimal plus icon */
export function IconPlus(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M8 3.25v9.5M3.25 8h9.5" />
    </svg>
  );
}

/** Minimal chevron down icon */
export function IconChevron(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M4.25 6.25 8 10l3.75-3.75" />
    </svg>
  );
}

/** Minimal check icon */
export function IconCheckMark(props: IconProps) {
  return (
    <svg {...base} strokeWidth={1.9} {...props}>
      <path d="M3.25 8.5 6.5 11.75 12.75 4.75" />
    </svg>
  );
}

/** Minimal subtle warning icon */
export function IconAlert(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 5.25v3.25" />
      <circle cx="8" cy="10.85" r="0.65" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Minimal upload / CSV icon */
export function IconUpload(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M8 10.5V3.5" />
      <path d="M5 6.25 8 3.25l3 3" />
      <path d="M3 11.75v.75A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.5v-.75" />
    </svg>
  );
}
