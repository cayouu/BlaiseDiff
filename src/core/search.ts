/** Finds the commits that the user looks for, among those that Git lists. */
import type { Commit, Lines, Search } from '../protocol.ts';

/** What leaves no commit out. */
export const everything: Search = {
  text: '',
  author: undefined,
  path: undefined,
  lines: undefined,
  content: undefined,
  since: undefined,
  until: undefined,
};

/** A word that may be the start of a hash, as the list shows them. */
const HASH_START = /^[0-9a-f]{4,}$/;

const isAscii = (text: string) => !/[^\0-\x7f]/.test(text);

/** The accents, but not the two marks that make other letters of Japanese ones: ハ, バ and パ. */
const ACCENTS = /(?![\u3099\u309a])\p{M}/gu;

/** What two texts are compared by: neither the case, nor the accents, nor the width matter. */
function simplify(text: string): string {
  const lower = text.toLowerCase();
  return isAscii(lower) ? lower : lower.normalize('NFKD').replace(ACCENTS, '');
}

/** What the user looks for, or nothing when it does not leave any commit out. */
export function clean(search: Search | undefined): Search | undefined {
  // The text stays as the user typed it: the page compares it with what its field shows.
  const { text = '' } = search ?? {};
  const author = search?.author === '' ? undefined : search?.author;
  const path = search?.path === '' ? undefined : search?.path;
  const content = search?.content?.trim() === '' ? undefined : search?.content;
  const { lines, since, until } = search ?? {};
  // Lines are those of a file, and the first one is line 1. Git cannot look for a text in them.
  const hasLines =
    path !== undefined && content === undefined && lines !== undefined && isRange(lines);
  const isEmpty =
    text.trim() === '' && [author, path, content, since, until].every((part) => part === undefined);
  if (isEmpty) return undefined;
  return { text, author, path, lines: hasLines ? lines : undefined, content, since, until };
}

const isRange = ({ from, to }: Lines) => from >= 1 && to >= from;

/**
 * Makes what tells whether a commit is one of those that the user looks for. Each word of the text
 * must be in the message of the commit or in the name of its author, or else start its hash.
 * `body` is what the message says after its subject. Git finds by itself what changed a file, some
 * of its lines or a text.
 */
export function createMatcher({
  text,
  author,
  since = 0,
  until = Infinity,
}: Search): (commit: Commit, body: string) => boolean {
  const words = simplify(text).split(/\s+/).filter(Boolean);
  return (commit, body) => {
    if (author !== undefined && commit.author !== author) return false;
    // The date that the list shows. The one that Git goes by changes with a rebase.
    if (commit.date < since || commit.date >= until) return false;
    if (words.length === 0) return true;
    const content = simplify(`${commit.subject}\n${body}\n${commit.author}`);
    return words.every(
      (word) => content.includes(word) || (HASH_START.test(word) && commit.hash.startsWith(word)),
    );
  };
}
