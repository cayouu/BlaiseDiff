/** What the user can do to the branches and the tags of a repository from the tab. */
import * as vscode from 'vscode';
import type { Translate } from '../core/i18n.ts';
import { isRemoteBase, isSame, listBranches, nameAtHome } from '../core/branches.ts';
import {
  ask,
  askName,
  chooseRemote,
  findRef,
  ignoresCase,
  readRefs,
  shorten,
  splitRemote,
} from './actions.ts';
import { describeHead } from './changes.ts';
import { countLost, isAncestor } from './commits.ts';
import { ForcePushMode, type GitRepository } from './gitExtension.ts';
import { findMerged, type MergedBranch } from './merged.ts';
import { explain, hasConflicts } from './problems.ts';
import { readBase } from './push.ts';
import type { Tools } from './replay.ts';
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

/**
 * Deletes a branch of a remote, for everyone, by its full name in this repository. Never the one
 * that the others are merged into, nor commits that the question did not count: someone may push
 * while the user reads it. When the remote no longer has the branch, only its label goes away.
 */
export async function deleteRemoteBranch(
  repository: GitRepository,
  { git, write, t }: Tools,
  ref: string,
): Promise<void> {
  const refs = await readRefs(git, 'refs/heads', 'refs/remotes');
  const { name } = findRef(refs, ref).label;
  if (isRemoteBase(ref, await readBase(repository, git), listBranches(refs))) {
    throw fail('BaseBranch', `The others are merged into ${name}.`);
  }
  const place = splitRemote(repository, name);
  if (!place) throw fail('NoRemoteFound', `No remote has ${name}.`);
  const { remote, branch } = place;

  const target = `refs/heads/${branch}`;
  const isThere = await repository.fetch(remote, target).then(
    () => true,
    (error: unknown) => {
      if (explain(error).reason === 'remoteBranchMissing') return false;
      throw error;
    },
  );
  const readCommit = async () => findRef(await readRefs(git, 'refs/remotes'), ref).commit;
  const commit = await readCommit();
  const count = await countLost(git, ref);
  const texts = isThere ? 'deleteRemoteBranch' : 'forgetBranch';
  const detail = [
    t(`${texts}.detail`),
    count > 0 ? t('reset.commits', { count }) : t('deleteRemoteBranch.noLoss'),
  ].join('\n\n');
  const question = t(`${texts}.question`, { name, remote, branch });
  if ((await ask(question, detail, t(`${texts}.confirm`))) === undefined) return;

  // VS Code can fetch by itself in the meantime: Git would then accept to delete what came.
  if ((await readCommit()) !== commit) throw fail('Overtaken', `${name} has moved.`);
  if (isThere) {
    await repository.push(remote, `:${target}`, false, ForcePushMode.ForceWithLease);
  } else {
    await write(['branch', '--delete', '--remotes', '--', name]);
  }
}

/** A branch to delete, in the list where the user chooses them. */
interface Unneeded extends vscode.QuickPickItem {
  branch: MergedBranch;
}

/**
 * Deletes the local branches that the user chooses among those that they no longer need: the branch
 * that the others are merged into has what they brought. Escape stops the search too.
 */
