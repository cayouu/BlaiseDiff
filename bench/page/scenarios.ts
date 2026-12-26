import { dictionaries } from '../../src/core/i18n.ts';
import { everything } from '../../src/core/search.ts';
import type {
  FileChange,
  FileStatus,
  GroupName,
  HostMessage,
  Repository,
  Search,
} from '../../src/protocol.ts';
import type { Comparison } from '../../webview/comparison.ts';
import { startOfDay } from '../../webview/dates.ts';
import {
  aside,
  branchesOf,
  FEW,
  hashOf,
  huge,
  lastStash,
  readHistory,
  tangled,
  usual,
  type Story,
} from './commits.ts';

const file = (status: FileStatus, path: string, from?: string): FileChange => ({
  path,
  from,
  status,
});

export const noChanges: Readonly<Record<GroupName, FileChange[]>> = {
  conflicts: [],
  staged: [],
  unstaged: [],
  untracked: [],
};

const some = {
  ...noChanges,
  staged: [
    file('modified', 'src/cart/total.ts'),
    file('renamed', 'src/cart/export.ts', 'src/export.ts'),
    file('added', 'docs/été 2026.md'),
  ],
  unstaged: [
    file('modified', 'README.md'),
    file('modified', 'src/cart/total.ts'),
    file('deleted', 'src/legacy/cart.js'),
  ],
  untracked: [file('untracked', 'src/cart/discount.ts'), file('untracked', 'notes.txt')],
};

export const inConflict = {
  ...noChanges,
  conflicts: [
    file('bothModified', 'src/cart/total.ts'),
    file('deletedByThem', 'src/legacy/cart.js'),
  ],
  staged: [file('modified', 'README.md')],
};

const many = {
  ...noChanges,
  staged: [file('modified', 'package.json')],
  unstaged: Array.from({ length: 10_000 }, (_, index) =>
    file('modified', `packages/package${index % 100}/src/file${index}.ts`),
  ),
};

const upstream = { name: 'origin/main', ahead: 2, behind: 1 };

export const shop: Repository = {
  id: 'shop',
  branch: 'main',
  tag: undefined,
  commit: hashOf(0),
  hasRemote: true,
  isOnGitHub: true,
  upstream,
  operation: undefined,
  progress: undefined,
  groups: some,
};

/** A repository that has no commit yet. */
const empty: Story = { ...usual, count: 0 };

const long = 'a-very-long-name-that-does-not-fit-in-the-tab-'.repeat(4);

/** What the tab looks for when it opens, in some of the scenarios. */
export const searches = {
  search: { ...everything, text: 'total' },
  'commits of an author': {
    ...everything,
    author: 'Grace Hopper',
  },
  'history of a file': {
    ...everything,
    path: 'src/cart/total.ts',
  },
  'history of lines': {
    ...everything,
    path: 'src/cart/total.ts',
    lines: { from: 12, to: 18, commit: hashOf(0) },
  },
  'search by date and in the changes': {
    ...everything,
    content: 'computeTotal(',
    since: startOfDay('2026-01-05'),
    until: startOfDay('2027-12-31', 1),
  },
  'search without result': {
    ...everything,
    text: 'nothing like this',
    author: 'Ada Lovelace',
    path: `${long}.ts`,
    lines: { from: 1204, to: 1204, commit: hashOf(0) },
  },
} satisfies Record<string, Search>;

/**
 * What the tab receives of a repository that differs from `shop` by these properties, with the
 * commits of a story, or only those that the user looks for.
 */
const show = (
  differences: Partial<Repository> = {},
  { text = '', amend = false } = {},
  story = usual,
  search?: Search,
): HostMessage[] => [
  {
    type: 'repositories',
    repositories: {
      status: 'ready',
      all: [{ id: 'shop', name: 'shop' }],
      shown: { ...shop, ...differences },
    },
  },
  { type: 'draft', repository: 'shop', draft: { text, amend } },
  {
    type: 'branches',
    repository: 'shop',
    all: branchesOf(story),
    base: 'refs/remotes/origin/main',
    shown: undefined,
  },
  { type: 'stashes', repository: 'shop', stashes: [...(story.stashes ?? [])] },
  readHistory(story, 0, undefined, search),
];

