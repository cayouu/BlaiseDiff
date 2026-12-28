import { parseDifferences, type Difference } from '../core/comparison.ts';
import { DETAILS_FORMAT, parseDetails } from '../core/history.ts';
import { parseStashes, STASH_FORMAT } from '../core/stashes.ts';
import { WORKING_TREE, type CommitDetails, type Stash } from '../protocol.ts';
import type { Git } from './run.ts';

/** Reads what the history does not tell of a commit. */
export async function readDetails(
  git: Git,
  commit: string,
  signal: AbortSignal,
): Promise<CommitDetails> {
  const output = await git(
    [
      ...['-c', 'log.showSignature=false'],
      ...['log', '--max-count=1', `--format=${DETAILS_FORMAT}`, '--encoding=UTF-8', commit],
    ],
    { signal },
  );
  return parseDetails(String(output));
}

/** The first paragraph of the message of a commit, on a single line. */
export async function readSubject(git: Git, commit: string): Promise<string> {
  const format = ['--format=%s', '--encoding=UTF-8'];
  const args = ['-c', 'log.showSignature=false', 'log', '--max-count=1', ...format, commit];
  return String(await git(args)).trim();
}

/** Reads what the user put aside, the last stash first. */
export async function readStashes(git: Git, signal?: AbortSignal): Promise<Stash[]> {
  // With this setting, Git would write the signatures among the stashes.
  const args = ['-c', 'log.showSignature=false', 'stash', 'list', '-z', `--format=${STASH_FORMAT}`];
  return parseStashes(String(await git(args, { signal })));
}

/** Finds the last ancestor that two commits have in common, if there is one. */
export async function findFork(
  git: Git,
  one: string,
  other: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  try {
    return String(await git(['merge-base', one, other], { signal })).trim();
  } catch (error) {
    // Git fails without a word when there is none.
    if (isNo(error)) return undefined;
    throw error;
  }
}

/** Tells whether the history of `descendant` has `commit`. */
export async function isAncestor(git: Git, commit: string, descendant: string): Promise<boolean> {
  try {
    await git(['merge-base', '--is-ancestor', commit, descendant]);
    return true;
  } catch (error) {
    if (isNo(error)) return false;
    throw error;
  }
}

/**
 * How many commits no branch and no tag would have any more without these ones, given by their full
 * names, or without HEAD. `kept` is another commit that the user keeps.
 */
export async function countLost(
  git: Git,
  gone: string | readonly string[],
  kept = 'HEAD',
): Promise<number> {
  const refs = [gone].flat();
  const all = ['heads', 'tags', 'remotes'].map((each) => {
    const option = each === 'heads' ? '--branches' : `--${each}`;
    const folder = `refs/${each}/`;
    const names = refs
      .filter((ref) => ref.startsWith(folder))
      .map((ref) => ref.slice(folder.length));
    // Git leaves out these names from the folder that follows them, and only from that one.
    if (each === 'remotes' && names.length > 0) names.push('*/HEAD');
    return [...names.map((excluded) => `--exclude=${excluded}`), option];
  });
  return Number(await git(['rev-list', '--count', ...refs, '--not', ...all.flat(), kept]));
}

/** What a rebase of the current branch would change. */
export interface Rebase {
  /** How many commits Git would apply again: those that the other side does not have. */
  replayed: number;
  /** How many merges would go away: Git only applies the other commits again. */
  merges: number;
  /** How many of all these the remote branch already has. */
  pushed: number;
}

/** `upstream` is the remote branch that the current one follows, such as `origin/main`. */
export async function readRebase(git: Git, onto: string, upstream?: string): Promise<Rebase> {
  const count = async (...args: string[]) =>
    Number(await git(['rev-list', '--count', ...args, '--']));
  const remote = upstream === undefined ? undefined : `refs/remotes/${upstream}`;
  const [replayed, merges, all, unpushed] = await Promise.all([
    count('--no-merges', '--right-only', '--cherry-pick', `${onto}...HEAD`),
    keepsMerges(git).then((isKept) => (isKept ? 0 : count('--merges', `${onto}..HEAD`))),
    remote === undefined ? 0 : count(`${onto}..HEAD`),
    // The remote branch may have been deleted since.
    remote === undefined ? 0 : count(`${onto}..HEAD`, `^${remote}`).catch(() => undefined),
  ]);
  return { replayed, merges, pushed: unpushed === undefined ? 0 : all - unpushed };
}

