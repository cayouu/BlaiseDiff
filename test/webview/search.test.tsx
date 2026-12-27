// @vitest-environment happy-dom
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashOf, simulate, usual } from '../../bench/page/commits.ts';
import { scenarios, searches } from '../../bench/page/scenarios.ts';
import { everything } from '../../src/core/search.ts';
import type { Search } from '../../src/protocol.ts';
import type { Place } from '../../webview/host.ts';
import { button, click, find, open, press, textsOf } from './tools.tsx';

const PAUSE = 250;
const repository = 'shop';

const field = () => find('[type="search"]') as HTMLInputElement;
const isDisabled = (name: string) => button(name).getAttribute('aria-disabled') === 'true';
const list = () => find('[role="listbox"]');
/** The row of a commit, by its place in the list. */
const row = (index: number) => find(`#commit-${index + 1}`);
const subjects = () => textsOf('.commits .subject').slice(1);
const criteria = () => textsOf('.criterion');
const look = (search: Partial<Search>) => ({
  type: 'search' as const,
  repository,
  ...everything,
  ...search,
});
/** Where the user is when a commit is selected. */
const at = (selected: string): Place => ({
  repository,
  selected,
  comparison: undefined,
  top: undefined,
});

/** Types in the search field, as a user who has not stopped yet. */
function type(text: string): void {
  field().value = text;
  void act(() => void field().dispatchEvent(new InputEvent('input', { bubbles: true })));
}

const wait = (time: number) => act(() => void vi.advanceTimersByTime(time));