/** What the simulated extension host says when the tab is ready. */
export const scenarios = {
  changes: show({}, { text: 'Round the total' }),
  'nothing to commit': show({ upstream: { ...upstream, ahead: 0, behind: 0 }, groups: noChanges }),
  'nothing staged': show({ groups: { ...some, staged: [] } }, { text: 'Round the total' }),
  'commit to amend': show(
    { upstream: { ...upstream, ahead: 0, behind: 0 }, groups: noChanges },
    { text: 'Round the total\n\nTo the nearest cent.', amend: true },
  ),
  'first commit': show(
    {
      commit: undefined,
      hasRemote: false,
      upstream: undefined,
      groups: { ...noChanges, untracked: [file('untracked', 'README.md')] },
    },
    {},
    empty,
  ),
  'branch to publish': show({ branch: 'feature/discount', upstream: undefined }),
  'detached HEAD': show({ branch: undefined, tag: 'v1.0', upstream: undefined }),
  'merge in conflict': show(
    { operation: 'merge', groups: inConflict },
    { text: "Merge branch 'feature/export'" },
  ),
  'rebase in conflict': show({
    branch: undefined,
    upstream: undefined,
    operation: 'rebase',
    progress: { commit: { hash: hashOf(4), subject: 'Compute the total' }, left: 2 },
    groups: inConflict,
  }),
  'stash in conflict': show({ groups: inConflict }),
  'cherry-pick to continue': show(
    {
      operation: 'cherryPick',
      progress: {
        commit: { hash: hashOf(5), subject: 'Export the cart as a spreadsheet' },
        left: 0,
      },
      groups: { ...inConflict, conflicts: [] },
    },
    { text: 'Export the cart as a spreadsheet' },
  ),
  'push rejected': [
    ...show(),
    {
      type: 'problem',
      problem: {
        repository: 'shop',
        action: 'push',
        reason: 'behind',
        details:
          'To github.com:example/shop.git\n ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs',
      },
    },
  ],
  'unknown problem': [
    ...show(),
    {
      type: 'problem',
      problem: {
        repository: 'shop',
        action: 'commit',
        reason: undefined,
        details: 'src/cart/total.ts:12: missing semicolon\n'.repeat(30),
      },
    },
  ],
  'slow action': [...show(), { type: 'activity', action: 'push' }],
  'several repositories': [
    {
      type: 'repositories',
      repositories: {
        status: 'ready',
        all: [
          { id: 'shop', name: 'shop' },
          { id: 'api', name: 'services/api' },
        ],
        shown: shop,
      },
    },
    readHistory(usual),
  ],
  'long names': show({
    branch: `feature/${long}`,
    groups: { ...inConflict, untracked: [file('untracked', `${long}/${long}/${long}.ts`)] },
  }),
  '10,000 files': show({ groups: many }),
  stashes: show({}, { text: 'Round the total' }, aside),
  'stashes during a merge': show({ operation: 'merge', groups: inConflict }, {}, aside),
  stash: show({}, {}, aside),
  commit: show(),
  'commit with long names': show(),
  'commit from right to left': show(),
  'commit without changes': show(),
  'commit of 10,000 files': show(),
  'merge commit': show(),
  'root commit': show(),
  'two commits': show(),
  'two branches': show(),
  'branches with nothing in common': show(),
  'commit and working tree': show(),
  'branches and merges': show({ commit: hashOf(tangled.head) }, {}, tangled),
  '100,000 commits': show({}, {}, huge),
  search: show({}, {}, usual, searches.search),
  'commits of an author': show({}, {}, usual, searches['commits of an author']),
  'history of a file': show({}, {}, usual, searches['history of a file']),
  'history of lines': show({}, {}, usual, searches['history of lines']),
  'search by date and in the changes': show(
    {},
    {},
    usual,
    searches['search by date and in the changes'],
  ),
  'search without result': show({}, {}, usual, searches['search without result']),
  'details below': [{ type: 'settings', settings: { details: 'below' } }, ...show()],
  'commits on their way': show().slice(0, -1),
  'unreadable commits': [
    ...show().slice(0, -1),
    {
      type: 'unreadable',
      repository: 'shop',
      commit: undefined,
      reason: 'fatal: bad object 157ab6a6254d408545a5457af27883dcd06ca94b',
    },
  ],
  'no repository': [
    { type: 'repositories', repositories: { status: 'ready', all: [], shown: undefined } },
  ],
  'still looking': [{ type: 'repositories', repositories: { status: 'loading' } }],
  'Git unavailable': [{ type: 'repositories', repositories: { status: 'unavailable' } }],
} satisfies Record<string, HostMessage[]>;

/** The commits of the scenarios that do not have the usual ones. */
export const stories: Partial<Record<keyof typeof scenarios, Story>> = {
  'first commit': empty,
  'branches and merges': tangled,
  '100,000 commits': huge,
  stashes: aside,
  'stashes during a merge': aside,
  stash: aside,
};

/** The commit that is selected when the tab opens, in some of the scenarios. */
export const selections: Partial<Record<keyof typeof scenarios, string>> = {
  commit: hashOf(1),
  'merge commit': hashOf(2),
  'commit with long names': hashOf(5),
  'commit from right to left': hashOf(6),
  'commit without changes': hashOf(7),
  'commit of 10,000 files': hashOf(8),
  'root commit': hashOf(9),
  'commits of an author': hashOf(1),
  'history of a file': hashOf(3),
  'history of lines': hashOf(3),
  'details below': hashOf(1),
  stash: lastStash,
};

/** What is compared when the tab opens, in some of the scenarios. */
export const comparisons: Partial<Record<keyof typeof scenarios, Comparison>> = {
  'two commits': { before: hashOf(5), after: hashOf(1), sinceFork: false },
  'two branches': {
    before: 'refs/remotes/origin/main',
    after: 'refs/heads/main',
    sinceFork: true,
  },
  'branches with nothing in common': {
    before: hashOf(FEW - 1),
    after: 'refs/heads/feature/export',
    sinceFork: true,
  },
  'commit and working tree': { before: hashOf(3), after: 'workingTree', sinceFork: false },
};

/** The settings of the bench, in the order of its lists. The first value is the default one. */
export const settings = {
  scenario: Object.keys(scenarios),
  locale: Object.keys(dictionaries),
  theme: ['dark', 'light', 'high-contrast', 'high-contrast-light'],
  direction: ['ltr', 'rtl'],
};
