/**
 * Build phases, shown on the dashboard so you can see where the project is.
 * Update CURRENT_PHASE when a phase is finished and verified.
 */
export const CURRENT_PHASE = 7;

export const PHASES = [
  { number: 1, title: "Foundation", detail: "App shell, sidebar, themes, design system" },
  { number: 2, title: "Accounts and database", detail: "Supabase sign-in, projects, saved chats" },
  { number: 3, title: "AI chat", detail: "NVIDIA NIM, streaming replies, model picker" },
  { number: 4, title: "Routing", detail: "Groq, Gemini, OpenRouter, fallback, usage" },
  { number: 5, title: "Coding workspace", detail: "Monaco editor, file tree, AI edits, diffs" },
  { number: 6, title: "Project memory", detail: "Summaries, retrieval, cross-model continuity" },
  { number: 7, title: "Deployment", detail: "Production build, security checks, hosting" },
] as const;
