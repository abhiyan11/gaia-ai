"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Copies text to the clipboard and shows a tick for a moment. */
export function CopyButton({
  text,
  label = "Copy",
  showLabel = false,
  className,
}: {
  text: string | (() => string);
  label?: string;
  showLabel?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can be blocked (http, permissions); nothing else to do.
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size={showLabel ? "xs" : "icon-xs"}
      onClick={copy}
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      className={cn("text-muted-foreground hover:text-foreground", className)}
    >
      {copied ? <Check /> : <Copy />}
      {showLabel ? <span>{copied ? "Copied" : label}</span> : null}
    </Button>
  );
}
