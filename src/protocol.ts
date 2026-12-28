/**
 * The messages exchanged by the two halves of the extension: the extension host, which reaches Git
 * and VS Code, and the webview, which draws the tab. Each side checks what it receives.
 */
import {
  isBoolean,
  isCount,
  isEither,
  isHash,
  isListOf,
  isOneOf,
  isOptional,
  isShape,
  isString,
  type Check,
  type Checked,
} from './core/checks.ts';

const isFileStatus = isOneOf(
  'added',
  'copied',
  'deleted',
  'modified',
  'renamed',
  'typeChanged',
  'untracked',
  // Conflicts: what each side did to the file.
  'addedByThem',
  'addedByUs',
  'bothAdded',
  'bothDeleted',
  'bothModified',
  'deletedByThem',
  'deletedByUs',
);
export type FileStatus = Checked<typeof isFileStatus>;

const isFileChange = isShape({
  /** Relative to the repository, with `/` on every system. It identifies the file in its group. */
  path: isString,
  /** The previous path of a renamed or copied file. */
  from: isOptional(isString),
  status: isFileStatus,
});
export type FileChange = Checked<typeof isFileChange>;

/** The lists of files of the tab, in their order. */
export const groupNames = ['conflicts', 'staged', 'unstaged', 'untracked'] as const;
export type GroupName = (typeof groupNames)[number];

const isFiles = isListOf(isFileChange);

const isRepository = isShape({
  id: isString,
  /** Missing when HEAD is detached, which means on a commit and not on a branch. */
  branch: isOptional(isString),
  /** The tag of the current commit, only known when HEAD is detached. */
  tag: isOptional(isString),
  /** The hash of the current commit. Missing before the first one. */
  commit: isOptional(isString),
  hasRemote: isBoolean,
  /** Where the main one of its remotes is, if the commits have web pages there. */
  host: isOptional(isOneOf('azure', 'bitbucket', 'gitee', 'github', 'gitlab')),
  /** The remote branch that the current one follows. */
  upstream: isOptional(isShape({ name: isString, ahead: isCount, behind: isCount })),
  /** What Git started and that the user has to finish. */
  operation: isOptional(isOneOf('cherryPick', 'merge', 'rebase', 'revert')),
  /** Where it is, except for a merge. */
  progress: isOptional(
    isShape({
      /** The commit that Git stopped on. Missing once the user has committed it by themselves. */
      commit: isOptional(isShape({ hash: isHash, subject: isString })),
      /** How many commits follow it. */
      left: isCount,
    }),
  ),
  groups: isShape({
    conflicts: isFiles,
    staged: isFiles,
    unstaged: isFiles,
    untracked: isFiles,
  }),
});
export type Repository = Checked<typeof isRepository>;

/** What is known of the Git repositories open in VS Code. */
const isRepositories = isEither(
  isShape({ status: isOneOf('loading', 'unavailable') }),
  isShape({
    status: isOneOf('ready'),
    all: isListOf(isShape({ id: isString, name: isString })),
    /** The one that the tab shows. Missing when no repository is open. */
    shown: isOptional(isRepository),
  }),
);
export type Repositories = Checked<typeof isRepositories>;

const isLabel = isShape({
  /** `head` is HEAD when it is detached. Otherwise, it is on the current branch. */
  kind: isOneOf('head', 'currentBranch', 'branch', 'remoteBranch', 'tag', 'stash'),
  name: isString,
});
export type Label = Checked<typeof isLabel>;

/** What the list of the commits shows of one of them. */
const isCommit = isShape({
  hash: isHash,
  parents: isListOf(isHash),
  /** The first paragraph of the message, on a single line. */
  subject: isString,
  author: isString,
  /** When the author wrote it, in seconds since 1970. */
  date: isCount,
  /** The branches and the tags that are on it. A stash has its own name. */
  labels: isListOf(isLabel),
});
export type Commit = Checked<typeof isCommit>;

/** Changes that the user put aside. For Git, it is a commit that no branch has. */
const isStash = isShape({
  /** Its number, which changes each time that another one comes or goes: the last one has 0. */
  index: isCount,
  hash: isHash,
  /** The commit that the changes were on. */
  base: isHash,
  /** The commit that has the untracked files, when the user put them aside too. */
  untracked: isOptional(isHash),
  message: isString,
  /** The branch that the user was on. Missing when HEAD was detached. */
  branch: isOptional(isString),
  author: isString,
  /** In seconds since 1970. */
  date: isCount,
});
export type Stash = Checked<typeof isStash>;

