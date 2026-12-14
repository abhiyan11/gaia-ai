# Gaia AI

One workspace for AI chat and coding, shared across AI providers (NVIDIA NIM,
Groq, Google Gemini, OpenRouter). Gaia owns the conversations, projects and
memory, so switching models never loses context.

**Status: Phase 1 (foundation) complete.** App shell, sidebar, dark/light
themes, design system and the provider registry are built. Chat, accounts and
AI calls come in later phases; screens that depend on them say so instead of
pretending to work.

## Requirements

- Node.js 20.9 or newer (developed on Node 24)
- npm (comes with Node)

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Useful commands

| Command             | What it does                                         |
| ------------------- | ---------------------------------------------------- |
| `npm run dev`       | Starts the development server with live reload        |
| `npm run typecheck` | Checks all TypeScript types without building          |
| `npm run lint`      | Finds common code mistakes with ESLint                 |
| `npm run build`     | Makes the optimized production build                   |
| `npm start`         | Runs the production build (after `npm run build`)      |

## Environment variables

Copy `.env.example` to `.env.local` and fill in what you have. `.env.local` is
ignored by git, so keys never reach GitHub. Restart `npm run dev` after editing.

Phase 1 needs no variables. The Model manager page shows which provider keys
are present (it never shows the keys themselves).

## Folder guide

```
src/
  app/
    layout.tsx            Root HTML: fonts, theme, tooltips, toasts
    globals.css           Design tokens: every color, font and radius
    not-found.tsx         404 page
    (app)/                Pages that share the sidebar shell (not in the URL)
      layout.tsx          Sidebar + header shell
      page.tsx            Dashboard  (/)
      chat/page.tsx       New chat   (/chat)
      projects/page.tsx   Projects   (/projects)
      workspace/page.tsx  Coding workspace (/workspace)
      models/page.tsx     Model manager (/models)
      settings/page.tsx   Settings   (/settings)
  components/
    ui/                   shadcn/ui building blocks (button, sidebar, menus…)
    app-sidebar.tsx       Main navigation
    app-header.tsx        Top bar with sidebar toggle and theme switch
    strata-chain.tsx      Provider fallback order ("rock layers")
    …
  config/
    navigation.ts         Sidebar links: add a page here to list it
    roadmap.ts            Build phases shown on the dashboard
  lib/ai/
    providers.ts          Provider registry (public info only, no keys)
    provider-status.ts    Server-only: checks which keys are set
```

## Hosting (free tier)

Planned target: **Vercel Hobby** (free, made by the Next.js team). Note that
the Hobby plan is for personal, non-commercial use, and serverless functions
have a maximum run time. Phase 7 covers deployment step by step.
