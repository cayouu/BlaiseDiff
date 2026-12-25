import { describe, it } from 'vitest';
import { History } from '../../src/git/history.ts';
import { git } from '../fixtures/repositories.ts';
import { makeRepository, showSignatures } from './temporary.ts';

const main = '51484941f952d4e37e587852712e5edd61144299';

describe.concurrent('the history', () => {
  it('has the commits of every branch, with their labels', async (context) => {
    const repository = await makeRepository('merge', context);
    await repository.run('update-ref', 'refs/remotes/origin/main', 'main~1');
    await repository.run('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    const page = await new History(repository.git).refresh(main);

    const rows = page?.commits.map(({ subject, labels, parents }) => [
      subject,
      labels.map(({ kind, name }) => `${kind} ${name}`).join(', '),
      parents.length,
    ]);
    context.expect(rows).toEqual([
      ['Fix the total', 'currentBranch main', 1],
      ['Add the search', 'branch feature/search', 1],
      ["Merge branch 'feature/export'", 'remoteBranch origin/main, tag v1.0', 2],
      ['Compute the total', '', 1],
      ['Add the export', 'branch feature/export', 1],
      ['Add the cart', '', 1],
      ['Start the project', '', 0],
    ]);
    context.expect(page).toMatchObject({ from: 0, isComplete: true, head: main });
    context.expect(page?.commits[1]).toMatchObject({ author: 'Luc', date: 1767621600 });
  });

  it('gives each commit after all its children, even when its date is wrong', async (context) => {
    const { directory, git: read, run } = await makeRepository('linear', context);
    // The clock of the machine was ahead when the first of these commits was made.
    const commit = (branch: string, date: number, parent: string) =>
      `commit refs/heads/${branch}\nmark :${date}\ncommitter Ana <ana@example.com> ${date} +0000\n` +
      `data 5\nLate\nfrom ${parent}\n`;
    const late = Date.UTC(2030, 0) / 1000;
    await git(
      directory,
      ['fast-import', '--quiet'],
      commit('one', late, 'refs/heads/main') +
        commit('one', 2, `:${late}`) +
        commit('two', 1, `:${late}`),
    );
    const page = await new History(read).refresh(await run('rev-parse', 'main'));

    const hashes = page?.commits.map(({ hash }) => hash) ?? [];
    for (const { hash, parents } of page?.commits ?? []) {
      for (const parent of parents) {
        context.expect(hashes.indexOf(parent), parent).toBeGreaterThan(hashes.indexOf(hash));
      }
    }
    context.expect(hashes).toHaveLength(8);
    context.expect(hashes.indexOf(await run('rev-parse', 'one~1'))).toBe(2);
  });

  it('only has the commits of a branch when the user chooses one', async (context) => {
    const { git: read, run } = await makeRepository('merge', context);
    const history = new History(read);
    await history.refresh(main);
    history.show('refs/heads/feature/export');
    context.expect(history.shown).toBe('refs/heads/feature/export');

    const page = await history.refresh(main);
    context
      .expect(page?.commits.map(({ subject }) => subject))
      .toEqual(['Add the export', 'Add the cart', 'Start the project']);
    // The current commit is not one of them.
    context.expect(page).toMatchObject({ isComplete: true, head: undefined });
    // They keep the labels of the other branches and of the tags.
    context.expect(page?.commits[0]?.labels).toEqual([{ kind: 'branch', name: 'feature/export' }]);

    // A branch that goes further than the current one has the current commit.
    const next = await run('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'Go on');
    await run('update-ref', 'refs/heads/next', next);
    history.show('refs/heads/next');
    const further = await history.refresh(main);
    context.expect(further?.commits).toHaveLength(7);
    context.expect(further?.head).toBe(main);

    history.show('refs/heads/main');
    context
      .expect(await history.refresh(main))
      .toMatchObject({ commits: { length: 6 }, head: main });
    history.show(undefined);
    context.expect((await history.refresh(main))?.commits).toHaveLength(8);
    context.expect(history.shown).toBeUndefined();
  });

  it('has the commits of every branch again when the chosen one is gone', async (context) => {
    const { git: read, run } = await makeRepository('merge', context);
    const history = new History(read);
    await history.refresh(main);
    // What the page sends is never a name for Git: only a branch that the history knows.
    for (const unknown of ['refs/heads/unknown', '--all', main]) {
      history.show(unknown);
      context.expect(history.shown).toBeUndefined();
      context.expect((await history.refresh(main))?.commits).toHaveLength(7);
    }

    history.show('refs/heads/feature/search');
    context.expect((await history.refresh(main))?.commits).toHaveLength(6);
    await run('branch', '--quiet', '-D', 'feature/search');
    const page = await history.refresh(main);
    context.expect(page?.commits).toHaveLength(6);
    context.expect(page?.commits[0]?.subject).toBe('Fix the total');
    context.expect(history.shown).toBeUndefined();
  });

  it('comes page after page', async (context) => {
    const { git: read, run } = await makeRepository('large', context);
    const history = new History(read);
    const head = await run('rev-parse', 'main');
    const sizes: number[] = [];
    const hashes = new Set<string>();

    let page = await history.refresh(head);
    while (page && !page.isComplete) {
      sizes.push(page.commits.length);
      for (const { hash } of page.commits) hashes.add(hash);
      page = await history.readMore(page.from + page.commits.length);
    }
    for (const { hash } of page?.commits ?? []) hashes.add(hash);

    context.expect(sizes).toEqual([500, 500, 1000, 2000, 4000]);
    context.expect(page?.commits).toHaveLength(2000);
    context.expect(hashes.size).toBe(10_000);
    // The page asks for the commits that follow others that are no longer the last ones.
    context.expect(await history.readMore(500)).toBeUndefined();
  });

  it('starts over with as many commits when a branch moves', async (context) => {
    const { git: read, run } = await makeRepository('large', context);
    const history = new History(read);
    const head = await run('rev-parse', 'main');
    await history.refresh(head);
    await history.readMore(500);
    context.expect(await history.refresh(head)).toBeUndefined();

    await run('tag', 'v1.0', 'main');
    const tagged = await history.refresh(head);
    context.expect(tagged).toMatchObject({ from: 0, commits: { length: 1000 } });
    context.expect(tagged?.commits[0]?.labels).toHaveLength(2);

    history.forget();
    context.expect((await history.refresh(head))?.commits).toHaveLength(1000);
  });

  it('is read one page at a time', async (context) => {
    const { git: read, run } = await makeRepository('large', context);
    const history = new History(read);
    const head = await run('rev-parse', 'main');
    await history.refresh(head);
    await run('tag', 'v1.0', 'main');
    // The user scrolls just when the tag appears.
    const pages = await Promise.all([history.refresh(head), history.readMore(500)]);
    context.expect(pages.map((page) => page?.from)).toEqual([0, 500]);
    context.expect(await history.readMore(1000)).toMatchObject({ from: 1000 });
  });

  it('is empty before the first commit', async (context) => {
    const { git: read } = await makeRepository('empty', context);
    const page = await new History(read).refresh(undefined);
    context.expect(page).toEqual({ from: 0, commits: [], isComplete: true, head: undefined });
  });

  it('tells where a detached HEAD is, even out of every branch', async (context) => {
    const { git: read, run } = await makeRepository('detached', context);
    await run('commit', '--quiet', '--allow-empty', '--message=Try something');
    const page = await new History(read).refresh(await run('rev-parse', 'HEAD'));
    context.expect(page?.commits).toHaveLength(6);
    context.expect(page?.commits[0]).toMatchObject({
      subject: 'Try something',
      labels: [{ kind: 'head', name: 'HEAD' }],
    });
    context.expect(page?.head).toBe(page?.commits[0]?.hash);
  });

  it('ignores the tags that are not on a commit', async (context) => {
    const { git: read, run } = await makeRepository('merge', context);
    await run('tag', 'a-file', 'main:README.md');
    await run('tag', 'a-directory', 'main^{tree}');
    const page = await new History(read).refresh(main);
    context.expect(page?.commits).toHaveLength(7);
  });

  it('does not mix up the signatures with the commits', async (context) => {
    const repository = await makeRepository('merge', context);
    const hash = await showSignatures(repository);
    const page = await new History(repository.git).refresh(hash);
    context.expect(page?.commits).toHaveLength(7);
    context.expect(page?.commits.map((commit) => commit.hash)).toContain(hash);
  });

  it('says why Git cannot read it, then tries again', async (context) => {
    const { git: read, run } = await makeRepository('merge', context);
    const history = new History(read);
    const unknown = '1'.repeat(40);
    await run('checkout', '--quiet', '--detach');
    await context.expect(history.refresh(unknown)).rejects.toThrow(`bad object ${unknown}`);
    context.expect((await history.refresh(main))?.commits).toHaveLength(7);
  });

  it('reads everything again when a page could not be read', async (context) => {
    const { git: read, run } = await makeRepository('large', context);
    let isBroken = false;
    const history = new History((...args) =>
      isBroken ? Promise.reject(new Error('no more memory')) : read(...args),
    );
    const head = await run('rev-parse', 'main');
    await history.refresh(head);
    isBroken = true;
    await context.expect(history.readMore(500)).rejects.toThrow('no more memory');
    isBroken = false;
    context.expect((await history.refresh(head))?.commits).toHaveLength(500);
  });
});
