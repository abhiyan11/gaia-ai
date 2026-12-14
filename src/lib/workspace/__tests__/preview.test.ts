import { describe, expect, it } from "vitest";

import { buildPreviewDocument, linkedProjectPaths, PREVIEW_CSP, resolveProjectLink } from "../preview";

const files: Record<string, string> = {
  "site/style.css": "body { color: red; }",
  "site/js/app.js": "console.log('</script>');",
  "shared.css": "p { margin: 0 }",
};
const lookup = (path: string) => files[path];

describe("resolveProjectLink", () => {
  it("resolves relative and root links", () => {
    expect(resolveProjectLink("site/index.html", "style.css")).toBe("site/style.css");
    expect(resolveProjectLink("site/index.html", "./js/app.js?v=1")).toBe("site/js/app.js");
    expect(resolveProjectLink("site/index.html", "../shared.css")).toBe("shared.css");
    expect(resolveProjectLink("site/index.html", "/shared.css")).toBe("shared.css");
  });

  it("ignores external links and escapes above the root", () => {
    expect(resolveProjectLink("index.html", "https://cdn.example.com/x.js")).toBeNull();
    expect(resolveProjectLink("index.html", "//cdn.example.com/x.js")).toBeNull();
    expect(resolveProjectLink("index.html", "data:text/css,x")).toBeNull();
    expect(resolveProjectLink("index.html", "../../etc/passwd")).toBeNull();
  });
});

describe("buildPreviewDocument", () => {
  const html =
    '<html><head><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="https://x.com/a.css"></head>' +
    '<body><script src="js/app.js"></script></body></html>';

  it("injects the CSP right after <head>", () => {
    const doc = buildPreviewDocument("html", "site/index.html", html, lookup);
    expect(doc.startsWith(`<html><head><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`)).toBe(true);
  });

  it("inlines project CSS and JS and keeps external links (blocked by CSP)", () => {
    const doc = buildPreviewDocument("html", "site/index.html", html, lookup);
    expect(doc).toContain('<style data-from="site/style.css">body { color: red; }</style>');
    expect(doc).toContain("https://x.com/a.css");
    // The script's own "</script>" must not close the inline tag early.
    expect(doc).toContain("console.log('<\\/script>');");
    expect(doc).not.toContain('src="js/app.js"');
  });

  it("adds a CSP even when the page has no head", () => {
    expect(buildPreviewDocument("html", "a.html", "<p>hi</p>", lookup)).toMatch(/^<meta http-equiv="Content-Security-Policy"/);
    expect(buildPreviewDocument("html", "a.html", "<html><body></body></html>", lookup)).toContain(
      "<html><head><meta http-equiv",
    );
  });

  it("blocks all network access in the policy", () => {
    expect(PREVIEW_CSP).toContain("default-src 'none'");
    expect(PREVIEW_CSP).not.toMatch(/connect-src|https?:/);
  });

  it("builds CSS and JS previews with the CSP", () => {
    expect(buildPreviewDocument("css", "a.css", "p{}", lookup)).toContain("Content-Security-Policy");
    expect(buildPreviewDocument("javascript", "a.js", "console.log(1)", lookup)).toContain("console.log(1)");
  });

  it("lists linked project files", () => {
    expect(linkedProjectPaths(html, "site/index.html").sort()).toEqual(["site/js/app.js", "site/style.css"]);
  });
});
