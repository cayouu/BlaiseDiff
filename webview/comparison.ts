import { isBoolean, isHash, isShape, isString, type Checked } from '../src/core/checks.ts';
import { WORKING_TREE, type Branch, type Commit, type Repository } from '../src/protocol.ts';
import type { Gesture } from './selection.ts';

export const isComparison = isShape({
  /** Each side is the full name of a branch, the hash of a commit, or `WORKING_TREE`. */
  before: isString,
  after: isString,
  /** Whether to start from where the two sides diverged, like a pull request. */
  sinceFork: isBoolean,
});
/** What the user compares. A branch stays one, wherever it moves. */
export type Comparison = Checked<typeof isComparison>;

/** What a side is now: a hash or `WORKING_TREE`. Missing when the branch is gone. */
export function resolve(side: string, branches: readonly Branch[]): string | undefined {
  if (side === WORKING_TREE || isHash(side)) return side;
  return branches.find(({ ref }) => ref === side)?.commit;
}

/** The current branch and the one that it will be merged into. Missing before the first commit. */
export function compareWithBase(
  { branch, commit }: Repository,
  base: string | undefined,
): Comparison | undefined {
  if (commit === undefined) return undefined;
  const after = branch === undefined ? commit : `refs/heads/${branch}`;
  return { before: base ?? after, after, sinceFork: true };
}

/** The rows that the user chose in the list: hashes, or `WORKING_TREE` for the first one. */
export interface Choice {
  /** The one that stays when the user extends the selection. */
  anchor: string;
  /** The one that it is compared with, if any. */
  other: string | undefined;
}

/** The new choice after the user goes to a row. */
export function chooseRow(row: string, gesture: Gesture, { anchor, other }: Choice): Choice {
  if (gesture === 'toggle' && other !== undefined) {
    if (row === anchor) return { anchor: other, other: undefined };
    if (row === other) return { anchor, other: undefined };
  }
  if (gesture === 'only' || row === anchor) return { anchor: row, other: undefined };
  return { anchor, other: row };
}

/** Compares two rows, the oldest one first: the list goes from the most recent to the oldest. */
export function compareRows(
  one: string,
  other: string,
  commits: readonly Commit[] | undefined,
): Comparison {
  const rank = (row: string) => {
    if (row === WORKING_TREE) return -1;
    const index = commits?.findIndex(({ hash }) => hash === row) ?? -1;
    // Those that are not loaded come after the others.
    return index < 0 ? Infinity : index;
  };
  const [before, after] = rank(one) > rank(other) ? [one, other] : [other, one];
  return { before, after, sinceFork: false };
}
