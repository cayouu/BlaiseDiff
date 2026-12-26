/** How the user moves the current branch to another commit. */
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { WORKING_TREE } from '../protocol.ts';
import { ask, shorten } from './actions.ts';
import { describeHead } from './changes.ts';
import { compare, countLost } from './commits.ts';
import type { GitRepository } from './gitExtension.ts';
import type { Tools } from './replay.ts';
import type { Git } from './run.ts';

/** What becomes of the files, from what loses the least to what loses the most. */
const modes = ['soft', 'mixed', 'hard'] as const;

/** Moves the current branch to a commit, or HEAD itself when it is detached. */
export async function reset(
  repository: GitRepository,
  { git, write, t }: Tools,
  commit: string,
): Promise<void> {
  const { branch, commit: head = '' } = describeHead(repository);
  const names = { name: branch ?? shorten(head), commit: shorten(commit) };
  const choices = modes.map((mode) => ({ label: t(`reset.${mode}`), mode }));
  const placeHolder = t('reset.question', names);
  const chosen = await vscode.window.showQuickPick(choices, { placeHolder });
  if (!chosen) return;

  if (chosen.mode === 'hard') {
    const ref = branch === undefined ? 'HEAD' : `refs/heads/${branch}`;
    const [files, commits] = await Promise.all([
      findLostFiles(git, repository.rootUri.fsPath, commit),
      countLost(git, ref, commit),
    ]);
    const losses = [
      ...(files.size > 0 ? [t('reset.files', { count: files.size })] : []),
      ...(commits > 0 ? [t('reset.commits', { count: commits })] : []),
    ];
    const detail = losses.length > 0 ? losses.join('\n\n') : t('reset.noLoss');
    const answer = await ask(t('reset.hardQuestion', names), detail, t('reset.confirm'));
    if (answer === undefined) return;
  }
  await write(['reset', '--quiet', `--${chosen.mode}`, commit, '--']);
}

/** The files whose changes would be lost if they became those of a commit. */
async function findLostFiles(git: Git, root: string, commit: string): Promise<ReadonlySet<string>> {
  const changed = (await compare(git, 'HEAD', WORKING_TREE)).filter(
    ({ file }) => file.status !== 'untracked',
  );
  // Git also writes over the files that it does not follow, ignored or not, without a word.
  const args = ['diff-index', '--cached', '--diff-filter=D', '--name-only', '-z', commit, '--'];
  const untracked = String(await git(args))
    .split('\0')
    .filter(Boolean);
  const isThere = await Promise.all(
    untracked.map((path) =>
      access(join(root, path)).then(
        () => true,
        () => false,
      ),
    ),
  );
  return new Set([
    ...changed.map(({ file }) => file.path),
    ...untracked.filter((_, index) => isThere[index]),
  ]);
}
