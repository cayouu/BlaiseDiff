// @vitest-environment happy-dom
import { act } from 'preact/test-utils';
import { describe, expect, it } from 'vitest';
import { huge, readHistory, simulate, tangled } from '../../bench/page/commits.ts';
import { scenarios } from '../../bench/page/scenarios.ts';
import { choose, click, find, open, press, textsOf } from './tools.tsx';

const repository = 'shop';
/** The row of a commit, by its number in its story. */
const row = (number: number) => find(`#commit-${number + 1}`);
/** The lines that the graph draws on a row, with the class that gives their colour. */
const lines = (element: HTMLElement) =>
  [...element.querySelectorAll('.graph path')].map(
    (line) => `${line.getAttribute('class')} ${line.getAttribute('d')}`,
  );
const circle = (element: HTMLElement) => {
  const drawn = element.querySelector('.graph circle');
  return `${drawn?.getAttribute('class')} ${drawn?.getAttribute('cx')}`;
};
const filter = () => find('.filter') as HTMLSelectElement;

/** Opens the page on the commits of a story, whose questions then get their answers. */
function openAnswered(name: 'branches and merges' | '100,000 commits' | 'changes') {
  const answer = simulate(name === 'branches and merges' ? tangled : huge);
  const page = open(scenarios[name]);
  const answerAll = () => {
    const asked = page.takeAsked();
    void page.receive(...asked.flatMap(answer));
    return asked;
  };
  answerAll();
  return { ...page, answerAll };
}

describe('the graph', () => {
  it('draws each commit in the lane of its branch', () => {
    open(scenarios['branches and merges']);
    const lanes = Array.from({ length: tangled.count }, (_, number) => circle(row(number)));
    expect(lanes).toEqual([
      ...['lane1 18', 'lane0 6', 'lane1 18', 'lane0 6', 'lane0 6', 'lane1 18', 'lane2 30'],
      ...['lane0 6', 'lane2 30', 'lane0 6', 'lane0 6', 'lane1 18', 'lane1 18'],
    ]);
    // Every row is as wide as the one that has the most lanes.
    expect(find('#commit-0 .graph').getAttribute('width')).toBe('36');
    expect(row(12).querySelector('.graph')?.getAttribute('width')).toBe('36');
    expect(find('.graph').getAttribute('aria-hidden')).toBe('true');
  });

  it('draws the lines that go by a commit, reach it and leave it', () => {
    open(scenarios['branches and merges']);
    // A branch that is not merged, beside the line of the current one.
    expect(lines(row(2))).toEqual(['lane0 M6 0V24', 'lane1 M18 0V12H18', 'lane1 M18 24V12H18']);
    // The merge of two branches, where another one started: the first one takes its lane.
    expect(lines(row(3))).toEqual([
      ...['lane0 M6 0V12H6', 'lane1 M18 0Q18 12 6 12H6'],
      ...['lane0 M6 24V12H6', 'lane1 M18 24Q18 12 6 12H6', 'lane2 M30 24Q30 12 18 12H6'],
    ]);
    // The first commit of a history: no line leaves it.
    expect(lines(row(10))).toEqual(['lane1 M18 0V24', 'lane0 M6 0V12H6']);
    expect(lines(row(12))).toEqual(['lane1 M18 0V12H18']);
  });

  it('links the uncommitted changes to the current commit, with a dashed line', () => {
    open(scenarios['branches and merges']);
    expect(circle(find('#commit-0'))).toBe('lane0 hollow 6');
    expect(lines(find('#commit-0'))).toEqual(['lane0 dashed M6 18V24']);
    expect(lines(row(0))[0]).toBe('lane0 dashed M6 0V24');
    expect(lines(row(1))).toEqual(['lane1 M18 0V24', 'lane0 dashed M6 0V12H6', 'lane0 M6 24V12H6']);
  });

  it('draws the uncommitted changes alone before the first commit', () => {
    open(scenarios['first commit']);
    expect(circle(find('#commit-0'))).toBe('lane0 hollow 6');
    expect(lines(find('#commit-0'))).toEqual([]);

    open(scenarios['commits on their way']);
    expect(lines(find('#commit-0'))).toEqual([]);
  });

  it('goes on with the commits that come later', () => {
    const { receive } = open(scenarios['100,000 commits']);
    void receive(readHistory(huge, 500));
    void act(() => {
      find('.commits').scrollTop = 600 * 24;
      find('.commits').dispatchEvent(new Event('scroll'));
    });
    // A merge into a branch, beside the line of `main`: the history repeats every 16 commits.
    expect(lines(row(604))).toEqual([
      ...['lane0 M6 0V24', 'lane1 M18 0V12H18'],
      ...['lane1 M18 24V12H18', 'lane2 M30 24Q30 12 18 12H18'],
    ]);
    expect(lines(row(620))).toEqual(lines(row(604)));
    expect(circle(row(605))).toBe('lane0 6');
  });

  it('tells in words where a commit is, and what it merges', () => {
    open(scenarios['branches and merges']);
    const description = (number: number) => row(number).getAttribute('aria-description');
    expect(description(0)).toBe('Line 2 of the graph');
    expect(description(3)).toBe('Line 1 of the graph, merge of 3 commits');
    expect(find('#commit-0').getAttribute('aria-description')).toBeNull();
  });
});

