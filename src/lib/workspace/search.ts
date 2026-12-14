/**
 * Plain-text search across project files, used by the AI's `search_files`
 * tool. Pure and synchronous so it is easy to test; the caller loads the
 * files (already filtered by Row Level Security) and passes them in.
 *
 * Deliberately literal (no regular expressions from the model): a
 * model-written regex could be slow enough to hang the server ("ReDoS").
 */

export interface SearchableFile {
  path: string;
  content: string;
}

export interface SearchMatch {
  path: string;
  /** 1-based line number, the way editors show it. */
  line: number;
  /** The matching line, trimmed and shortened to keep tool output small. */
  text: string;
}

export interface SearchOptions {
  caseSensitive?: boolean;
  /** Only search paths starting with this folder or path prefix. */
  pathPrefix?: string;
  maxResults?: number;
}

export interface SearchResult {
  matches: SearchMatch[];
  /** True when there were more matches than maxResults. */
  truncated: boolean;
  filesSearched: number;
}

const MAX_LINE_PREVIEW = 200;

export function searchFiles(
  files: readonly SearchableFile[],
  query: string,
  options: SearchOptions = {},
): SearchResult {
  const { caseSensitive = false, pathPrefix = "", maxResults = 50 } = options;
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches: SearchMatch[] = [];
  let truncated = false;
  let filesSearched = 0;

  if (needle.length === 0) return { matches, truncated, filesSearched };

  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  outer: for (const file of sorted) {
    if (pathPrefix && !file.path.startsWith(pathPrefix)) continue;
    filesSearched++;

    // A match in the file name counts too (line 0 = "the path itself").
    const pathHaystack = caseSensitive ? file.path : file.path.toLowerCase();
    if (pathHaystack.includes(needle)) {
      if (matches.length >= maxResults) {
        truncated = true;
        break;
      }
      matches.push({ path: file.path, line: 0, text: "(file name matches)" });
    }

    const lines = file.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const haystack = caseSensitive ? lines[i] : lines[i].toLowerCase();
      if (!haystack.includes(needle)) continue;
      if (matches.length >= maxResults) {
        truncated = true;
        break outer;
      }
      const trimmed = lines[i].trim();
      matches.push({
        path: file.path,
        line: i + 1,
        text: trimmed.length > MAX_LINE_PREVIEW ? `${trimmed.slice(0, MAX_LINE_PREVIEW)}…` : trimmed,
      });
    }
  }

  return { matches, truncated, filesSearched };
}