/** Who did something, and when. */
const isSignature = isShape({ name: isString, email: isString, date: isCount });
export type Signature = Checked<typeof isSignature>;

const isCommitDetails = isShape({
  hash: isHash,
  parents: isListOf(isHash),
  /** The first paragraph of the message, on a single line. */
  subject: isString,
  /** The rest of the message. */
  body: isString,
  author: isSignature,
  /** Differs from the author when someone applied the commit again, with a rebase for instance. */
  committer: isSignature,
});
export type CommitDetails = Checked<typeof isCommitDetails>;

/** A file that differs between two commits, or between a commit and the disk. */
const isComparedFile = isShape({
  path: isString,
  from: isOptional(isString),
  status: isFileStatus,
  /** How many lines were added and removed. Missing for a binary or untracked file. */
  lines: isOptional(isShape({ added: isCount, removed: isCount })),
});
export type ComparedFile = Checked<typeof isComparedFile>;

const isBranch = isShape({
  /** Its full name, such as `refs/heads/main`: a remote branch can have the name of a local one. */
  ref: isString,
  name: isString,
  isRemote: isBoolean,
  /** The last commit of the branch. */
  commit: isHash,
  /** The `ref` of the branch that this one follows, if any. */
  upstream: isOptional(isString),
});
export type Branch = Checked<typeof isBranch>;

/** What stands for the files on the disk, committed or not, instead of a commit. */
export const WORKING_TREE = 'workingTree';

/** Lines of a file as a commit has it, from 1: other commits may have them elsewhere. */
const isLines = isShape({ from: isCount, to: isCount, commit: isHash });
export type Lines = Checked<typeof isLines>;

/** What the user looks for among the commits. Each part leaves out those that do not match it. */
const search = {
  /** Words of the message or of the name of the author, or the start of the hash. */
  text: isString,
  /** The name of the only author. */
  author: isOptional(isString),
  /** The only file or folder that the commits changed, relative to the repository, with `/`. */
  path: isOptional(isString),
  /** The only lines of that file that the commits changed. */
  lines: isOptional(isLines),
  /** Text that the commits added to a file or removed from it. */
  content: isOptional(isString),
  /** The authors wrote the commits from this time, in seconds since 1970, */
  since: isOptional(isCount),
  /** and before this one. */
  until: isOptional(isCount),
};
const isSearch = isShape(search);
export type Search = Checked<typeof isSearch>;

/** How the user wants the tab. */
const isSettings = isShape({
  /** Where the tab shows what the selected row is about: beside the commits, or below them. */
  details: isOneOf('beside', 'below'),
});
export type Settings = Checked<typeof isSettings>;

const isAction = isOneOf(
  'abort',
  'applyStash',
  'checkout',
  'cherryPick',
  'cleanUp',
  'commit',
  'createBranch',
  'createTag',
  'deleteBranch',
  'deleteRemoteBranch',
  'deleteTag',
  'discard',
  'dropStash',
  'fetch',
  'merge',
  'popStash',
  'publish',
  'pull',
  'push',
  'pushTag',
  'rebase',
  'renameBranch',
  'reset',
  'restoreFile',
  'resume',
  'revert',
  'skip',
  'stage',
  'stash',
  'unstage',
);
export type Action = Checked<typeof isAction>;

const isProblem = isShape({
  repository: isString,
  /** What failed. */
  action: isAction,
  /** Why, when BlaiseDiff recognises it. */
  reason: isOptional(
    isOneOf(
      'authentication',
      'baseBranch',
      'baseRewritten',
      'behind',
      'identity',
      'localChanges',
      'locked',
      'mergeCommit',
      'notFinished',
      'overtaken',
      'refGone',
      'refused',
      'remoteBranchMissing',
      'remoteNotFound',
      'signature',
      'stashGone',
      'tagExists',
      'unreachable',
    ),
  ),
  /** What Git said, in English. */
  details: isString,
});
export type Problem = Checked<typeof isProblem>;

/** The commit being written. */
const isDraft = isShape({
  text: isString,
  /** Whether it replaces the last commit. */
  amend: isBoolean,
});
export type Draft = Checked<typeof isDraft>;

