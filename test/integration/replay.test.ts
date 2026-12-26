import { chmod, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'vitest';
import { countLost, readRebase, readSubject } from '../../src/git/commits.ts';
import {
  findOperation,
  findStop,
  forgetPreparedMessage,
  readPreparedMessage,
  readProgress,
  readSides,
} from '../../src/git/operation.ts';
import { explain } from '../../src/git/problems.ts';
import { createWriter } from '../../src/git/run.ts';
import { makeRepository } from './temporary.ts';

const BRANCH = 'feature/shop';
type Replay = Parameters<typeof findStop>[2];

/** `main` and a branch whose second commit, out of three, conflicts with it. */
async function makeSeries(context: TestContext) {
  const repository = await makeRepository('series', context);
  const { directory, git, run } = repository;
  // Nobody would see an editor. This one makes the command fail.
  await run('config', 'core.editor', 'false');
  const write = createWriter('git', directory);
  return {
    ...repository,
    write,
    /** Runs a command that must stop, and tells why. */
    stop: async (operation: Replay, args: readonly string[], input?: string) => {
      const error: unknown = await write(args, { input }).then(
        () => context.expect.fail('Git did not stop.'),
        (reason: unknown) => reason,
      );
      return { error, reason: await findStop(directory, git, operation, error) };
    },
    subjects: async () => (await run('log', '--format=%s')).split('\n'),
    resolve: async (content: string) => {
      await writeFile(join(directory, 'price.js'), content);
      await run('add', 'price.js');
    },
    /** Where the operation in progress is, with the message of the commit. */
    where: async (operation: Replay) => {
      const { commit, left } = await readProgress(directory, operation);
      return [commit && (await readSubject(git, commit)), left];
    },
  };
}

describe.concurrent('a series of commits', () => {
  it('stops on a conflict, then goes on without an editor', async (context) => {
    const { directory, run, write, stop, subjects, resolve, where } = await makeSeries(context);
    const commits = await run('rev-list', '--reverse', `main..${BRANCH}`);
    const { reason } = await stop('cherryPick', ['cherry-pick', '--stdin'], commits);
    context.expect(reason).toBe('conflicts');
    context.expect(await where('cherryPick')).toEqual(['Add a discount', 1]);

    context
      .expect((await stop('cherryPick', ['cherry-pick', '--continue'])).reason)
      .toBe('conflicts');
    await resolve('export const price = 9;\n');
    await write(['cherry-pick', '--continue']);
    context.expect(await findOperation(directory)).toBeUndefined();
    context
      .expect(await subjects())
      .toEqual([
        'Add the currency',
        'Add a discount',
        'Add the stock',
        'Raise the price',
        'Start the project',
      ]);
  });

  it('knows both sides of what it stopped on', async (context) => {
    const { directory, run, write, stop } = await makeSeries(context);
    const [main, shop, pick] = await Promise.all([
      run('rev-parse', 'main'),
      run('rev-parse', BRANCH),
      run('rev-parse', `${BRANCH}~1`),
    ]);
    const sides = async () => readSides(directory, await findOperation(directory));
    const none = { branch: undefined, other: undefined };
    context.expect(await sides()).toEqual(none);
    await stop('cherryPick', ['cherry-pick', pick]);
    context.expect(await sides()).toEqual(none);
    await write(['cherry-pick', '--abort']);

    await run('merge', '--quiet', BRANCH).catch(() => undefined);
    context.expect(await sides()).toEqual({ branch: undefined, other: shop });
    await run('merge', '--abort');

    await run('switch', '--quiet', BRANCH);
    for (const backend of ['--merge', '--apply']) {
      await stop('rebase', ['rebase', backend, 'main']);
      context.expect(await sides()).toEqual({ branch: BRANCH, other: main });
      await write(['rebase', '--abort']);
    }
    await run('checkout', '--quiet', '--detach');
    await stop('rebase', ['rebase', 'main']);
    context.expect(await sides()).toEqual({ branch: undefined, other: main });
  });

  it('is still in progress once the user has committed by themselves', async (context) => {
    const { directory, run, write, stop, subjects, resolve, where } = await makeSeries(context);
    await stop('cherryPick', ['cherry-pick', `main..${BRANCH}`]);
    await resolve('export const price = 9;\n');
    await run('commit', '--quiet', '--message=Mine');
    context.expect(await findOperation(directory)).toBe('cherryPick');
    context.expect(await where('cherryPick')).toEqual([undefined, 1]);
    await write(['cherry-pick', '--continue']);
    context.expect((await subjects()).slice(0, 2)).toEqual(['Add the currency', 'Mine']);
  });

  it('is reverted in the same way', async (context) => {
    const { directory, run, stop, resolve, where } = await makeSeries(context);
    await run('checkout', '--quiet', BRANCH);
    await resolve('export const price = 9;\n');
    await run('commit', '--quiet', '--message=Change the discount');
    const { reason } = await stop('revert', ['revert', 'HEAD~2', 'HEAD~3']);
    context.expect(reason).toBe('conflicts');
    context.expect(await where('revert')).toEqual(['Add a discount', 1]);
    await resolve('export const price = 10;\n');
    await run('commit', '--quiet', '--message=Mine');
    context.expect(await findOperation(directory)).toBe('revert');
    context.expect(await where('revert')).toEqual([undefined, 1]);
  });

  it.for(['--merge', '--apply'])('is rebased (%s)', async (backend, context) => {
    const { directory, run, write, stop, subjects, resolve, where } = await makeSeries(context);
    await run('checkout', '--quiet', BRANCH);
    const { reason } = await stop('rebase', ['rebase', backend, 'refs/heads/main']);
    context.expect(reason).toBe('conflicts');
    context.expect(await where('rebase')).toEqual(['Add a discount', 1]);
    await resolve('export const price = 9;\n');
    await write(['rebase', '--continue']);
    context.expect(await findOperation(directory)).toBeUndefined();
    context.expect((await subjects()).slice(0, 2)).toEqual(['Add the currency', 'Add a discount']);
  });
});

describe.concurrent('a commit that changes nothing', () => {
  it('stops a cherry-pick, alone or among others', async (context) => {
    const { directory, write, stop, subjects, where } = await makeSeries(context);
    await write(['cherry-pick', `${BRANCH}~2`]);
    context
      .expect((await stop('cherryPick', ['cherry-pick', `${BRANCH}~2`])).reason)
      .toBe('nothing');
    await write(['cherry-pick', '--skip']);
    context.expect(await findOperation(directory)).toBeUndefined();

    const both = ['cherry-pick', `${BRANCH}~2`, BRANCH];
    context.expect((await stop('cherryPick', both)).reason).toBe('nothing');
    context.expect(await where('cherryPick')).toEqual(['Add the stock', 1]);
    await write(['cherry-pick', '--skip']);
    context.expect((await subjects()).slice(0, 2)).toEqual(['Add the currency', 'Add the stock']);
  });

  it('stops a cherry-pick once the user has kept their own side', async (context) => {
    const { stop, resolve } = await makeSeries(context);
    await stop('cherryPick', ['cherry-pick', `${BRANCH}~1`]);
    await resolve('export const price = 12;\n');
    context
      .expect((await stop('cherryPick', ['cherry-pick', '--continue'])).reason)
      .toBe('nothing');
  });

  it('ends a revert, which leaves a message behind', async (context) => {
    const { directory, write, stop } = await makeSeries(context);
    await write(['revert', 'main']);
    context.expect((await stop('revert', ['revert', 'main~1'])).reason).toBe('nothing');
    context.expect(await findOperation(directory)).toBeUndefined();
    context.expect(await readPreparedMessage(directory)).toMatch(/^Revert "Raise the price"/);
    await forgetPreparedMessage(directory);
    await forgetPreparedMessage(directory);
    context.expect(await readPreparedMessage(directory)).toBe('');
  });
});

describe.concurrent('a refusal', () => {
  it.for([
    ['cherryPick', 'cherry-pick'],
    ['revert', 'revert'],
  ] as const)('is not a stop (%s)', async ([operation, command], context) => {
    const { directory, run, stop } = await makeSeries(context);
    const refuse = async (revision: string) => {
      const { error, reason } = await stop(operation, [command, revision]);
      context.expect(reason).toBeUndefined();
      context.expect(await findOperation(directory)).toBeUndefined();
      return explain(error).reason;
    };
    const commit = operation === 'revert' ? 'main' : `${BRANCH}~1`;
    await writeFile(join(directory, 'price.js'), 'export const price = 13;\n');
    context.expect(await refuse(commit)).toBe('localChanges');
    await run('add', 'price.js');
    context.expect(await refuse(commit)).toBe('localChanges');
    await run('reset', '--quiet', '--hard');

    await run('merge', '--quiet', '--no-edit', '-Xours', BRANCH);
    context.expect(await refuse('main')).toBe('mergeCommit');
  });

  it('can come from the files of the user in the middle of a series', async (context) => {
    const { directory, stop, where } = await makeSeries(context);
    await writeFile(join(directory, 'price.js'), 'export const price = 13;\n');
    const { error, reason } = await stop('cherryPick', ['cherry-pick', `main..${BRANCH}`]);
    context.expect(reason).toBeUndefined();
    context.expect(explain(error).reason).toBe('localChanges');
    context.expect(await findOperation(directory)).toBe('cherryPick');
    context.expect(await where('cherryPick')).toEqual([undefined, 1]);
  });

  it('can come from a hook, whose words are kept', async (context) => {
    const { directory, write, stop, subjects } = await makeSeries(context);
    const hook = join(directory, '.git', 'hooks', 'prepare-commit-msg');
    await writeFile(hook, '#!/bin/sh\necho "No ticket number." >&2\nexit 1\n');
    await chmod(hook, 0o755);
    const { error, reason } = await stop('cherryPick', ['cherry-pick', BRANCH]);
    context.expect(reason).toBeUndefined();
    context.expect(explain(error).details).toContain('No ticket number.');
    context.expect(await findOperation(directory)).toBe('cherryPick');

    await rm(hook);
    await write(['cherry-pick', '--continue']);
    context.expect((await subjects())[0]).toBe('Add the currency');
  });

  it('can come from a key that is missing', async (context) => {
    const { run, stop } = await makeSeries(context);
    await run('config', 'commit.gpgSign', 'true');
    await run('config', 'gpg.program', 'missing');
    const { error, reason } = await stop('cherryPick', ['cherry-pick', BRANCH]);
    context.expect(reason).toBeUndefined();
    context.expect(explain(error).reason).toBe('signature');
  });
});

it('counts what a rebase would change', async (context) => {
  const { git, run } = await makeSeries(context);
  await run('checkout', '--quiet', BRANCH);
  context
    .expect(await readRebase(git, 'refs/heads/main'))
    .toEqual({ replayed: 3, merges: 0, pushed: 0 });

  // `main` already has the first commit, under another hash.
  await run('update-ref', 'refs/remotes/origin/feature/shop', `${BRANCH}~1`);
  await run('checkout', '--quiet', 'main');
  await run('cherry-pick', `${BRANCH}~2`);
  await run('checkout', '--quiet', BRANCH);
  await run('checkout', '--quiet', '-b', 'side', `${BRANCH}~2`);
  await run('commit', '--quiet', '--allow-empty', '--message=Aside');
  await run('checkout', '--quiet', BRANCH);
  await run('merge', '--quiet', '--no-edit', 'side');
  const read = () => readRebase(git, 'refs/heads/main', 'origin/feature/shop');
  context.expect(await read()).toEqual({ replayed: 3, merges: 1, pushed: 2 });
  await run('config', 'rebase.rebaseMerges', 'rebase-cousins');
  context.expect(await read()).toMatchObject({ merges: 0 });
  await run('update-ref', '-d', 'refs/remotes/origin/feature/shop');
  context.expect(await read()).toMatchObject({ pushed: 0 });
});

it('counts the commits that a branch would lose if it moved', async (context) => {
  const { git, run } = await makeSeries(context);
  const start = await run('rev-parse', 'main~1');
  context.expect(await countLost(git, 'refs/heads/main', start)).toBe(1);
  context.expect(await countLost(git, `refs/heads/${BRANCH}`, start)).toBe(3);
  await run('checkout', '--quiet', '--detach', BRANCH);
  context.expect(await countLost(git, 'HEAD', start)).toBe(0);
  await run('commit', '--quiet', '--allow-empty', '--message=Mine');
  context.expect(await countLost(git, 'HEAD', start)).toBe(1);
});
