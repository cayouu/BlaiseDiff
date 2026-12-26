/** Finds the commits that the user looks for, among those that Git lists. */
import type { Commit, Lines, Search } from '../protocol.ts';

/** A word that may be the start of a hash, as the list shows them. */
const HASH_START = /^[0-9a-f]{4,}$/;

const isAscii = (text: string) => !/[^\0-\x7f]/.test(text);

/** What two texts are compared by: neither the case nor the accents matter. */
function simplify(text: string): string {
  const lower = text.toLowerCase();
  return isAscii(lower) ? lower : lower.normalize('NFD').replace(/\p{M}/gu, '');
}

/** What the user looks for, or nothing when it does not leave any commit out. */
export function clean(search: Search | undefined): Search | undefined {
  // The text stays as the user typed it: the page compares it with what its field shows.
  const { text = '' } = search ?? {};
  const author = search?.author === '' ? undefined : search?.author;
  const path = search?.path === '' ? undefined : search?.path;
  // Lines are those of a file, and the first one is line 1.
  const { lines } = search ?? {};
  const hasLines = path !== undefined && lines !== undefined && isRange(lines);
  const isEmpty = text.trim() === '' && author === undefined && path === undefined;
  return isEmpty ? undefined : { text, author, path, lines: hasLines ? lines : undefined };
}

const isRange = ({ from, to }: Lines) => from >= 1 && to >= from;

/**
 * Makes what tells whether a commit is one of those that the user looks for. Each word of the text
 * must be in the message of the commit or in the name of its author, or else start its hash.
 * `body` is what the message says after its subject. Git finds by itself what changed a file or
 * some of its lines.
 */
export function createMatcher({ text, author }: Search): (commit: Commit, body: string) => boolean {
  const words = simplify(text).split(/\s+/).filter(Boolean);
  return (commit, body) => {
    if (author !== undefined && commit.author !== author) return false;
    if (words.length === 0) return true;
    const content = simplify(`${commit.subject}\n${body}\n${commit.author}`);
    return words.every(
      (word) => content.includes(word) || (HASH_START.test(word) && commit.hash.startsWith(word)),
    );
  };
}