/** Opens the page, whose questions about the commits then get their answers. */
function openAnswered(name: keyof typeof scenarios = 'changes', place?: Place) {
  const sought: Record<string, Search | undefined> = searches;
  const answer = simulate(usual, sought[name]);
  const page = open(scenarios[name], place);
  const answerAll = () => {
    const asked = page.takeAsked();
    void page.receive(...asked.flatMap(answer));
    return asked;
  };
  answerAll();
  return { ...page, answerAll };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('the search field', () => {
  it('asks for the commits once the user stops typing', () => {
    const { answerAll, takeAsked } = openAnswered();
    type('to');
    void wait(PAUSE - 1);
    type('total');
    void wait(PAUSE - 1);
    expect(takeAsked()).toEqual([]);
    void wait(1);
    expect(answerAll()).toEqual([look({ text: 'total' })]);
    expect(subjects()).toEqual(['Round the total to the nearest cent', 'Compute the total']);
    expect(field().value).toBe('total');
    // The uncommitted changes stay above what the user looks for.
    expect(textsOf('.commits .subject')[0]).toBe('Uncommitted changes (7)');
  });

  it('asks at once with Enter', () => {
    const { answerAll, takeAsked } = openAnswered();
    type('grace export');
    field().focus();
    void press('Enter');
    expect(answerAll()).toEqual([look({ text: 'grace export' })]);
    expect(subjects()).toEqual(['Export the cart as a spreadsheet']);
    // And not a second time when the pause ends.
    void wait(PAUSE);
    expect(takeAsked()).toEqual([]);
  });

  it('leaves the keys to the input method that writes Japanese or Chinese', () => {
    const { takeAsked } = openAnswered();
    type('合計');
    field().focus();
    // Enter accepts what the input method suggests, and Escape refuses it.
    void press('Enter', { isComposing: true });
    void press('Escape', { isComposing: true });
    expect(takeAsked()).toEqual([]);
    expect(field().value).toBe('合計');
    expect(document.activeElement).toBe(field());
    void press('Enter');
    expect(takeAsked()).toEqual([look({ text: '合計' })]);
  });

  it('shows every commit again with Escape, and gives the focus back to the list', () => {
    const { answerAll, takeAsked } = openAnswered('search');
    expect(field().value).toBe('total');
    expect(subjects()).toHaveLength(2);
    field().focus();
    void press('Escape');
    expect(answerAll()).toEqual([look({ text: '' })]);
    expect(field().value).toBe('');
    expect(subjects()).toHaveLength(10);
    expect(document.activeElement).toBe(list());

    // When there is nothing to clear, Escape only leaves the field.
    field().focus();
    void press('Escape');
    expect(takeAsked()).toEqual([]);
    expect(document.activeElement).toBe(list());
  });

  it('keeps what the user types while the commits of other words come', () => {
    const { answerAll, takeAsked } = openAnswered();
    type('cart');
    void wait(PAUSE);
    type('cart ');
    type('cart sp');
    // The answer for the first word comes while the user types the second one.
    expect(answerAll()).toEqual([look({ text: 'cart' })]);
    expect(subjects()).toHaveLength(2);
    expect(field().value).toBe('cart sp');
    void wait(PAUSE);
    expect(answerAll()).toEqual([look({ text: 'cart sp' })]);
    expect(subjects()).toEqual(['Export the cart as a spreadsheet']);
    expect(field().value).toBe('cart sp');
    expect(takeAsked()).toEqual([]);
  });

  it('keeps the space that ends a word', () => {
    const { answerAll } = openAnswered();
    type('total ');
    void wait(PAUSE);
    expect(answerAll()).toEqual([look({ text: 'total ' })]);
    expect(field().value).toBe('total ');
    expect(subjects()).toHaveLength(2);
  });

  it('turns while Git looks for the commits', () => {
    const { receive } = openAnswered();
    expect(find('.search .codicon').className).toContain('codicon-search');
    expect(document.querySelector('.search [role="status"]')).toBeNull();
    void receive({ type: 'reading', repository });
    expect(find('.search [role="status"]').getAttribute('aria-label')).toBe(
      'Looking for the commits…',
    );
    void receive(...scenarios.search.filter(({ type: kind }) => kind === 'history'));
    expect(document.querySelector('.search [role="status"]')).toBeNull();

    // And when Git cannot read them.
    void receive({ type: 'reading', repository });
    void receive({ type: 'unreadable', repository, commit: undefined, reason: 'bad object' });
    expect(document.querySelector('.search [role="status"]')).toBeNull();
  });

  it('takes the focus with Ctrl+F, wherever the focus is', () => {
    openAnswered('search');
    list().focus();
    void press('f', { ctrlKey: true });
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 5]);

    button('Fetch').focus();
    void press('F', { metaKey: true });
    expect(document.activeElement).toBe(field());
    // Not with another key: Ctrl+Shift+F searches in the files of the workspace.
    list().focus();
    void press('F', { ctrlKey: true, shiftKey: true });
    expect(document.activeElement).toBe(list());
  });

  it('says that no commit matches', () => {
    openAnswered('search without result');
    expect(find('.commits [role="status"]').textContent).toBe('No commit matches.');
    expect(subjects()).toEqual([]);
    expect(field().value).toBe('nothing like this');
    expect(criteria()).toHaveLength(2);
  });
});

