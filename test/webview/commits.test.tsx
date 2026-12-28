// @vitest-environment happy-dom
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashOf, huge, readHistory, simulate } from '../../bench/page/commits.ts';
import { scenarios } from '../../bench/page/scenarios.ts';
import type { HostMessage } from '../../src/protocol.ts';
import {
  button,
  choose,
  click,
  doubleClick,
  find,
  iconNames,
  messageBox,
  open,
  press,
  rowNames,
  state,
  textsOf,
  type,
} from './tools.tsx';

const ROW = 24;
const repository = 'shop';
const many = scenarios['100,000 commits'];
const answer = simulate();

/** Where the user is when nothing is selected. */
const elsewhere = { repository, selected: undefined, comparison: undefined, top: undefined };

const list = () => find('[role="listbox"]');
const pane = () => find('.commits');
/** The row of a commit, by its number in the bench. */
const row = (index: number) => find(`#commit-${index + 1}`);
const selected = () => find('[role="option"][aria-selected="true"]').id;

const scrollTo = (index: number) =>
  act(() => {
    pane().scrollTop = index * ROW;
    pane().dispatchEvent(new Event('scroll'));
    pane().dispatchEvent(new Event('scrollend'));
  });

/** Opens the page, whose questions about the commits then get their answers. */
function openAnswered(...[messages, place]: Parameters<typeof open>) {
  const page = open(messages, place);
  const answerAll = () => {
    const asked = page.takeAsked();
    void page.receive(...asked.flatMap(answer));
    return asked;
  };
  answerAll();
  return { ...page, answerAll };
}

afterEach(() => vi.restoreAllMocks());

describe('the commits', () => {
  it('come after the uncommitted changes, with their branches and their tags', () => {
    open(scenarios.changes);
    expect(textsOf('.history .subject').slice(0, 4)).toEqual([
      'Uncommitted changes (7)',
      'Round the total to the nearest cent',
      'Show the discount in the cart',
      "Merge branch 'feature/export'",
    ]);
    expect(selected()).toBe('commit-0');
    expect(textsOf('#commit-1 .label')).toEqual(['main']);
    expect(textsOf('#commit-3 .label')).toEqual(['origin/main', 'v1.0']);
    expect(find('#commit-3 .labels').title).toBe('origin/main (Remote branch)\nv1.0 (Tag)');
    // A screen reader says what the icon of a label shows.
    expect(iconNames('#commit-1 .label')).toEqual(['Current branch']);
    expect(iconNames('#commit-3 .label')).toEqual(['Remote branch', 'Tag']);
    expect(textsOf('#commit-2 .author, #commit-2 .date')).toEqual(['Grace Hopper', 'yesterday']);
  });

  it('are only drawn when they are in sight, except the selected one', () => {
    open(many);
    expect(document.querySelectorAll('[role="option"]').length).toBeLessThan(120);
    expect(find('[role="option"]').getAttribute('aria-setsize')).toBe('-1');

    void scrollTo(200);
    expect(row(200).textContent).toContain('Commit number 200');
    expect(document.querySelector('#commit-100')).toBeNull();
    expect(selected()).toBe('commit-0');
  });

  it('are loaded before the user reaches the last one', () => {
    const { receive, takeAsked } = open(many);
    takeAsked();
    void scrollTo(100);
    expect(takeAsked()).toEqual([]);
    void scrollTo(300);
    void scrollTo(310);
    expect(takeAsked()).toEqual([{ type: 'more', repository, from: 500 }]);

    void receive(readHistory(huge, 500));
    expect(takeAsked()).toEqual([]);
    void scrollTo(990);
    expect(row(999).textContent).toContain('Commit number 999');
    expect(takeAsked()).toEqual([{ type: 'more', repository, from: 1000 }]);
  });

  it('ignore those that follow commits that are gone', () => {
    const { receive } = open(many);
    void receive(readHistory(huge, 2000));
    void scrollTo(490);
    expect(row(499)).toBeTruthy();
    expect(document.querySelector('#commit-501')).toBeNull();
  });

  it('stay in place when others come above them', () => {
    const { receive } = open(many);
    const history = readHistory(huge) as Extract<HostMessage, { type: 'history' }>;
    const [first, ...others] = history.commits;
    if (!first) throw new Error('The bench has no commit.');
    const added = [1, 2, 3].map((number) => ({ ...first, hash: hashOf(-1 - number) }));

    void receive({ ...history, commits: [...added, first, ...others] });
    expect(pane().scrollTop).toBe(0);
    void receive(history);
    void scrollTo(100);
    void receive({ ...history, commits: [...added, first, ...others] });
    expect(pane().scrollTop).toBe(103 * ROW);
  });

  it('are read with the keyboard', () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(10 * ROW);
    openAnswered(scenarios.changes);
    list().focus();
    void press('ArrowDown');
    void press('ArrowDown');
    void press('End', { altKey: true });
    expect(selected()).toBe('commit-2');
    expect(list().getAttribute('aria-activedescendant')).toBe('commit-2');
    expect(find('.details h1').textContent).toBe('Show the discount in the cart');

    void press('PageDown');
    expect(selected()).toBe('commit-10');
    void press('PageUp');
    expect(selected()).toBe('commit-1');
    void press('End');
    void press('ArrowDown');
    expect(selected()).toBe('commit-10');
    void press('Home');
    void press('ArrowUp');
    expect(selected()).toBe('commit-0');
  });

  it('say why Git cannot read them, until it can', () => {
    const reason = 'fatal: bad object';
    const { receive } = open([
      ...many,
      { type: 'unreadable', repository, commit: undefined, reason },
    ]);
    void scrollTo(490);
    expect(find('.history [role="alert"]').textContent).toContain(reason);
    expect(document.querySelector('.history [role="status"]')).toBeNull();

    void receive(readHistory(huge));
    expect(document.querySelector('.history [role="alert"]')).toBeNull();
    expect(find('.history [role="status"]')).toBeTruthy();
  });
});

