/** What it takes to bring back a file as a commit has it, without losing what Git does not have. */
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Version } from '../core/comparison.ts';
import type { Git } from './run.ts';

/**
 * What stands where a file goes: a folder that has its name, or a file that has the name of one of
 * its folders. Git would delete it with all that it has, without a word.
 */
export async function findObstacle(root: string, path: string): Promise<string | undefined> {
  const names = path.split('/');
  for (let depth = 1; depth <= names.length; depth++) {
    const place = names.slice(0, depth).join('/');
    const found = await findOnDisk(root, place);
    if (!found) return undefined;
    // A link to a folder is not one: the file would go out of the repository.
    if (found.isDirectory() === (depth === names.length)) return place;
  }
  return undefined;
}

/** Whether the file on the disk is already the same as in a commit. */
export async function isAlready(git: Git, root: string, version: Version): Promise<boolean> {
  const { path, hash, mode } = version;
  const file = await findOnDisk(root, path);
  // Git reads a name on each line, unless it starts with a quote.
  if (!file?.isFile() || /^"|\n/.test(path)) return false;
  const isProgram = (file.mode & 0o100) !== 0;
  if (process.platform !== 'win32' && isProgram !== (mode === '100755')) return false;
  return (
    String(await git(['hash-object', '--stdin-paths'], { input: `${path}\n` })).trim() === hash
  );
}

/**
 * Whether the file on the disk has something that Git has nowhere: changes that are not staged, or
 * all of it when Git does not track it. `ignoresCase` tells whether another case is the same file.
 */
export async function hasOwnChanges(
  git: Git,
  root: string,
  path: string,
  ignoresCase: boolean,
): Promise<boolean> {
  if (!(await findOnDisk(root, path))) return false;
  const file = `:(top,literal${ignoresCase ? ',icase' : ''})${path}`;
  const all = ['--untracked-files=all', '--ignored', '--no-renames'];
  const output = await git([
    ...['--no-optional-locks', 'status', '--porcelain', '-z', ...all],
    ...['--', file],
  ]);
  // The first letter is about the index, and the second one about the disk. Two of them mean
  // something else in a conflict: with `UD`, the file may be there.
  return String(output)
    .split('\0')
    .some((entry) => entry !== '' && !/^(. |[^UD]D)/.test(entry));
}

/** Only on the disk: what is staged stays, and the user can look at the file before they stage it. */
export async function bringBack(write: Git, commit: string, path: string): Promise<void> {
  const args = ['restore', `--source=${commit}`, '--worktree', '--', path];
  await write(['--literal-pathspecs', ...args]);
}

const findOnDisk = (root: string, path: string) => lstat(join(root, path)).catch(() => undefined);
