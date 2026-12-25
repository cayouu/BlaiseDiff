import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'vitest';
import { createGit } from '../../src/git/run.ts';
import { createRepository, git, type FixtureName } from '../fixtures/repositories.ts';

/** Makes an empty directory, which only lasts for the test. */
export async function makeDirectory({ onTestFinished }: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'blaisediff-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true, maxRetries: 5 }));
  return directory;
}

type TemporaryRepository = Awaited<ReturnType<typeof makeRepository>>;

/** Makes a repository, which only lasts for the test. */
export async function makeRepository(name: FixtureName, context: TestContext) {
  const directory = await makeDirectory(context);
  await createRepository(name, directory);
  return {
    directory,
    /** Runs Git in the repository, as the user does. */
    run: async (...args: string[]) => (await git(directory, args)).trim(),
    /** Runs Git in the repository, as the extension does. */
    git: createGit('git', directory),
  };
}

/** Signs the last commit of `main`, and asks Git to show the signatures. Returns its new hash. */
export async function showSignatures({ directory, run }: TemporaryRepository): Promise<string> {
  await run('config', 'log.showSignature', 'true');
  const commit = await run('cat-file', 'commit', 'main');
  const signature = 'gpgsig -----BEGIN PGP SIGNATURE-----\n \n abcd\n -----END PGP SIGNATURE-----';
  const signed = commit.replace('\n\n', `\n${signature}\n\n`);
  const hash = await git(directory, ['hash-object', '-t', 'commit', '-w', '--stdin'], signed);
  await run('update-ref', 'refs/heads/main', hash.trim());
  return hash.trim();
}
