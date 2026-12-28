/** Reads what Git says of the commits. NUL separates the fields: none of them can contain it. */
import type { Commit, CommitDetails, Label } from '../protocol.ts';

/** A branch or a tag, and the commit it is on. */
export interface Ref {
  /** Its full name, such as `refs/heads/main`. */
  ref: string;
  commit: string;
  label: Label;
  /** The full name of the branch that this one follows, if any. */
  upstream?: string | undefined;
}

/** What to ask `git for-each-ref` for. */
export const REF_FORMAT =
  '%(refname)%00%(objectname)%00%(*objectname)%00%(HEAD)%00%(symref)%00%(upstream)';

const folders = [
  ['refs/heads/', 'branch'],
  ['refs/remotes/', 'remoteBranch'],
  ['refs/tags/', 'tag'],
] as const;

export function parseRefs(output: string): Ref[] {
  const refs: Ref[] = [];
  for (const line of output.split('\n')) {
    const [ref = '', object = '', tagged = '', head, target, upstream] = line.split('\0');
    const folder = folders.find(([start]) => ref.startsWith(start));
    // `origin/HEAD` is another name of a branch that is already there.
    if (!folder || target !== '') continue;
    const [start, kind] = folder;
    refs.push({
      ref,
      // An annotated tag is an object of its own, which leads to the commit.
      commit: tagged || object,
      label: { kind: head === '*' ? 'currentBranch' : kind, name: ref.slice(start.length) },
      upstream: upstream === '' ? undefined : upstream,
    });
  }
  return refs;
}

/** The branch that a clone starts on, from what `parseRefs` reads. The one of `origin` first. */
export function parseDefaultBranch(output: string): string | undefined {
  const targets = new Map<string, string>();
  for (const line of output.split('\n')) {
    const [ref = '', , , , target = ''] = line.split('\0');
    if (/^refs\/remotes\/.+\/HEAD$/.test(ref) && target !== '') targets.set(ref, target);
  }
  return targets.get('refs/remotes/origin/HEAD') ?? targets.values().next().value;
}

const labelOrder: readonly Label['kind'][] = [
  'head',
  'currentBranch',
  'branch',
  'remoteBranch',
  'tag',
  'stash',
];

/** The labels of each commit, those that matter most first. */
export function groupLabels(refs: readonly Ref[]): Map<string, Label[]> {
  const groups = new Map<string, Label[]>();
  const rank = ({ label }: Ref) => labelOrder.indexOf(label.kind);
  for (const { commit, label } of refs.toSorted((one, other) => rank(one) - rank(other))) {
    const group = groups.get(commit);
    if (group) group.push(label);
    else groups.set(commit, [label]);
  }
  return groups;
}

/** What to ask `git log -z` for, to list the commits. */
export const COMMIT_FORMAT = '%H%x00%P%x00%aN%x00%at%x00%s';
/** The same, then what the message says after its subject: the user may look for words in it. */
export const MESSAGE_FORMAT = `${COMMIT_FORMAT}%x00%b`;

export function parseCommits(
  output: string,
  labels: ReadonlyMap<string, readonly Label[]>,
): Commit[] {
  return parseMessages(output, labels, 5).map(([commit]) => commit);
}

/** Reads the commits, each with the rest of its message when Git wrote it: `width` is then 6. */
export function parseMessages(
  output: string,
  labels: ReadonlyMap<string, readonly Label[]>,
  width: 5 | 6 = 6,
): [commit: Commit, body: string][] {
  const fields = output.split('\0');
  const commits: [Commit, string][] = [];
  // Git also ends the last commit with NUL.
  for (let index = 0; index < fields.length - 1; index += width) {
    const commit = fields.slice(index, index + width);
    const [hash = '', parents = '', author = '', date = '', subject = '', body = ''] = commit;
    commits.push([
      {
        hash,
        parents: parseParents(parents),
        author,
        date: parseDate(date),
        subject,
        labels: [...(labels.get(hash) ?? [])],
      },
      body,
    ]);
  }
  return commits;
}

/** What to ask `git log` for, to show a single commit. */
export const DETAILS_FORMAT = '%H%x00%P%x00%aN%x00%aE%x00%at%x00%cN%x00%cE%x00%ct%x00%s%x00%b';

export function parseDetails(output: string): CommitDetails {
  const fields = output.split('\0');
  const [hash = '', parents = '', ...signatures] = fields;
  const signature = ([name = '', email = '', date = '']: string[]) => ({
    name,
    email,
    date: parseDate(date),
  });
  return {
    hash,
    parents: parseParents(parents),
    subject: fields[8] ?? '',
    body: (fields[9] ?? '').trim(),
    author: signature(signatures),
    committer: signature(signatures.slice(3)),
  };
}

/** The first commit has none. */
const parseParents = (hashes: string) => (hashes === '' ? [] : hashes.split(' '));

/** The last second that JavaScript can write as a date. */
const LAST_DATE = 8.64e12;

/** Some tools made commits whose date is missing or makes no sense. */
export function parseDate(seconds: string): number {
  const date = Number(seconds);
  return date >= 0 && date <= LAST_DATE ? date : 0;
}
