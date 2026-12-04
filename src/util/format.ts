/** Formats a duration in milliseconds as `ms`, `s` or `min`. */
export function formatMillis(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

/** Formats a count with thousands separators. */
export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return value.toLocaleString("en-US");
}

/** Joins class names, skipping falsy values. */
export const cn = (...classes: Array<string | false | null | undefined>): string =>
  classes.filter(Boolean).join(" ");

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Sort direction used by the query table helpers. */
export enum SortOrder {
  Asc = "asc",
  Desc = "desc",
}

/** Tone of a metric badge: how worrying a number is. */
export type MetricPillTone = "neutral" | "positive" | "warning" | "critical";
