"use client";

import { RotateCw, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";
import type { PreviewKind } from "@/lib/workspace/language";
import { buildPreviewDocument, linkedProjectPaths } from "@/lib/workspace/preview";

/**
 * Safe preview of the open file, entirely in the browser:
 * - Markdown is rendered by react-markdown WITHOUT raw HTML, so a README
 *   can't inject scripts into Gaia's page.
 * - HTML / CSS / JS run in an <iframe sandbox="allow-scripts"> with no
 *   allow-same-origin and a no-network Content-Security-Policy (see
 *   src/lib/workspace/preview.ts and SANDBOX.md). Nothing runs on the server.
 */

export function PreviewPane({
  kind,
  path,
  content,
  loadFile,
}: {
  kind: Exclude<PreviewKind, null>;
  path: string;
  /** Current editor text, including unsaved changes. */
  content: string;
  /** Load another project file (for linked CSS/JS). */
  loadFile: (path: string) => Promise<string | null>;
}) {
  if (kind === "markdown") return <MarkdownPreview content={content} />;
  return <SandboxPreview kind={kind} path={path} content={content} loadFile={loadFile} />;
}

/**
 * A react-markdown component that renders `tag` with Tailwind classes.
 * react-markdown passes a `node` prop (its syntax tree); we drop it so it
 * doesn't end up as an attribute on the HTML element.
 */
function styled<T extends "h1" | "h2" | "h3" | "p" | "ul" | "ol" | "li" | "blockquote" | "pre" | "table" | "th" | "td">(
  Tag: T,
  className: string,
) {
  function Styled({ children }: { children?: React.ReactNode }) {
    const Element = Tag as React.ElementType;
    return <Element className={className}>{children}</Element>;
  }
  Styled.displayName = `Markdown.${Tag}`;
  return Styled;
}

function MarkdownPreview({ content }: { content: string }) {
  return (
    <div className="h-full overflow-auto px-6 py-5">
      <article className="workspace-markdown mx-auto max-w-3xl text-[0.95rem] leading-relaxed">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: styled("h1", "mt-2 mb-4 text-2xl font-semibold"),
            h2: styled("h2", "mt-6 mb-3 border-b pb-1 text-xl font-semibold"),
            h3: styled("h3", "mt-5 mb-2 text-lg font-semibold"),
            p: styled("p", "my-3"),
            ul: styled("ul", "my-3 list-disc pl-6"),
            ol: styled("ol", "my-3 list-decimal pl-6"),
            li: styled("li", "my-1"),
            a: ({ href, children }) => (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2">
                {children}
              </a>
            ),
            blockquote: styled("blockquote", "my-3 border-l-4 pl-4 text-muted-foreground"),
            code: ({ className, children }) => (
              <code className={`rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] ${className ?? ""}`}>{children}</code>
            ),
            pre: styled("pre", "my-3 overflow-auto rounded-lg border bg-muted/60 p-3 text-sm [&_code]:bg-transparent [&_code]:p-0"),
            table: styled("table", "my-3 w-full border-collapse text-sm"),
            th: styled("th", "border px-2 py-1 text-left font-semibold"),
            td: styled("td", "border px-2 py-1"),
            hr: () => <hr className="my-6" />,
            // Images could be tracking pixels; show the alt text instead.
            img: ({ alt }) => <span className="rounded bg-muted px-1 text-sm text-muted-foreground">[image: {alt || "no description"}]</span>,
          }}
        >
          {content}
        </ReactMarkdown>
      </article>
    </div>
  );
}

function SandboxPreview({
  kind,
  path,
  content,
  loadFile,
}: {
  kind: "html" | "css" | "javascript";
  path: string;
  content: string;
  loadFile: (path: string) => Promise<string | null>;
}) {
  // Wait for typing to pause before re-running the page.
  const [debounced, setDebounced] = useState(content);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(content), 500);
    return () => clearTimeout(timer);
  }, [content]);

  // Linked stylesheets/scripts from the project (HTML only).
  const linked = useMemo(() => (kind === "html" ? linkedProjectPaths(debounced, path) : []), [kind, debounced, path]);
  const linkedKey = linked.join("\n");
  const [assets, setAssets] = useState<Record<string, string>>({});
  const [runCount, setRunCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const wanted = linkedKey ? linkedKey.split("\n") : [];
    Promise.all(wanted.map(async (p) => [p, await loadFile(p)] as const)).then((entries) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const [p, text] of entries) if (text !== null) next[p] = text;
      setAssets(next);
    });
    return () => {
      cancelled = true;
    };
    // runCount: the Re-run button also reloads linked files.
  }, [linkedKey, loadFile, runCount]);

  const srcDoc = useMemo(
    () => buildPreviewDocument(kind, path, debounced, (p) => assets[p]),
    [kind, path, debounced, assets],
  );
  const missing = linked.filter((p) => !(p in assets));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5 text-primary" />
        <span className="truncate">
          Sandboxed preview: runs only in this browser tab, with no network access.
          {missing.length > 0 ? ` Not found in the project: ${missing.join(", ")}.` : ""}
        </span>
        <Button variant="ghost" size="xs" className="ml-auto" onClick={() => setRunCount((n) => n + 1)}>
          <RotateCw /> Re-run
        </Button>
      </div>
      <iframe
        // Changing the key re-creates the iframe, which re-runs its scripts.
        key={runCount}
        title={`Preview of ${path}`}
        srcDoc={srcDoc}
        // allow-scripts WITHOUT allow-same-origin: the page gets an opaque
        // origin and can't touch Gaia's cookies, storage or DOM.
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="min-h-0 w-full flex-1 bg-white"
      />
    </div>
  );
}
