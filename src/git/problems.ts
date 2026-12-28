import type { Problem } from '../protocol.ts';

/** What the Git extension adds to the errors of Git. */
interface GitError {
  gitErrorCode?: string;
  exitCode?: number;
  stdout?: string | Buffer;
  stderr?: string | Buffer;
}

/**
 * How to recognise the usual problems. The first match wins.
 * VS Code always asks Git for English, whatever the language of the user.
 */
const reasons: readonly [RegExp, NonNullable<Problem['reason']>][] = [
  [/NoUser(Name|Email)Configured|Please tell me who you are/, 'identity'],
  [/gpg failed to sign|failed to write commit object/, 'signature'],
  // Alone on its line: a branch can have this name too.
  [/^BaseBranch$/m, 'baseBranch'],
  [/BaseRewritten/, 'baseRewritten'],
  [/^Overtaken$|\[rejected\].*\((stale info|remote ref updated since checkout)\)/m, 'overtaken'],
  [/\[rejected\].*\((fetch first|non-fast-forward)\)/, 'behind'],
  [/\[rejected\].*\(already exists\)/, 'tagExists'],
  [/\[remote rejected\]/, 'refused'],
  [
    /Authentication failed|Permission denied \(|Permission to .+ denied|could not read (Username|Password)|returned error: 40[13]/,
    'authentication',
  ],
  [/NoRemoteFound|Repository not found|repository '.+' not found/, 'remoteNotFound'],
  // The settings of the repository, which another program is writing: see `retryUnreadable`.
  [/while reading the configuration files/, 'locked'],
  [/unable to access|Could not read from remote repository/, 'unreachable'],
  [/couldn't find remote ref|no such ref was fetched/i, 'remoteBranchMissing'],
  [
    /would be overwritten|already exists, no checkout|commit your changes or stash them|have unstaged changes|index contains uncommitted changes/,
    'localChanges',
  ],
  [/NoStashFound|log for 'stash' only has/, 'stashGone'],
  [/NoRefFound/, 'refGone'],
  [/NotFinished/, 'notFinished'],
  [/is a merge but no -m option was given/, 'mergeCommit'],
  [/RepositoryIsLocked|Another git process seems to be running/, 'locked'],
];

/** Explains to the user why an action failed. */
export function explain(error: unknown): Pick<Problem, 'reason' | 'details'> {
  const { gitErrorCode = '', exitCode, stderr = '', stdout = '' } = error as GitError;
  const said = String(stderr || stdout).trim();
  const text = `${gitErrorCode}\n${said}`;
  return {
    reason: reasons.find(([pattern]) => pattern.test(text))?.[1],
    details: exitCode === undefined && said === '' ? String(error) : said,
  };
}

/** Whether a pull stopped because the two branches each have new commits. */
export function areDivergent(error: unknown): boolean {
  return whatGitSaid(error).includes('Need to specify how to reconcile divergent branches');
}

/** Whether a push was refused only because of commits of the remote that Git already fetched. */
export function isBehindKnownCommits(error: unknown): boolean {
  return /\[rejected\].*\(non-fast-forward\)/.test(whatGitSaid(error));
}

/** Whether Git stopped because the user has conflicts to resolve. */
export function hasConflicts(error: unknown): boolean {
  return /^CONFLICT \(/m.test(whatGitSaid(error));
}

function whatGitSaid(error: unknown): string {
  const { stderr = '', stdout = '' } = error as GitError;
  return `${String(stderr)}\n${String(stdout)}`;
}
