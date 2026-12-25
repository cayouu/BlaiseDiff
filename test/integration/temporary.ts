import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'vitest';
import { createRepository, git, type FixtureName } from '../fixtures/repositories.ts';

/** Makes an empty directory, which only lasts for the test. */
export async function makeDirectory({ onTestFinished }: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'blaisediff-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true, maxRetries: 5 }));
  return directory;
}

/** Makes a repository, which only lasts for the test. */
export async function makeRepository(name: FixtureName, context: TestContext) {
  const directory = await makeDirectory(context);
  await createRepository(name, directory);
  return {
    directory,
    /** Runs Git in the repository. */
    run: async (...args: string[]) => (await git(directory, args)).trim(),
  };
}