const repository = isString;
const paths = isListOf(isString);
/** What to compare. Without `before`, every file of `after` is new. */
const comparison = { before: isOptional(isHash), after: isEither(isHash, isOneOf(WORKING_TREE)) };
/** Two commits, to find the one from which they diverged. */
const forked = { one: isHash, other: isHash };

/** From the extension host to the webview. */
const hostMessages = {
  repositories: isShape({ repositories: isRepositories }),
  settings: isShape({ settings: isSettings }),
  /** Sent when something else than the tab changed it. */
  draft: isShape({ repository, draft: isDraft }),
  /** The action being done, if any. */
  activity: isShape({ action: isOptional(isAction) }),
  /** Why the last action failed, if it did. */
  problem: isShape({ problem: isOptional(isProblem) }),
  /** Git reads the history again, for other commits than those that the page has. */
  reading: isShape({ repository }),
  /** Commits that follow the first `from` ones: with 0, the history starts over. */
  history: isShape({
    repository,
    from: isCount,
    commits: isListOf(isCommit),
    /** Whether the history ends with them. */
    isComplete: isBoolean,
    /** The current commit, if the history has it: the uncommitted changes lead to it. */
    head: isOptional(isHash),
    /** What the user looked for. Missing when the history has every commit of its branches. */
    search: isOptional(isSearch),
  }),
  /** Every branch, each time that one of them moves. */
  branches: isShape({
    repository,
    all: isListOf(isBranch),
    /** The `ref` of the branch that the others are merged into, if there is one. */
    base: isOptional(isString),
    /** The `ref` of the only branch whose commits the history has. Missing when it has them all. */
    shown: isOptional(isString),
  }),
  /** Every stash, the last one first, each time that one of them comes or goes. */
  stashes: isShape({ repository, stashes: isListOf(isStash) }),
  /** Answers `inspect`. */
  details: isShape({ repository, details: isCommitDetails }),
  /** Answers `compare`. */
  files: isShape({ repository, ...comparison, files: isListOf(isComparedFile) }),
  /** Answers `findFork`. Without `fork`, the two commits have no ancestor in common. */
  fork: isShape({ repository, ...forked, fork: isOptional(isHash) }),
  /** What Git said when it could not read this commit, or else the history. */
  unreadable: isShape({ repository, commit: isOptional(isHash), reason: isString }),
  /** The user asked elsewhere in VS Code to see this commit: the page goes to it. */
  reveal: isShape({ repository, commit: isHash }),
};
export type HostMessage = MessageOf<typeof hostMessages>;

