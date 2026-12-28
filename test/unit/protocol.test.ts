import { describe, expect, it } from 'vitest';
import { hashOf, simulate } from '../../bench/page/commits.ts';
import { scenarios, shop } from '../../bench/page/scenarios.ts';
import { everything } from '../../src/core/search.ts';
import { parseHostMessage, parseWebviewMessage } from '../../src/protocol.ts';

const after = hashOf(1);
const before = hashOf(2);

/** What arrives on the other side: a property that is `undefined` is lost on the way. */
const send = (message: unknown): unknown => JSON.parse(JSON.stringify(message));

describe('parseWebviewMessage', () => {
  const draft = { text: 'Fix the total', amend: false };

  it.each([
    { type: 'ready' },
    { type: 'show', repository: 'shop' },
    { type: 'open', repository: 'shop', group: 'staged', path: 'a.txt', pin: false },
    { type: 'stage', repository: 'shop', group: 'conflicts', paths: ['a.txt'] },
    { type: 'unstage', repository: 'shop', paths: [] },
    { type: 'discard', repository: 'shop', group: 'untracked', paths: ['a.txt'] },
    { type: 'draft', repository: 'shop', draft },
    { type: 'commit', repository: 'shop', draft, all: true, push: false },
    { type: 'stash', repository: 'shop', message: '', includeUntracked: true },
    { type: 'stashFiles', repository: 'shop', group: 'staged', paths: ['a.txt'] },
    { type: 'applyStash', repository: 'shop', stash: after },
    { type: 'popStash', repository: 'shop', stash: after },
    { type: 'dropStash', repository: 'shop', stash: after },
    { type: 'push', repository: 'shop' },
    { type: 'more', repository: 'shop', from: 500 },
    { type: 'filter', repository: 'shop', branch: 'refs/heads/main' },
    { type: 'filter', repository: 'shop' },
    { type: 'search', repository: 'shop', text: 'total' },
    { type: 'search', repository: 'shop', text: '', content: 'tax', since: 1, until: 86_400 },
    {
      type: 'search',
      repository: 'shop',
      text: '',
      author: 'Ana',
      path: 'src/cart.ts',
      lines: undefined,
    },
    {
      type: 'search',
      repository: 'shop',
      text: '',
      path: 'src/cart.ts',
      lines: { from: 3, to: 5, commit: after },
    },
    { type: 'checkout', repository: 'shop', commit: after },
    { type: 'checkoutBranch', repository: 'shop', branch: 'refs/heads/main' },
    { type: 'createBranch', repository: 'shop', commit: after },
    { type: 'createTag', repository: 'shop', commit: after },
    { type: 'deleteTag', repository: 'shop', ref: 'refs/tags/v1.0' },
    { type: 'cleanUp', repository: 'shop' },
    {
      type: 'restoreFile',
      repository: 'shop',
      before: undefined,
      after,
      path: 'a.txt',
      name: '3c6ef36',
    },
    { type: 'merge', repository: 'shop', ref: 'refs/heads/feature/export' },
    { type: 'abort', repository: 'shop' },
    { type: 'resolveWithClaude', repository: 'shop' },
    { type: 'openOnHost', repository: 'shop', commit: after },
    { type: 'cherryPick', repository: 'shop', commit: after, other: undefined },
    { type: 'reset', repository: 'shop', commit: after },
    { type: 'rebase', repository: 'shop', onto: 'refs/remotes/origin/main' },
    { type: 'copyName', repository: 'shop', ref: 'refs/tags/v1.0' },
    { type: 'copy', repository: 'shop', commit: after },
    { type: 'inspect', repository: 'shop', commit: after },
    { type: 'compare', repository: 'shop', after },
    { type: 'compare', repository: 'shop', before, after: 'workingTree' },
    { type: 'findFork', repository: 'shop', one: before, other: after },
    {
      type: 'openDiff',
      ...{ repository: 'shop', before, after, path: 'a.txt', pin: true },
      names: { before: 'main', after: 'feature' },
    },
    { type: 'openAll', repository: 'shop', before, after, title: 'Fix the total' },
    { type: 'closeProblem' },
  ])('accepts $type', (message) => {
    expect(parseWebviewMessage(send(message))).toEqual(message);
  });

  it.each([
    undefined,
    null,
    'ready',
    [],
    {},
    { type: 1 },
    { type: 'unknown' },
    { type: 'constructor' },
    { type: '__proto__' },
    { type: 'push' },
    { type: 'push', repository: 1 },
    { type: 'open', repository: 'shop', group: 'staged', path: 'a.txt' },
    { type: 'stage', repository: 'shop', group: 'staged', paths: ['a.txt'] },
    { type: 'discard', repository: 'shop', group: 'staged', paths: ['a.txt'] },
    { type: 'unstage', repository: 'shop', paths: 'a.txt' },
    { type: 'unstage', repository: 'shop', paths: ['a.txt', 2] },
    { type: 'draft', repository: 'shop', draft: { text: 'Fix the total' } },
    { type: 'commit', repository: 'shop', draft, all: 'yes', push: false },
    { type: 'stash', repository: 'shop', message: 'Try' },
    { type: 'stash', repository: 'shop', includeUntracked: false },
    // Only a hash: without one, the Git extension would act on another stash, or on all of them.
    { type: 'dropStash', repository: 'shop' },
    { type: 'dropStash', repository: 'shop', stash: 0 },
    { type: 'popStash', repository: 'shop', stash: 'stash@{0}' },
    { type: 'more', repository: 'shop', from: -1 },
    { type: 'filter', repository: 'shop', branch: 1 },
    { type: 'search', repository: 'shop' },
    { type: 'search', repository: 'shop', text: 'total', author: 1 },
    { type: 'search', repository: 'shop', text: 'total', path: ['src/cart.ts'] },
    // Lines are numbers, and those of a commit: Git reads anything else in its own way.
    { type: 'search', repository: 'shop', text: '', path: 'a.txt', lines: '3,5' },
    {
      type: 'search',
      ...{ repository: 'shop', text: '', path: 'a.txt' },
      lines: { from: '/total/', to: 5, commit: after },
    },
    {
      type: 'search',
      ...{ repository: 'shop', text: '', path: 'a.txt' },
      lines: { from: 3, to: 5.5, commit: after },
    },
    {
      type: 'search',
      ...{ repository: 'shop', text: '', path: 'a.txt' },
      lines: { from: 3, to: 5, commit: 'main' },
    },
    { type: 'search', repository: 'shop', text: '', path: 'a.txt', lines: { from: 3, to: 5 } },
    // The extension asks for the name of a new branch itself: the page only says where.
    { type: 'checkout', repository: 'shop', commit: 'main' },
    { type: 'checkout', repository: 'shop' },
    { type: 'createBranch', repository: 'shop', commit: '--force' },
    { type: 'createBranch', repository: 'shop' },
    { type: 'createTag', repository: 'shop', commit: 'main' },
    { type: 'merge', repository: 'shop' },
    { type: 'cherryPick', repository: 'shop', commit: after, other: 'main' },
    { type: 'reset', repository: 'shop', commit: 'HEAD~1' },
    { type: 'copy', repository: 'shop', commit: 'a secret' },
    // Only full hashes: Git would take something else for a branch or for an option.
    { type: 'inspect', repository: 'shop', commit: 'main' },
    { type: 'inspect', repository: 'shop', commit: '--output=a.txt' },
    { type: 'inspect', repository: 'shop', commit: `${after}\n--all` },
    { type: 'compare', repository: 'shop', before: 'HEAD~1', after },
    { type: 'compare', repository: 'shop', before: 'workingTree', after },
    { type: 'findFork', repository: 'shop', one: 'main', other: after },
    { type: 'openAll', repository: 'shop', before, title: 'Fix the total' },
  ])('refuses %j', (data) => {
    expect(parseWebviewMessage(data)).toBeUndefined();
  });
});

