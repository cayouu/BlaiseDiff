import { expect, it } from 'vitest';
import { noChanges, shop } from '../../bench/page/scenarios.ts';
import type { FileChange, Repository } from '../../src/protocol.ts';
import { findChoices } from '../../webview/commitChoices.ts';

const files = (...paths: string[]): FileChange[] =>
  paths.map((path) => ({ path, from: undefined, status: 'modified' }));

/** The buttons for these files, for instance `staged 2`. */
const choicesFor = (
  groups: Partial<Repository['groups']>,
  { amend = false, operation }: { amend?: boolean; operation?: Repository['operation'] } = {},
) =>
  findChoices({ ...shop, operation, groups: { ...noChanges, ...groups } }, amend).map(
    ({ label, all, count }) => `${label.replace('commit.', '')} ${count}${all ? ' *' : ''}`,
  );

it('has nothing to commit without changes', () => {
  expect(choicesFor({})).toEqual([]);
});

it('commits everything when nothing is staged', () => {
  expect(choicesFor({ unstaged: files('a'), untracked: files('b') })).toEqual(['all 2 *']);
});

it('offers the staged files first', () => {
  expect(choicesFor({ staged: files('a') })).toEqual(['staged 1']);
  expect(choicesFor({ staged: files('a'), untracked: files('b') })).toEqual([
    'staged 1',
    'all 2 *',
  ]);
});

it('counts a partly staged file once', () => {
  expect(choicesFor({ staged: files('a', 'b'), unstaged: files('b') })).toEqual([
    'staged 2',
    'all 2 *',
  ]);
});

it('can change only the message of the last commit', () => {
  expect(choicesFor({}, { amend: true })).toEqual(['wording 0']);
  expect(choicesFor({ unstaged: files('a') }, { amend: true })).toEqual(['wording 0', 'all 1 *']);
  expect(choicesFor({ staged: files('a') }, { amend: true })).toEqual(['staged 1']);
});

it('can end a merge that has no change left', () => {
  expect(choicesFor({}, { operation: 'merge' })).toEqual(['staged 0']);
});
