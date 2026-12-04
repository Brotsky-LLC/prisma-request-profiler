"use client";

import { useEffect, useState } from "react";

/**
 * Current time, refreshed on an interval — keeps relative "ago" labels live
 * without each row managing its own timer.
 */
export const useNow = (intervalMs = 10_000): number => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);

  return now;
};
