import type { Metadata, Viewport } from "next";
import { Geologica, JetBrains_Mono } from "next/font/google";

import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

// Geologica: the interface and heading typeface. We load its "SHRP"
// (sharpness) axis so headings can use the chiselled cut.
const geologica = Geologica({
  variable: "--font-geologica",
  subsets: ["latin"],
  axes: ["SHRP"],
  display: "swap",
});

// JetBrains Mono: used only for code.
const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Gaia AI",
    template: "%s · Gaia AI",
  },
  description:
    "One workspace for chat and code, shared across AI providers so switching models never loses context.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef1ec" },
    { media: "(prefers-color-scheme: dark)", color: "#131a17" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: next-themes adds the "dark" class before React
    // loads, so the server HTML and browser HTML differ on purpose here.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geologica.variable} ${jetbrains.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        <ThemeProvider>
          <TooltipProvider delayDuration={300}>
            {children}
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