describe('the commits that the user looks for', () => {
  it('have no line between them, since they do not follow each other', () => {
    openAnswered('search');
    expect(document.querySelectorAll('.commits .graph path')).toHaveLength(0);
    expect(document.querySelectorAll('.commits .graph circle')).toHaveLength(3);
    expect(list().querySelector('[aria-description]')).toBeNull();
  });

  it('have their lines again when the user looks for nothing', () => {
    const { answerAll } = openAnswered('search');
    type('');
    void wait(PAUSE);
    answerAll();
    expect(document.querySelectorAll('.commits .graph path').length).toBeGreaterThan(10);
    expect(row(2).getAttribute('aria-description')).toContain('merge of 2 commits');
  });

  it('can be those of an author, chosen in a commit', () => {
    const { answerAll } = openAnswered('search');
    void click(row(0));
    answerAll();
    void click(button('Show only the commits of this author'));
    // The words stay.
    expect(answerAll()).toContainEqual(look({ text: 'total', author: 'Ada Lovelace' }));
    expect(criteria()).toEqual(['Ada Lovelace']);
    expect(find('.criterion').getAttribute('aria-label')).toBe('Only the commits of Ada Lovelace');
    expect(subjects()).toHaveLength(2);

    void click(button('Show the commits of every author'));
    expect(answerAll()).toContainEqual(look({ text: 'total' }));
    expect(criteria()).toEqual([]);
  });

  it('can be those that changed a file of a commit, which stays in sight', () => {
    const { answerAll } = openAnswered('changes', at(hashOf(0)));
    void click(find('.details [data-path="src/cart/total.ts"] [data-command="history"]'));
    expect(answerAll()).toContainEqual(look({ path: 'src/cart/total.ts' }));
    expect(subjects()).toEqual([
      'Round the total to the nearest cent',
      'Compute the total',
      'إصلاح حساب المجموع',
    ]);
    expect(criteria()).toEqual(['src/cart/total.ts']);
    expect(find('.criterion bdi').getAttribute('dir')).toBe('ltr');
    expect(find('.details h1').textContent).toBe('Round the total to the nearest cent');

    void click(button('Show the commits of every file'));
    expect(answerAll()).toContainEqual(look({}));
    expect(subjects()).toHaveLength(10);
  });

  it('can be those that changed a file that is not committed', () => {
    const { answerAll } = openAnswered();
    type('total');
    void wait(PAUSE);
    answerAll();
    const history = '[data-command="history"]';
    void click(find(`[data-list="staged"] [data-path="src/cart/export.ts"] ${history}`));
    // The history of a file starts over: the words are for other commits.
    expect(answerAll()).toEqual([look({ path: 'src/cart/export.ts' })]);
    expect(field().value).toBe('');
    expect(subjects()).toEqual(["Merge branch 'feature/export'"]);

    void click(find(`[data-list="unstaged"] [data-path="README.md"] ${history}`));
    expect(answerAll()).toEqual([look({ path: 'README.md' })]);
    // Git knows nothing of a file that it does not track.
    expect(document.querySelector(`[data-list="untracked"] ${history}`)).toBeNull();
  });

  it('show first the file whose history they are', () => {
    const { answerAll } = openAnswered('history of a file', at(hashOf(1)));
    // The second of the three commits: the others changed only this file.
    void click(row(1));
    answerAll();
    expect(find('.details h1').textContent).toBe('Compute the total');
    void click(row(0));
    answerAll();
    expect(find('.details [data-path][aria-selected="true"]').getAttribute('data-path')).toBe(
      'src/cart/total.ts',
    );
  });
});

describe('the lines of a file', () => {
  const path = 'src/cart/total.ts';
  const lines = { from: 12, to: 18, commit: hashOf(0) };
  const criterion = () => find('.criterion');

  it('are named with their file, as an editor writes them', () => {
    openAnswered('history of lines');
    expect(criteria()).toEqual(['src/cart/total.ts:12-18']);
    expect(criterion().getAttribute('aria-label')).toBe(
      'Only the commits that changed lines 12 to 18 of src/cart/total.ts',
    );
    // The commits have no line between them, like those of a file.
    expect(find('.commits svg').querySelectorAll('path')).toHaveLength(0);
  });

  it('are named alone when there is only one', () => {
    openAnswered('search without result');
    const [, name] = criteria();
    expect(name).toMatch(/\.ts:1204$/);
    expect(document.querySelectorAll('.criterion')[1]?.getAttribute('aria-label')).toMatch(
      /^Only the commits that changed line 1,204 of a-very-long-name/,
    );
  });

  it('stay while the user looks for words, or for an author', () => {
    const { answerAll } = openAnswered('history of lines', at(hashOf(0)));
    answerAll();
    type('total');
    field().focus();
    void press('Enter');
    expect(answerAll()).toContainEqual(look({ text: 'total', path, lines }));
    expect(criteria()).toEqual(['src/cart/total.ts:12-18']);

    void click(button('Show only the commits of this author'));
    const author = find('.details dd bdi').textContent;
    expect(answerAll()).toContainEqual(look({ text: 'total', author, path, lines }));
    expect(criteria()).toEqual([author, 'src/cart/total.ts:12-18']);
  });

  it('leave with their file', () => {
    const { answerAll } = openAnswered('history of lines');
    void click(button('Show the commits of every file'));
    const asked = answerAll();
    expect(asked).toEqual([look({})]);
    // A file without lines would be the history of the whole file.
    expect(asked[0]).toHaveProperty('lines', undefined);
    expect(criteria()).toEqual([]);
    expect(subjects()).toHaveLength(10);
  });

  it('leave when the user asks for the history of a file', () => {
    const { answerAll } = openAnswered('history of lines', at(hashOf(0)));
    answerAll();
    void click(find('.details [data-path="src/cart/total.ts"] [data-command="history"]'));
    const asked = answerAll();
    expect(asked).toContainEqual(look({ path }));
    for (const message of asked) expect(message).not.toHaveProperty('lines.from');
    expect(criteria()).toEqual(['src/cart/total.ts']);

    // From the files that are not committed too.
    const { answerAll: answerOthers } = openAnswered('history of lines');
    void click(find('[data-list="unstaged"] [data-path="README.md"] [data-command="history"]'));
    expect(answerOthers()).toEqual([look({ path: 'README.md' })]);
    expect(criteria()).toEqual(['README.md']);
  });
});

