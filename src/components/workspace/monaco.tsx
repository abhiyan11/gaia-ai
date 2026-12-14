"use client";

import dynamic from "next/dynamic";
import { useTheme } from "next-themes";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * Monaco (the editor inside VS Code), loaded in the browser only.
 *
 * `ssr: false` keeps it out of the server render: Monaco needs `window`.
 * @monaco-editor/react fetches Monaco's files from the jsDelivr CDN the
 * first time the editor opens (its default, no bundler setup needed).
 * See SANDBOX.md for notes on self-hosting it later.
 */

function EditorLoading() {
  return (
    <div className="h-full p-3" aria-label="Loading editor">
      <Skeleton className="h-full w-full" />
    </div>
  );
}

export const MonacoEditor = dynamic(() => import("@monaco-editor/react").then((m) => m.Editor), {
  ssr: false,
  loading: EditorLoading,
});

export const MonacoDiffEditor = dynamic(() => import("@monaco-editor/react").then((m) => m.DiffEditor), {
  ssr: false,
  loading: EditorLoading,
});

/** Monaco's built-in theme matching Gaia's light/dark theme. */
export function useMonacoTheme(): "vs" | "vs-dark" {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === "dark" ? "vs-dark" : "vs";
}

/** Shared editor options: calm defaults that suit a beginner. */
export const EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 13,
  fontFamily: "var(--font-jetbrains), ui-monospace, monospace",
  scrollBeyondLastLine: false,
  automaticLayout: true,
  tabSize: 2,
  wordWrap: "on" as const,
  renderWhitespace: "selection" as const,
};
