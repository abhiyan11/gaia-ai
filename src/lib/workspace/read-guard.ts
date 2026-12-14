import { contentFingerprint } from "./hash";

/**
 * "Read before you edit" guard for the AI coding agent.
 *
 * One ReadTracker lives for one agent run (one request to the agent
 * route). `read_file` records what the model saw; `propose_edit` asks the
 * tracker whether the model has read the file in THIS run and whether the
 * file is still the same as when it was read. That way the AI can't
 * propose changes to a file it never looked at, or to a stale copy.
 */
export class ReadTracker {
  private readonly seen = new Map<string, string>();

  /** Remember that the model has seen `content` for `path`. */
  recordRead(path: string, content: string): void {
    this.seen.set(path, contentFingerprint(content));
  }

  hasRead(path: string): boolean {
    return this.seen.has(path);
  }

  /**
   * May the model edit `path`, whose current content is `currentContent`?
   * Returns null when allowed, or a message telling the model what to do.
   */
  checkCanEdit(path: string, currentContent: string): string | null {
    const fingerprint = this.seen.get(path);
    if (fingerprint === undefined) {
      return `You have not read “${path}” in this run. Call read_file on it first, then propose the edit.`;
    }
    if (fingerprint !== contentFingerprint(currentContent)) {
      return `“${path}” changed after you read it. Call read_file again and base the edit on the new content.`;
    }
    return null;
  }

  /** Paths read so far, for the agent's run summary. */
  readPaths(): string[] {
    return [...this.seen.keys()];
  }
}