describe('a commit', () => {
  it('can be checked out, or be where a new branch starts', () => {
    const { answerAll, receive } = openAnswered('changes', at(hashOf(4)));
    void click(button('Checkout'));
    void click(button('New branch…'));
    expect(answerAll()).toEqual([
      { type: 'checkout', repository, commit: hashOf(4) },
      { type: 'createBranch', repository, commit: hashOf(4) },
    ]);

    // Not while another action runs.
    void receive({ type: 'activity', action: 'checkout' });
    expect(find('[role="progressbar"]').getAttribute('aria-label')).toBe('Checking out…');
    expect(isDisabled('Checkout')).toBe(true);
    expect(isDisabled('New branch…')).toBe(true);
    void click(button('Checkout'));
    void click(button('New branch…'));
    expect(answerAll()).toEqual([]);
    void receive({ type: 'activity', action: undefined });
    expect(isDisabled('Checkout')).toBe(false);
  });

  it('cannot be checked out when it is the current one, unless a branch is there', () => {
    const { answerAll } = openAnswered('changes', at(hashOf(0)));
    expect(isDisabled('Checkout')).toBe(true);
    expect(button('Checkout').title).toBe('You are already on this commit');
    expect(isDisabled('New branch…')).toBe(false);

    void click(row(4));
    answerAll();
    expect(isDisabled('Checkout')).toBe(false);
  });

  it('gives its hash to copy, with its button or with Ctrl+C in the list', () => {
    const { answerAll, takeAsked } = openAnswered('changes', at(hashOf(1)));
    void click(button('Copy the hash'));
    expect(answerAll()).toEqual([{ type: 'copy', repository, commit: hashOf(1) }]);

    list().focus();
    void press('ArrowDown');
    answerAll();
    void press('c', { ctrlKey: true });
    void press('C', { metaKey: true });
    expect(takeAsked()).toEqual([
      { type: 'copy', repository, commit: hashOf(2) },
      { type: 'copy', repository, commit: hashOf(2) },
    ]);

    // The uncommitted changes have no hash.
    void click(find('#commit-0'));
    list().focus();
    void press('c', { ctrlKey: true });
    expect(takeAsked()).toEqual([]);
  });
});

describe('the Escape key', () => {
  it('goes back from the files of a commit to the list', () => {
    const { answerAll } = openAnswered('changes', at(hashOf(1)));
    answerAll();
    list().focus();
    void press('Enter');
    expect(document.activeElement?.getAttribute('data-path')).toBe('src/cart/cart.ts');
    void press('Escape');
    expect(document.activeElement).toBe(list());
  });

  it('goes back from the uncommitted changes to the list', () => {
    openAnswered();
    find('textarea').focus();
    void press('Escape');
    expect(document.activeElement).toBe(list());
  });
});

describe('the details', () => {
  it('are beside the commits, or below when the user wants them there', () => {
    const { receive } = openAnswered();
    expect(find('main').className).toBe('panes');
    void receive({ type: 'settings', settings: { details: 'below' } });
    expect(find('main').className).toBe('panes stacked');
    void receive({ type: 'settings', settings: { details: 'beside' } });
    expect(find('main').className).toBe('panes');

    openAnswered('details below');
    expect(find('main').className).toBe('panes stacked');
  });
});

