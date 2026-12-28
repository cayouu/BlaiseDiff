/** Finds the local branches that the user no longer needs, once others have what they brought. */
import { listBases } from '../core/branches.ts';
import { canBeSame, type Difference } from '../core/comparison.ts';
import type { Branch } from '../protocol.ts';
import { compare, findFork } from './commits.ts';
import type { Git } from './run.ts';

export interface MergedBranch {
  ref: string;
  name: string;
  /** Its last commit, and the first paragraph of its message. */
  commit: string;
  subject: string;
  /**
   * How the others have it: with its own commits, with a copy of each one, or with a single commit
   * that has all their changes, as GitHub and GitLab can do from a pull request.
   */
  way: 'merged' | 'rebased' | 'squashed';
  /** That single commit. */
  squash?: string;
}

/** What Git says of a local branch, from its name to where it is checked out. */
const FORMAT = ['refname', 'objectname', 'worktreepath', 'contents:subject']
  .map((field) => `%(${field})`)
  .join('%00');

/** How many branches Git looks at together. */
const AT_ONCE = 6;

/**
 * The local branches that are merged into `base`, the last one that changed first. Leaves out those
 * that are checked out, here or in another folder: Git would not delete them.
 */
export async function findMerged(
  git: Git,
  base: string,
  branches: readonly Branch[],
  signal?: AbortSignal,
): Promise<MergedBranch[]> {
  const bases = listBases(base, branches);
  const list = async (...options: string[]) => {
    const args = ['for-each-ref', '--sort=-committerdate', `--format=${FORMAT}`, ...options];
    const lines = String(await git([...args, 'refs/heads'], { signal })).split('\n');
    return lines.filter(Boolean).map((line) => {
      const [ref = '', commit = '', folder = '', subject = ''] = line.split('\0');
      return { ref, name: ref.replace('refs/heads/', ''), commit, folder, subject };
    });
  };
  const [all, ...merged] = await Promise.all([
    list(),
    ...bases.map((each) => list(`--merged=${each}`)),
  ]);
  const known = new Set(merged.flat().map(({ ref }) => ref));
  const others = all.filter(({ ref, folder }) => folder === '' && !bases.includes(ref));

  const found = new Map<string, MergedBranch>();
  const waiting = others.values();
  const work = async () => {
    for (const { ref, name, commit, subject } of waiting) {
      const copy = known.has(ref)
        ? ({ way: 'merged' } as const)
        : await findCopy(git, base, commit, signal);
      if (copy) found.set(ref, { ref, name, commit, subject, ...copy });
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return others.flatMap(({ ref }) => found.get(ref) ?? []);
}

/** How `base` has the changes of a commit that it does not have, if it does. */
async function findCopy(
  git: Git,
  base: string,
  commit: string,
  signal: AbortSignal | undefined,
): Promise<Pick<MergedBranch, 'way' | 'squash'> | undefined> {
  const fork = await findFork(git, base, commit, signal);
  if (fork === undefined) return undefined;
  // Git never takes a merge for the copy of another one: what it resolved could be lost.
  const sides = ['--right-only', '--cherry-pick', `${base}...${commit}`, '--'];
  const left = Number(await git(['rev-list', '--count', ...sides], { signal }));
  if (left === 0) return { way: 'rebased' };
  const squash = await findSquash(git, { base, fork, commit }, signal);
  return squash === undefined ? undefined : { way: 'squashed', squash };
}

/** The commit of `base` that alone has all that a branch changed since the fork. */
async function findSquash(
  git: Git,
  { base, fork, commit }: Readonly<Record<'base' | 'fork' | 'commit', string>>,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  const brought = await compare(git, fork, commit, signal);
  const [first] = brought;
  if (!first) return undefined;
  const range = ['--no-merges', `${fork}..${base}`, '--', first.file.path];
  const output = String(await git(['--literal-pathspecs', 'rev-list', ...range], { signal }));
  const wanted = pathsOf(brought).join('\0');
  let patch: string | undefined;
  for (const [candidate, paths] of await listFiles(git, output, signal)) {
    if (paths.sort().join('\0') !== wanted) continue;
    const parent = `${candidate}^`;
    if (!canBeSame(brought, await compare(git, parent, candidate, signal))) continue;
    patch ??= await identify(git, fork, commit, signal);
    if ((await identify(git, parent, candidate, signal)) === patch) return candidate;
  }
  return undefined;
}

/** The files that each commit changed, without looking for the renamed ones. */
async function listFiles(
  git: Git,
  commits: string,
  signal: AbortSignal | undefined,
): Promise<ReadonlyMap<string, string[]>> {
  const files = new Map<string, string[]>(
    commits
      .split('\n')
      .filter(Boolean)
      .map((hash) => [hash, []]),
  );
  if (files.size === 0) return files;
  const args = ['diff-tree', '--stdin', '-r', '--no-renames', '--name-only', '-z'];
  let paths: string[] | undefined;
  // Each hash comes before the files of the commit.
  for (const field of String(await git(args, { input: commits, signal })).split('\0')) {
    const next = files.get(field);
    if (next) paths = next;
    else if (field !== '') paths?.push(field);
  }
  return files;
}

/** Both names of a renamed file. */
const pathsOf = (differences: readonly Difference[]) =>
  [
    ...new Set(
      differences.flatMap(({ file: { path, from } }) => (from === undefined ? path : [path, from])),
    ),
  ].sort();

/** What Git calls the patch between two commits: the same wherever its lines are in the files. */
async function identify(
  git: Git,
  before: string,
  after: string,
  signal: AbortSignal | undefined,
): Promise<string> {
  const args = ['diff-tree', '-r', '-p', '--no-ext-diff', '--no-textconv', before, after];
  const input = await git(args, { signal });
  return String(await git(['patch-id', '--stable'], { input, signal })).split(' ', 1)[0] ?? '';
}
