import { describe, it } from 'vitest';
import { compare, readDetails } from '../../src/git/commits.ts';
import { GitObjects } from '../../src/git/objects.ts';
import { makeRepository, showSignatures } from './temporary.ts';

const never = new AbortController().signal;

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

    const files = differences.map(({ file: { status, path, from, lines } }) =>
      [
        status,
        path,
        ...(from ? ['from', from] : []),
        ...(lines ? [`+${lines.added}`, `-${lines.removed}`] : []),
      ].join(' '),
    );
    context.expect(files).toEqual(expected);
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