/** Whether the user asked Git to make the merges again too. */
async function keepsMerges(git: Git): Promise<boolean> {
  // Git fails when nothing is set.
  const value = await git(['config', '--get', 'rebase.rebaseMerges']).then(String, () => 'false');
  return !/^(false|no|off|0)$/i.test(value.trim());
}

/** Whether Git ended with the code that answers no to a question, and not with a failure. */
const isNo = (error: unknown) => error instanceof Error && 'code' in error && error.code === 1;

/**
 * Finds the files that differ between two commits. Without `before`, all those of `after`, which
 * can also be the working tree.
 */
export async function compare(
  git: Git,
  before: string | undefined,
  after: string,
  signal?: AbortSignal,
): Promise<Difference[]> {
  if (after === WORKING_TREE) {
    if (before === undefined) throw new Error('The working tree needs a commit to compare with.');
    return compareWithDisk(git, before, signal);
  }
  const commits = before === undefined ? ['--root', '--no-commit-id', after] : [before, after];
  const output = await git(
    ['diff-tree', '-r', '--find-renames', '--raw', '--numstat', '-z', ...commits],
    { signal },
  );
  return parseDifferences(String(output));
}

/** Finds the files of a stash: those that the user changed, and the untracked ones. */
export async function compareStash(
  git: Git,
  { base, hash, untracked }: Stash,
  signal?: AbortSignal,
): Promise<Difference[]> {
  const [changed, others] = await Promise.all([
    compare(git, base, hash, signal),
    // Git keeps them in a commit of their own, which has no parent.
    untracked === undefined ? [] : compare(git, undefined, untracked, signal),
  ]);
  const added = others.map(({ file, ...versions }): Difference => {
    return { ...versions, file: { ...file, status: 'untracked', lines: undefined } };
  });
  return [...changed, ...added];
}

/** Compares a commit with the files on the disk: staged or not, and even untracked. */
async function compareWithDisk(
  git: Git,
  commit: string,
  signal: AbortSignal | undefined,
): Promise<Difference[]> {
  const [output, others] = await Promise.all([
    git(
      [
        // Otherwise Git would write in the index, maybe while the user commits.
        ...['--no-optional-locks', '-c', 'diff.autoRefreshIndex=false'],
        ...['diff', '--no-ext-diff', '--no-textconv', '--no-relative', '--find-renames'],
        '--ignore-submodules=dirty',
        ...['--raw', '--no-abbrev', '--numstat', '-z', commit, '--'],
      ],
      { signal },
    ),
    git(['ls-files', '--others', '--exclude-standard', '-z'], { signal }),
  ]);

  const differences = new Map<string, Difference>();
  const found = parseDifferences(String(output));
  const same = await findSame(git, found, signal);
  for (const difference of found) {
    if (same.has(difference)) continue;
    const { file, before, after } = difference;
    differences.set(file.path, {
      file,
      before,
      after: after && {
        ...after,
        hash: after.isSubmodule ? await readHead(git, after.path, signal) : undefined,
      },
    });
  }
  for (const path of String(others).split('\0')) {
    // A folder is another repository, which this one ignores.
    if (path === '' || path.endsWith('/')) continue;
    differences.set(path, {
      file: { path, from: undefined, status: 'untracked', lines: undefined },
      // The commit has the file if the user only took it out of the index.
      before: differences.get(path)?.before,
      after: { path, hash: undefined, isSubmodule: false, mode: '100644' },
    });
  }
  return [...differences.values()];
}

/**
 * Finds the files that Git lists only because their date changed. It would find out by itself, but
 * only by writing in the index.
 */
async function findSame(
  git: Git,
  differences: readonly Difference[],
  signal: AbortSignal | undefined,
): Promise<ReadonlySet<Difference>> {
  const doubtful = differences.filter(
    ({ file: { path, status, lines }, before, after }) =>
      status === 'modified' &&
      before?.mode === after?.mode &&
      // Neither a link nor a submodule.
      after?.mode.startsWith('100') &&
      (!lines || lines.added + lines.removed === 0) &&
      // Git reads a name on each line, unless it starts with a quote.
      !/^"|\n/.test(path),
  );
  if (doubtful.length === 0) return new Set();
  const input = doubtful.map(({ file }) => `${file.path}\n`).join('');
  const hashes = String(await git(['hash-object', '--stdin-paths'], { input, signal })).split('\n');
  return new Set(doubtful.filter(({ before }, index) => before?.hash === hashes[index]));
}

/** The commit that a submodule is at. */
async function readHead(git: Git, path: string, signal: AbortSignal | undefined): Promise<string> {
  return String(await git(['-C', path, 'rev-parse', 'HEAD'], { signal })).trim();
}
