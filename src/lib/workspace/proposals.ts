/**
 * AI-proposed file changes ("proposals").
 *
 * The AI never writes to `project_files` itself. Its `create_file` and
 * `propose_edit` tools return a FileProposal; the workspace keeps pending
 * proposals in the browser (per-session state), shows each as a diff, and
 * only the user's Apply click writes it, through a Server Action that
 * checks the file hasn't changed since the AI read it.
 *
 * Pending proposals are not persisted: closing the tab discards them. That
 * is deliberate for now (nothing half-approved lingers in the database);
 * see SANDBOX.md / the build notes for a persisted version later.
 */

export type ProposalKind = "create" | "edit";

export interface FileProposal {
  /** Unique id, also used as the React key. */
  id: string;
  kind: ProposalKind;
  path: string;
  /** One-line reason written by the AI, shown above the diff. */
  summary: string;
  /**
   * Fingerprint (see hash.ts) of the file content the AI based its edit
   * on. Null for a new file. Apply refuses if the file changed since.
   */
  baseFingerprint: string | null;
  /** Full proposed content of the file after the change. */
  newContent: string;
}

/** What a proposal tool returns to the browser (and, shortened, to the model). */
export type ProposalToolOutput =
  | { status: "proposed"; proposal: FileProposal }
  | { status: "rejected"; error: string };

/** Type guard for proposal tool outputs read back from the UI stream. */
export function isProposalToolOutput(value: unknown): value is ProposalToolOutput {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (v.status === "rejected") return typeof v.error === "string";
  if (v.status !== "proposed" || !v.proposal || typeof v.proposal !== "object") return false;
  const p = v.proposal as Record<string, unknown>;
  return (
    typeof p.id === "string" &&
    (p.kind === "create" || p.kind === "edit") &&
    typeof p.path === "string" &&
    typeof p.summary === "string" &&
    (p.baseFingerprint === null || typeof p.baseFingerprint === "string") &&
    typeof p.newContent === "string"
  );
}

/**
 * Add a proposal to the pending list. A newer proposal for the same path
 * replaces the older one, so the user never applies two conflicting edits.
 */
export function upsertProposal(list: readonly FileProposal[], next: FileProposal): FileProposal[] {
  if (list.some((p) => p.id === next.id)) return [...list];
  return [...list.filter((p) => p.path !== next.path), next];
}
