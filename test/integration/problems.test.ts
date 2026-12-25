import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'vitest';
import { areDivergent, explain, hasConflicts } from '../../src/git/problems.ts';
import { git } from '../fixtures/repositories.ts';
import { createTeam } from '../fixtures/team.ts';
import { makeDirectory, makeRepository } from './temporary.ts';

/** Runs Git, which must fail, and returns the error the way the Git extension does. */
async function fail(directory: string, ...args: string[]) {
  try {
    await git(directory, args);
  } catch (error) {
    const { stdout, stderr, code } = error as { stdout: string; stderr: string; code: number };
    return { stdout, stderr, exitCode: code };
  }
  throw new Error(`"git ${args.join(' ')}" did not fail.`);
}

const reasonOf = (error: unknown) => explain(error).reason;

/** A repository whose remote has a new commit: `price.js` changed. */
async function makeTeam(context: TestContext) {
  const team = await createTeam('conflict', await makeDirectory(context));
  await team.receive('price.js', 'export const price = 11;\n');
  return team;
}

describe.concurrent('a push', () => {
  it('is behind the remote branch', async (context) => {
    const { directory, run } = await makeTeam(context);
    await run('commit', '--quiet', '--allow-empty', '--message=Mine');
    const push = () => fail(directory, 'push', 'origin', 'main:main');
    context.expect(reasonOf(await push())).toBe('behind');

    await run('fetch', '--quiet');
    context.expect(reasonOf(await push())).toBe('behind');
  });

  it('is refused by a rule of the remote', async (context) => {
    const { directory, remote } = await makeTeam(context);
    const hook = '#!/bin/sh\necho "This branch is protected."\nexit 1\n';
    await writeFile(join(remote, 'hooks', 'pre-receive'), hook, { mode: 0o755 });
    const problem = explain(await fail(directory, 'push', 'origin', 'main:new'));
    context.expect(problem.reason).toBe('refused');
    context.expect(problem.details).toContain('This branch is protected.');
  });
});

describe.concurrent('a pull', () => {
  it('asks how to bring the branches together', async (context) => {
    const { directory, run } = await makeTeam(context);
    await run('commit', '--quiet', '--allow-empty', '--message=Mine');
    const error = await fail(directory, 'pull');
    context.expect(areDivergent(error)).toBe(true);
    context.expect(hasConflicts(error)).toBe(false);
  });

  it.for(['--no-rebase', '--rebase'])('stops on conflicts (%s)', async (option, context) => {
    const { directory, run, write } = await makeTeam(context);
    await write('price.js', 'export const price = 13;\n');
    await run('commit', '--quiet', '--all', '--message=Mine');
    const error = await fail(directory, 'pull', option);
    context.expect(hasConflicts(error)).toBe(true);
    context.expect(areDivergent(error)).toBe(false);
  });

  it.for(['--no-rebase', '--rebase'])(
    'protects the local changes (%s)',
    async (option, context) => {
      const { directory } = await makeTeam(context);
      await writeFile(join(directory, 'price.js'), 'export const price = 13;\n');
      context.expect(reasonOf(await fail(directory, 'pull', option))).toBe('localChanges');
    },
  );

  it('does not find the remote branch', async (context) => {
    const { directory, remote, run } = await makeTeam(context);
    await run('push', '--quiet', '--set-upstream', 'origin', 'main:old');
    await git(remote, ['branch', '--delete', '--force', 'old']);
    context.expect(reasonOf(await fail(directory, 'pull'))).toBe('remoteBranchMissing');
  });
});

describe.concurrent('a fetch', () => {
  it.for(['missing.git', 'https://127.0.0.1:1/missing.git'])(
    'does not reach %s',
    async (address, context) => {
      const { directory, run } = await makeTeam(context);
      await run('remote', 'set-url', 'origin', address);
      context.expect(reasonOf(await fail(directory, 'fetch'))).toBe('unreachable');
    },
  );
});

describe.concurrent('a commit', () => {
  const commit = ['commit', '--allow-empty', '--message=Mine'];

  it('has no author', async (context) => {
    const { directory, run } = await makeRepository('conflict', context);
    await run('config', '--unset', 'user.email');
    const error = await fail(directory, '-c', 'user.useConfigOnly=true', ...commit);
    context.expect(reasonOf(error)).toBe('identity');
  });

  it('cannot be signed', async (context) => {
    const { directory } = await makeRepository('conflict', context);
    const signing = ['-c', 'commit.gpgSign=true', '-c', 'gpg.program=missing'];
    const error = await fail(directory, ...signing, ...commit);
    context.expect(reasonOf(error)).toBe('signature');
  });

  it('waits for another command', async (context) => {
    const { directory } = await makeRepository('conflict', context);
    const lock = join(directory, '.git', 'index.lock');
    await writeFile(lock, '');
    context.expect(reasonOf(await fail(directory, ...commit))).toBe('locked');
    await rm(lock);
  });

  it('is refused by a hook, whose words are kept', async (context) => {
    const { directory } = await makeRepository('conflict', context);
    const hook = '#!/bin/sh\necho "price.js:1: missing semicolon"\nexit 1\n';
    await writeFile(join(directory, '.git', 'hooks', 'pre-commit'), hook, { mode: 0o755 });
    context.expect(explain(await fail(directory, ...commit))).toEqual({
      reason: undefined,
      details: 'price.js:1: missing semicolon',
    });
  });
});
