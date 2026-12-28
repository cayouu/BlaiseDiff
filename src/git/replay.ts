/**
 * What applies commits again: a cherry-pick, a revert or a rebase, and how to go on when it stops.
 * The Git extension has nothing for it: BlaiseDiff writes with Git itself.
 */
import * as vscode from 'vscode';
import type { Translate } from '../core/i18n.ts';
import { ask } from './actions.ts';
import { isAncestor, readStashes } from './commits.ts';
import type { GitRepository } from './gitExtension.ts';
import { findOperation, findStop, forgetPreparedMessage } from './operation.ts';
import type { Git } from './run.ts';

/** What these actions need, besides the repository. */
export interface Tools {
  /** Reads the repository. */
  git: Git;
  /** Writes in it. */
  write: Git;
  /** Makes VS Code look at it, which `write` already does each time. */
  refresh: () => Promise<void>;
  t: Translate;
}

const commands = { cherryPick: 'cherry-pick', rebase: 'rebase', revert: 'revert' } as const;
type Replay = keyof typeof commands;

/** Applies a commit to the current branch. With another one, those between them can follow. */
export async function cherryPick(
  repository: GitRepository,
  tools: Tools,
  commit: string,
  other: string | undefined,
): Promise<void> {
  const commits = other === undefined ? [commit] : await choosePicks(tools, commit, other);
  if (!commits) return;
  // They may be too many for a command line of Windows.
  await start(repository, tools, 'cherryPick', ['--stdin'], commits.join('\n'));
}

/** Makes a commit that undoes another one. */
export async function revertCommit(
  repository: GitRepository,
  tools: Tools,
  commit: string,
): Promise<void> {
  await start(repository, tools, 'revert', [commit]);
}

/** The commits that the user means with these two, the oldest first. Missing when they give up. */
async function choosePicks(
  { git, t }: Tools,
  one: string,
  other: string,
): Promise<string[] | undefined> {
  const list = async (...args: string[]) =>
    String(await git(['rev-list', '--reverse', ...args])).match(/\S+/g) ?? [];
  // Whichever the user selected first.
  const isOrdered = await isAncestor(git, one, other);
  if (!isOrdered && !(await isAncestor(git, other, one))) return list('--no-walk', one, other);

  const [first, last] = isOrdered ? [one, other] : [other, one];
  const next = await list('--topo-order', '--ancestry-path', '--no-merges', `${first}..${last}`);
  const all = [first, ...next];
  if (all.length <= 2) return [first, last];
  const choices = [
    { label: t('pick.two'), commits: [first, last] },
    { label: t('pick.all', { count: all.length }), commits: all },
  ];
  const chosen = await vscode.window.showQuickPick(choices, { placeHolder: t('pick.question') });
  return chosen?.commits;
}

/** Goes on once the user has resolved the conflicts. The commit keeps its message. */
export async function resume(repository: GitRepository, tools: Tools): Promise<void> {
  const operation = await findOperation(repository.rootUri.fsPath);
  if (operation === undefined || operation === 'merge') return;
  await replay(repository, tools, operation, ['--continue']);
}

/** Leaves out the commit that Git stopped on, once the user knows what they lose. */
export async function skip(repository: GitRepository, tools: Tools): Promise<void> {
  const { t } = tools;
  const operation = await findOperation(repository.rootUri.fsPath);
  if (operation === undefined || operation === 'merge') return;
  const answer = await ask(t('skip.question'), t('skip.detail'), t('skip.confirm'));
  if (answer !== undefined) await replay(repository, tools, operation, ['--skip']);
}

/** Gives up what Git started, once the user knows what they lose. */
export async function abort(repository: GitRepository, { write, t }: Tools): Promise<void> {
  const operation = await findOperation(repository.rootUri.fsPath);
  if (operation === undefined) return;
  const answer = await ask(t(`abort.${operation}`), t('abort.detail'), t('abort.confirm'));
  if (answer === undefined) return;
  if (operation === 'merge') await repository.mergeAbort();
  else await write([commands[operation], '--abort']);
}

/** Returns whether Git stopped on conflicts. */
export async function start(
  repository: GitRepository,
  tools: Tools,
  operation: Replay,
  args: readonly string[],
  input?: string,
): Promise<boolean> {
  if (await findOperation(repository.rootUri.fsPath)) {
    // The page did not know it yet. Afterwards, nothing would tell it from the new one.
    throw Object.assign(new Error('Git has not finished.'), { gitErrorCode: 'NotFinished' });
  }
  return replay(repository, tools, operation, args, input);
}

/**
 * Runs Git until it ends, or until it needs the user: the tab then shows the conflicts. Leaves out
 * the commits that change nothing, on which Git stops too, and says how many there were. Returns
 * whether Git stopped on conflicts.
 */
async function replay(
  repository: GitRepository,
  { git, write, refresh, t }: Tools,
  operation: Replay,
  args: readonly string[],
  input?: string,
): Promise<boolean> {
  const root = repository.rootUri.fsPath;
  const [previous] = await readStashes(git);
  let count = 0;
  let hasConflicts = false;
  for (let next = args; ; next = ['--skip']) {
    try {
      await write([commands[operation], ...next], { input });
      break;
    } catch (error) {
      const stop = await findStop(root, git, operation, error);
      hasConflicts = stop === 'conflicts';
      if (hasConflicts) break;
      if (stop !== 'nothing') throw error;
      count++;
      if ((await findOperation(root)) === undefined) {
        // Git has already given up, and only forgot this. The tab may already show it.
        await forgetPreparedMessage(root);
        await refresh();
        break;
      }
    }
  }
  if (count > 0) {
    void vscode.window.showInformationMessage(
      operation === 'revert' ? t('revert.nothing') : t('pick.nothing', { count }),
    );
  }
  // At the end of a rebase, Git keeps what it had put aside when it cannot bring it all back.
  const [last] = await readStashes(git);
  if (operation === 'rebase' && last !== undefined && last.hash !== previous?.hash) {
    void vscode.window.showInformationMessage(t('stash.inConflict'));
  }
  return hasConflicts;
}
