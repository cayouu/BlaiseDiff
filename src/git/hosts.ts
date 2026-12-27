/** Opens the web pages that a host has about a repository, in the browser of the user. */
import * as vscode from 'vscode';
import { isBaseBranch } from '../core/branches.ts';
import { commitPage, nameOf, requestPage } from '../core/hosts.ts';
import type { Translate } from '../core/i18n.ts';
import { shorten } from './actions.ts';
import { describeHead, findProjects } from './changes.ts';
import type { GitRepository } from './gitExtension.ts';
import { readBase } from './push.ts';
import type { Git } from './run.ts';

/** Opens the page of a commit, on the first remote that has it. */
export async function openCommit(
  repository: GitRepository,
  git: Git,
  commit: string,
  t: Translate,
): Promise<void> {
  const [first, ...others] = findProjects(repository);
  if (!first) return;
  // Only on the host that the menu names.
  const { host } = first.project;
  for (const { remote, project } of [first, ...others]) {
    if (project.host !== host) continue;
    const search = ['for-each-ref', '--count=1', `--contains=${commit}`];
    const found = await git([...search, `refs/remotes/${remote}/`]);
    if (found.length === 0) continue;
    await open(commitPage(project, commit));
    return;
  }
  void vscode.window.showInformationMessage(
    t('host.missing', { host: nameOf(host), commit: shorten(commit) }),
  );
}

/** Once the current branch is on a remote for the first time, offers to have it merged there. */
export async function offerRequest(
  repository: GitRepository,
  git: Git,
  remote: string,
  t: Translate,
): Promise<void> {
  const branch = repository.state.HEAD?.name;
  const project = findProjects(repository).find((each) => each.remote === remote)?.project;
  if (!project || branch === undefined) return;
  const base = await readBase(repository, git);
  if (isBaseBranch(describeHead(repository), base)) return;
  const answer = await vscode.window.showInformationMessage(
    t('host.published', { host: nameOf(project.host), branch }),
    t(project.host === 'gitlab' ? 'host.mergeRequest' : 'host.pullRequest'),
  );
  if (answer === undefined) return;
  const target = base?.replace(/^refs\/(heads|remotes\/[^/]+)\//, '');
  await open(requestPage(project, branch, target ?? 'master'));
}

/**
 * As text, which the documentation of VS Code does not tell: it encodes a `Uri` once more, and the
 * page of a branch such as `fix/#42` would not be found.
 */
const open = (page: string) =>
  (vscode.env.openExternal as unknown as (page: string) => Thenable<boolean>)(page);