describe('parseHostMessage', () => {
  it.each(Object.entries(scenarios))('accepts the messages of the bench: %s', (_name, messages) => {
    for (const message of messages) expect(parseHostMessage(send(message))).toEqual(message);
  });

  it('accepts what the bench answers about a commit', () => {
    const answer = simulate();
    const answers = [
      ...answer({ type: 'inspect', repository: 'shop', commit: after }),
      ...answer({ type: 'compare', repository: 'shop', before, after }),
      ...answer({ type: 'filter', repository: 'shop', branch: 'refs/heads/feature/export' }),
      ...answer({ type: 'more', repository: 'shop', from: 500 }),
      ...answer({
        type: 'search',
        repository: 'shop',
        ...everything,
        text: 'total',
        path: 'src',
      }),
    ];
    expect(answers.map(({ type }) => type)).toEqual([
      ...['details', 'files', 'branches', 'reading', 'history', 'history', 'reading', 'history'],
    ]);
    for (const message of answers) expect(parseHostMessage(send(message))).toEqual(message);
  });

  it('accepts that nothing is running and that there is no problem', () => {
    expect(parseHostMessage({ type: 'activity' })).toEqual({ type: 'activity' });
    expect(parseHostMessage({ type: 'problem' })).toEqual({ type: 'problem' });
  });

  it('accepts the actions on the branches, and where the user wants the details', () => {
    const activity = { type: 'activity', action: 'checkout' };
    expect(parseHostMessage(activity)).toEqual(activity);
    const problem = { repository: 'shop', action: 'createBranch', details: 'fatal: bad name' };
    expect(parseHostMessage({ type: 'problem', problem })).toEqual({ type: 'problem', problem });
    const settings = { type: 'settings', settings: { details: 'below' } };
    expect(parseHostMessage(settings)).toEqual(settings);
  });

  it('accepts the commit that the user asked to see from an editor', () => {
    const reveal = { type: 'reveal', repository: 'shop', commit: after };
    expect(parseHostMessage(reveal)).toEqual(reveal);
    expect(parseHostMessage({ ...reveal, commit: 'main' })).toBeUndefined();
    expect(parseHostMessage({ type: 'reveal', commit: after })).toBeUndefined();
  });

  const valid = { status: 'ready', all: [{ id: 'shop', name: 'shop' }], shown: shop };

  it.each([
    { status: 'unknown' },
    { status: 'ready' },
    { status: 'ready', all: [{ id: 'shop' }] },
    { ...valid, shown: null },
    { ...valid, shown: {} },
    ...[
      { id: 1 },
      { branch: null },
      { hasRemote: undefined },
      { upstream: { name: 'origin/main', ahead: -1, behind: 0 } },
      { upstream: { name: 'origin/main', ahead: 1.5, behind: 0 } },
      { upstream: { name: 'origin/main', ahead: Number.NaN, behind: 0 } },
      { operation: 'bisect' },
      { groups: { conflicts: [], staged: [], unstaged: [] } },
      { groups: { conflicts: [], staged: [], unstaged: [], untracked: [{ path: 'a.txt' }] } },
    ].map((wrong) => ({ ...valid, shown: { ...shop, ...wrong } })),
  ])('refuses invalid repositories (%#)', (repositories) => {
    expect(parseHostMessage({ type: 'repositories', repositories })).toBeUndefined();
  });

  it.each([
    { type: 'activity', action: 'explode' },
    { type: 'problem', problem: { repository: 'shop', action: 'push' } },
    {
      type: 'problem',
      problem: { repository: 'shop', action: 'push', reason: 'unknown', details: '' },
    },
    { type: 'history', repository: 'shop', from: 0, commits: [{ hash: after }], isComplete: true },
    { type: 'history', repository: 'shop', from: 0, commits: [], isComplete: true, search: {} },
    { type: 'settings', settings: { details: 'above' } },
    { type: 'reading' },
    { type: 'files', repository: 'shop', after, files: [{ path: 'a.txt' }] },
    { type: 'stashes', repository: 'shop', stashes: [{ index: 0, hash: after }] },
  ])('refuses %j', (data) => {
    expect(parseHostMessage(data)).toBeUndefined();
  });
});
