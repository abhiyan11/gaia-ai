/**
 * Keyword extraction for finding relevant memory and files.
 * Simple and free: lowercase words minus common filler words.
 * Pure code, unit tested.
 */

const STOPWORDS = new Set(
  (
    "a about above after again against all am an and any are as at be because been before being below between both but by " +
    "can could did do does doing down during each few for from further had has have having he her here hers herself him " +
    "himself his how i if in into is it its itself just let me more most my myself no nor not now of off on once only or " +
    "other our ours ourselves out over own same she should so some such than that the their theirs them themselves then " +
    "there these they this those through to too under until up very was we were what when where which while who whom why " +
    "will with would you your yours yourself yourselves please thanks thank hi hello hey ok okay yes yeah also get got make " +
    "made want need like use using used one two way thing things something anything help tell show give write add new can't " +
    "don't it's i'm that's what's"
  ).split(/\s+/),
);

export interface QueryTerms {
  /** Plain words, most frequent first. */
  keywords: string[];
  /** File-like mentions such as "page.tsx" or "src/app/page.tsx". */
  mentions: string[];
}

/** Things that look like a file name or path: contain a dot-extension or a slash. */
const MENTION = /(?:[A-Za-z0-9_\-]+\/)*[A-Za-z0-9_\-]+\.[A-Za-z0-9]{1,8}\b|(?:[A-Za-z0-9_\-]+\/)+[A-Za-z0-9_\-]+/g;

export function extractQueryTerms(text: string, maxKeywords = 8): QueryTerms {
  const mentions = Array.from(new Set((text.match(MENTION) ?? []).map((m) => m.toLowerCase())))
    // A sentence ending like "done.Next" is not a file; require a sensible extension or a slash.
    .filter((m) => m.includes("/") || /\.[a-z][a-z0-9]{0,7}$/.test(m))
    .slice(0, 8);

  const counts = new Map<string, number>();
  for (const word of text.toLowerCase().match(/[a-z][a-z0-9_]{2,}/g) ?? []) {
    if (STOPWORDS.has(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const keywords = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, maxKeywords)
    .map(([word]) => word);

  return { keywords, mentions };
}
