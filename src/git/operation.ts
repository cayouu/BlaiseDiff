import { access, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Repository } from '../protocol.ts';
import type { Git } from './run.ts';

type Operation = NonNullable<Repository['operation']>;

/** What Git leaves in its directory until the user finishes what it started. */
const traces = [
  ['rebase-merge', 'rebase'],
  ['rebase-apply/rebasing', 'rebase'],
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherryPick'],
  ['REVERT_HEAD', 'revert'],
] as const;

/** Tells what Git started in this repository and that the user has to finish. */
export async function findOperation(root: string): Promise<Repository['operation']> {
  const directory = await findGitDirectory(root);
  const found = await Promise.all(traces.map(([path]) => exists(join(directory, path))));
  const operation = traces[found.indexOf(true)]?.[1];
  if (operation !== undefined) return operation;
  // The user committed by themselves what Git stopped on: only the list of what follows is left.
  const [next] = await readCommands(directory);
  if (next === undefined) return undefined;
  return next.startsWith('revert') ? 'revert' : 'cherryPick';
}

/** What a cherry-pick or a revert of several commits still has to do, from where it stopped. */
async function readCommands(directory: string): Promise<string[]> {
  const content = await readFile(join(directory, 'sequencer', 'todo'), 'utf8').catch(() => '');
  return content.split('\n').filter((line) => /^(pick|revert) /.test(line));
}

/** The commit that Git stopped on, unless the user has committed it, and how many follow it. */
export async function readProgress(
  root: string,
  operation: Exclude<Operation, 'merge'>,
): Promise<{ commit: string | undefined; left: number }> {
  const directory = await findGitDirectory(root);
  const read = (path: string) => readTrace(directory, path);
  const head = { cherryPick: 'CHERRY_PICK_HEAD', rebase: 'REBASE_HEAD', revert: 'REVERT_HEAD' };
  const commit = await read(head[operation]);
  if (operation !== 'rebase') {
    return { commit, left: Math.max(0, (await readCommands(directory)).length - 1) };
  }
  const [last, next, end, done] = await Promise.all(
    ['rebase-apply/last', 'rebase-apply/next', 'rebase-merge/end', 'rebase-merge/msgnum'].map(read),
  );
  return { commit, left: Math.max(0, Number(end ?? last ?? 0) - Number(done ?? next ?? 0)) };
}

/**
 * The branch that a rebase moves, which is not the current one until the end, and the hash of the
 * commit that Git brings together with it. Both are missing for what only applies some commits.
 */
export async function readSides(
  root: string,
  operation: Operation | undefined,
): Promise<{ branch: string | undefined; other: string | undefined }> {
  const directory = await findGitDirectory(root);
  const read = async (...paths: string[]) => {
    const found = await Promise.all(paths.map((path) => readTrace(directory, path)));
    return found.find((content) => content !== undefined);
  };
  if (operation === 'merge') {
    // Git can merge several branches at once, but it stops before when they are in conflict.
    return { branch: undefined, other: (await read('MERGE_HEAD'))?.split('\n')[0] };
  }
  if (operation !== 'rebase') return { branch: undefined, other: undefined };
  const [name = '', other] = await Promise.all([
    read('rebase-merge/head-name', 'rebase-apply/head-name'),
    read('rebase-merge/onto', 'rebase-apply/onto'),
  ]);
  // Without a branch, Git writes `detached HEAD`.
  return { branch: /^refs\/heads\/(.+)$/.exec(name)?.[1], other };
}

/** What a file of the directory of Git says, if it is there. */
function readTrace(directory: string, path: string): Promise<string | undefined> {
  return readFile(join(directory, path), 'utf8').then(
    (content) => content.trim(),
    () => undefined,
  );
}

/**
 * Why Git stopped before the end of an operation: because of `conflicts`, or because the commit
 * changes `nothing`. Missing when it is a failure.
 */
export async function findStop(
  root: string,
  git: Git,
  operation: Exclude<Operation, 'merge'>,
  error: unknown,
): Promise<'conflicts' | 'nothing' | undefined> {
  const isInProgress = (await findOperation(root)) === operation;
  const unmerged = await git(['ls-files', '--unmerged', '-z']);
  if (unmerged.length > 0) return isInProgress ? 'conflicts' : undefined;
  // A rebase leaves these commits out by itself.
  if (operation === 'rebase') return undefined;
  const { commit } = await readProgress(root, operation);
  // Git gives up a revert that changes nothing, with a code that only means this or a refusal.
  const isOver = operation === 'revert' && !isInProgress && (error as { code?: number }).code === 1;
  if (commit === undefined && !isOver) return undefined;
  return (await isIndexUnchanged(git)) ? 'nothing' : undefined;
}

/** Whether nothing is staged. */
function isIndexUnchanged(git: Git): Promise<boolean> {
  return git(['diff-index', '--cached', '--quiet', 'HEAD', '--']).then(
    () => true,
    () => false,
  );
}

/** Deletes the message that Git prepared for a commit that it will not make. */
export async function forgetPreparedMessage(root: string): Promise<void> {
  await rm(join(await findGitDirectory(root), 'MERGE_MSG'), { force: true });
}

/** The message that Git prepared for the next commit, to end a merge for instance. */
export async function readPreparedMessage(root: string): Promise<string> {
  const directory = await findGitDirectory(root);
  const messages = await Promise.all(
    ['MERGE_MSG', 'SQUASH_MSG'].map(async (name) => {
      const content = await readFile(join(directory, name), 'utf8').catch(() => '');
      // Git adds comments for those who write the message in an editor.
      return content.replace(/^#.*\n?/gm, '').trim();
    }),
  );
  return messages.find((message) => message !== '') ?? '';
}

/** In a linked worktree or a submodule, `.git` is a file that gives the path of the directory. */
async function findGitDirectory(root: string): Promise<string> {
  const path = join(root, '.git');
  const link = await readFile(path, 'utf8').catch(() => '');
  const target = /^gitdir: (.+)$/m.exec(link)?.[1];
  return target === undefined ? path : resolve(root, target);
}

function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}