export async function cleanUp(repository: GitRepository, { git, write, t }: Tools): Promise<void> {
  const base = await readBase(repository, git);
  if (base === undefined) return;
  const names = { base: nameAtHome(base) };
  const looking = new AbortController();
  const refs = await readRefs(git, 'refs/heads', 'refs/remotes');
  const found = findMerged(git, base, listBranches(refs), looking.signal);
  // Without anything to choose, the list closes by itself.
  const closing = new vscode.CancellationTokenSource();
  const items = found.then(
    (branches) => {
      if (branches.length === 0) closing.cancel();
      return branches.map((branch): Unneeded => {
        const { name, subject, way, squash = '' } = branch;
        const description = t(`cleanUp.${way}`, { commit: shorten(squash) });
        return { label: name, description, detail: subject, branch };
      });
    },
    () => {
      closing.cancel();
      return [];
    },
  );
  const options = {
    canPickMany: true,
    title: t('cleanUp.title', names),
    placeHolder: t('cleanUp.question'),
  } as const;
  const chosen = await vscode.window.showQuickPick(items, options, closing.token);
  closing.dispose();
  if (!chosen) {
    looking.abort();
    const isStopped = (error: unknown) => error instanceof Error && error.name === 'AbortError';
    const branches = await found.catch((error: unknown) => {
      if (!isStopped(error)) throw error;
    });
    if (branches?.length === 0) {
      void vscode.window.showInformationMessage(t('cleanUp.none', names));
    }
    return;
  }

  if (chosen.length === 0) return;
  const lost = await countLost(
    git,
    chosen.map(({ branch }) => branch.ref),
  );
  if (lost > 0) {
    const question = t('cleanUp.lost', { count: chosen.length });
    const detail = [t('cleanUp.kept', names), t('reset.commits', { count: lost })].join('\n\n');
    if ((await ask(question, detail, t('delete.confirm'))) === undefined) return;
  }
  // A branch that has moved while the user was choosing may have something new: it stays.
  const last = new Map((await readRefs(git, 'refs/heads')).map(({ ref, commit }) => [ref, commit]));
  const unneeded = chosen.filter(({ branch: { ref, commit } }) => last.get(ref) === commit);
  if (unneeded.length === 0) return;
  await write(['branch', '--delete', '--force', '--', ...unneeded.map(({ label }) => label)]);
  vscode.window.setStatusBarMessage(t('cleanUp.done', { count: unneeded.length }), 5000);
}

/** An error that `explain` recognises. */
const fail = (gitErrorCode: string, message: string) =>
  Object.assign(new Error(message), { gitErrorCode });

/**
 * Gives a local branch another name, which the user types. The remote keeps its own, and the branch
 * still follows it. `onRename` receives both full names before Git moves the branch, then the other
 * way round if Git refuses: what shows this branch can go on with it.
 */
export async function renameBranch(
  repository: GitRepository,
  { git, write, t }: Tools,
  ref: string,
  onRename: (from: string, to: string) => void,
): Promise<void> {
  const refs = await readRefs(git, 'refs/heads', 'refs/remotes');
  const { label, upstream } = findRef(refs, ref);
  const { name } = label;
  // The remote may have lost the branch since, and another local one can be followed too.
  const published = refs.find((each) => each.ref === upstream && each.label.kind === 'remoteBranch')
    ?.label.name;
  const prompt =
    published === undefined
      ? t('renameBranch.prompt', { name })
      : t('renameBranch.published', { name, upstream: published });
  const others = refs.filter((each) => each.label.kind !== 'remoteBranch' && each.ref !== ref);
  const wanted = await askName('branch', others, prompt, t, name);
  if (wanted === undefined) return;

  const base = await readBase(repository, git);
  if (base !== undefined && nameAtHome(base) === name) {
    const question = t('renameBranch.baseQuestion', { name, wanted });
    const detail = t('renameBranch.baseDetail');
    if ((await ask(question, detail, t('renameBranch.confirm'))) === undefined) return;
  }
  // Where the files ignore case, Git takes the branch itself for another one that has this name.
  const force = ignoresCase && isSame(name, wanted, ignoresCase) ? ['--force'] : [];
  const renamed = `refs/heads/${wanted}`;
  onRename(ref, renamed);
  try {
    await write(['branch', '--move', ...force, '--', name, wanted]);
  } catch (error) {
    onRename(renamed, ref);
    throw error;
  }
}

/** Creates a tag on a commit, with the name and the message that the user gives. */
export async function createTag(
  repository: GitRepository,
  git: Git,
  commit: string,
  t: Translate,
): Promise<void> {
  const prompt = t('tag.prompt', { commit: shorten(commit) });
  const name = await askName('tag', await readRefs(git, 'refs/tags'), prompt, t);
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
