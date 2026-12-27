import { basename, dirname, relative, sep } from 'node:path';
import type { Uri } from 'vscode';
import { findProject, type Project } from '../core/hosts.ts';
import type { FileChange, FileStatus, GroupName, Repository } from '../protocol.ts';
import {
  GitStatus,
  type GitChange,
  type GitRepository,
  type GitRepositoryState,
} from './gitExtension.ts';

const statusNames: Readonly<Record<number, FileStatus>> = {
  [GitStatus.INDEX_MODIFIED]: 'modified',
  [GitStatus.INDEX_ADDED]: 'added',
  [GitStatus.INDEX_DELETED]: 'deleted',
  [GitStatus.INDEX_RENAMED]: 'renamed',
  [GitStatus.INDEX_COPIED]: 'copied',

  [GitStatus.MODIFIED]: 'modified',
  [GitStatus.DELETED]: 'deleted',
  [GitStatus.UNTRACKED]: 'untracked',
  [GitStatus.IGNORED]: 'untracked',
  [GitStatus.INTENT_TO_ADD]: 'added',
  [GitStatus.INTENT_TO_RENAME]: 'renamed',
  [GitStatus.TYPE_CHANGED]: 'typeChanged',

  [GitStatus.ADDED_BY_US]: 'addedByUs',
  [GitStatus.ADDED_BY_THEM]: 'addedByThem',
  [GitStatus.DELETED_BY_US]: 'deletedByUs',
  [GitStatus.DELETED_BY_THEM]: 'deletedByThem',
  [GitStatus.BOTH_ADDED]: 'bothAdded',
  [GitStatus.BOTH_DELETED]: 'bothDeleted',
  [GitStatus.BOTH_MODIFIED]: 'bothModified',
};

const statusOf = ({ status }: GitChange): FileStatus => statusNames[status] ?? 'modified';

/** Identifies a repository in the messages exchanged with the tab. */
export function idOf(repository: GitRepository): string {
  return repository.rootUri.toString();
}

/** The path of a file in its repository, with `/` on every system. */
export function pathIn(repository: GitRepository, file: Uri): string {
  return relative(repository.rootUri.fsPath, file.fsPath).replaceAll(sep, '/');
}

/** The folder of a repository, written the way VS Code writes a folder. */
export function pathOf(repository: GitRepository): string {
  // VS Code gives the drive of Windows in lower case, and writes it in upper case.
  return repository.rootUri.fsPath.replace(/^[a-z](?=:)/, (drive) => drive.toUpperCase());
}

/**
 * What the tab lists for the user to choose a repository, always in the same order: VS Code opens
 * several at the same time. When two folders have the same name, the one of their parent helps.
 */
export function nameRepositories(
  repositories: readonly GitRepository[],
): { id: string; name: string }[] {
  const sorted = repositories.toSorted((one, other) => idOf(one).localeCompare(idOf(other)));
  const names = sorted.map(({ rootUri }) => basename(rootUri.fsPath));
  return sorted.map((repository, index) => {
    const name = names[index] ?? '';
    const isUnique = names.indexOf(name) === names.lastIndexOf(name);
    const parent = basename(dirname(repository.rootUri.fsPath));
    return { id: idOf(repository), name: isUnique ? name : `${parent}/${name}` };
  });
}

/** Sorts the changed files into the lists of the tab. */
export function groupChanges(state: GitRepositoryState): Record<GroupName, readonly GitChange[]> {
  // Depending on the settings of the user, the untracked files are in one list or in the other.
  const others = [...state.workingTreeChanges, ...state.untrackedChanges];
  const isUntracked = (change: GitChange) => statusOf(change) === 'untracked';
  return {
    conflicts: state.mergeChanges,
    staged: state.indexChanges,
    unstaged: others.filter((change) => !isUntracked(change)),
    untracked: others.filter(isUntracked),
  };
}

/** Where a repository is: on a branch, which may follow a remote one, or else on a commit. */
export function describeHead({
  state: { HEAD },
}: GitRepository): Pick<Repository, 'branch' | 'tag' | 'commit' | 'upstream'> {
  const attached = HEAD?.type === 0;
  // A branch can follow another local one, whose remote is `.`: there is nothing to push then.
  const upstream = HEAD?.upstream?.remote === '.' ? undefined : HEAD?.upstream;
  return {
    branch: attached ? HEAD.name : undefined,
    tag: attached ? undefined : HEAD?.name,
    commit: HEAD?.commit,
    upstream: upstream && {
      name: `${upstream.remote}/${upstream.name}`,
      ahead: HEAD?.ahead ?? 0,
      behind: HEAD?.behind ?? 0,
    },
  };
}

/**
 * The remotes whose host has web pages, each with its repository there. The one that the current
 * branch follows comes first, then `origin`.
 */
export function findProjects({
  state: { HEAD, remotes },
}: GitRepository): { remote: string; project: Project }[] {
  const preferred = ['origin', HEAD?.upstream?.remote];
  const rank = (name: string) => -preferred.lastIndexOf(name);
  return remotes
    .toSorted((one, other) => rank(one.name) - rank(other.name))
    .flatMap(({ name, fetchUrl, pushUrl }) => {
      const project = findProject(fetchUrl ?? pushUrl ?? '');
      return project ? [{ remote: name, project }] : [];
    });
}

/** What the tab shows of a repository. */
export function describeRepository(
  repository: GitRepository,
  operation: Repository['operation'],
  progress?: Repository['progress'],
): Repository {
  const groups = groupChanges(repository.state);
  const describe = (changes: readonly GitChange[]) =>
    changes.map((change): FileChange => {
      const status = statusOf(change);
      const moved = status === 'renamed' || status === 'copied';
      return {
        path: pathIn(repository, change.uri),
        from: moved ? pathIn(repository, change.originalUri) : undefined,
        status,
      };
    });

  return {
    id: idOf(repository),
    ...describeHead(repository),
    hasRemote: repository.state.remotes.length > 0,
    host: findProjects(repository)[0]?.project.host,
    operation,
    progress,
    groups: {
      conflicts: describe(groups.conflicts),
      staged: describe(groups.staged),
      unstaged: describe(groups.unstaged),
      untracked: describe(groups.untracked),
    },
  };
}
