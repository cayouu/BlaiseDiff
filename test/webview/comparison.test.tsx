// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { branches, hashOf, simulate } from '../../bench/page/commits.ts';
import { comparisons, scenarios } from '../../bench/page/scenarios.ts';
import { button, choose, click, find, open, press, rowNames, state, textsOf } from './tools.tsx';

const repository = 'shop';
const disk = 'workingTree';
const [origin, main] = ['refs/remotes/origin/main', 'refs/heads/main'];
const row = (index: number) => find(`#commit-${index + 1}`);
const selected = () =>
  [...document.querySelectorAll('[role="option"][aria-selected="true"]')]
    .map(({ id }) => id)
    .sort();
const sides = () =>
  [...document.querySelectorAll<HTMLSelectElement>('.sides select')].map(({ value }) => value);
const box = () => find('.comparison [type="checkbox"]') as HTMLInputElement;
const answer = simulate();

/** Opens the page. `answerAll` answers its questions, and returns them. */
function openAnswered(name: keyof typeof scenarios = 'changes') {
  const comparison = comparisons[name];
  const place = comparison && { repository, selected: undefined, comparison, top: undefined };
  const page = open(scenarios[name], place);
  const answerAll = () => {
    const asked = page.takeAsked();
    void page.receive(...asked.flatMap(answer));
    return asked;
  };
  return { ...page, answerAll };
}

describe('two rows', () => {
  it('are compared with Ctrl+click, the oldest one first', () => {
    const { answerAll } = openAnswered();
    void click(row(1));
    answerAll();
    void click(row(3), { ctrlKey: true });
    expect(selected()).toEqual(['commit-2', 'commit-4']);
    expect(sides()).toEqual([hashOf(3), hashOf(1)]);
    expect(answerAll()).toEqual([
      { type: 'compare', repository, before: hashOf(3), after: hashOf(1) },
    ]);
    expect(textsOf('.comparison h2')).toEqual(['Files (3)']);

    void click(row(1), { ctrlKey: true });
    expect(selected()).toEqual(['commit-4']);
    expect(find('.details h1').textContent).toBe('Compute the total');
  });

  it('are compared with the keyboard', () => {
    openAnswered();
    void click(row(1));
    find('[role="listbox"]').focus();
    void press('ArrowDown', { shiftKey: true });
    void press('ArrowDown', { shiftKey: true });
    expect(sides()).toEqual([hashOf(3), hashOf(1)]);
    void press('ArrowDown');
    expect(document.querySelector('.comparison')).toBeNull();
    expect(selected()).toEqual(['commit-5']);
  });

  it('can be a commit and the files on the disk, compared again when they change', () => {
    const { answerAll, receive } = openAnswered();
    void click(row(3), { metaKey: true });
    const compare = { type: 'compare', repository, before: hashOf(3), after: disk };
    expect(answerAll()).toContainEqual(compare);
    expect(selected()).toEqual(['commit-0', 'commit-4']);
    expect(textsOf('.comparison [data-path]')).toEqual(['MREADME.md +4−2', 'Unotes.txt']);
    expect(rowNames('.comparison')).toEqual([
      'README.md, Modified, 4 lines added, 2 lines removed',
      'notes.txt, Untracked',
    ]);
    expect(button('Swap the two sides').getAttribute('aria-disabled')).toBe('true');

    void receive(state({}));
    expect(answerAll()).toEqual([compare]);
  });

  it('gives back its own file, and not one that only the disk has', () => {
    const { answerAll } = openAnswered();
    void click(row(3), { metaKey: true });
    answerAll();
    const restore = '[data-command="restore"]';
    expect(document.querySelector(`.comparison [data-path="notes.txt"] ${restore}`)).toBeNull();
    void click(find(`.comparison [data-path="README.md"] ${restore}`));
    const name = hashOf(3).slice(0, 7);
    expect(answerAll()).toEqual([
      { type: 'restoreFile', repository, before: hashOf(3), after: disk, path: 'README.md', name },
    ]);
  });
});

