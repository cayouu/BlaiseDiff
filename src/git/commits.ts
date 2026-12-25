import { parseDifferences, type Difference } from '../core/comparison.ts';
import { DETAILS_FORMAT, parseDetails } from '../core/history.ts';
import type { CommitDetails } from '../protocol.ts';
import type { Git } from './run.ts';

/** Reads what the history does not tell of a commit. */
export async function readDetails(
  git: Git,
  commit: string,
  signal: AbortSignal,
): Promise<CommitDetails> {
  const output = await git(
    [
      ...['-c', 'log.showSignature=false'],
      ...['log', '--max-count=1', `--format=${DETAILS_FORMAT}`, '--encoding=UTF-8', commit],
    ],
    { signal },
  );
  return parseDetails(String(output));
}

/** Finds the files that differ between two commits. Without `before`, all those of `after`. */
export async function compare(
  git: Git,
  before: string | undefined,
  after: string,
  signal?: AbortSignal,
): Promise<Difference[]> {
  const commits = before === undefined ? ['--root', '--no-commit-id', after] : [before, after];
  const output = await git(
    ['diff-tree', '-r', '--find-renames', '--raw', '--numstat', '-z', ...commits],
    { signal },
  );
  return parseDifferences(String(output));
}
