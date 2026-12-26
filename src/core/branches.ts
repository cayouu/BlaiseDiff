import type { Branch, Repository } from '../protocol.ts';
import type { Ref } from './history.ts';

/** The branches among these references, the local ones first. */
export function listBranches(refs: readonly Ref[]): Branch[] {
  const list = (isRemote: boolean, ...kinds: Ref['label']['kind'][]) =>
    refs
      .filter(({ label }) => kinds.includes(label.kind))
      .map(({ ref, label: { name }, commit }) => ({ ref, name, isRemote, commit }));
  return [...list(false, 'currentBranch', 'branch'), ...list(true, 'remoteBranch')];
}

/**
 * The branch that the others are merged into: the one that the user `wanted`, or else the default
 * one of the remote, as in a pull request, or else the usual names.
 */
export function findBase(
  branches: readonly Branch[],
  wanted: string,
  defaultBranch: string | undefined,
): string | undefined {
  const named = (name: string) => branches.find((branch) => branch.name === name);
  const found =
    named(wanted) ??
    branches.find(({ ref }) => ref === defaultBranch) ??
    named('origin/main') ??
    named('origin/master') ??
    named('main') ??
    named('master');
  return found?.ref;
}

/** Whether the user is on this branch, or on one that they push to it. */
export function isBaseBranch(
  { branch, upstream }: Pick<Repository, 'branch' | 'upstream'>,
  base: string | undefined,
): boolean {
  if (base === undefined || branch === undefined) return false;
  return base === `refs/heads/${branch}` || base === `refs/remotes/${upstream?.name}`;
}
