/** How the user moves the commits of the current branch on top of another one. */
import * as vscode from 'vscode';
import { isHash } from '../core/checks.ts';
import type { Translate } from '../core/i18n.ts';
import { ask, findRef, readRefs, shorten } from './actions.ts';
import { describeHead, groupChanges } from './changes.ts';
import { isAncestor, readRebase, type Rebase } from './commits.ts';
import { findClaudeCode } from './claudeCode.ts';
import type { GitRepository } from './gitExtension.ts';
import { isOnBase } from './push.ts';
import { start, type Tools } from './replay.ts';

/**
 * Applies the commits of the current branch again on top of a branch, given by its full name, or
 * of a commit. Says first what it changes. Git puts aside what is not committed, if the user
 * agrees, and brings it back at the end. Returns whether the user wants Claude Code for the
 * conflicts that it stopped on.
 */
export async function rebase(
  repository: GitRepository,
  tools: Tools,
  onto: string,
): Promise<boolean> {
  const { git, t } = tools;
  const { branch, upstream } = describeHead(repository);
  if (branch === undefined) return false;
  const target = isHash(onto) ? shorten(onto) : findRef(await readRefs(git), onto).label.name;
  const names = { name: branch, onto: target };
  if (await isAncestor(git, onto, 'HEAD')) {
    void vscode.window.showInformationMessage(t('rebase.nothing', names));
    return false;
  }

  const { staged, unstaged } = groupChanges(repository.state);
  const files = new Set([...staged, ...unstaged].map(({ uri }) => uri.toString()));
  const [plan, isBase] = await Promise.all([
    readRebase(git, onto, upstream?.name),
    isOnBase(repository, git),
  ]);
  const withClaude = t(files.size > 0 ? 'rebase.asideWithClaude' : 'rebase.withClaude');
  const canAskClaude = plan.replayed > 0 && findClaudeCode() === 'ready';
  const answer = await ask(
    t('rebase.question', names),
    describe(plan, isBase, files.size, target, upstream?.name, t) +
      (canAskClaude ? `\n\n${t('rebase.claude')}` : ''),
    t(files.size > 0 ? 'rebase.confirmAside' : 'rebase.confirm'),
    ...(canAskClaude ? [withClaude] : []),
  );
  if (answer === undefined) return false;
  const options = files.size > 0 ? ['--autostash'] : [];
  const hasConflicts = await start(repository, tools, 'rebase', [...options, onto]);
  return hasConflicts && answer === withClaude;
}

/** What the user should know before they agree, a paragraph for each thing. */
function describe(
  { replayed, merges, pushed }: Rebase,
  isBase: boolean,
  files: number,
  onto: string,
  upstream = '',
  t: Translate,
): string {
  return [
    replayed > 0 ? t('rebase.replayed', { count: replayed, onto }) : t('rebase.forward', { onto }),
    ...(merges > 0 ? [t('rebase.merges', { count: merges })] : []),
    ...(pushed > 0
      ? [t(isBase ? 'rebase.pushedBase' : 'rebase.pushed', { count: pushed, upstream })]
      : []),
    ...(files > 0 ? [t('rebase.aside', { count: files })] : []),
  ].join('\n\n');
}
