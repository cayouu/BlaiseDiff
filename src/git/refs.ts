/** What the user can do to the branches and the tags of a repository from the tab. */
import * as vscode from 'vscode';
import type { Translate } from '../core/i18n.ts';
import { ask, askName, chooseRemote, findRef, readRefs, shorten } from './actions.ts';
import { describeHead } from './changes.ts';
import { countLost, isAncestor } from './commits.ts';
import type { GitRepository } from './gitExtension.ts';
import { hasConflicts } from './problems.ts';
import type { Git } from './run.ts';

/** Merges a branch into the current one, or into the current commit when HEAD is detached. */
export async function merge(
  repository: GitRepository,
  git: Git,
  ref: string,
  t: Translate,
): Promise<void> {
  const refs = await readRefs(git);
  const { label, commit } = findRef(refs, ref);
  const { name } = label;
  if (await isAncestor(git, commit, 'HEAD')) {
    const { branch, commit: head = '' } = describeHead(repository);
    const names = { name, into: branch ?? shorten(head) };
    void vscode.window.showInformationMessage(t('merge.nothing', names));
    return;
  }
  // Git writes this name in the message of the commit. It would take a tag that has the same one.
  const isUnique = refs.filter((each) => each.label.name === name).length === 1;
  try {
    await repository.merge(isUnique ? name : ref);
  } catch (error) {
    // The tab shows the conflicts, and what to do with them.
    if (!hasConflicts(error)) throw error;
  }
}

/** Gives up the merge in progress, once the user knows what they lose. */
export async function abortMerge(repository: GitRepository, t: Translate): Promise<void> {
  const answer = await ask(t('abort.merge'), t('abort.detail'), t('abort.confirm'));
  if (answer !== undefined) await repository.mergeAbort();
}

/** Deletes a branch or a tag, by its full name. Asks twice when commits would be lost with it. */
export async function deleteRef(
  repository: GitRepository,
  git: Git,
  ref: string,
  t: Translate,
): Promise<void> {
  const { label } = findRef(await readRefs(git), ref);
  const { kind, name } = label;
  const texts = kind === 'tag' ? 'deleteTag' : 'deleteBranch';
  const confirm = t('delete.confirm');
  const answer = await ask(t(`${texts}.question`, { name }), t(`${texts}.detail`), confirm);
  if (answer === undefined) return;

  const count = await countLost(git, ref);
  if (count > 0) {
    const question = t('deleteRef.lost', { count, name });
    if ((await ask(question, t('deleteRef.detail'), t('deleteRef.confirm'))) === undefined) return;
  }
  if (kind === 'tag') await repository.deleteTag(name);
  // Git only compares a branch with the current one: the user knows more than it would say.
  else await repository.deleteBranch(name, true);
}

/** Creates a tag on a commit, with the name and the message that the user gives. */
export async function createTag(
  repository: GitRepository,
  git: Git,
  commit: string,
  t: Translate,
): Promise<void> {
  const name = await askName('tag', await readRefs(git, 'refs/tags'), commit, t);
  if (name === undefined) return;
  const message = await vscode.window.showInputBox({
    prompt: t('tag.messagePrompt', { name }),
    placeHolder: t('tag.messagePlaceholder'),
  });
  // An empty message makes a tag without one. Without any answer, the user gives up.
  if (message !== undefined) await repository.tag(name, message.trim(), commit);
}

export async function pushTag(
  repository: GitRepository,
  git: Git,
  ref: string,
  t: Translate,
): Promise<void> {
  const { name } = findRef(await readRefs(git, 'refs/tags'), ref).label;
  const remote = await chooseRemote(repository, t('pushTag.question', { name }));
  if (remote === undefined) return;
  await repository.push(remote, ref);
  // Nothing else in the tab shows it.
  vscode.window.setStatusBarMessage(t('pushTag.done', { name, remote }), 5000);
}