describe('two branches', () => {
  it('start with the current one and its base, since their common ancestor', () => {
    const { answerAll } = openAnswered();
    answerAll();
    void click(button('Compare'));
    expect(sides()).toEqual([origin, main]);
    expect(box().checked).toBe(true);
    expect(answerAll()).toEqual([
      { type: 'findFork', repository, one: hashOf(2), other: hashOf(0) },
    ]);
    expect(answerAll()).toEqual([
      { type: 'compare', repository, before: hashOf(2), after: hashOf(0) },
    ]);
    expect(find('.comparison .hint').textContent).toBe('Common ancestor: daa66d1');
    expect(textsOf('.comparison h2')).toEqual(['Files (1)']);
    expect(find('#commit-1').getAttribute('aria-selected')).toBe('true');
  });

  it('open with their names', () => {
    const { answerAll } = openAnswered('two branches');
    answerAll();
    answerAll();
    void click(find('.comparison [data-path]'), { detail: 1 });
    void click(button('Open all changes'));
    const compared = { repository, before: hashOf(2), after: hashOf(0) };
    const names = { before: 'origin/main', after: 'main' };
    expect(answerAll()).toEqual([
      { type: 'openDiff', ...compared, path: 'src/cart/total.ts', names, pin: false },
      { type: 'openAll', ...compared, title: 'origin/main ↔ main' },
    ]);
  });

  it('give back a file, with the name of the branch', () => {
    const { answerAll } = openAnswered('two branches');
    answerAll();
    answerAll();
    void click(find('.comparison [data-path] [data-command="restore"]'));
    const compared = { repository, before: hashOf(2), after: hashOf(0) };
    expect(answerAll()).toEqual([
      { type: 'restoreFile', ...compared, path: 'src/cart/total.ts', name: 'main' },
    ]);
  });

  it('are chosen in a list, and swapped', () => {
    const { answerAll, getPlace } = openAnswered('two branches');
    choose(find('.sides select'), 'refs/heads/feature/export');
    void click(button('Swap the two sides'));
    void click(box());
    expect(getPlace()?.comparison).toEqual({
      before: main,
      after: 'refs/heads/feature/export',
      sinceFork: false,
    });
    expect(answerAll().at(-1)).toEqual({
      type: 'compare',
      repository,
      before: hashOf(0),
      after: hashOf(4),
    });
  });

  it('are compared again when one of them moves, until it is gone', () => {
    const { answerAll, receive } = openAnswered('two branches');
    answerAll();
    answerAll();
    const all = branches.map((each) => (each.ref === main ? { ...each, commit: hashOf(1) } : each));
    void receive({ type: 'branches', repository, all, base: origin, shown: undefined });
    expect(answerAll()).toEqual([
      { type: 'findFork', repository, one: hashOf(2), other: hashOf(1) },
    ]);
    const others = all.filter(({ ref }) => ref !== main);
    void receive({ type: 'branches', repository, all: others, base: origin, shown: undefined });
    expect(find('.comparison [role="alert"]').textContent).toContain('no longer exists');
    expect(textsOf('.sides option')).toContain('main');
  });

  it('are compared as they are when they have nothing in common', () => {
    const { answerAll } = openAnswered('branches with nothing in common');
    answerAll();
    expect(find('.comparison .hint').textContent).toContain('no common ancestor');
    expect(answerAll()).toEqual([
      { type: 'compare', repository, before: hashOf(9), after: hashOf(4) },
    ]);
  });

  it('tell why Git cannot read them', () => {
    const { receive } = openAnswered('two commits');
    void receive({ type: 'unreadable', repository, commit: hashOf(1), reason: 'missing tree' });
    expect(find('.comparison [role="alert"]').textContent).toContain('missing tree');
  });
});
