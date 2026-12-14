/**
 * Building the system instructions
 * --------------------------------
 * Every provider receives exactly the same instructions and history, so
 * switching models mid-conversation never loses context. Each section has
 * its own token budget so one huge piece (say, long project instructions)
 * can't crowd out the conversation itself.
 * Pure code, unit tested.
 */

import { estimateTokens, trimToTokens } from "./budget";
import type { FileSnippet } from "./files";

export interface ContextBudget {
  /** Everything sent to the model, before its reply. */
  totalTokens: number;
  projectInstructionsTokens: number;
  summaryTokens: number;
  memoryTokens: number;
  filesTokens: number;
}

/**
 * Sized for free tiers: Groq's free plan, for example, allows around 6,000
 * to 12,000 tokens per minute on its bigger models, so one request must stay
 * well below that.
 */
export const DEFAULT_BUDGET: ContextBudget = {
  totalTokens: 6000,
  projectInstructionsTokens: 1200,
  summaryTokens: 700,
  memoryTokens: 500,
  filesTokens: 1200,
};

export const BASE_INSTRUCTIONS = [
  "You are Gaia, a helpful assistant for a developer who is still learning.",
  "Answer clearly and accurately. Prefer short explanations, then details if useful.",
  "Use Markdown: headings only when they help, lists for steps, and fenced code blocks with a language tag for code.",
  "If you are not sure about something, say so instead of guessing. Never invent API names, file contents or results.",
  "Earlier parts of this conversation may have been answered by other AI models; treat them as your own previous replies.",
].join("\n");

export interface MemoryNote {
  kind: string;
  content: string;
}

export interface InstructionParts {
  projectName?: string | null;
  projectInstructions?: string | null;
  summary?: string | null;
  memories?: MemoryNote[];
  files?: FileSnippet[];
}

function languageFor(path: string): string {
  const ext = path.split(".").at(-1)?.toLowerCase() ?? "";
  const map: Record<string, string> = { ts: "ts", tsx: "tsx", js: "js", jsx: "jsx", py: "python", md: "md", css: "css", html: "html", json: "json", sql: "sql", sh: "bash" };
  return map[ext] ?? "";
}

export function assembleInstructions(parts: InstructionParts, budget: ContextBudget = DEFAULT_BUDGET): string {
  const sections: string[] = [BASE_INSTRUCTIONS];

  if (parts.projectName) {
    let project = `## Project: ${parts.projectName}\nThis conversation belongs to this project.`;
    if (parts.projectInstructions?.trim()) {
      project += `\n\n### Project instructions (written by the user; follow them)\n${trimToTokens(
        parts.projectInstructions.trim(),
        budget.projectInstructionsTokens,
      )}`;
    }
    sections.push(project);
  }

  if (parts.summary?.trim()) {
    sections.push(
      `## Summary of the earlier conversation\n${trimToTokens(parts.summary.trim(), budget.summaryTokens)}`,
    );
  }

  if (parts.memories && parts.memories.length > 0) {
    const lines: string[] = [];
    let used = 0;
    for (const note of parts.memories) {
      const line = `- (${note.kind}) ${note.content.replace(/\s+/g, " ").trim()}`;
      const cost = estimateTokens(line);
      if (used + cost > budget.memoryTokens) break;
      lines.push(line);
      used += cost;
    }
    if (lines.length > 0) {
      sections.push(`## Project memory (notes saved from earlier chats)\n${lines.join("\n")}`);
    }
  }

  if (parts.files && parts.files.length > 0) {
    const blocks: string[] = [];
    let used = 0;
    for (const file of parts.files) {
      const block = `### ${file.path}\n\`\`\`${languageFor(file.path)}\n${file.snippet}\n\`\`\``;
      const cost = estimateTokens(block);
      if (used + cost > budget.filesTokens) break;
      blocks.push(block);
      used += cost;
    }
    if (blocks.length > 0) {
      sections.push(
        `## Relevant project files (excerpts, "…" marks skipped lines)\n${blocks.join("\n\n")}`,
      );
    }
  }

  return sections.join("\n\n");
}
