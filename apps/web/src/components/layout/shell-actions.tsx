"use client";

import { createContext, useContext, useEffect } from "react";

/*
 * Topbar actions slot for the AppShell (§4.1 "right-side contextual
 * actions slot").
 *
 * Mechanism: the route-group layout that owns the AppShell keeps
 * `useState<React.ReactNode>` for the current actions, provides the (stable)
 * setter via `ShellActionsSetterContext`, and passes the state through to
 * `<AppShell actions={…}>`. Any client component rendered inside a page can
 * then lift a node into the topbar by rendering
 * `<ShellActions>…</ShellActions>`; the node registers on mount/update and
 * clears on unmount, so it never outlives its page.
 *
 * Outside a provider (unit tests, standalone rendering) `ShellActions`
 * degrades gracefully by rendering its children in place.
 */

export const ShellActionsSetterContext = createContext<
  ((node: React.ReactNode) => void) | null
>(null);

/** Lifts `children` into the AppShell topbar; renders them in place when no shell is present. */
export function ShellActions({ children }: { children: React.ReactNode }) {
  const setActions = useContext(ShellActionsSetterContext);

  useEffect(() => {
    if (!setActions) return;
    setActions(children);
    return () => setActions(null);
  }, [setActions, children]);

  if (!setActions) return <>{children}</>;
  return null;
}
