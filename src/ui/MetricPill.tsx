"use client";

import type { MetricPillTone } from "../util/format";
import { cn } from "../util/format";

const TONE_CLASS: Record<MetricPillTone, string> = {
  neutral: "border-border bg-muted/60 text-foreground",
  positive: "border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300",
  warning: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  critical: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
};

export interface MetricPillProps {
  label: string;
  /** Shown as a native tooltip: what the number means. */
  explanation?: string;
  tone?: MetricPillTone;
}

/** A small rounded number badge coloured by how worrying the value is. */
export const MetricPill = ({ label, explanation, tone = "neutral" }: MetricPillProps) => (
  <span
    title={explanation}
    data-tone={tone}
    className={cn(
      "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums",
      TONE_CLASS[tone]
    )}
  >
    {label}
  </span>
);
