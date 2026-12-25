import { describe, expect, it } from 'vitest';
import { scenarios, shop } from '../../bench/page/scenarios.ts';
import { parseHostMessage, parseWebviewMessage } from '../../src/protocol.ts';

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
    { type: 'commit', repository: 'shop', draft, all: true },
    { type: 'push', repository: 'shop' },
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
    { type: 'commit', repository: 'shop', draft, all: 'yes' },
  ])('refuses %j', (data) => {
    expect(parseWebviewMessage(data)).toBeUndefined();
  });
});

describe('parseHostMessage', () => {
  it.each(Object.entries(scenarios))('accepts the messages of the bench: %s', (_name, messages) => {
    for (const message of messages) expect(parseHostMessage(send(message))).toEqual(message);
  });

  it('accepts that nothing is running and that there is no problem', () => {
    expect(parseHostMessage({ type: 'activity' })).toEqual({ type: 'activity' });
    expect(parseHostMessage({ type: 'problem' })).toEqual({ type: 'problem' });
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
    { type: 'activity', action: 'reset' },
    { type: 'problem', problem: { repository: 'shop', action: 'push' } },
    {
      type: 'problem',
      problem: { repository: 'shop', action: 'push', reason: 'unknown', details: '' },
    },
  ])('refuses %j', (data) => {
    expect(parseHostMessage(data)).toBeUndefined();
  });
});
