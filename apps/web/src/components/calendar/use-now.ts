"use client";

import { useEffect, useState } from "react";

import { bakuDateKey, isoToBakuMinutes } from "./time";

export interface NowBaku {
  /** Today's Baku calendar date key (`yyyy-MM-dd`). */
  dateKey: string;
  /** Baku wall-clock minutes-from-midnight. */
  minutes: number;
}

/**
 * The current Baku wall-clock moment, re-read every 30s (drives the saffron
 * now-line, §3). `null` until mounted: the value is client-clock-dependent,
 * so rendering it during SSR would hydrate against a different minute.
 */
export function useNowBaku(): NowBaku | null {
  const [now, setNow] = useState<NowBaku | null>(null);

  useEffect(() => {
    const read = () => {
      const date = new Date();
      setNow({ dateKey: bakuDateKey(date), minutes: isoToBakuMinutes(date.toISOString()) });
    };
    read();
    const id = setInterval(read, 30_000);
    return () => clearInterval(id);
  }, []);

  return now;
}
