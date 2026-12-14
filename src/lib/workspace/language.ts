import { baseName, extensionOf } from "./paths";

/**
 * Monaco language ids by file extension. Monaco ships these languages out
 * of the box; anything unknown falls back to "plaintext".
 */
const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "json",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  less: "less",
  md: "markdown",
  mdx: "markdown",
  markdown: "markdown",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  cs: "csharp",
  php: "php",
  sql: "sql",
  sh: "shell",
  bash: "shell",
  yml: "yaml",
  yaml: "yaml",
  xml: "xml",
  svg: "xml",
  toml: "ini",
  ini: "ini",
  graphql: "graphql",
  gql: "graphql",
  swift: "swift",
  dart: "dart",
  lua: "lua",
  r: "r",
};

const LANGUAGE_BY_FILENAME: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "plaintext",
  ".env": "ini",
  ".gitignore": "plaintext",
};

/** Monaco language id for a path, e.g. "src/app/page.tsx" -> "typescript". */
export function languageFromPath(path: string): string {
  const name = baseName(path).toLowerCase();
  if (LANGUAGE_BY_FILENAME[name]) return LANGUAGE_BY_FILENAME[name];
  if (name.startsWith(".env")) return "ini";
  return LANGUAGE_BY_EXTENSION[extensionOf(path)] ?? "plaintext";
}

/** What kind of safe preview a file supports, if any. */
export type PreviewKind = "markdown" | "html" | "css" | "javascript" | null;

export function previewKindFromPath(path: string): PreviewKind {
  switch (extensionOf(path)) {
    case "md":
    case "markdown":
      return "markdown";
    case "html":
    case "htm":
      return "html";
    case "css":
      return "css";
    case "js":
    case "mjs":
      return "javascript";
    default:
      return null;
  }
}
