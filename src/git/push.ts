/** How the user sends their commits to the remote. */
import * as vscode from 'vscode';
import { findBase, isBaseBranch, listBranches } from '../core/branches.ts';
import { parseDefaultBranch, parseRefs, REF_FORMAT } from '../core/history.ts';
import type { Translate } from '../core/i18n.ts';
import { ask, chooseRemote } from './actions.ts';
import { describeHead } from './changes.ts';
import { ForcePushMode, type GitRepository } from './gitExtension.ts';
import { explain, isBehindKnownCommits } from './problems.ts';
import type { Git } from './run.ts';

/**
 * Pushes the current branch to the one that it follows. When Git refuses because the user rewrote
 * the branch since its last push, offers to force it.
 */
export async function push(repository: GitRepository, git: Git, t: Translate): Promise<void> {
  const { HEAD } = repository.state;
  if (HEAD?.name === undefined || HEAD.upstream === undefined) return;
  const { remote, name } = HEAD.upstream;
  const refspec = `${HEAD.name}:${name}`;
  try {
    await repository.push(remote, refspec);
  } catch (error) {
    const branch = `refs/heads/${HEAD.name}`;
    const upstream = `refs/remotes/${remote}/${name}`;
    // The commits of someone else are not to be replaced, but to be pulled.
    const isRewritten = isBehindKnownCommits(error) && (await hasBeenAt(git, branch, upstream));
    if (!isRewritten) throw error;
    if (await isOnBase(repository, git)) {
      throw Object.assign(new Error(explain(error).details), { gitErrorCode: 'BaseRewritten' });
    }
    const count = Number(await git(['rev-list', '--count', `${branch}..${upstream}`, '--']));
    const names = { branch: HEAD.name, upstream: `${remote}/${name}`, count };
    const answer = await ask(
      t('force.question', names),
      t('force.detail', names),
      t('force.confirm'),
    );
    if (answer === undefined) return;
    // Git still refuses if the remote has anything that the branch never had.
    await repository.push(remote, refspec, false, ForcePushMode.ForceWithLeaseIfIncludes);
  }
}

/** Whether a branch once had all the commits of another one, even if it no longer has them. */
async function hasBeenAt(git: Git, branch: string, other: string): Promise<boolean> {
  const places = String(await git(['rev-list', '--walk-reflogs', branch, '--']));
  const args = ['rev-list', '--max-count=1', '--ignore-missing', '--stdin'];
  // What is left of the other branch without the commits of all these places.
  return (await git(args, { input: `${other}\n${places.replace(/^(?=.)/gm, '^')}` })).length === 0;
}

/** Whether the user is on the branch that the others are merged into. */
export const isOnBase = async (repository: GitRepository, git: Git) =>
  isBaseBranch(describeHead(repository), await readBase(repository, git));

/** The full name of the branch that the others are merged into. */
export async function readBase(repository: GitRepository, git: Git): Promise<string | undefined> {
  const folders = ['refs/heads', 'refs/remotes'];
  const output = String(await git(['for-each-ref', `--format=${REF_FORMAT}`, ...folders]));
  const wanted = vscode.workspace
    .getConfiguration('blaisediff', repository.rootUri)
    .get('baseBranch', '');
  return findBase(listBranches(parseRefs(output)), wanted, parseDefaultBranch(output));
}

/**
 * Creates on a remote the branch that the current one will follow. Returns the name of the remote,
 * unless the user gives up or VS Code takes care of it.
 */
export async function publish(
  repository: GitRepository,
  t: Translate,
): Promise<string | undefined> {
  const { HEAD, remotes } = repository.state;
  if (HEAD?.name === undefined) return undefined;
  if (remotes.length === 0) {
    // VS Code can create the remote repository, on GitHub for instance.
    await vscode.commands.executeCommand('git.publish', repository);
    return undefined;
  }

  const remote = await chooseRemote(repository, t('publish.question', { branch: HEAD.name }));
  if (remote !== undefined) await repository.push(remote, HEAD.name, true);
  return remote;
}
