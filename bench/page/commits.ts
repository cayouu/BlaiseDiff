/** The simulated commits of the bench. */
import {
  WORKING_TREE,
  type Branch,
  type Commit,
  type ComparedFile,
  type FileStatus,
  type HostMessage,
  type Label,
  type WebviewMessage,
} from '../../src/protocol.ts';

const HOUR = 3600;
const DAY = 24 * HOUR;
const now = Math.floor(Date.now() / 1000);

const toHex = (value: number) => value.toString(16).padStart(8, '0');

/** A hash that looks like those of Git, and ends with the number of the commit. */
export const hashOf = (index: number) =>
  [0x9e3779b1, 0x85ebca77, 0xc2b2ae3d, 0x27d4eb2f]
    .map((factor) => toHex(((index + 1) * factor) % 2 ** 32))
    .join('') + toHex(index);

const file = (
  status: FileStatus,
  path: string,
  lines?: [added: number, removed: number],
  from?: string,
): ComparedFile => ({
  path,
  from,
  status,
  lines: lines && { added: lines[0], removed: lines[1] },
});

const label = (kind: Label['kind'], name: string): Label => ({ kind, name });

/** A commit is the parent of the one before it, unless `parents` gives other numbers. */
interface Description {
  subject: string;
  body?: string;
  author?: string;
  committer?: string;
  /** How long ago the author wrote it, in seconds. */
  age: number;
  labels?: Label[];
  parents?: number[];
  files?: ComparedFile[];
}

const long = 'a-very-long-name-that-does-not-fit-in-the-tab-'.repeat(4);

const descriptions: Description[] = [
  {
    subject: 'Round the total to the nearest cent',
    age: HOUR / 3,
    labels: [label('currentBranch', 'main')],
    files: [file('modified', 'src/cart/total.ts', [2, 1])],
  },
  {
    subject: 'Show the discount in the cart',
    body: 'The user now sees what they save before they pay.\n\n- one line for each discount\n- nothing when there is none',
    author: 'Grace Hopper',
    committer: 'Ada Lovelace',
    age: DAY,
    files: [
      file('modified', 'src/cart/cart.ts', [48, 12]),
      file('added', 'src/cart/discount.ts', [120, 0]),
      file('deleted', 'src/legacy/discount.js', [0, 1240]),
    ],
  },
  {
    subject: "Merge branch 'feature/export'",
    age: 3 * DAY,
    labels: [label('remoteBranch', 'origin/main'), label('tag', 'v1.0')],
    parents: [3, 4],
    files: [file('added', 'src/cart/export.ts', [64, 0]), file('modified', 'package.json', [3, 1])],
  },
  {
    subject: 'Compute the total',
    age: 4 * DAY,
    parents: [5],
    files: [file('modified', 'src/cart/total.ts', [31, 4])],
  },
  {
    subject: 'Export the cart as a spreadsheet',
    author: 'Grace Hopper',
    age: 5 * DAY,
    labels: [label('branch', 'feature/export'), label('remoteBranch', 'origin/feature/export')],
  },
  {
    subject: `Replace ${long}`,
    body: `See https://example.com/${long}`,
    author: long,
    age: 40 * DAY,
    labels: [
      label('branch', `fix/${long}`),
      label('remoteBranch', 'origin/fix/logo'),
      label('tag', 'v0.9'),
      label('tag', 'v0.9-beta'),
    ],
    files: [
      file('modified', 'images/logo.png'),
      file('renamed', 'src/cart/item.ts', [0, 0], 'src/item.ts'),
      file('typeChanged', `${long}/${long}.ts`, [1, 1]),
    ],
  },
  {
    subject: 'إصلاح حساب المجموع',
    body: 'المجموع الآن صحيح عند وجود خصم.',
    author: 'ليلى حداد',
    age: 200 * DAY,
    files: [file('modified', 'src/cart/total.ts', [5, 5])],
  },
  { subject: 'Do nothing', age: 400 * DAY },
  {
    subject: 'Import the old packages',
    age: 401 * DAY,
    files: Array.from({ length: 10_000 }, (_, index) =>
      file('added', `packages/package${index % 100}/src/file${index}.ts`, [index % 300, 0]),
    ),
  },
  {
    subject: 'First commit',
    age: 402 * DAY,
    parents: [],
    files: [file('added', 'README.md', [12, 0])],
  },
];

const describe = (index: number): Description =>
  descriptions[index] ?? { subject: `Commit number ${index}`, age: index * HOUR };

function commitAt(index: number): Commit {
  const { subject, author = 'Ada Lovelace', age, labels = [], parents } = describe(index);
  return {
    hash: hashOf(index),
    parents: (parents ?? [index + 1]).map(hashOf),
    subject,
    author,
    date: now - age,
    labels,
  };
}

/** The commits that follow the first `from` ones, in a history that has this many. */
export function readHistory(count: number, from = 0): HostMessage {
  const size = Math.min(Math.max(from, 500), 10_000, count - from);
  return {
    type: 'history',
    repository: 'shop',
    from,
    commits: Array.from({ length: size }, (_, index) => commitAt(from + index)),
    isComplete: from + size === count,
  };
}

/** How many commits the usual history has. */
export const FEW = descriptions.length;

/** The branches that the labels of the commits show. */
export const branches: Branch[] = descriptions.flatMap(({ labels = [] }, index) =>
  labels
    .filter(({ kind }) => kind !== 'tag')
    .map(({ kind, name }) => {
      const isRemote = kind === 'remoteBranch';
      const ref = `refs/${isRemote ? 'remotes' : 'heads'}/${name}`;
      return { ref, name, isRemote, commit: hashOf(index) };
    }),
);

/** Answers what the tab asks about the commits, like the extension. */
export function answer(message: WebviewMessage): HostMessage | undefined {
  if (message.type === 'more') return readHistory(100_000, message.from);
  if (message.type === 'inspect') return readDetails(message.commit);
  if (message.type === 'findFork') {
    const { repository, one, other } = message;
    // As if the second commit came from the first one, unless it is the last of the list.
    const fork = one === hashOf(FEW - 1) ? undefined : one;
    return { type: 'fork', repository, one, other, fork };
  }
  if (message.type === 'compare') return readFiles(message.before, message.after);
  return undefined;
}

function readDetails(hash: string): HostMessage {
  const index = parseInt(hash.slice(-8), 16);
  const { parents, subject, author: name, date } = commitAt(index);
  const { body = '', committer = name } = describe(index);
  const sign = (person: string) => ({ name: person, email: 'someone@example.com', date });
  const details = {
    hash,
    parents,
    subject,
    body,
    author: sign(name),
    committer: sign(committer),
  };
  return { type: 'details', repository: 'shop', details };
}

function readFiles(before: string | undefined, after: string): HostMessage {
  if (after === WORKING_TREE) {
    const files = [file('modified', 'README.md', [4, 2]), file('untracked', 'notes.txt')];
    return { type: 'files', repository: 'shop', before, after, files };
  }
  const index = parseInt(after.slice(-8), 16);
  const { files = [] } = describe(index);
  return { type: 'files', repository: 'shop', before, after, files };
}
