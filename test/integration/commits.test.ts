import { mkdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { compare, countLost, findFork, readDetails } from '../../src/git/commits.ts';
import type { Difference } from '../../src/core/comparison.ts';
import { GitObjects } from '../../src/git/objects.ts';
import { makeRepository, showSignatures } from './temporary.ts';

/** Describes the files on a line each, for instance `modified src/add.js +1 -1`. */
const describeAll = (differences: readonly Difference[]) =>
  differences.map(({ file: { status, path, from, lines } }) =>
    [
      status,
      path,
      ...(from ? ['from', from] : []),
      ...(lines ? [`+${lines.added}`, `-${lines.removed}`] : []),
    ].join(' '),
  );

const never = new AbortController().signal;

describe.concurrent('countLost', () => {
  it('counts the commits that nothing else has', async (context) => {
    const { git, run } = await makeRepository('merge', context);
    const lost = (ref: string) => countLost(git, `refs/${ref}`);
    // Merged into `main`, which has them too.
    context.expect(await lost('heads/feature/export')).toBe(0);
    context.expect(await lost('tags/v1.0')).toBe(0);
    context.expect(await lost('heads/feature/search')).toBe(1);

    // A tag that has the name of the branch is another way to its commits.
    await run('tag', 'feature/search', 'feature/search');
    context.expect(await lost('heads/feature/search')).toBe(0);
    context.expect(await lost('tags/feature/search')).toBe(0);
    await run('branch', '--quiet', '-D', 'feature/search');
    context.expect(await lost('tags/feature/search')).toBe(1);
    await run('update-ref', 'refs/remotes/origin/search', 'refs/tags/feature/search');
    context.expect(await lost('tags/feature/search')).toBe(0);

    // The default branch of a remote has another name there, which is not another branch.
    await run('tag', '--delete', 'feature/search');
    const head = 'refs/remotes/origin/HEAD';
    await run('symbolic-ref', head, 'refs/remotes/origin/search');
    context.expect(await lost('remotes/origin/search')).toBe(1);
    await run('update-ref', 'refs/remotes/fork/search', 'refs/remotes/origin/search');
    context.expect(await lost('remotes/origin/search')).toBe(0);
  });
});

describe.concurrent('readDetails', () => {
  it('reads the message, the author and who applied the commit', async (context) => {
    const { git, run } = await makeRepository('linear', context);
    await run('checkout', '--quiet', '--detach', 'main~3');
    await run('commit', '--quiet', '--amend', '--no-edit');
    const hash = await run('rev-parse', 'HEAD');

    context.expect(await readDetails(git, hash, never)).toMatchObject({
      hash,
      parents: { length: 1 },
      subject: 'Fix the addition',
      body: 'The result was a subtraction.\nFound by the first user.',
      author: { name: 'Luc', email: 'luc@example.com', date: 1767607200 },
      committer: { name: 'Test', email: 'test@example.com' },
    });
  });

  it('does not mix up the signature with the commit', async (context) => {
    const repository = await makeRepository('merge', context);
    const hash = await showSignatures(repository);
    context.expect(await readDetails(repository.git, hash, never)).toMatchObject({ hash });
  });

  it('stops when the user goes to another commit', async (context) => {
    const { git, run } = await makeRepository('linear', context);
    const hash = await run('rev-parse', 'HEAD');
    const question = new AbortController();
    const reading = readDetails(git, hash, question.signal);
    question.abort();
    await context.expect(reading).rejects.toThrow('aborted');
  });
});

describe.concurrent('compare', () => {
  it.for([
    ['a commit', 'linear', 'main~4', 'main~3', ['modified src/add.js +1 -1']],
    [
      'the first commit',
      'linear',
      undefined,
      'main~4',
      ['added README.md +1 -0', 'added src/add.js +1 -0'],
    ],
    ['a merge and its first parent', 'merge', 'main~2', 'main~1', ['added export.js +1 -0']],
    ['a merge and its second parent', 'merge', 'main~1^2', 'main~1', ['modified cart.js +1 -0']],
    [
      'a renamed file',
      'rename',
      'main~1',
      'main',
      ['renamed docs/été 2026.txt from docs/notes.txt +1 -1'],
    ],
    ['a binary file', 'binary', 'main~1', 'main', ['modified logo.png']],
    ['a commit and itself', 'linear', 'main', 'main', []],
  ] as const)('finds what differs with %s', async ([, name, before, after, expected], context) => {
    const { git, run } = await makeRepository(name, context);
    const hash = async (revision: string) => run('rev-parse', revision);
    const differences = await compare(git, before && (await hash(before)), await hash(after));

    context.expect(describeAll(differences)).toEqual(expected);
  });
});

describe.concurrent('compare with the disk', () => {
  it('finds what is staged, what is not, and the untracked files', async (context) => {
    const { directory, git, run } = await makeRepository('linear', context);
    // Settings of the user that would change what Git says.
    await run('config', 'diff.external', 'false');
    await run('config', 'diff.autoRefreshIndex', 'false');
    await writeFile(join(directory, '.gitignore'), '*.log\n');
    await writeFile(join(directory, 'debug.log'), 'Ignored\n');
    await writeFile(join(directory, 'README.md'), '# Calculator\n\nIt adds.\n');
    await run('add', '.gitignore');
    await rm(join(directory, 'src/multiply.js'));
    await run('rm', '--quiet', '--cached', 'src/add.js');
    await mkdir(join(directory, 'other'));
    await run('init', '--quiet', 'other');

    const before = await run('rev-parse', 'main~3');
    const differences = await compare(git, before, 'workingTree');
    context
      .expect(describeAll(differences).sort())
      .toEqual(['added .gitignore +1 -0', 'modified README.md +2 -0', 'untracked src/add.js']);
    const added = differences.find(({ file }) => file.path === 'src/add.js');
    context.expect(added?.before?.hash).toBe(await run('rev-parse', 'main~3:src/add.js'));
    for (const { after } of differences) context.expect(after?.hash).toBeUndefined();
  });

  it('ignores new dates, and never writes in the index', async (context) => {
    const { directory, git, run } = await makeRepository('binary', context);
    await utimes(join(directory, 'README.md'), 1, 1);
    await utimes(join(directory, 'logo.png'), 1, 1);
    const index = join(directory, '.git', 'index');
    await utimes(index, 1000, 1000);
    const { mtimeMs } = await stat(index);
    const head = await run('rev-parse', 'HEAD');
    context.expect(await compare(git, head, 'workingTree')).toEqual([]);
    context.expect((await stat(index)).mtimeMs).toBe(mtimeMs);

    await writeFile(join(directory, 'logo.png'), 'Another logo\0');
    const [logo] = await compare(git, head, 'workingTree');
    context.expect(logo?.file).toMatchObject({ path: 'logo.png', status: 'modified' });
  });

  it('lists once the files in conflict', async (context) => {
    const { git, run } = await makeRepository('conflict', context);
    const head = await run('rev-parse', 'HEAD');
    await run('merge', 'feature/discount').catch(() => undefined);
    const differences = await compare(git, head, 'workingTree');
    context
      .expect(describeAll(differences).sort())
      .toEqual(['added notes.txt +1 -0', 'modified price.js +4 -0']);
    for (const { after } of differences) context.expect(after).toBeDefined();
  });

  it('knows the commit that a submodule is at', async (context) => {
    const { git, run } = await makeRepository('linear', context);
    await run('clone', '--quiet', '.', 'lib');
    const [old, recent] = [await run('rev-parse', 'main~1'), await run('rev-parse', 'main')];
    await run('update-index', '--add', '--cacheinfo', `160000,${old},lib`);
    await run('commit', '--quiet', '--message=Add a library');
    const head = await run('rev-parse', 'HEAD');
    const [difference] = await compare(git, head, 'workingTree');
    context
      .expect(difference?.before)
      .toEqual({ path: 'lib', hash: old, isSubmodule: true, mode: '160000' });
    context
      .expect(difference?.after)
      .toEqual({ path: 'lib', hash: recent, isSubmodule: true, mode: '160000' });
  });
});

describe.concurrent('findFork', () => {
  it('finds where two branches diverged', async (context) => {
    const { git, run } = await makeRepository('merge', context);
    const hash = async (revision: string) => run('rev-parse', `${revision}^{commit}`);
    const [main, search] = [await hash('main'), await hash('feature/search')];
    context.expect(await findFork(git, main, search)).toBe(await hash('v1.0'));
    context.expect(await findFork(git, main, main)).toBe(main);
  });

  it('finds nothing between two histories, but tells when Git fails', async (context) => {
    const { git, run } = await makeRepository('linear', context);
    const main = await run('rev-parse', 'main');
    const alone = await run('commit-tree', '-m', 'Alone', 'main^{tree}');
    context.expect(await findFork(git, main, alone)).toBeUndefined();
    await context.expect(findFork(git, main, '1'.repeat(40))).rejects.toThrow();
  });
});

describe.concurrent('GitObjects', () => {
  it('reads files as they are in Git, many of them at once', async (context) => {
    const { git, run } = await makeRepository('binary', context);
    const asked: (string | undefined)[] = [];
    const objects = new GitObjects((args, options) => {
      asked.push(options?.input);
      return git(args, options);
    });
    const names = ['main:logo.png', 'main:README.md', 'main~1:logo.png'];
    const unknown = '1'.repeat(40);
    const hashes = [...(await Promise.all(names.map((name) => run('rev-parse', name)))), unknown];

    const contents = await Promise.all(hashes.map((hash) => objects.readContent(hash)));
    context
      .expect(contents.map((content) => content && Buffer.from(content)))
      .toEqual([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 2, 0, 2]),
        Buffer.from('# Logo\n'),
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 0, 1]),
        undefined,
      ]);
    const sizes = await Promise.all(hashes.map((hash) => objects.readSize(hash)));
    context.expect(sizes).toEqual([8, 7, 8, undefined]);
    context.expect(await objects.readSize(unknown)).toBeUndefined();
    const all = `${hashes.join('\n')}\n`;
    context.expect(asked).toEqual([all, all, `${unknown}\n`]);
  });

  it('reads an empty file', async (context) => {
    const { git, run } = await makeRepository('linear', context);
    const empty = await run('hash-object', '-w', '-t', 'blob', '--stdin');
    const objects = new GitObjects(git);
    context.expect(await objects.readContent(empty)).toHaveLength(0);
    context.expect(await objects.readSize(empty)).toBe(0);
  });
});