describe('the list of the branches', () => {
  it('shows the commits of a single branch, then of all of them again', () => {
    const { answerAll } = openAnswered('branches and merges');
    expect(filter().value).toBe('');
    expect(textsOf('.filter option')).toEqual([
      ...['All branches', 'feature/payment', 'main', 'feature/search'],
      ...['origin/main', 'origin/feature/export'],
    ]);

    const branch = 'refs/heads/feature/search';
    choose(filter(), branch);
    expect(answerAll()).toEqual([{ type: 'filter', repository, branch }]);
    expect(filter().value).toBe(branch);
    expect(textsOf('.history .subject')).toEqual([
      'Uncommitted changes (7)',
      'Search the products by name',
      'Index the products',
      'Merge the user guide, which had its own repository',
      'Start the project',
      'Write the user guide',
      'Start the user guide',
    ]);
    // The current commit is not one of them: nothing leads to it.
    expect(lines(find('#commit-0'))).toEqual([]);
    expect(circle(find('#commit-1'))).toBe('lane0 6');

    choose(filter(), '');
    expect(answerAll()).toEqual([{ type: 'filter', repository, branch: undefined }]);
    expect(textsOf('.history .subject')).toHaveLength(tangled.count + 1);
    expect(lines(find('#commit-0'))).toHaveLength(1);
  });

  it('keeps the link to the current commit when the branch has it', () => {
    const { answerAll } = openAnswered('branches and merges');
    choose(filter(), 'refs/heads/main');
    answerAll();
    expect(textsOf('.history .subject')[1]).toBe('Round the total to the nearest cent');
    expect(lines(find('#commit-0'))).toEqual(['lane0 dashed M6 18V24']);
  });
});

describe('the Enter key', () => {
  it('goes from the uncommitted changes to their files', () => {
    open(scenarios.changes);
    find('[role="listbox"]').focus();
    void press('Enter');
    expect(document.activeElement?.getAttribute('data-path')).toBe('src/cart/total.ts');
    expect(document.activeElement?.closest('[data-list]')?.getAttribute('data-list')).toBe(
      'staged',
    );
  });

  it('goes to the message of the commit when there is no file', () => {
    open(scenarios['nothing to commit']);
    find('[role="listbox"]').focus();
    void press('Enter');
    expect(document.activeElement?.tagName).toBe('TEXTAREA');
  });

  it('goes from a commit to its files', () => {
    const { answerAll } = openAnswered('changes');
    void click(row(1));
    answerAll();
    find('[role="listbox"]').focus();
    void press('Enter');
    expect(document.activeElement?.getAttribute('data-path')).toBe('src/cart/cart.ts');
    expect(find('[role="option"][aria-selected="true"]').id).toBe('commit-2');
  });
});
