import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { everything } from '../../src/core/search.ts';
import { History } from '../../src/git/history.ts';
import type { Search } from '../../src/protocol.ts';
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

  it('only has the commits that the user looks for, without their order in the graph', async (context) => {
    const { git: read } = await makeRepository('merge', context);
    const history = new History(read);
    const find = async (search: Partial<Search>) => {
      history.search({ ...everything, ...search });
      const page = await history.refresh(main);
      return page?.commits.map(({ subject }) => subject);
    };

    // In the subject, with any case.
    context.expect(await find({ text: 'TOTAL' })).toEqual(['Fix the total', 'Compute the total']);
    // In the name of the author, and every word.
    context.expect(await find({ text: 'luc' })).toEqual(['Add the search', 'Add the export']);
    context.expect(await find({ text: 'luc export' })).toEqual(['Add the export']);
    // The start of a hash.
    context.expect(await find({ text: main.slice(0, 7) })).toEqual(['Fix the total']);
    context.expect(await find({ text: 'nothing like this' })).toEqual([]);
    // The commits of an author.
    context.expect(await find({ author: 'Luc' })).toEqual(['Add the search', 'Add the export']);
    context.expect(await find({ author: 'Luc', text: 'search' })).toEqual(['Add the search']);
    // Those that changed a file: the merge brings nothing of its own.
    context
      .expect(await find({ path: 'cart.js' }))
      .toEqual(['Fix the total', 'Compute the total', 'Add the cart']);
    context.expect(await find({ path: 'cart.js', text: 'fix' })).toEqual(['Fix the total']);
    context.expect(await find({ path: 'unknown.js' })).toEqual([]);

    // The page knows what it has the commits of.
    history.search({ ...everything, text: 'total' });
    context.expect(await history.refresh(main)).toMatchObject({
      isComplete: true,
      search: { ...everything, text: 'total' },
    });
    history.search(undefined);
    const all = await history.refresh(main);
    context.expect(all?.commits).toHaveLength(7);
    context.expect(all?.search).toBeUndefined();
  });

  it('looks for a text that the commits added or removed', async (context) => {
    const { directory, git: read, run } = await makeRepository('merge', context);
    const calls: string[] = [];
    const history = new History((args, options) => {
      if (args.includes('--no-walk=unsorted')) calls.push(String(options?.input));
      return read(args, options);
    });
    const commit = async (subject: string, files: Record<string, string>, date: string) => {
      for (const [path, content] of Object.entries(files)) {
        await writeFile(join(directory, path), content);
      }
      await run('add', '--all');
      await run('commit', '--quiet', `--message=${subject}`, `--date=${date}`);
    };
    const at = (day: string) => Date.parse(`${day}T00:00:00Z`) / 1000;
    await commit('Add the tax', { 'tax.js': 'tax(1)\n', 'a.js': '1\n' }, '2027-01-01T12:00:00Z');
    await commit('Change it', { 'tax.js': 'tax(1)\n// é "TVA"\n' }, '2027-01-02T12:00:00Z');
    await run('mv', 'tax.js', 'vat.js');
    await commit('Rename it', {}, '2027-01-03T12:00:00Z');
    await commit('Remove it', { 'vat.js': '// é "TVA"\n' }, '2027-01-04T12:00:00Z');
    const head = await run('rev-parse', 'HEAD');
    const find = async (search: Partial<Search>) => {
      history.search({ ...everything, ...search });
      return (await history.refresh(head))?.commits.map(({ subject }) => subject);
    };

    // To move a file neither adds a text nor removes it, once Git follows the file.
    context
      .expect(await find({ content: 'tax(1)', path: 'vat.js' }))
      .toEqual([...['Remove it', 'Add the tax']]);
    context.expect(calls).toEqual([]);
    const all = await find({ content: 'tax(1)' });
    context.expect(all?.at(0)).toBe('Remove it');
    context.expect(all?.at(-1)).toBe('Add the tax');
    context.expect(await find({ content: 'TAX(1)' })).toEqual([]);
    context.expect(await find({ content: 'é "TVA"' })).toContain('Change it');
    // Git would take these for something else than a text.
    context.expect(await find({ content: '--all' })).toEqual([]);
    context.expect(await find({ content: 'tax.1.' })).toEqual([]);

    // The dates that the list shows, and Git only compares the files of these commits.
    context
      .expect(await find({ since: at('2027-01-02'), until: at('2027-01-04') }))
      .toEqual([...['Rename it', 'Change it']]);
    calls.length = 0;
    const dated = { since: at('2027-01-04'), content: 'tax(1)' };
    context.expect(await find(dated)).toEqual(['Remove it']);
    context.expect(calls).toEqual([head]);
    // Without a commit to compare, Git would look at the current one.
    context.expect(await find({ ...dated, text: 'nothing like this' })).toEqual([]);
    context.expect(calls).toEqual([head]);
  });

  it('looks for words in the whole message of the commits', async (context) => {
    const { git: read, run } = await makeRepository('linear', context);
    const history = new History(read);
    history.search({ ...everything, text: 'subtraction first user' });
    const page = await history.refresh(await run('rev-parse', 'main'));
    context.expect(page?.commits.map(({ subject }) => subject)).toEqual(['Fix the addition']);
  });

  it('follows a file under its old names', async (context) => {
    const { git: read, run } = await makeRepository('rename', context);
    const history = new History(read);
    const head = await run('rev-parse', 'main');
    const find = async (path: string) => {
      history.search({ ...everything, path });
      return (await history.refresh(head))?.commits.map(({ subject }) => subject);
    };
    const all = ['Rename and change the notes', 'Move the notes', 'Start the project'];
    context.expect(await find('docs/été 2026.txt')).toEqual(all);
    // A name that the file no longer has only gives the commits where it had it.
    context.expect(await find('notes.txt')).toEqual(all.slice(1));
    // A folder, and names that Git would read as something else.
    context.expect(await find('docs')).toEqual(all.slice(0, 2));
    context.expect(await find('*.txt')).toEqual([]);
    context.expect(await find(':(glob)**')).toEqual([]);
    context.expect(await find('--all')).toEqual([]);

    // A file of the index whose name would make the path a revision, if Git had to guess.
    const blob = await run('rev-parse', 'main~2:notes.txt');
    await run('update-index', '--add', '--cacheinfo', `100644,${blob},(literal)notes.txt`);
    context.expect(await find('notes.txt')).toEqual(all.slice(1));
  });

  it('only has the commits that changed some lines of a file', async (context) => {
    const { directory, git: read, run } = await makeRepository('rename', context);
    const history = new History(read);
    const head = await run('rev-parse', 'main');
    const path = 'docs/été 2026.txt';
    const find = async (from: number, to: number, changed: Partial<Search> = {}) => {
      const lines = { from, to, commit: head };
      history.search({ ...everything, path, lines, ...changed });
      const page = await history.refresh(head);
      // Git writes nothing between the commits: by itself, it would write how the lines changed.
      for (const { hash } of page?.commits ?? []) context.expect(hash).toMatch(/^[0-9a-f]{40}$/);
      return page?.commits.map(({ subject }) => subject);
    };
    const all = ['Rename and change the notes', 'Start the project'];
    context.expect(await find(10, 10)).toEqual(all);
    context.expect(await find(1, 9)).toEqual(all.slice(1));
    context.expect(await find(9, 11)).toEqual(all);
    context.expect(await find(9, 11, { text: 'START' })).toEqual(all.slice(1));

    // As an older commit has them, under the name that the file had then.
    const lines = { from: 10, to: 10, commit: await run('rev-parse', 'main~1') };
    context.expect(await find(0, 0, { path: 'docs/notes.txt', lines })).toEqual(all.slice(1));
    // The page knows what it has the commits of.
    const search = { ...everything, path: 'docs/notes.txt', lines };
    history.forget();
    context.expect(await history.refresh(head)).toMatchObject({ isComplete: true, search });

    // Git says which lines the file does not have, and which file the commit does not have.
    await context.expect(find(21, 22)).rejects.toThrow(/has only 20 lines/);
    // Lines that go on after the last one stop there.
    context.expect(await find(20, 25)).toEqual(all.slice(1));
    for (const name of ['--all', 'unknown.txt', '*.txt', ':(glob)**', `${path}\n--all`]) {
      await context.expect(find(1, 1, { path: name })).rejects.toThrow(/There is no path/);
    }
    // A name that would end the lines too early, and write a file.
    await context.expect(find(1, 1, { path: `${path} --output=stolen.txt` })).rejects.toThrow();
    context.expect(await run('status', '--porcelain')).toBe('');
    context.expect(await readdir(directory)).toEqual(['.git', 'docs']);
  });

  it('follows lines from their commit, whatever the branch that the user chose', async (context) => {
    const { git: read } = await makeRepository('merge', context);
    const history = new History(read);
    const lines = { from: 2, to: 2, commit: main };
    const look = { ...everything, path: 'cart.js', lines };
    const subjectsOf = (page: Awaited<ReturnType<History['refresh']>>) =>
      page?.commits.map(({ subject }) => subject);

    history.show('refs/heads/feature/export');
    context.expect(subjectsOf(await history.refresh(main))).toHaveLength(3);
    history.search(look);
    const found = await history.refresh(main);
    context.expect(subjectsOf(found)).toEqual(['Fix the total', 'Compute the total']);
    context.expect(found?.search).toEqual(look);
    context.expect(history.shown).toBeUndefined();

    // The branch does not have these lines: the file remains.
    history.show('refs/heads/feature/export');
    const kept = await history.refresh(main);
    context.expect(subjectsOf(kept)).toEqual(['Add the cart']);
    context.expect(kept?.search).toEqual({ ...look, lines: undefined });
    context.expect(history.shown).toBe('refs/heads/feature/export');

    // All the branches have the commit of the lines.
    history.search(look);
    history.show(undefined);
    context.expect((await history.refresh(main))?.search).toEqual(look);
  });

  it('gives the commits that the user looks for page after page', async (context) => {
    const { git: read, run } = await makeRepository('large', context);
    const history = new History(read);
    const head = await run('rev-parse', 'main');
    // One commit out of ten: Git has to list many to find a page of them.
    history.search({ ...everything, path: 'src/file7.txt' });
    const first = await history.refresh(head);
    context.expect(first?.commits).toHaveLength(200);
    context.expect(first?.isComplete).toBe(true);

    // Every commit whose number has a 1: 3,439 of them, the most recent ones first.
    history.search({ ...everything, text: 'commit 1' });
    const subjects: string[] = [];
    let page = await history.refresh(head);
    const sizes: number[] = [];
    while (page) {
      sizes.push(page.commits.length);
      subjects.push(...page.commits.map(({ subject }) => subject));
      if (page.isComplete) break;
      page = await history.readMore(page.from + page.commits.length);
    }
    context.expect(sizes).toEqual([500, 500, 1000, 1439]);
    context.expect(new Set(subjects).size).toBe(3439);
    context.expect(subjects.slice(0, 2)).toEqual(['Commit 9991', 'Commit 9981']);
    context.expect(subjects.slice(-2)).toEqual(['Commit 10', 'Commit 1']);

    // When a branch moves, as many commits come again, with the new one that matches.
    const next = await run('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'Undo the commit 1');
    await run('update-ref', 'refs/heads/next', next);
    const again = await history.refresh(head);
    context.expect(again).toMatchObject({ from: 0, commits: { length: 3439 }, isComplete: false });
    context.expect(again?.commits.map(({ hash }) => hash)).toContain(next);
    context
      .expect(await history.readMore(3439))
      .toMatchObject({ commits: [{ subject: 'Commit 1' }], isComplete: true });
  });

  it('stops looking for what the user no longer wants', async (context) => {
    const { git: read, run } = await makeRepository('large', context);
    const signals: (AbortSignal | undefined)[] = [];
    /** What happens while Git lists the commits. */
    let meanwhile: (() => void) | undefined;
    const history = new History((args, options) => {
      if (args.includes('log')) {
        signals.push(options?.signal);
        meanwhile?.();
        meanwhile = undefined;
      }
      return read(args, options);
    });
    const head = await run('rev-parse', 'main');
    const look = (text: string) => history.search({ ...everything, text });
    const subjectsOf = (page: Awaited<ReturnType<History['refresh']>>) =>
      page?.commits.map(({ subject }) => subject);
    await history.refresh(head);

    // The user types again while Git reads: Git stops, and only the last answer comes.
    let wanted: ReturnType<History['refresh']> | undefined;
    look('commit 4321');
    meanwhile = () => {
      look('commit 1234');
      wanted = history.refresh(head);
    };
    context.expect(await history.refresh(head)).toBeUndefined();
    context.expect(subjectsOf(await wanted)).toEqual(['Commit 1234']);
    // Git lists the commits once before the search, once for what is no longer wanted, then
    // more and more of them at a time, since a single one matches.
    const [before, stale, ...others] = signals.map((signal) => signal?.aborted);
    context.expect([before, stale]).toEqual([false, true]);
    context.expect(others).toEqual([false, false, false, false, false]);

    // The user types again before Git starts: a single answer too.
    look('commit 4321');
    const first = history.refresh(head);
    look('commit 2345');
    const second = history.refresh(head);
    context.expect(subjectsOf(await first)).toEqual(['Commit 2345']);
    context.expect(await second).toBeUndefined();
    // The next commits follow those that the user now has.
    context.expect(await history.readMore(500)).toBeUndefined();
    context.expect(await history.readMore(1)).toMatchObject({ commits: [], isComplete: true });
  });

  it('forgets what Git has just found when the user wants something else', async (context) => {
    const { git: read } = await makeRepository('merge', context);
    /** What happens once Git has listed the commits: it is too late to stop it. */
    let afterwards: (() => void) | undefined;
    const history = new History(async (args, options) => {
      const output = await read(args, options);
      if (args.includes('log')) {
        afterwards?.();
        afterwards = undefined;
      }
      return output;
    });
    await history.refresh(main);

    let wanted: ReturnType<History['refresh']> | undefined;
    afterwards = () => {
      history.search({ ...everything, text: 'total' });
      wanted = history.refresh(main);
    };
    history.show('refs/heads/feature/export');
    context.expect(await history.refresh(main)).toBeUndefined();
    context.expect((await wanted)?.search?.text).toBe('total');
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
