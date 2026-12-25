import { access, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Repository } from '../protocol.ts';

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
  return traces[found.indexOf(true)]?.[1];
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
