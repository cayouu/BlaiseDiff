/** The simulated commits of the bench. */
import { clean, createMatcher } from '../../src/core/search.ts';
import {
  WORKING_TREE,
  type Branch,
  type Commit,
  type ComparedFile,
  type FileStatus,
  type HostMessage,
  type Label,
  type Search,
  type Stash,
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

/**
 * A commit is the parent of the one before it, unless `parents` gives other numbers, counted from
 * the first commit of its story.
 */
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

/** A history where every case of the graph shows: branches that are merged or not, two roots. */
const tangledDescriptions: Description[] = [
  {
    subject: 'Add the payment form',
    author: 'Grace Hopper',
    age: 2 * HOUR,
    labels: [label('branch', 'feature/payment')],
    parents: [2],
  },
  {
    subject: 'Round the total to the nearest cent',
    age: 5 * HOUR,
    labels: [label('currentBranch', 'main')],
    parents: [3],
    files: [file('modified', 'src/cart/total.ts', [2, 1])],
  },
  { subject: 'Start the payment page', author: 'Grace Hopper', age: DAY, parents: [3] },
  {
    subject: "Merge branches 'feature/export' and 'feature/search'",
    age: 2 * DAY,
    labels: [label('remoteBranch', 'origin/main'), label('tag', 'v1.1')],
    parents: [4, 5, 6],
  },
  { subject: 'Compute the total', age: 3 * DAY, parents: [7] },
  {
    subject: 'Export the cart as a spreadsheet',
    author: 'Grace Hopper',
    age: 4 * DAY,
    labels: [label('remoteBranch', 'origin/feature/export')],
    parents: [7],
  },
  {
    subject: 'Search the products by name',
    author: 'Alan Turing',
    age: 5 * DAY,
    labels: [label('branch', 'feature/search')],
    parents: [8],
  },
  { subject: 'Add the cart', age: 6 * DAY, parents: [9] },
  { subject: 'Index the products', author: 'Alan Turing', age: 7 * DAY, parents: [9] },
  {
    subject: 'Merge the user guide, which had its own repository',
    age: 8 * DAY,
    labels: [label('tag', 'v1.0')],
    parents: [10, 11],
  },
  { subject: 'Start the project', age: 30 * DAY, parents: [] },
  { subject: 'Write the user guide', author: 'Grace Hopper', age: 31 * DAY, parents: [12] },
  { subject: 'Start the user guide', author: 'Grace Hopper', age: 40 * DAY, parents: [] },
];

/** The commits of a simulated repository. */
export interface Story {
  /** The number of its most recent commit. */
  first: number;
  /** How many commits it has. */
  count: number;
  /** The number of its current commit. */
  head: number;
  descriptions: readonly Description[];
  /** What the user put aside, the last one first. */
  stashes?: readonly Stash[];
}

/** How many commits the usual history has. */
export const FEW = descriptions.length;

export const usual: Story = { first: 0, count: FEW, head: 0, descriptions };
/** The same, then the commits of another history, which have no description. */
export const huge: Story = { ...usual, count: 100_000 };
export const tangled: Story = {
  first: 1_000_000,
  count: tangledDescriptions.length,
  head: 1_000_001,
  descriptions: tangledDescriptions,
};

/** The number of the last stash, after those of all the commits. */
const FIRST_STASH = 2_000_000;
export const lastStash = hashOf(FIRST_STASH);

const stash = (
  index: number,
  age: number,
  described: Pick<Stash, 'base' | 'branch' | 'message'>,
) => ({
  index,
  hash: hashOf(FIRST_STASH + index),
  untracked: undefined,
  author: 'Ada Lovelace',
  date: now - age,
  ...described,
});

/** The usual commits, with stashes on two of them, and one on a commit that no branch has. */
export const aside: Story = {
  ...usual,
  stashes: [
    stash(0, HOUR / 4, { base: hashOf(0), branch: 'main', message: 'Show the taxes in the total' }),
    stash(1, 5 * DAY, {
      base: hashOf(4),
      branch: 'feature/export',
      message: `WIP on feature/export: ${hashOf(4).slice(0, 7)} Export the cart as a spreadsheet`,
    }),
    stash(2, 90 * DAY, { base: hashOf(3_000_000), branch: undefined, message: `Try ${long}` }),
  ],
};

const stashedFiles = [
  file('modified', 'src/cart/total.ts', [12, 3]),
  file('modified', 'images/logo.png'),
  file('untracked', 'src/cart/taxes.ts'),
];

/** The stashes that the list shows before a commit: those whose changes were on it. */
const stashesOn = ({ hash: commit }: Commit, stashes: readonly Stash[]): Commit[] =>
  stashes
    .filter(({ base }) => base === commit)
    .map(({ index, hash, base, message, author, date }) => ({
      ...{ hash, parents: [base], subject: message, author, date },
      labels: [label('stash', `stash@{${index}}`)],
    }));

/**
 * The parents of 16 commits in a row, counted from the first of them, where the commits have no
 * description: `main` and three branches that leave it, of which one is merged into another.
 */
const pattern = [
  ...[[1, 2], [3], [4, 5], [6], [7], [8], [9], [9]],
  ...[[9], [10], [11], [12, 13], [14], [14], [15], [16]],
];

const storyOf = (index: number) => (index >= tangled.first ? tangled : huge);

/** What the commit of this number in a story is, when nothing describes it. */
function repeat(number: number, described: number): Description {
  const position = (number - described) % pattern.length;
  const parents = (pattern[position] ?? []).map((parent) => number - position + parent);
  return { subject: `Commit number ${number}`, age: number * HOUR, parents };
}

function commitAt(index: number, story = storyOf(index)): Commit {
  const { first, count, descriptions: described } = story;
  const number = index - first;
  const { subject, author, age, labels, parents } =
    described[number] ?? repeat(number, described.length);
  return {
    hash: hashOf(index),
    parents: (parents ?? [number + 1])
      // The last commits have no parent among those of the story.
      .filter((parent) => parent < count)
      .map((parent) => hashOf(first + parent)),
    subject,
    author: author ?? 'Ada Lovelace',
    date: now - age,
    labels: labels ?? [],
  };
}

/** The branches that the labels of the commits show. */
export const branchesOf = ({ first, descriptions: described }: Story): Branch[] =>
  described.flatMap(({ labels = [] }, number) =>
    labels
      .filter(({ kind }) => kind !== 'tag')
      .map(({ kind, name }) => {
        const isRemote = kind === 'remoteBranch';
        const ref = `refs/${isRemote ? 'remotes' : 'heads'}/${name}`;
        return { ref, name, isRemote, commit: hashOf(first + number), upstream: undefined };
      }),
  );

export const branches = branchesOf(usual);

/** The numbers of the commits of a branch, the most recent ones first. All of them without it. */
function findBranch(story: Story, branch: string | undefined): number[] | undefined {
  const last = branchesOf(story).find(({ ref }) => ref === branch);
  if (!last) return undefined;
  const numberOf = (hash: string) => parseInt(hash.slice(-8), 16);
  const found = new Set([numberOf(last.commit)]);
  // A set gives what it holds in the order of the additions, even those made on the way.
  for (const index of found) {
    for (const parent of commitAt(index, story).parents) found.add(numberOf(parent));
  }
  return [...found].sort((one, other) => one - other);
}

/** The same, among the commits that the user looks for. */
function findCommits(
  story: Story,
  branch: string | undefined,
  search: Search | undefined,
): number[] | undefined {
  const { first, count, descriptions: described } = story;
  const all = findBranch(story, branch);
  if (!search) return all;
  const isSought = createMatcher(search);
  const { path } = search;
  const changes = ({ path: changed, from }: ComparedFile) =>
    path === undefined || changed === path || changed.startsWith(`${path}/`) || from === path;
  return (all ?? Array.from({ length: count }, (_, number) => first + number)).filter((index) => {
    const { body = '', files = [] } = described[index - first] ?? {};
    return isSought(commitAt(index, story), body) && (path === undefined || files.some(changes));
  });
}

/**
 * The commits that follow the first `from` ones in a story, or among those of one of its branches,
 * or among those that the user looks for.
 */
export function readHistory(story: Story, from = 0, branch?: string, sought?: Search): HostMessage {
  const { first, count, head, stashes = [] } = story;
  const search = clean(sought);
  const shown = findCommits(story, branch, search);
  const total = shown?.length ?? count;
  const size = Math.min(Math.max(from, 500), 10_000, total - from);
  const isHeadShown = count > 0 && (shown?.includes(head) ?? true);
  return {
    type: 'history',
    repository: 'shop',
    from,
    commits: Array.from({ length: size }, (_, index) =>
      commitAt(shown?.[from + index] ?? first + from + index, story),
    ).flatMap((commit) => [...(search ? [] : stashesOn(commit, stashes)), commit]),
    isComplete: from + size === total,
    head: isHeadShown ? hashOf(head) : undefined,
    search,
  };
}

/**
 * Makes what answers the questions of the tab about the commits of a story, like the extension.
 * `sought` is what the tab looks for when it opens.
 */
export function simulate(story = huge, sought?: Search) {
  /** The branch that the tab asked for. */
  let shown: string | undefined;
  let search = sought;
  return (message: WebviewMessage): HostMessage[] => {
    const { repository } = { repository: 'shop', ...message };
    if (message.type === 'more') return [readHistory(story, message.from, shown, search)];
    if (message.type === 'filter') {
      const all = branchesOf(story);
      shown = all.find(({ ref }) => ref === message.branch)?.ref;
      const base = 'refs/remotes/origin/main';
      return [
        { type: 'branches', repository, all, base, shown },
        { type: 'reading', repository },
        readHistory(story, 0, shown, search),
      ];
    }
    if (message.type === 'search') {
      search = message;
      return [{ type: 'reading', repository }, readHistory(story, 0, shown, search)];
    }
    if (message.type === 'inspect') return [readDetails(message.commit)];
    if (message.type === 'findFork') {
      const { repository, one, other } = message;
      // As if the second commit came from the first one, unless it is the last of the list.
      const fork = one === hashOf(FEW - 1) ? undefined : one;
      return [{ type: 'fork', repository, one, other, fork }];
    }
    if (message.type === 'compare') return [readFiles(message.before, message.after)];
    return [];
  };
}

const describe = (index: number): Description | undefined => {
  const { first, descriptions: described } = storyOf(index);
  return described[index - first];
};

function readDetails(hash: string): HostMessage {
  const index = parseInt(hash.slice(-8), 16);
  const { parents, subject, author: name, date } = commitAt(index);
  const { body = '', committer = name } = describe(index) ?? {};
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
  const { files = [] } = index < FIRST_STASH ? (describe(index) ?? {}) : { files: stashedFiles };
  return { type: 'files', repository: 'shop', before, after, files };
}
