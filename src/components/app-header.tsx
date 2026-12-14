"use client";

import { Suspense } from "react";

import { CurrentPath } from "@/components/app-sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { MAIN_NAV, isActivePath } from "@/config/navigation";

function sectionTitle(pathname: string): string {
  if (pathname === "/chat" || pathname.startsWith("/chat/")) return "Chat";
  return MAIN_NAV.find((item) => isActivePath(pathname, item.href))?.title ?? "Gaia AI";
}

/**
 * Thin top bar inside the main area: sidebar toggle, current section name,
 * and the theme switch.
 */
export function AppHeader() {
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur sm:px-4">
      <SidebarTrigger aria-label="Toggle sidebar" />
      <Separator orientation="vertical" className="mx-1 h-5!" />
      <span className="truncate text-sm font-medium text-muted-foreground">
        <Suspense fallback="Gaia AI">
          <CurrentPath>{(pathname) => sectionTitle(pathname)}</CurrentPath>
        </Suspense>
      </span>
      <div className="ml-auto flex items-center gap-1">
        <ThemeToggle />
      </div>
    </header>
  );
}
