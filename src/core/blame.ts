/** Reads what `git blame --incremental` says: the commit that last changed each line of a file. */
import { parseDate } from './history.ts';
import type { Translate } from './i18n.ts';

export interface BlamedCommit {
  hash: string;
  author: string;
  /** When the author wrote it, in seconds since 1970. */
  date: number;
  /** The first paragraph of the message, on a single line. */
  subject: string;
}

/** Lines that follow each other in a file, and that the same commit changed last. */
export interface BlamedLines {
  /** Missing when the lines are not committed yet. */
  commit: BlamedCommit | undefined;
  /** The first of them in the file, from 1. */
  start: number;
  count: number;
  /** Where the commit has them: the first one, and the path that the file had then. */
  origin: { start: number; path: string | undefined };
}

/** The hash of an object, then where its lines start in its file and in the blamed one. */
const GROUP = /^([0-9a-f]{40}|[0-9a-f]{64}) (\d+) (\d+) (\d+)$/;
/** What Git gives instead of a commit to the lines that have none yet. */
const UNCOMMITTED = /^0+$/;

export function parseBlame(output: string): BlamedLines[] {
  const commits = new Map<string, BlamedCommit>();
  const groups: BlamedLines[] = [];
  let commit: BlamedCommit | undefined;
  let lines: Omit<BlamedLines, 'commit'> | undefined;

  for (const line of output.split('\n')) {
    const [, hash, origin, start, count] = GROUP.exec(line) ?? [];
    if (hash !== undefined) {
      // Git only describes a commit the first time.
      commit = commits.get(hash) ?? { hash, author: '', date: 0, subject: '' };
      commits.set(hash, commit);
      lines = {
        start: Number(start),
        count: Number(count),
        origin: { start: Number(origin), path: undefined },
      };
      continue;
    }
    if (!commit || !lines) continue;

    const [name = ''] = line.split(' ', 1);
    const value = line.slice(name.length + 1);
    if (name === 'author') commit.author = value;
    else if (name === 'author-time') commit.date = parseDate(value);
    else if (name === 'summary') commit.subject = value;
    else if (name === 'filename') {
      // The last line of a group. Git quotes a name that has unusual characters: it is then unknown.
      lines.origin.path = value.startsWith('"') ? undefined : value;
      groups.push({ ...lines, commit: UNCOMMITTED.test(commit.hash) ? undefined : commit });
      lines = undefined;
    }
  }
  return groups;
}

/** The lines that have this one, from 1. Missing when the file has no such line. */
export function findLine(groups: readonly BlamedLines[], line: number): BlamedLines | undefined {
  return groups.find(({ start, count }) => line >= start && line < start + count);
}

/** Where the commit of some lines has one of them, which is at `line` in the blamed file. */
export function originOf({ start, origin }: BlamedLines, line: number): number {
  return origin.start + line - start;
}

/**
 * Where a commit has the lines that Git blames on it, from the first one to the last one. Missing
 * when it has none of them.
 */
export function findOrigin(
  groups: readonly BlamedLines[],
  commit: string,
): { path: string | undefined; from: number; to: number } | undefined {
  const origins = groups.filter((lines) => lines.commit?.hash === commit);
  const [first] = origins;
  if (!first) return undefined;
  return {
    path: first.origin.path,
    from: Math.min(...origins.map(({ origin }) => origin.start)),
    to: Math.max(...origins.map(({ origin, count }) => origin.start + count - 1)),
  };
}

/** How many characters of the subject of a commit the end of a line shows. */
const LONGEST_SUBJECT = 60;
/** The characters as the user sees them: a letter with its accents, or a whole emoji, is one. */
const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * What the end of a line says of the commit that last changed it. `elapsed` tells how long ago a
 * date was.
 */
export function annotate(
  commit: BlamedCommit | undefined,
  t: Translate,
  elapsed: (date: number) => string,
): string {
  if (!commit) return t('blame.uncommitted');
  const letters = Array.from(characters.segment(commit.subject), ({ segment }) => segment);
  const subject =
    letters.length > LONGEST_SUBJECT
      ? `${letters
          .slice(0, LONGEST_SUBJECT - 1)
          .join('')
          .trimEnd()}…`
      : commit.subject;
  return t('blame.line', {
    author: isolate(commit.author),
    when: elapsed(commit.date),
    subject: isolate(subject),
  });
}

/** A name or a message may read from right to left: what follows it then stays in its place. */
const isolate = (text: string) => `\u2068${text}\u2069`;