/** From the webview to the extension host. `repository` is the one shown when the user acted. */
const webviewMessages = {
  /** Sent each time the page loads. */
  ready: isShape({}),
  show: isShape({ repository }),
  /** Opens the diff of a file. `pin` keeps it open when the next one opens. */
  open: isShape({ repository, group: isOneOf(...groupNames), path: isString, pin: isBoolean }),
  stage: isShape({
    repository,
    group: isOneOf('conflicts', 'unstaged', 'untracked'),
    paths,
  }),
  unstage: isShape({ repository, paths }),
  discard: isShape({ repository, group: isOneOf('unstaged', 'untracked'), paths }),
  draft: isShape({ repository, draft: isDraft }),
  /** `all` stages every file first. `push` then sends the branch to the remote. */
  commit: isShape({ repository, draft: isDraft, all: isBoolean, push: isBoolean }),
  /** Puts the uncommitted changes aside. The message can be empty. */
  stash: isShape({ repository, message: isString, includeUntracked: isBoolean }),
  /** Puts only some files aside, with all their changes: the extension asks for the message. */
  stashFiles: isShape({ repository, group: isOneOf('staged', 'unstaged', 'untracked'), paths }),
  /** Brings back the changes of a stash, by its hash: its number may be the one of another. */
  applyStash: isShape({ repository, stash: isHash }),
  /** The same, then deletes the stash. */
  popStash: isShape({ repository, stash: isHash }),
  dropStash: isShape({ repository, stash: isHash }),
  fetch: isShape({ repository }),
  pull: isShape({ repository }),
  push: isShape({ repository }),
  publish: isShape({ repository }),
  /** Asks for the commits that follow the first `from` ones. */
  more: isShape({ repository, from: isCount }),
  /** Asks for the commits of a single branch, by its `ref`, or for those of all of them. */
  filter: isShape({ repository, branch: isOptional(isString) }),
  /** Asks for the only commits that the user looks for. */
  search: isShape({ repository, ...search }),
  /** Moves HEAD to a commit, or to a branch that is on it. */
  checkout: isShape({ repository, commit: isHash }),
  /** Moves HEAD to a branch, by its `ref`. */
  checkoutBranch: isShape({ repository, branch: isString }),
  /** Creates a branch on a commit: the extension asks for its name. */
  createBranch: isShape({ repository, commit: isHash }),
  /** The same for a tag. */
  createTag: isShape({ repository, commit: isHash }),
  /** Gives a local branch, by its `ref`, another name: the extension asks for it. */
  renameBranch: isShape({ repository, ref: isString }),
  deleteBranch: isShape({ repository, ref: isString }),
  /** Deletes a branch on its remote, for everyone, by its `ref` in this repository. */
  deleteRemoteBranch: isShape({ repository, ref: isString }),
  /** Lists the local branches that are merged, for the user to choose those to delete. */
  cleanUp: isShape({ repository }),
  deleteTag: isShape({ repository, ref: isString }),
  /** Sends a tag to the remote. */
  pushTag: isShape({ repository, ref: isString }),
  /** Merges a branch into the current one, by its `ref`. */
  merge: isShape({ repository, ref: isString }),
  /**
   * Applies a commit to the current branch. With another one, the extension asks whether those
   * between them follow.
   */
  cherryPick: isShape({ repository, commit: isHash, other: isOptional(isHash) }),
  /** Makes a commit that undoes another one. */
  revert: isShape({ repository, commit: isHash }),
  /** Applies the commits of the current branch again on a commit, or on a branch by its `ref`. */
  rebase: isShape({ repository, onto: isString }),
  /** Moves the current branch to a commit: the extension asks what becomes of the files. */
  reset: isShape({ repository, commit: isHash }),
  /** Goes on with what Git started, once the conflicts are resolved. */
  resume: isShape({ repository }),
  /** Goes on without the commit that Git stopped on. */
  skip: isShape({ repository }),
  /** Gives up what Git started and that the user has not finished. */
  abort: isShape({ repository }),
  /** Opens Claude Code with a message about the conflicts, that the user reads and sends. */
  resolveWithClaude: isShape({ repository }),
  /** Opens the page of a commit in the browser. */
  openOnHost: isShape({ repository, commit: isHash }),
  /** Copies the hash of a commit to the clipboard. */
  copy: isShape({ repository, commit: isHash }),
  /** Copies the name of a branch or of a tag, by its full name. */
  copyName: isShape({ repository, ref: isString }),
  /** Asks for what the list does not show of a commit. */
  inspect: isShape({ repository, commit: isHash }),
  /** Asks for the last ancestor that two commits have in common. */
  findFork: isShape({ repository, ...forked }),
  /** Asks which files differ. */
  compare: isShape({ repository, ...comparison }),
  /** Opens the diff of a file. */
  openDiff: isShape({
    repository,
    ...comparison,
    path: isString,
    /** What the user calls the two sides. Without `before`, the title only gives the other one. */
    names: isShape({ before: isOptional(isString), after: isString }),
    pin: isBoolean,
  }),
  /** Brings back on the disk a file that differs, as the side that `findSource` gives has it. */
  restoreFile: isShape({
    repository,
    ...comparison,
    path: isString,
    /** What the user calls this side. */
    name: isString,
  }),
  /** Opens the diffs of all the files that differ, in a single editor. */
  openAll: isShape({ repository, ...comparison, title: isString }),
  closeProblem: isShape({}),
};
export type WebviewMessage = MessageOf<typeof webviewMessages>;

type MessageOf<Checks> = {
  [Type in keyof Checks]: { type: Type } & Checked<Checks[Type]>;
}[keyof Checks];

/** Returns the message if it is valid, `undefined` otherwise. */
export function parseHostMessage(data: unknown): HostMessage | undefined {
  return parse(data, hostMessages);
}

/** Returns the message if it is valid, `undefined` otherwise. */
export function parseWebviewMessage(data: unknown): WebviewMessage | undefined {
  return parse(data, webviewMessages);
}

const hasType = isShape({ type: isString });

function parse<Checks extends Readonly<Record<string, Check<unknown>>>>(
  data: unknown,
  checks: Checks,
): MessageOf<Checks> | undefined {
  if (!hasType(data) || !Object.hasOwn(checks, data.type)) return undefined;
  return checks[data.type]?.(data) ? (data as MessageOf<Checks>) : undefined;
}
