import { parentFolder } from "./paths";

/**
 * Builds the HTML document shown in the workspace's preview iframe.
 *
 * Safety model (see SANDBOX.md for the full note):
 * - The document is given to an <iframe sandbox="allow-scripts" srcdoc=…>
 *   WITHOUT allow-same-origin, so its scripts run in an opaque origin:
 *   they can't read Gaia's cookies, storage or page, and can't call
 *   Gaia's API as the user.
 * - A Content-Security-Policy <meta> is injected first, blocking every
 *   network request (no fetch, no external scripts/styles/images). Code
 *   can't phone home or load anything we didn't inline.
 * - Nothing here runs on Gaia's server: this only builds a string.
 *
 * Linked project files (`<link rel="stylesheet" href="style.css">`,
 * `<script src="app.js">`) are inlined from the project, so a small
 * multi-file site previews correctly without any network access.
 */

export const PREVIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data:; media-src data: blob:";

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;

/** Look up another project file's content (undefined = not available). */
export type FileLookup = (path: string) => string | undefined;

/**
 * Resolve a link like "./css/site.css" or "../app.js" found in `fromFile`
 * to a project path. Returns null for external URLs (http:, data:, //cdn)
 * and for links that would climb above the project root.
 */
export function resolveProjectLink(fromFile: string, href: string): string | null {
  const clean = href.trim().split(/[?#]/)[0];
  if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith("//")) return null;

  const segments = clean.startsWith("/") ? [] : parentFolder(fromFile).split("/").filter(Boolean);
  for (const part of clean.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (segments.length === 0) return null;
      segments.pop();
    } else {
      segments.push(part);
    }
  }
  return segments.length > 0 ? segments.join("/") : null;
}

/** Stop inlined code from closing its own tag early. */
function escapeClosingTag(code: string, tag: "script" | "style"): string {
  return code.replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);
}

/** Put the CSP meta tag before anything else that could load or run. */
function injectCsp(html: string): string {
  const headOpen = /<head(\s[^>]*)?>/i.exec(html);
  if (headOpen) {
    const at = headOpen.index + headOpen[0].length;
    return html.slice(0, at) + CSP_META + html.slice(at);
  }
  const htmlOpen = /<html(\s[^>]*)?>/i.exec(html);
  if (htmlOpen) {
    const at = htmlOpen.index + htmlOpen[0].length;
    return html.slice(0, at) + `<head>${CSP_META}</head>` + html.slice(at);
  }
  return CSP_META + html;
}

/** Inline linked stylesheets and scripts that exist in the project. */
export function inlineProjectAssets(html: string, entryPath: string, lookup: FileLookup): string {
  const withStyles = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const path = href ? resolveProjectLink(entryPath, href) : null;
    const css = path ? lookup(path) : undefined;
    return css === undefined ? tag : `<style data-from="${path}">${escapeClosingTag(css, "style")}</style>`;
  });

  return withStyles.replace(
    /<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
    (tag, before: string, src: string, after: string) => {
      const path = resolveProjectLink(entryPath, src);
      const js = path ? lookup(path) : undefined;
      if (js === undefined) return tag;
      const attrs = `${before} ${after}`.replace(/\s+/g, " ").trim();
      return `<script ${attrs} data-from="${path}">${escapeClosingTag(js, "script")}</script>`;
    },
  );
}

/** Paths of project files an HTML page links to (so the UI can load them). */
export function linkedProjectPaths(html: string, entryPath: string): string[] {
  const found = new Set<string>();
  for (const match of html.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    if (!/\brel\s*=\s*["']?stylesheet/i.test(match[0])) continue;
    const path = resolveProjectLink(entryPath, match[1]);
    if (path) found.add(path);
  }
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const path = resolveProjectLink(entryPath, match[1]);
    if (path) found.add(path);
  }
  return [...found];
}

/** A page that shows console output from a script running in the sandbox. */
function consolePage(body: string, script: string): string {
  // The console shim is ours (trusted); the user's script follows it.
  const shim = `
(function () {
  var out = document.getElementById("gaia-console");
  function show(kind, args) {
    var line = document.createElement("div");
    line.className = kind;
    line.textContent = Array.prototype.map.call(args, function (a) {
      if (typeof a === "string") return a;
      try { return JSON.stringify(a); } catch (e) { return String(a); }
    }).join(" ");
    out.appendChild(line);
  }
  ["log", "info", "warn", "error"].forEach(function (kind) {
    var original = console[kind];
    console[kind] = function () { show(kind, arguments); original.apply(console, arguments); };
  });
  window.addEventListener("error", function (e) { show("error", [e.message]); });
})();`;
  return `<!DOCTYPE html><html><head>${CSP_META}<meta charset="utf-8"><style>
body{font:13px/1.5 ui-monospace,monospace;margin:0;padding:12px;background:#fff;color:#18211d}
#gaia-console div{padding:2px 0;border-bottom:1px solid #eee;white-space:pre-wrap}
#gaia-console .warn{color:#8f6115}#gaia-console .error{color:#b4402f}
</style></head><body>${body}<div id="gaia-console"></div>
<script>${shim}</script><script>${escapeClosingTag(script, "script")}</script></body></html>`;
}

const CSS_SAMPLE = `<main class="gaia-sample">
<h1>Heading 1</h1><h2>Heading 2</h2>
<p>A paragraph with a <a href="#">link</a>, <strong>bold</strong> and <em>italic</em> text.</p>
<ul><li>List item</li><li>List item</li></ul>
<button>Button</button> <input placeholder="Input">
<div class="card">A div with class “card”</div>
</main>`;

/**
 * Build the srcdoc for a previewable file.
 * - html: the page itself, with linked project CSS/JS inlined.
 * - css: a sample page styled by the stylesheet.
 * - javascript: runs the script and lists its console output.
 */
export function buildPreviewDocument(
  kind: "html" | "css" | "javascript",
  path: string,
  content: string,
  lookup: FileLookup,
): string {
  switch (kind) {
    case "html":
      return injectCsp(inlineProjectAssets(content, path, lookup));
    case "css":
      return `<!DOCTYPE html><html><head>${CSP_META}<meta charset="utf-8"><style>${escapeClosingTag(content, "style")}</style></head><body>${CSS_SAMPLE}</body></html>`;
    case "javascript":
      return consolePage("", content);
  }
}
