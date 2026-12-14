/**
 * Applies an AI's search-and-replace edits to a file's text.
 *
 * Why search/replace instead of "here is the whole new file"? Models are
 * much better at quoting the few lines they want to change than at
 * re-typing a long file without dropping something. Every `oldText` must
 * appear EXACTLY ONCE, so an edit can never land in the wrong place; if it
 * is missing or ambiguous the whole edit is rejected and the model is told
 * why, so it can read the file again and retry.
 */

export interface TextEdit {
  /** Exact text to find, including indentation. */
  oldText: string;
  /** Replacement text ("" deletes oldText). */
  newText: string;
}

export type ApplyEditsResult =
  | { ok: true; content: string }
  | { ok: false; error: string };

/** Count non-overlapping occurrences of `needle` in `haystack`. */
export function countOccurrences(haystack: string, needle: string): number {
  if (needle.length === 0) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index === -1) return count;
    count++;
    from = index + needle.length;
  }
}

/**
 * Apply edits in order, each to the result of the previous one.
 * Line endings are normalised to "\n" for matching (Windows files saved
 * with "\r\n" would otherwise never match what the model quotes), and the
 * file's original line ending style is restored afterwards.
 */
export function applyEdits(original: string, edits: readonly TextEdit[]): ApplyEditsResult {
  if (edits.length === 0) return { ok: false, error: "No edits were given." };

  const usesCrlf = original.includes("\r\n");
  let content = usesCrlf ? original.replace(/\r\n/g, "\n") : original;

  for (const [index, edit] of edits.entries()) {
    const label = `Edit ${index + 1}`;
    const oldText = edit.oldText.replace(/\r\n/g, "\n");
    const newText = edit.newText.replace(/\r\n/g, "\n");

    if (oldText.length === 0) {
      return { ok: false, error: `${label}: oldText is empty. Quote the exact lines to replace.` };
    }
    if (oldText === newText) {
      return { ok: false, error: `${label}: oldText and newText are identical, so nothing would change.` };
    }
    const count = countOccurrences(content, oldText);
    if (count === 0) {
      return {
        ok: false,
        error: `${label}: oldText was not found. Read the file again and quote it exactly, including spaces and indentation.`,
      };
    }
    if (count > 1) {
      return {
        ok: false,
        error: `${label}: oldText appears ${count} times. Include more surrounding lines so it matches exactly once.`,
      };
    }
    // Function replacer: a plain string would treat "$&" etc. specially.
    content = content.replace(oldText, () => newText);
  }

  return { ok: true, content: usesCrlf ? content.replace(/\n/g, "\r\n") : content };
}