describe('a commit', () => {
  it('shows what the list knows of it, then the rest', () => {
    const { answerAll } = openAnswered(scenarios.changes);
    void click(row(1));
    expect(textsOf('.details h1, .details dt')).toEqual([
      'Show the discount in the cart',
      'Author',
      'Commit',
      'Parent',
    ]);

    const [after, before] = [hashOf(1), hashOf(2)];
    expect(answerAll()).toEqual([
      { type: 'inspect', repository, commit: after },
      { type: 'compare', repository, before, after },
    ]);
    expect(find('.details .message').textContent).toMatch(/^The user now sees .* there is none$/s);
    expect(textsOf('.details dt')).toContain('Committed by');
    expect(find('.details dd code').textContent).toBe(after);
    expect(textsOf('.details h2, .details [data-path]')).toEqual([
      'Files (3)',
      'Mcart.ts src/cart+48−12',
      'Adiscount.ts src/cart+120',
      'Ddiscount.js src/legacy−1240',
    ]);

    void click(row(3));
    expect(textsOf('.details h1, .details h2, .details .message')).toEqual(['Compute the total']);
  });

  it('names its files for a screen reader, with the lines that changed', () => {
    const { answerAll } = openAnswered(scenarios.changes);
    void click(row(1));
    answerAll();
    expect(rowNames('.details')).toEqual([
      'cart.ts, src/cart, Modified, 48 lines added, 12 lines removed',
      'discount.ts, src/cart, Added, 120 lines added',
      'discount.js, src/legacy, Deleted, 1,240 lines removed',
    ]);
    expect(iconNames('.details .label')).toEqual([]);

    void click(row(5));
    answerAll();
    expect(rowNames('.details').slice(0, 2)).toEqual([
      'logo.png, images, Modified, Binary',
      'item.ts, src/cart, Renamed from src/item.ts',
    ]);
    expect(iconNames('.details .label')).toEqual(['Branch', 'Remote branch', 'Tag', 'Tag']);
  });

  it('opens the changes of a file, or of all of them', () => {
    const { answerAll } = openAnswered(scenarios.commit, {
      repository,
      selected: hashOf(1),
      comparison: undefined,
      top: undefined,
    });
    const compared = { repository, before: hashOf(2), after: hashOf(1) };
    const names = { before: undefined, after: '3c6ef36' };
    const file = find('[data-path="src/cart/cart.ts"]');
    void click(file, { detail: 1 });
    void doubleClick(file);
    void click(button('Open all changes'));
    expect(answerAll()).toEqual([
      { type: 'openDiff', ...compared, path: 'src/cart/cart.ts', names, pin: false },
      { type: 'openDiff', ...compared, path: 'src/cart/cart.ts', names, pin: true },
      { type: 'openAll', ...compared, title: '3c6ef36 Show the discount in the cart' },
    ]);
  });

  it('brings back a file as it has it, or as its parent does when it deleted it', () => {
    const { answerAll } = openAnswered(scenarios.changes);
    void click(row(1));
    answerAll();
    const buttonOf = (path: string) =>
      find(`.details [data-path="${path}"] [data-command="restore"]`);
    const [changed, deleted] = ['src/cart/cart.ts', 'src/legacy/discount.js'];
    expect(buttonOf(changed).title).toBe('Bring back this file as it is in 3c6ef36');
    expect(buttonOf(deleted).title).toBe('Bring back this file as it is in daa66d1');
    void click(buttonOf(changed));
    void click(buttonOf(deleted));
    const compared = { repository, before: hashOf(2), after: hashOf(1) };
    expect(answerAll()).toEqual([
      { type: 'restoreFile', ...compared, path: changed, name: '3c6ef36' },
      { type: 'restoreFile', ...compared, path: deleted, name: 'daa66d1' },
    ]);
  });

  it('leads to its parent, and the focus with it', () => {
    openAnswered(scenarios.changes);
    void click(row(0));
    const link = button(hashOf(1).slice(0, 7));
    link.focus();
    void click(link);
    expect(selected()).toBe('commit-2');
    expect(document.activeElement).toBe(list());
  });

  it('finds its parent among the commits to load', () => {
    const history = readHistory(huge) as Extract<HostMessage, { type: 'history' }>;
    const [first, ...others] = history.commits;
    if (!first) throw new Error('The bench has no commit.');
    const commits = [{ ...first, parents: [hashOf(1500)] }, ...others];
    const { receive, takeAsked } = open([...many.slice(0, -1), { ...history, commits }]);
    void click(row(0));
    void click(button(hashOf(1500).slice(0, 7)));
    expect(takeAsked()).toContainEqual({ type: 'more', repository, from: 500 });

    void receive(readHistory(huge, 500));
    expect(takeAsked()).toEqual([{ type: 'more', repository, from: 1000 }]);
    void receive(readHistory(huge, 1000));
    expect(takeAsked()).not.toContainEqual(expect.objectContaining({ type: 'more' }));
    expect(selected()).toBe('commit-1501');
    expect(find('.details h1').textContent).toBe('Commit number 1500');
    expect(pane().scrollTop).toBe(1501 * ROW);
  });

  it('is where the page goes when the user asks for it from an editor', () => {
    const { receive, takeAsked, getPlace } = open(many, {
      repository,
      selected: hashOf(2),
      comparison: { before: hashOf(5), after: hashOf(2), sinceFork: false },
      top: undefined,
    });
    takeAsked();
    void receive({ type: 'reveal', repository, commit: hashOf(1500) });
    // Whatever the user was comparing.
    expect(getPlace()).toEqual({
      repository,
      selected: hashOf(1500),
      comparison: undefined,
      top: undefined,
    });
    // The list reads its commits until it has this one.
    expect(takeAsked()).toContainEqual({ type: 'more', repository, from: 500 });
    void receive(readHistory(huge, 500));
    expect(takeAsked()).toEqual([{ type: 'more', repository, from: 1000 }]);
    void receive(readHistory(huge, 1000));
    expect(takeAsked()).not.toContainEqual(expect.objectContaining({ type: 'more' }));
    expect(selected()).toBe('commit-1501');
    expect(find('.details h1').textContent).toBe('Commit number 1500');
    expect(pane().scrollTop).toBe(1501 * ROW);
    expect(document.activeElement).toBe(list());

    // The user goes elsewhere, then asks for the same commit again.
    void click(row(0));
    expect(selected()).toBe('commit-1');
    void receive({ type: 'reveal', repository, commit: hashOf(1500) });
    expect(selected()).toBe('commit-1501');
  });

  it('waits for the page to show its repository', () => {
    const { receive } = open(scenarios.changes, { ...elsewhere, selected: hashOf(4) });
    expect(selected()).toBe('commit-5');
    const history = readHistory(huge) as Extract<HostMessage, { type: 'history' }>;
    void receive({ type: 'reveal', repository: 'other', commit: hashOf(3) });
    void receive(state({ id: 'other' }), { ...history, repository: 'other' });
    expect(selected()).toBe('commit-4');

    // Back to the first repository: the commit of the other one is not there.
    void receive(state({}), ...scenarios.changes);
    expect(selected()).toBe('commit-0');
  });

  it('can be compared with each of its parents when it is a merge', () => {
    const { answerAll } = openAnswered(scenarios.changes);
    void click(row(2));
    answerAll();
    expect(textsOf('.details select option')).toEqual([
      `Compared with parent 1 (${hashOf(3).slice(0, 7)})`,
      `Compared with parent 2 (${hashOf(4).slice(0, 7)})`,
    ]);
    choose(find('.details select'), hashOf(4));
    expect(document.querySelector('.details [data-path]')).toBeNull();
    expect(answerAll()).toEqual([
      { type: 'compare', repository, before: hashOf(4), after: hashOf(2) },
    ]);
    expect(document.querySelectorAll('.details [data-path]')).toHaveLength(2);

    void click(row(1));
    expect(answerAll()).toContainEqual({
      type: 'compare',
      repository,
      before: hashOf(2),
      after: hashOf(1),
    });
  });

  it('is compared with nothing when it is the first one', () => {
    const { answerAll } = openAnswered(scenarios.changes);
    void click(row(9));
    expect(answerAll()).toContainEqual({
      type: 'compare',
      repository,
      before: undefined,
      after: hashOf(9),
    });
    expect(textsOf('.details dt')).toEqual(['Author', 'Commit']);
    expect(textsOf('.details h2')).toEqual(['Files (1)']);
  });

  it('says that it changes nothing', () => {
    const { answerAll } = openAnswered(scenarios.changes);
    void click(row(7));
    answerAll();
    expect(find('.details').textContent).toContain('No file differs.');
  });

  it('says why Git cannot read it, until it can', () => {
    const { answerAll, receive, takeAsked } = openAnswered(scenarios.changes);
    void click(row(1));
    takeAsked();
    void receive({ type: 'unreadable', repository, commit: hashOf(1), reason: 'missing blob' });
    expect(find('.details [role="alert"]').textContent).toContain('missing blob');

    void click(row(0));
    expect(document.querySelector('[role="alert"]')).toBeNull();
    void click(row(1));
    answerAll();
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(document.querySelectorAll('.details [data-path]')).toHaveLength(3);
  });
});

