"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import { THEME_OPTIONS } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

const subscribe = () => () => {};

/**
 * Large theme choice used on the Settings page.
 *
 * The saved theme is only known in the browser, so until the page has
 * loaded there (`mounted`), no option is shown as selected. This avoids a
 * mismatch between the server HTML and the browser.
 */
export function ThemePicker() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);

  return (
    <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
      {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
        const selected = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setTheme(value)}
            className={cn(
              "flex items-center gap-3 rounded-lg border bg-background px-4 py-3 text-left text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              selected && "border-primary ring-1 ring-primary",
            )}
          >
            <Icon className={cn("size-4", selected ? "text-primary" : "text-muted-foreground")} />
            <span className="font-medium">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
