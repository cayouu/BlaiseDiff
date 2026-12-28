import type { Event, Uri } from 'vscode';

/**
 * The part of the built-in Git extension that BlaiseDiff uses.
 * Full definition: https://github.com/microsoft/vscode/blob/1.104.0/extensions/git/src/api/git.d.ts
 */
export interface GitExtension {
  /** False when the user turned Git off, and also when Git is not installed. */
  readonly enabled: boolean;
  readonly onDidChangeEnablement: Event<boolean>;
  /** Throws when the extension is not enabled. */
  getAPI(version: 1): GitApi;
}

type GitApiState = 'uninitialized' | 'initialized';

export interface GitApi {
  /** The Git that VS Code found. */
  readonly git: { readonly path: string };
  /** `uninitialized` while VS Code still looks for repositories. */
  readonly state: GitApiState;
  readonly onDidChangeState: Event<GitApiState>;
  readonly repositories: readonly GitRepository[];
  readonly onDidOpenRepository: Event<GitRepository>;
  readonly onDidCloseRepository: Event<GitRepository>;
  /** The repository that a file or a folder belongs to. */
  getRepository(uri: Uri): GitRepository | null;
  /** The address of a file as it is in a commit or in the index. */
  toGitUri(uri: Uri, ref: string): Uri;
}

export interface GitRepository {
  readonly rootUri: Uri;
  /** Where the user writes the commit message in the Source Control view. */
  readonly inputBox: { value: string };
  readonly state: GitRepositoryState;

  /** Looks at the files and at the branches again. */
  status(): Promise<void>;
  add(paths: string[]): Promise<void>;
  /** Takes the files out of the index. */
  revert(paths: string[]): Promise<void>;
  /** Discards the changes of the files that are not staged. Deletes the untracked ones. */
  clean(paths: string[]): Promise<void>;
  commit(message: string, options: GitCommitOptions): Promise<void>;
  getCommit(ref: string): Promise<{ readonly message: string }>;
  setConfig(key: string, value: string): Promise<string>;

  /** Moves HEAD to a branch, or else to a commit, which detaches it. */
  checkout(treeish: string): Promise<void>;
  /** `ref` is where the branch starts. With `checkout`, HEAD moves to it. */
  createBranch(name: string, checkout: boolean, ref?: string): Promise<void>;
  /** Makes a branch follow another one, such as `origin/main`. */
  setBranchUpstream(name: string, upstream: string): Promise<void>;
  /** Without `force`, Git refuses when the current branch does not have the commits. */
  deleteBranch(name: string, force?: boolean): Promise<void>;
  /** Merges a branch into the current one. */
  merge(ref: string): Promise<void>;
  mergeAbort(): Promise<void>;
  /** An empty message makes a tag that has none. */
  tag(name: string, message: string, ref?: string): Promise<void>;
  deleteTag(name: string): Promise<void>;

  /** `index` is the number of the stash. What was staged no longer is, except new files. */
  applyStash(index: number): Promise<void>;
  popStash(index: number): Promise<void>;
  /** Never without its number: the Git extension would delete every stash. */
  dropStash(index: number): Promise<void>;

  /** From every remote, or only a branch of one of them, by its full name there. */
  fetch(remote?: string, ref?: string): Promise<void>;
  pull(): Promise<void>;
  push(
    remote: string,
    refspec: string,
    setUpstream?: boolean,
    force?: (typeof ForcePushMode)[keyof typeof ForcePushMode],
  ): Promise<void>;

  /** Missing in the oldest versions of VS Code. */
  isBranchProtected?(): boolean;
}

export interface GitRepositoryState {
  /** Missing until VS Code has read the repository. */
  readonly HEAD: GitHead | undefined;
  readonly remotes: readonly GitRemote[];
  /** Their paths are relative to the repository, with `/` on every system. */
  readonly submodules: readonly { readonly path: string }[];
  readonly mergeChanges: readonly GitChange[];
  readonly indexChanges: readonly GitChange[];
  /** With the untracked files, unless the user separates or hides them. */
  readonly workingTreeChanges: readonly GitChange[];
  readonly untrackedChanges: readonly GitChange[];
  readonly onDidChange: Event<void>;
}

export interface GitHead {
  /** 0 for a branch, 2 for a tag, which means that HEAD is detached. */
  readonly type: number;
  readonly name?: string;
  readonly commit?: string;
  readonly upstream?: { readonly remote: string; readonly name: string };
  readonly ahead?: number;
  readonly behind?: number;
}

export interface GitRemote {
  readonly name: string;
  readonly fetchUrl?: string;
  readonly pushUrl?: string;
}

export interface GitChange {
  readonly uri: Uri;
  /** Differs from `uri` when the file was renamed or copied. */
  readonly originalUri: Uri;
  /** A `GitStatus`. */
  readonly status: number;
}

export const GitStatus = {
  INDEX_MODIFIED: 0,
  INDEX_ADDED: 1,
  INDEX_DELETED: 2,
  INDEX_RENAMED: 3,
  INDEX_COPIED: 4,

  MODIFIED: 5,
  DELETED: 6,
  UNTRACKED: 7,
  IGNORED: 8,
  INTENT_TO_ADD: 9,
  INTENT_TO_RENAME: 10,
  TYPE_CHANGED: 11,

  ADDED_BY_US: 12,
  ADDED_BY_THEM: 13,
  DELETED_BY_US: 14,
  DELETED_BY_THEM: 15,
  BOTH_ADDED: 16,
  BOTH_DELETED: 17,
  BOTH_MODIFIED: 18,
} as const;

export const ForcePushMode = {
  /** Git refuses when the remote branch moved since the last fetch. */
  ForceWithLease: 1,
  /**
   * Git refuses when the remote branch moved since the last fetch (the lease), and also when it
   * has commits that the local one never had: VS Code can fetch them without the user knowing.
   */
  ForceWithLeaseIfIncludes: 2,
} as const;

interface GitCommitOptions {
  /** Stages every file first, or only the tracked ones. */
  all: boolean | 'tracked';
  amend: boolean;
  signoff: boolean;
  /** Leaves it to the settings of Git when it is `undefined`. */
  signCommit: true | undefined;
}
