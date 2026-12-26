"use client";

import { MotionConfig } from "motion/react";

/** Respects OS "Reduce Motion" globally across all Framer/Motion transitions. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