describe('the search by date and in the changes', () => {
  const more = () => button('Search by date or in the changes');
  const isOpen = () => more().getAttribute('aria-expanded') === 'true';
  const input = (name: string) => {
    const found = [...document.querySelectorAll<HTMLInputElement>('.more input')].find(
      (each) =>
        (each.getAttribute('aria-label') ?? each.parentElement?.textContent.trim()) === name,
    );
    if (!found) throw new Error(`No field ${name}`);
    return found;
  };
  /** What the user has in a field after each key. */
  const fill = (name: string, value: string) => {
    input(name).value = value;
    void act(() => void input(name).dispatchEvent(new InputEvent('input', { bubbles: true })));
  };
  const start = (year: number, month: number, day: number) =>
    new Date(year, month - 1, day).getTime() / 1000;

  it('waits in a second row, which goes away with what it looks for', () => {
    const { answerAll, takeAsked } = openAnswered();
    expect(isOpen()).toBe(false);
    expect(find('.more').hidden).toBe(true);
    void click(more());
    expect(isOpen()).toBe(true);
    expect(find('.more').hidden).toBe(false);
    void click(more());
    expect(isOpen()).toBe(false);
    // There was nothing to look for.
    expect(takeAsked()).toEqual([]);

    void click(more());
    fill('Text added or removed', 'tax');
    void wait(PAUSE);
    expect(answerAll()).toEqual([look({ content: 'tax' })]);
    expect(input('Text added or removed').value).toBe('tax');
    void click(more());
    expect(answerAll()).toEqual([look({})]);
    expect(isOpen()).toBe(false);
    expect(input('Text added or removed').value).toBe('');
  });

  it('keeps all that the user asked for while Git looks for it', () => {
    const { answerAll, takeAsked } = openAnswered();
    type('total');
    void wait(PAUSE);
    void click(more());
    fill('Text added or removed', 'tax');
    void wait(PAUSE);
    fill('From', '2026-12-01');
    void wait(PAUSE);
    fill('To', '2026-12-31');
    input('Text added or removed').focus();
    void press('Enter');
    const [since, until] = [start(2026, 12, 1), start(2027, 1, 1)];
    // Not one of them has its answer yet.
    expect(takeAsked()).toEqual([
      look({ text: 'total' }),
      look({ text: 'total', content: 'tax' }),
      look({ text: 'total', content: 'tax', since }),
      look({ text: 'total', content: 'tax', since, until }),
    ]);
    void wait(PAUSE);
    expect(answerAll()).toEqual([]);
    void press('Escape');
    expect(answerAll()).toEqual([look({ text: 'total', since, until, content: '' })]);
    expect(document.activeElement).toBe(list());
    expect([input('From').value, input('To').value]).toEqual(['2026-12-01', '2026-12-31']);
    expect(field().value).toBe('total');
  });

  it('waits for a whole year', () => {
    const { takeAsked } = openAnswered();
    void click(more());
    for (const year of ['0002', '0020', '0202']) {
      fill('From', `${year}-12-01`);
      void wait(PAUSE);
      expect(input('From').value).toBe(`${year}-12-01`);
    }
    expect(takeAsked()).toEqual([]);
    fill('From', '2026-12-01');
    void wait(PAUSE);
    expect(takeAsked()).toEqual([look({ since: start(2026, 12, 1) })]);
    // The key that erases a part of the date.
    fill('From', '');
    void wait(PAUSE);
    expect(takeAsked()).toEqual([look({})]);
  });

  it('shows what the extension looks for by itself', () => {
    const { receive } = openAnswered();
    const search = { ...everything, since: start(2026, 3, 29), until: start(2026, 3, 30) };
    void receive({
      ...{ type: 'history', repository, from: 0, commits: [], isComplete: true, head: undefined },
      search,
    });
    expect(isOpen()).toBe(true);
    expect([input('From').value, input('To').value]).toEqual(['2026-03-29', '2026-03-29']);
  });
});
