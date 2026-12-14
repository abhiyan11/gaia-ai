# Running code safely: today's preview and a future sandbox

## The rule

Gaia never runs AI-generated (or user-written) project code on its own
server. The server only stores text in `project_files` and calls AI
providers. Anything that *executes* happens somewhere isolated.

## What exists now: the in-browser preview

`src/lib/workspace/preview.ts` + `src/components/workspace/preview-pane.tsx`

| File type | How it is shown |
| --- | --- |
| `.md` | Rendered by `react-markdown` with **no raw HTML** (so no `<script>`), images shown as alt text (no tracking pixels), links open in a new tab with `noopener`. |
| `.html` | Run in `<iframe sandbox="allow-scripts" srcdoc=…>`. Linked project CSS/JS (`<link rel=stylesheet href="x.css">`, `<script src="x.js">`) are inlined from the project. |
| `.css` | A sample page styled by the stylesheet, in the same iframe. |
| `.js` | The script runs in the same iframe; `console.log` output is listed on the page. |

Why this is safe enough for a preview:

1. **Opaque origin.** `sandbox="allow-scripts"` *without* `allow-same-origin`
   gives the iframe a unique "null" origin. Its scripts cannot read Gaia's
   cookies, `localStorage`, or DOM, and requests it makes carry no Gaia
   session. No `allow-forms`, `allow-popups` or `allow-top-navigation`, so it
   can't submit forms, open windows or navigate Gaia away.
2. **No network.** A `Content-Security-Policy` meta tag is injected before
   anything else in the document: `default-src 'none'` plus inline
   scripts/styles and `data:`/`blob:` images. `fetch`, external scripts,
   CDNs and images from the internet are blocked. (A page's own CSP can
   only tighten this, since all policies apply.) One gap CSP can't close:
   a script can still navigate *the iframe itself* to another URL
   (`location = …`), which could carry data out in the URL. The only data
   inside the iframe is the previewed file and its linked files (never
   Gaia's cookies or other projects), so the risk is limited to that
   code's own contents.
3. **Client-only.** The document is a string built in the browser; nothing
   is sent to or executed on the server.

Limits (by design): no npm packages, no bundling (JSX/TypeScript don't
run), no server code (Node, Python), no network calls from the preview.

## Next step: an isolated sandbox for real projects

To run things like `npm install && npm run dev` or Python scripts, the code
must run in a throwaway machine that is not Gaia's server. Options that fit
a free-tier, beginner-friendly project:

| Option | Where code runs | Free tier (check current limits) | Fit |
| --- | --- | --- | --- |
| **WebContainers** (StackBlitz `@webcontainer/api`) | In the user's own browser tab (WASM Node.js) | Free for open-source/personal prototypes; commercial use needs a licence | Best first step: no server cost, Node + npm, dev server preview in an iframe. Needs cross-origin isolation headers (`COOP`/`COEP`) on the workspace page. Node only. |
| **E2B** sandboxes | Firecracker micro-VMs in E2B's cloud | Hobby tier with free credits | Any language, real Linux, API from a Route Handler. Keys stay server-side. |
| **CodeSandbox SDK** | microVMs in CodeSandbox's cloud | Free tier with limited VM hours | Full dev environments, forkable snapshots. |
| **Pyodide** | Python compiled to WASM in the browser | Free (open source) | Python-only, no native packages; good for teaching scripts. |

### Suggested design (WebContainers first)

1. A new client component `src/components/workspace/run-pane.tsx`, loaded
   only when the user clicks **Run** (explicit consent, never automatic).
2. Mount the project's files (read through the existing Server Actions)
   into the WebContainer file system; run `npm install` and the `dev`
   script; show the terminal output; show the dev server URL in an iframe.
3. Serve the workspace route with `Cross-Origin-Embedder-Policy: require-corp`
   and `Cross-Origin-Opener-Policy: same-origin` (needed for
   SharedArrayBuffer). Do it only for `/workspace/*` in `next.config.ts`
   (owned by Main) because COEP can break third-party embeds elsewhere.
4. Show a clear notice: code runs in your browser tab, can use your network
   connection, and stops when you close the tab.
5. Never pass Gaia's session or API keys into the container.

For server-side languages later, add a Route Handler that creates an E2B
sandbox per run with a short timeout, uploads the files, runs one command,
streams stdout/stderr back, and destroys the sandbox. The E2B key lives in
`process.env` in a `server-only` module; per-user rate limits apply.

## Self-hosting Monaco (optional)

`@monaco-editor/react` loads Monaco from the jsDelivr CDN the first time
the editor opens. To serve it from Gaia instead, call
`loader.config({ monaco })` with the installed `monaco-editor` package and
set up its web workers (`self.MonacoEnvironment.getWorker`) for TypeScript,
JSON, CSS and HTML. That needs a production build test, so it is left for
the deployment phase.
