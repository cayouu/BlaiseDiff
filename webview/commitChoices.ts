import type { Repository } from '../src/protocol.ts';

/** A button that makes a commit. */
export interface CommitChoice {
  label: 'commit.staged' | 'commit.all' | 'commit.wording';
  /** Whether every file is staged first. */
  all: boolean;
  /** How many files go in the commit. */
  count: number;
}

/** The commits that make sense now, the most natural one first. */
export function findChoices(
  { groups: { staged, unstaged, untracked }, operation }: Repository,
  amend: boolean,
): CommitChoice[] {
  const choices: CommitChoice[] = [];
  const others = [...unstaged, ...untracked];

  // Even without any change left, a commit is what ends a merge.
  if (staged.length > 0 || operation === 'merge') {
    choices.push({ label: 'commit.staged', all: false, count: staged.length });
  } else if (amend) {
    choices.push({ label: 'commit.wording', all: false, count: 0 });
  }
  if (others.length > 0) {
    const files = new Set([...staged, ...others].map(({ path }) => path));
    choices.push({ label: 'commit.all', all: true, count: files.size });
  }
  return choices;
}

/** Why Git cannot put the changes aside, whatever they are. */
export function findStashObstacle({ commit, groups, operation }: Repository) {
  if (groups.conflicts.length > 0) return 'stash.conflicts';
  // Git would forget the merge.
  if (operation !== undefined) return 'operation.first';
  // Git needs a commit to go back to.
  if (commit === undefined) return 'stash.noCommit';
  return undefined;
}
