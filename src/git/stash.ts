import { copyFile, rm, stat, utimes } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readStashes } from './commits.ts';
import type { Git } from './run.ts';

interface Files {
  /** The paths to put aside, relative to the repository, with the old one of a renamed file. */
  paths: readonly string[];
  /** Whether some of them are untracked. */
  hasUntracked: boolean;
}

/**
 * Puts everything aside. Without `includeUntracked`, the untracked files stay. Returns whether there
 * was something to put aside. The Git extension only does it since VS Code 1.108.
 */
export async function stashAll(
  write: Git,
  includeUntracked: boolean,
  message: string,
): Promise<boolean> {
  return addsStash(write, () => write(pushStash(includeUntracked, message)));
}

/**
 * Puts some files aside, with what they have staged, and leaves the others as they are. Returns
 * whether there was something to put aside. `write` runs Git at the root of the repository.
 *
 * `git stash push` alone would also take what is staged in the other files, which could not come
 * back while they still have it, and it does not find a file whose deletion is staged. Git
 * therefore works on a copy of the index, which has neither.
 */
export async function stashPaths(
  write: Git,
  root: string,
  { paths, hasUntracked }: Files,
  message: string,
): Promise<boolean> {
  const chosen = new Set(paths);
  const staged = await readStaged(write);
  const unwanted = staged.filter(({ path, isDeleted }) => isDeleted || !chosen.has(path));

  const [name] = String(await write(['rev-parse', '--git-path', 'index'])).split('\n');
  const index = resolve(root, name ?? '');
  const copy = `${index}.blaisediff`;
  const isDone = await addsStash(write, async () => {
    try {
      await copyIndex(index, copy);
      const variables = { GIT_INDEX_FILE: copy };
      if (unwanted.length > 0) {
        await runOn(
          unwanted.map(({ path }) => path),
          UNSTAGE,
          write,
          variables,
        );
      }
      await runOn(paths, pushStash(hasUntracked, message), write, variables);
    } finally {
      await rm(copy, { force: true });
    }
  });
  if (!isDone) return false;
  // The files are back to the last commit, but Git only knows it in its copy of the index.
  await runOn(paths, UNSTAGE, write);
  return true;
}

/**
 * Git looks inside a file that is as recent as the index, since its date and its size may not tell
 * that it changed. Outside Windows, a copy is more recent: it takes the date of the index, or
 * Git would miss a change made just after the file was staged.
 */
async function copyIndex(index: string, copy: string): Promise<void> {
  await copyFile(index, copy);
  // Never rounded up: Git only looks inside more files when the index is older.
  const seconds = Math.floor((await stat(index)).mtimeMs / 1000);
  await utimes(copy, seconds, seconds);
}

/** Without a message, Git names the commit that the changes were on. */
const pushStash = (includeUntracked: boolean, message: string): string[] => [
  ...['stash', 'push', '--quiet'],
  ...(includeUntracked ? ['--include-untracked'] : []),
  ...(message === '' ? [] : [`--message=${message}`]),
];

/** Returns whether there is a new stash after some work: Git does not fail when there is none. */
async function addsStash(git: Git, work: () => Promise<unknown>): Promise<boolean> {
  const [previous] = await readStashes(git);
  await work();
  const [last] = await readStashes(git);
  return last?.hash !== previous?.hash;
}

/** The paths that have something staged. A renamed file has two: the old one is deleted. */
async function readStaged(git: Git): Promise<{ path: string; isDeleted: boolean }[]> {
  const output = await git([
    'diff-index',
    '--cached',
    '--name-status',
    '--no-renames',
    '-z',
    'HEAD',
  ]);
  const fields = String(output).split('\0');
  return fields.flatMap((path, index) =>
    index % 2 === 0 ? [] : [{ path, isDeleted: fields[index - 1] === 'D' }],
  );
}

const UNSTAGE = ['reset', '--quiet'];

/** Runs a command on files: they may be too many for a command line, and have any name. */
async function runOn(
  paths: readonly string[],
  command: readonly string[],
  write: Git,
  variables?: Readonly<Record<string, string>>,
): Promise<void> {
  const args = ['--literal-pathspecs', ...command, '--pathspec-from-file=-', '--pathspec-file-nul'];
  await write(args, { input: paths.join('\0'), variables });
}
