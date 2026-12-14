/**
 * Continuing a reply on another provider
 * --------------------------------------
 * When a provider fails halfway through a reply, the next provider gets the
 * text written so far and is asked to carry on from there. Models don't
 * always obey: some repeat the last sentence, some start the whole answer
 * again. ContinuationDeduper watches the start of the new text and drops
 * whatever was already written, so the user never reads it twice.
 *
 * Pure code, unit tested.
 */

/** Sent as the user turn after the partial assistant text. */
export const CONTINUE_PROMPT =
  "Your previous reply was cut off because of a connection problem. Continue it exactly where it stops, " +
  "starting with the next word. Do not repeat anything already written, do not restart, and do not mention the interruption.";

export interface DeduperOptions {
  /** How much new text to collect before deciding (characters). */
  lookahead?: number;
  /** Shortest repeated piece we treat as a real repeat, not a coincidence. */
  minOverlap?: number;
}

type Mode = "probe" | "skip" | "pass";

export class ContinuationDeduper {
  private readonly previous: string;
  private readonly lookahead: number;
  private readonly minOverlap: number;
  private mode: Mode;
  private buffer = "";
  /** In skip mode: how far into `previous` the repeated text has reached. */
  private skipIndex = 0;

  constructor(previous: string, options: DeduperOptions = {}) {
    this.previous = previous;
    this.lookahead = options.lookahead ?? 160;
    this.minOverlap = options.minOverlap ?? 12;
    // Nothing written before means nothing to dedupe.
    this.mode = previous.trim() ? "probe" : "pass";
  }

  /** Feed the next piece of the new provider's text; returns what is safe to show. */
  push(delta: string): string {
    if (this.mode === "pass") return delta;
    if (this.mode === "skip") return this.skip(delta);

    this.buffer += delta;
    return this.decide(false);
  }

  /** Call when the new stream ends; returns any text still held back. */
  flush(): string {
    if (this.mode === "probe") return this.decide(true);
    return "";
  }

  private decide(final: boolean): string {
    const buffer = this.buffer;
    const lead = buffer.length - buffer.trimStart().length;
    const trimmed = buffer.slice(lead);
    const prev = this.previous.trimStart();
    const prevLead = this.previous.length - prev.length;

    // 1. The model restarted the whole answer: the new text so far is the
    //    beginning of the old text. Keep watching until it either covers
    //    enough to be sure, or stops matching.
    if (trimmed.length > 0 && prev.startsWith(trimmed)) {
      if (trimmed.length >= Math.min(this.lookahead, prev.length) && trimmed.length >= this.minOverlap) {
        this.mode = "skip";
        this.skipIndex = prevLead + trimmed.length;
        this.buffer = "";
        if (this.skipIndex >= this.previous.length) this.mode = "pass";
        return "";
      }
      if (!final) return "";
      // Stream ended while still matching: it was only a repeat.
      if (trimmed.length >= this.minOverlap) {
        this.mode = "pass";
        this.buffer = "";
        return "";
      }
    }

    if (!final && buffer.length < this.lookahead) return "";

    // 2. The model repeated the end of the old text: drop the longest piece
    //    where the old text's ending equals the new text's beginning.
    const maxK = Math.min(this.previous.length, trimmed.length);
    let overlap = 0;
    for (let k = maxK; k >= this.minOverlap; k--) {
      if (this.previous.endsWith(trimmed.slice(0, k))) {
        overlap = k;
        break;
      }
    }

    this.mode = "pass";
    this.buffer = "";
    return overlap > 0 ? trimmed.slice(overlap) : buffer;
  }

  private skip(delta: string): string {
    let i = 0;
    while (i < delta.length && this.skipIndex < this.previous.length && delta[i] === this.previous[this.skipIndex]) {
      i++;
      this.skipIndex++;
    }
    if (i < delta.length || this.skipIndex >= this.previous.length) this.mode = "pass";
    return delta.slice(i);
  }
}

/** Convenience for tests and non-streaming use: dedupe a whole continuation at once. */
export function dedupeContinuation(previous: string, continuation: string, options?: DeduperOptions): string {
  const deduper = new ContinuationDeduper(previous, options);
  return deduper.push(continuation) + deduper.flush();
}
