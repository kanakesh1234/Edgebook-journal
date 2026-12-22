/* Daily Note icons — reuses Edgebook's stroke icon set and adds matching 1.8px stroke icons. */
import type { SVGProps } from "react";
export {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartLineIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  LockIcon,
  PencilIcon,
  ShieldIcon,
  XIcon,
} from "@/components/ui/icons";

type P = SVGProps<SVGSVGElement>;

function Svg({ children, ...props }: P) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      width="1em"
      height="1em"
      aria-hidden
      {...props}
    >
      {children}
    </svg>
  );
}

/* ---------------- Top Rail & General Icons ---------------- */

export const SunriseIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3v4" />
    <path d="m4.93 10.93 1.41 1.41" />
    <path d="M2 18h20" />
    <path d="m19.07 10.93-1.41 1.41" />
    <path d="M16 18a4 4 0 0 0-8 0" />
    <path d="m8 6 4-3 4 3" />
  </Svg>
);

export const MapIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20Z" />
    <path d="M9 4v13.5" />
    <path d="M15 6.5V20" />
  </Svg>
);

export const HeartIcon = (p: P) => (
  <Svg {...p}>
    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
  </Svg>
);

export const CalendarWeekIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="5" width="18" height="16" rx="2.5" />
    <path d="M16 3v4" />
    <path d="M8 3v4" />
    <path d="M3 10h18" />
  </Svg>
);

/** Calm horizon icon for no-trade days. */
export const CalmHorizonIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 15c2.2-1.8 4.4-1.8 6.6 0s4.4 1.8 6.6 0c1.6-1.3 3.2-1.6 4.8-.9" />
    <path d="M3 19c2.2-1.5 4.4-1.5 6.6 0s4.4 1.5 6.6 0c1.6-1.1 3.2-1.3 4.8-.7" />
    <circle cx="12" cy="8.5" r="3" />
  </Svg>
);

export const ChevronDownIcon = (p: P) => (
  <Svg {...p}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);

export const PlusIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </Svg>
);

/* ---------------- Ready: 5 Face Icons (Calm -> Charged) ---------------- */

export const FaceCalmIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9.5" />
    <path d="M8 10.5c.6-.7 1.4-.7 2 0" />
    <path d="M14 10.5c.6-.7 1.4-.7 2 0" />
    <path d="M8.5 14.5c1 1.3 2.2 2 3.5 2s2.5-.7 3.5-2" />
  </Svg>
);

export const FaceSteadyIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9.5" />
    <circle cx="9" cy="10" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="15" cy="10" r="0.8" fill="currentColor" stroke="none" />
    <path d="M9 14.8c.9.9 1.9 1.3 3 1.3s2.1-.4 3-1.3" />
  </Svg>
);

export const FaceAlertIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9.5" />
    <circle cx="9" cy="10" r="1" fill="currentColor" stroke="none" />
    <circle cx="15" cy="10" r="1" fill="currentColor" stroke="none" />
    <path d="M9 15h6" />
  </Svg>
);

export const FaceTenseIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9.5" />
    <path d="m7.8 9 2.4 1" />
    <path d="m16.2 9-2.4 1" />
    <circle cx="9" cy="11.4" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="15" cy="11.4" r="0.8" fill="currentColor" stroke="none" />
    <path d="M9 16c1-.9 2-1.3 3-1.3s2 .4 3 1.3" />
  </Svg>
);

export const FaceChargedIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9.5" />
    <path d="m7.5 8.5 2.8 1.5" />
    <path d="m16.5 8.5-2.8 1.5" />
    <circle cx="9" cy="11.6" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="15" cy="11.6" r="0.9" fill="currentColor" stroke="none" />
    <path d="M8.5 16.2 10.2 15l1.8 1.2 1.8-1.2 1.7 1.2" />
  </Svg>
);

/* ---------------- Plan Row Icons ---------------- */

export const ArrowUpIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 19V5" />
    <path d="m6 11 6-6 6 6" />
  </Svg>
);

export const ArrowDownIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 5v14" />
    <path d="m6 13 6 6 6-6" />
  </Svg>
);

export const MinusIcon = (p: P) => (
  <Svg {...p}>
    <path d="M5 12h14" />
  </Svg>
);

export const SmtIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3 16 8 11l4 3 9-8" />
    <path d="M3 20 8 15l4 2 9-5" strokeDasharray="2.5 2.5" />
  </Svg>
);

export const LiquidityIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3.5C9.5 7 6.5 10.4 6.5 14a5.5 5.5 0 0 0 11 0c0-3.6-3-7-5.5-10.5Z" />
  </Svg>
);

export const PdArrayIcon = (p: P) => (
  <Svg {...p}>
    <rect x="4" y="5" width="16" height="5" rx="1.5" />
    <rect x="4" y="14" width="16" height="5" rx="1.5" />
  </Svg>
);

/* ---------------- Mind Emotion Icons ---------------- */

export const TargetIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </Svg>
);

export const SparkIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3v3" />
    <path d="M12 18v3" />
    <path d="M3 12h3" />
    <path d="M18 12h3" />
    <path d="m5.6 5.6 2.1 2.1" />
    <path d="m16.3 16.3 2.1 2.1" />
    <path d="m18.4 5.6-2.1 2.1" />
    <path d="m7.7 16.3-2.1 2.1" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

export const WaveIcon = (p: P) => (
  <Svg {...p}>
    <path d="M2 12c2-3 4-3 6 0s4 3 6 0 4-3 6 0" />
    <path d="M2 17c2-3 4-3 6 0s4 3 6 0 4-3 6 0" />
  </Svg>
);

export const FlameIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3c.5 3.5-2.5 5.5-2.5 8.5 0 1.6 1.1 2.5 2.5 2.5s2.5-.9 2.5-2.5c0-1-.4-1.8-.9-2.5 2.4 1.3 3.9 3.6 3.9 6.3a5.5 5.5 0 1 1-11 0c0-3.4 2.5-6.2 5.5-12.3Z" />
  </Svg>
);

export const ClockIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);

export const BoltIcon = (p: P) => (
  <Svg {...p}>
    <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
  </Svg>
);

export const MoonIcon = (p: P) => (
  <Svg {...p}>
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
  </Svg>
);

/* ---------------- Mistakes & Missed Setup Icons ---------------- */

export const PauseCircleIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M10 9v6" />
    <path d="M14 9v6" />
  </Svg>
);

export const SwitchIcon = (p: P) => (
  <Svg {...p}>
    <path d="M16 3h5v5" />
    <path d="M4 20 21 3" />
    <path d="M21 16v5h-5" />
    <path d="m15 15 6 6" />
    <path d="m4 4 5 5" />
  </Svg>
);

export const LogOutIcon = (p: P) => (
  <Svg {...p}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="m16 17 5-5-5-5" />
    <path d="M21 12H9" />
  </Svg>
);

export const SlidersIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 21v-7" />
    <path d="M4 10V3" />
    <path d="M12 21v-9" />
    <path d="M12 8V3" />
    <path d="M20 21v-5" />
    <path d="M20 12V3" />
    <path d="M2 14h4" />
    <path d="M10 8h4" />
    <path d="M18 16h4" />
  </Svg>
);

export const RepeatIcon = (p: P) => (
  <Svg {...p}>
    <path d="m17 2 4 4-4 4" />
    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
    <path d="m7 22-4-4 4-4" />
    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
  </Svg>
);

export const CameraIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
    <circle cx="12" cy="13" r="3.5" />
  </Svg>
);

export const LinkIcon = (p: P) => (
  <Svg {...p}>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </Svg>
);
