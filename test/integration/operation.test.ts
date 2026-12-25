import { join } from 'node:path';
import { describe, it } from 'vitest';
import { findOperation, readPreparedMessage } from '../../src/git/operation.ts';
import { git } from '../fixtures/repositories.ts';
import { makeDirectory, makeRepository } from './temporary.ts';

const BRANCH = 'feature/discount';

describe.concurrent('findOperation', () => {
  it.for([
    ['merge', ['merge', BRANCH]],
    ['rebase', ['rebase', '--merge', BRANCH]],
    ['rebase', ['rebase', '--apply', BRANCH]],
    ['cherryPick', ['cherry-pick', BRANCH]],
    ['revert', ['revert', '--no-edit', BRANCH]],
  ] as const)('finds a %s in conflict (%j)', async ([operation, command], context) => {
    const { directory, run } = await makeRepository('conflict', context);
    context.expect(await findOperation(directory)).toBeUndefined();

    await context.expect(run(...command)).rejects.toThrow();
    context.expect(await findOperation(directory)).toBe(operation);

    await run(command[0], '--abort');
    context.expect(await findOperation(directory)).toBeUndefined();
  });

  it('only finds what happens in its own worktree', async (context) => {
    const { directory, run } = await makeRepository('conflict', context);
    const other = join(await makeDirectory(context), 'other');
    await run('worktree', 'add', '--quiet', '--detach', other);
    await context.expect(git(other, ['merge', BRANCH])).rejects.toThrow();

    context.expect(await findOperation(other)).toBe('merge');
    context.expect(await findOperation(directory)).toBeUndefined();
  });
});

describe.concurrent('readPreparedMessage', () => {
  it.for([
    [['merge', BRANCH], "Merge branch 'feature/discount'"],
    [['merge', '--squash', BRANCH], 'Squashed commit of the following:'],
    [['cherry-pick', BRANCH], 'Add a discount'],
  ] as const)('finds the one of %j', async ([command, message], context) => {
    const { directory, run } = await makeRepository('conflict', context);
    context.expect(await readPreparedMessage(directory)).toBe('');

    await context.expect(run(...command)).rejects.toThrow();
    context.expect((await readPreparedMessage(directory)).split('\n', 1)).toEqual([message]);
  });
});
