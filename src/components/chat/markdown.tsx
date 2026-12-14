"use client";

import { memo, type ComponentProps, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";

import { cn } from "@/lib/utils";

import { CopyButton } from "./copy-button";

/**
 * Renders a reply as Markdown: GitHub-style tables, task lists and
 * strikethrough (remark-gfm), and syntax-highlighted code (rehype-highlight).
 * Raw HTML in replies is NOT rendered, so a model can't inject markup.
 *
 * Highlight colours reuse the theme's own tokens, so code looks right in
 * both light and dark mode without a separate stylesheet.
 */

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node) {
    return textOf((node as { props: { children?: ReactNode } }).props.children);
  }
  return "";
}

function CodeBlock({ children, ...props }: ComponentProps<"pre">) {
  const child = Array.isArray(children) ? children[0] : children;
  const className =
    child && typeof child === "object" && "props" in child
      ? String((child as { props: { className?: string } }).props.className ?? "")
      : "";
  const language = /language-([\w-]+)/.exec(className)?.[1];

  return (
    <div className="group/code relative my-4 overflow-hidden rounded-lg border bg-muted/60">
      <div className="flex items-center justify-between border-b px-3 py-1 text-xs text-muted-foreground">
        <span className="font-mono">{language ?? "code"}</span>
        <CopyButton text={() => textOf(children).replace(/\n$/, "")} label="Copy code" />
      </div>
      <pre {...props} className="overflow-x-auto p-3 font-mono text-[0.82rem] leading-relaxed">
        {children}
      </pre>
    </div>
  );
}

const components: ComponentProps<typeof ReactMarkdown>["components"] = {
  pre: CodeBlock,
  a: ({ href, children, ...props }) => (
    <a href={href} target="_blank" rel="noreferrer noopener" {...props}>
      {children}
    </a>
  ),
  table: ({ children, ...props }) => (
    <div className="my-4 overflow-x-auto">
      <table {...props}>{children}</table>
    </div>
  ),
};

const PROSE = cn(
  "min-w-0 break-words text-[0.95rem] leading-relaxed",
  "[&_p]:my-3 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0",
  "[&_h1]:mt-6 [&_h1]:mb-3 [&_h1]:text-xl [&_h1]:font-semibold",
  "[&_h2]:mt-6 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold",
  "[&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:font-semibold",
  "[&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1",
  "[&_li>input]:mr-2 [&_.contains-task-list]:list-none [&_.contains-task-list]:pl-1",
  "[&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4",
  "[&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground",
  "[&_hr]:my-6 [&_hr]:border-border",
  "[&_table]:w-full [&_table]:border-collapse [&_table]:text-sm",
  "[&_th]:border [&_th]:bg-muted [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold",
  "[&_td]:border [&_td]:px-3 [&_td]:py-1.5",
  // Inline code (code inside pre is styled by the block).
  "[&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.85em]",
  // Syntax colours from the theme tokens.
  "[&_.hljs-keyword]:text-primary [&_.hljs-built_in]:text-primary [&_.hljs-literal]:text-primary",
  "[&_.hljs-string]:text-ochre [&_.hljs-regexp]:text-ochre [&_.hljs-template-tag]:text-ochre",
  "[&_.hljs-number]:text-chart-4 [&_.hljs-title]:text-chart-2 [&_.hljs-title.function_]:text-chart-2",
  "[&_.hljs-attr]:text-chart-3 [&_.hljs-attribute]:text-chart-3 [&_.hljs-property]:text-chart-3",
  "[&_.hljs-comment]:text-muted-foreground [&_.hljs-comment]:italic [&_.hljs-meta]:text-muted-foreground",
  "[&_.hljs-type]:text-chart-5 [&_.hljs-tag]:text-chart-2 [&_.hljs-name]:text-chart-2 [&_.hljs-variable]:text-foreground",
  "[&_.hljs-addition]:text-primary [&_.hljs-deletion]:text-destructive",
);

export const Markdown = memo(function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn(PROSE, className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: false }]]}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
