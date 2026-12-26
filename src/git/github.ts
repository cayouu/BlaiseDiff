/** Opens the pages of GitHub that are about a repository, in the browser of the user. */
import * as vscode from 'vscode';
import { commitPage, pullRequestPage } from '../core/github.ts';
import type { Translate } from '../core/i18n.ts';
import { shorten } from './actions.ts';
import { findGitHubRemotes } from './changes.ts';
import type { GitRepository } from './gitExtension.ts';
import { isOnBase } from './push.ts';
import type { Git } from './run.ts';

/** Opens the page of a commit, on the first remote that has it. */
export async function openCommit(
  repository: GitRepository,
  git: Git,
  commit: string,
  t: Translate,
): Promise<void> {
  for (const { name, page } of findGitHubRemotes(repository)) {
    const search = ['for-each-ref', '--count=1', `--contains=${commit}`];
    const found = await git([...search, `refs/remotes/${name}/`]);
    if (found.length === 0) continue;
    await open(commitPage(page, commit));
    return;
  }
  void vscode.window.showInformationMessage(t('github.missing', { commit: shorten(commit) }));
}

/** Once the current branch is on a remote for the first time, offers to create a pull request. */
export async function offerPullRequest(
  repository: GitRepository,
  git: Git,
  remote: string,
  t: Translate,
): Promise<void> {
  const branch = repository.state.HEAD?.name;
  const found = findGitHubRemotes(repository).find(({ name }) => name === remote);
  if (!found || branch === undefined || (await isOnBase(repository, git))) return;
  const answer = await vscode.window.showInformationMessage(
    t('github.published', { branch }),
    t('github.pullRequest'),
  );
  if (answer !== undefined) await open(pullRequestPage(found.page, branch));
}

const open = (page: string) => vscode.env.openExternal(vscode.Uri.parse(page, true));
