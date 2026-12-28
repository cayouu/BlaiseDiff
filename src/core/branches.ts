import type { Branch, Repository } from '../protocol.ts';
import type { Ref } from './history.ts';

/** The branches among these references, the local ones first. */
export function listBranches(refs: readonly Ref[]): Branch[] {
  const list = (isRemote: boolean, ...kinds: Ref['label']['kind'][]) =>
    refs
      .filter(({ label }) => kinds.includes(label.kind))
      .map(({ ref, label: { name }, commit, upstream }) => ({
        ...{ ref, name, isRemote, commit },
        upstream,
      }));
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

/** The name of a branch in its own repository: `main` for `refs/remotes/origin/main`. */
export const nameAtHome = (ref: string) => ref.replace(/^refs\/(heads|remotes\/[^/]+)\//, '');

/**
 * The full names of the branch that the others are merged into, here and on its remote: one of the
 * two can have commits that the other one still waits for. A branch that only follows it, as a new
 * one does when it starts from `origin/main`, is not one of them.
 */
export function listBases(base: string, branches: readonly Branch[]): string[] {
  const found = branches.find(({ ref }) => ref === base);
  const other = found?.isRemote ? `refs/heads/${nameAtHome(base)}` : found?.upstream;
  return branches.filter(({ ref }) => ref === base || ref === other).map(({ ref }) => ref);
}

/** Whether the user is on this branch, or on one that they push to it. */
export function isBaseBranch(
  { branch, upstream }: Pick<Repository, 'branch' | 'upstream'>,
  base: string | undefined,
): boolean {
  if (base === undefined || branch === undefined) return false;
  return base === `refs/heads/${branch}` || base === `refs/remotes/${upstream?.name}`;
}

/**
 * Whether a remote branch is the one that the others are merged into. If that one is local, whether
 * it follows this remote branch, or has its name.
 */
export function isRemoteBase(
  ref: string,
  base: string | undefined,
  branches: readonly Branch[],
): boolean {
  if (ref === base) return true;
  const local = branches.find((each) => each.ref === base && !each.isRemote);
  return local !== undefined && (local.upstream === ref || local.name === nameAtHome(ref));
}

/**
 * The name that a branch or a tag gets when the user types this one. Like VS Code, without the
 * spaces, which Git refuses. Where the files ignore case, Git would write `Feature/x` in the folder
 * of `feature/y`, then no longer find it: the name takes the case of the folder that is there.
 */
export function cleanName(typed: string, others: readonly string[], ignoresCase: boolean): string {
  const name = typed.trim().replace(/\s+/g, '-');
  if (!ignoresCase) return name;
  // The deepest folder first: the ones above it then have the right case too.
  for (let end = name.lastIndexOf('/'); end > 0; end = name.lastIndexOf('/', end - 1)) {
    const folder = name.slice(0, end + 1);
    const other = others.find((each) => isSame(each.slice(0, end + 1), folder, ignoresCase));
    if (other !== undefined) return other.slice(0, end + 1) + name.slice(end + 1);
  }
  return name;
}

/** Whether two names are the same for Git, which keeps each one in a file. */
export const isSame = (one: string, other: string, ignoresCase: boolean) =>
  one === other || (ignoresCase && one.toLowerCase() === other.toLowerCase());
