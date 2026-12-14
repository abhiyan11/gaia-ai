"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

/**
 * Wraps the app so every component can read and change the theme.
 *
 * - attribute="class": adds class="dark" to <html> in dark mode, which
 *   switches the CSS variables in globals.css.
 * - defaultTheme="system": follows the operating system until the user
 *   picks a theme. The choice is saved in localStorage.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
