# Parallel build contract

Three Claude sessions build Gaia AI at the same time **in this one folder**
(there is no git yet, so nothing isolates their edits). This file says who owns
what. Touch only the files you own. If you need a change in a file you don't
own, message its owner instead of editing it.

## Owners

| Session | Phases | Owns |
| --- | --- | --- |
| **Main** (coordinator) | 2, 7, integration | `src/proxy.ts`, `src/lib/supabase/**`, `src/lib/auth/**`, `src/lib/data/projects.ts`, `src/lib/database.types.ts`, `supabase/migrations/20261214000000_initial_schema.sql`, `scripts/test-db.mjs`, `src/app/layout.tsx`, `src/app/(auth)/**`, `src/app/auth/**`, `src/app/setup/**`, `src/app/(app)/layout.tsx`, `src/app/(app)/page.tsx`, `src/app/(app)/projects/**`, `src/app/(app)/settings/**`, `src/components/app-sidebar.tsx`, `src/components/user-menu.tsx`, `src/components/app-header.tsx`, `src/components/page-shell.tsx`, `src/config/**`, `package.json`, `next.config.ts`, `README.md`, `.env.example` |
| **AI engine** | 3, 4, 6 | `src/lib/ai/**`, `src/lib/memory/**`, `src/lib/data/conversations.ts`, `src/lib/data/messages.ts`, `src/app/api/chat/**`, `src/app/(app)/chat/**`, `src/app/(app)/models/**`, `src/components/chat/**`, `src/components/chat-composer.tsx`, `src/components/strata-chain.tsx`, `src/components/memory/**`, `src/components/usage/**` |
| **Workspace** | 5 | `src/lib/workspace/**`, `src/app/api/workspace/**`, `src/app/(app)/workspace/**`, `src/components/workspace/**` |

Shared and read-only for everyone except Main: `src/components/ui/**`
(shadcn), `src/lib/utils.ts`, `src/app/globals.css`.

## Rules for every session

1. **No `npm install`.** Every package is already installed (`ai` v7,
   `@ai-sdk/openai-compatible`, `@ai-sdk/google`, `@ai-sdk/groq`,
   `@openrouter/ai-sdk-provider`, `react-markdown`, `remark-gfm`,
   `rehype-highlight`, `highlight.js`, `@monaco-editor/react`,
   `monaco-editor`, `diff`, `zod` v4, `vitest`). Need another one? Message
   Main.
2. **No `npm run build`** (two builds in one `.next` folder collide). Verify
   with `npm run typecheck`, `npx eslint <your paths>`, `npm test` (Vitest,
   files named `src/**/*.test.ts`), and `npm run test:db`.
3. **Database changes:** don't edit the existing migration or
   `database.types.ts`. Add a new migration file with your own prefix
   (AI engine: `20261214100000_*.sql`, Workspace: `20261214200000_*.sql`),
   put extra types in your own files, run `npm run test:db`, and tell Main.
4. **This Next.js is v16** with Cache Components on: anything that reads
   cookies, the user or the database must sit inside `<Suspense>`. Read
   `node_modules/next/dist/docs/` before using an API you're unsure of.
   `ai` is v7: read its docs in `node_modules/ai` rather than trusting memory.
5. **Auth:** call `requireUser()` from `@/lib/auth/session` at the start of
   every Server Action, Route Handler and data function. Use
   `createSupabaseServerClient()` from `@/lib/supabase/server` (acts as the
   user, so Row Level Security applies). Never use a service-role key.
6. **Secrets:** API keys only from `process.env` on the server, in files
   that `import "server-only"`. Never read, print or edit `.env.local`.
7. **No fake functionality, no mock AI replies.** If something can't work
   without a key or a database, show a clear setup message instead.
8. **Never claim a test passed without running it.** There are no real API
   keys or Supabase project on this machine yet, so say plainly what could
   not be tested end to end.
9. The user is a beginner: short comments explaining *why*, plain-English
   error messages, consistent with the existing design (tokens in
   `globals.css`, `PageShell`/`Panel`/`EmptyState` in
   `src/components/page-shell.tsx`, `type-chisel` for page headings).
10. **Progress file:** keep `.build-status/<session>.json` current (see
    below). A Claude mod reads it to show build progress.

## Progress file format

`.build-status/main.json`, `.build-status/ai-engine.json`,
`.build-status/workspace.json`, each written only by its session:

```json
{
  "session": "ai-engine",
  "updatedAt": "2026-12-14T12:00:00Z",
  "phases": [
    { "number": 3, "title": "AI chat", "status": "in_progress", "note": "Streaming route done; UI next" }
  ]
}
```

`status` is one of `todo`, `in_progress`, `done`, `blocked`.

## Interfaces between sessions

- **Conversations and messages** (AI engine owns): `listRecentConversations`
  and `listProjectConversations` in `src/lib/data/conversations.ts` are used
  by Main's sidebar and project pages. Keep those two signatures.
- **AI routing** (AI engine owns): Workspace's coding agent streams through
  the AI engine's fallback router, so a provider switch works there too. The
  AI engine exports, from `src/lib/ai/router.ts`, a server-only function
  that takes `{ userId, conversationId, projectId, system, messages, tools,
  maxSteps, routing, abortSignal }` and returns something the route can turn
  into a streaming `Response`. The two sessions agree the exact shape by
  message; the AI engine documents it at the top of `router.ts`.
- **Project context** (AI engine owns, Phase 6): Workspace stores files in
  `project_files`; the AI engine's context builder reads them from there.
- **Project page slots** (Main owns the page): AI engine provides
  `src/components/memory/project-memory-panel.tsx`, Workspace provides a link
  target `/workspace/[projectId]`. Main embeds them.
