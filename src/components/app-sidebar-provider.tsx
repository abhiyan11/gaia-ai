"use client";

import { useState, useSyncExternalStore } from "react";

import { SidebarProvider } from "@/components/ui/sidebar";

const subscribe = () => () => {};

/**
 * Remembers whether the desktop sidebar was collapsed.
 *
 * The sidebar saves its state in a cookie named "sidebar_state". We read it
 * here, in the browser, instead of on the server. Reading cookies on the
 * server would make every page wait for the request before showing
 * anything; this way the page shell is pre-built and loads instantly.
 */
export function AppSidebarProvider({ children }: { children: React.ReactNode }) {
  const savedOpen = useSyncExternalStore(
    subscribe,
    () => !document.cookie.split("; ").includes("sidebar_state=false"),
    () => true, // On the server, assume open.
  );
  // null = the user hasn't toggled it in this visit yet, so use the saved value.
  const [userOpen, setUserOpen] = useState<boolean | null>(null);

  return (
    <SidebarProvider open={userOpen ?? savedOpen} onOpenChange={setUserOpen}>
      {children}
    </SidebarProvider>
  );
}
