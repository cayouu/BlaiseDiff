import { findOrigin, parseBlame, type BlamedLines } from '../core/blame.ts';
import { isHash } from '../core/checks.ts';
import type { Lines } from '../protocol.ts';
import type { Git } from './run.ts';

/** Git writes the names of the files as they are, and what it says of the commits in UTF-8. */
const blame = ['-c', 'core.quotePath=false', 'blame', '--incremental', '--encoding=UTF-8'];

/** Git only takes a full hash as a commit here: any other text could be one of its options. */
function checked(commit: string): string {
  if (!isHash(commit)) throw new Error('Git blames only on the full hash of a commit.');
  return commit;
}

/**
 * Finds the commit that last changed each line of a file, as a commit has it. `path` is relative
 * to the repository. What Git answers for a commit never changes; it fails when the commit does
 * not have the file. Slow for a long file with many commits: seconds.
 */
export async function readBlame(
  git: Git,
  path: string,
  commit: string,
  signal?: AbortSignal,
): Promise<BlamedLines[]> {
  const output = await git([...blame, checked(commit), '--', path], { signal });
  return parseBlame(String(output));
}

/**
 * Tells the lines of a file that a commit already has, the current one or one of its ancestors,
 * from those that came since. The file is as it is on the disk, or in `contents`: what an editor
 * did not save. Git blames on the commit the lines that it has, with their place there, and stops:
 * it is fast. The other lines have no commit, or the one of a merge that is not over.
 */
export function readChanges(
  git: Git,
  path: string,
  commit: string,
  contents: string | undefined,
  signal?: AbortSignal,
): Promise<BlamedLines[]> {
  return readSince(git, path, commit, contents, [], signal);
}

/**
 * Finds where a commit, the current one or one of its ancestors, has some lines of a file as it is
 * on the disk or in `contents`: other lines may have come before them since then. Returns the path
 * of the file in that commit and its lines, or nothing when the commit has none of them.
 */
export async function findLines(
  git: Git,
  path: string,
  { from, to, commit }: Lines,
  contents: string | undefined,
  signal?: AbortSignal,
): Promise<{ path: string; lines: Lines } | undefined> {
  const groups = await readSince(git, path, commit, contents, [`-L${from},${to}`], signal);
  const origin = findOrigin(groups, commit);
  return (
    origin && {
      path: origin.path ?? path,
      lines: { from: origin.from, to: origin.to, commit },
    }
  );
}

async function readSince(
  git: Git,
  path: string,
  commit: string,
  contents: string | undefined,
  options: string[],
  signal: AbortSignal | undefined,
): Promise<BlamedLines[]> {
  // With `contents`, Git reads the file there and not on the disk.
  const source = contents === undefined ? [] : ['--contents', '-'];
  const output = await git([...blame, ...options, ...source, `^${checked(commit)}`, '--', path], {
    input: contents,
    signal,
  });
  return parseBlame(String(output));
}