describe('the place of the user', () => {
  it('is the same when the tab comes back', () => {
    const { getPlace } = open(many);
    void click(row(3));
    void scrollTo(150);
    const place = getPlace();
    expect(place).toEqual({ repository, selected: hashOf(3), top: hashOf(149) });

    open(many, place);
    expect(selected()).toBe('commit-4');
    expect(pane().scrollTop).toBe(150 * ROW);
  });

  it('can be a commit that is not loaded yet', () => {
    const commit = hashOf(9000);
    const { receive, takeAsked } = open(many, {
      repository,
      selected: commit,
      comparison: undefined,
      top: undefined,
    });
    const inspect = { type: 'inspect', repository, commit } as const;
    expect(takeAsked()).toEqual([{ type: 'ready' }, inspect]);

    void receive(...answer(inspect));
    expect(find('.details h1').textContent).toBe('Commit number 9000');
    expect(takeAsked()).toEqual([
      { type: 'compare', repository, before: hashOf(9001), after: commit },
    ]);
  });

  it('is not the one in another repository', () => {
    open([...scenarios.changes, state({ id: 'api' })], {
      repository,
      selected: hashOf(3),
      comparison: undefined,
      top: undefined,
    });
    expect(find('.uncommitted').hidden).toBe(false);
  });

  it('keeps the message that the user is typing', () => {
    open(scenarios['nothing staged']);
    type('Round the total to the nearest cent');
    void click(row(1));
    expect(find('.uncommitted').hidden).toBe(true);
    void click(find('#commit-0'));
    expect(find('.uncommitted').hidden).toBe(false);
    expect(messageBox().value).toBe('Round the total to the nearest cent');
  });
});
