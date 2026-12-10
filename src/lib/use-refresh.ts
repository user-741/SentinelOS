"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * Reloads the page's data and resolves once the new data is on screen, so a button can stay
 * busy until the change is visible instead of looking finished while the old data still shows.
 */
export function useRefresh() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const waiters = useRef<(() => void)[]>([]);
  useEffect(() => {
    if (pending) return;
    const done = waiters.current;
    waiters.current = [];
    done.forEach((f) => f());
  }, [pending]);
  const refresh = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiters.current.push(resolve);
        setTimeout(resolve, 15_000); // never leave a button stuck if the refresh is lost
        start(() => router.refresh());
      }),
    [router],
  );
  return { refresh, refreshing: pending };
}
