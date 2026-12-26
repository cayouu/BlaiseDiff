import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRepository, git, type FixtureName } from './repositories.ts';

/** Makes a repository, its remote and the clone of a colleague, all in this empty directory. */
export async function createTeam(name: FixtureName, parent: string) {
  const directory = join(parent, 'repository');
  const remote = join(parent, 'remote.git');
  const colleague = join(parent, 'colleague');
  const run = async (...args: string[]) => (await git(directory, args)).trim();

  await createRepository(name, directory);
  await run('clone', '--quiet', '--bare', '.', remote);
  await run('clone', '--quiet', remote, colleague);
  await run('remote', 'add', 'origin', remote);
  await run('fetch', '--quiet');
  await run('branch', '--quiet', '--set-upstream-to=origin/main');

  return {
    directory,
    remote,
    /** Runs Git in the repository. */
    run,
    /** Changes a file in the repository, without staging it. */
    write: (path: string, content: string) => writeFile(join(directory, path), content),
    /** The colleague changes a file of a branch and pushes. */
    async receive(path: string, content: string, branch = 'main'): Promise<void> {
      const identity = ['-c', 'user.name=Luc', '-c', 'user.email=luc@example.com'];
      await git(colleague, ['checkout', '--quiet', branch]);
      await writeFile(join(colleague, path), content);
      await git(colleague, ['add', path]);
      await git(colleague, [...identity, 'commit', '--quiet', `--message=Change ${path}`]);
      await git(colleague, ['push', '--quiet']);
    },
  };
}

export type Team = Awaited<ReturnType<typeof createTeam>>;
