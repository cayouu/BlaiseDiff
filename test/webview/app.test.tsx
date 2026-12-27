// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { noChanges, scenarios } from '../../bench/page/scenarios.ts';
import type { FileChange, HostMessage, Repository } from '../../src/protocol.ts';
import {
  button,
  choose,
  click,
  doubleClick,
  find,
  iconNames,
  isMenuOpen,
  menuItem,
  menuItems,
  messageBox,
  open,
  reasonOf,
  press,
  rowNames,
  state,
  textsOf,
  type,
} from './tools.tsx';

const modified = (...paths: string[]) => ({
  ...noChanges,
  unstaged: paths.map((path): FileChange => ({ path, from: undefined, status: 'modified' })),
});

const file = (path: string) => find(`[data-path="${path}"]`);

const isDisabled = (name: string) => button(name).getAttribute('aria-disabled') === 'true';

const selected = () =>
  [...document.querySelectorAll<HTMLElement>('[data-path][aria-selected="true"]')].map(
    ({ dataset }) => dataset['path'],
  );

it('says that it is ready, then why it has nothing to show', () => {
  const { root, receive, takeAsked } = open([]);
  expect(takeAsked()).toEqual([{ type: 'ready' }]);
  expect(root.textContent).toBe('Looking for Git repositories…');

  void receive(...scenarios['Git unavailable']);
  expect(root.textContent).toContain('Git is not available');

  void receive(...scenarios['no repository']);
  expect(root.textContent).toBe('No Git repository is open.');
});

it('gives up a merge from its banner', () => {
  const { takeAsked, receive } = open(scenarios['merge in conflict']);
  takeAsked();
  void click(button('Abort'));
  expect(takeAsked()).toEqual([{ type: 'abort', repository: 'shop' }]);
  void receive({ type: 'activity', action: 'abort' });
  void click(button('Abort'));
  expect(takeAsked()).toEqual([]);
});

describe('an operation in progress', () => {
  const names = ['Resolve with Claude Code', 'Continue', 'Skip this commit', 'Abort'];
  const banner = () => find('.banner.warning');
  const buttons = () => textsOf('.banner.warning button');

  it('says which commit it stopped on, and waits for the conflicts', () => {
    const { takeAsked, receive } = open(scenarios['rebase in conflict']);
    takeAsked();
    const text = find('.banner.warning [role="status"]').textContent;
    expect(text).toContain('A rebase is in progress.');
    expect(text).toContain('Compute the total');
    expect(text).toContain('2 more commits after this one');
    expect(buttons()).toEqual(names);

    expect(isDisabled('Continue')).toBe(true);
    expect(reasonOf(button('Continue'))).toBe('Resolve the conflicts and stage the files first');
    for (const name of names) void click(button(name));
    expect(takeAsked()).toEqual([
      { type: 'resolveWithClaude', repository: 'shop' },
      { type: 'skip', repository: 'shop' },
      { type: 'abort', repository: 'shop' },
    ]);
    void receive({ type: 'activity', action: 'skip' });
    for (const name of names) void click(button(name));
    expect(takeAsked()).toEqual([]);
  });

  it('has nothing to go on with after a stash, only conflicts to resolve', () => {
    const { receive } = open(scenarios['stash in conflict']);
    expect(banner().textContent).toContain('Some files are in conflict.');
    expect(buttons()).toEqual(['Resolve with Claude Code']);
    void receive(state({}));
    expect(document.querySelector('.banner')).toBeNull();
  });

  it('goes on, then gives the focus back to the commits', () => {
    const { takeAsked, receive } = open(scenarios['cherry-pick to continue']);
    takeAsked();
    // Without another commit, to skip it is to abort.
    expect(buttons()).toEqual(['Continue', 'Abort']);
    button('Continue').focus();
    void click(button('Continue'));
    expect(takeAsked()).toEqual([{ type: 'resume', repository: 'shop' }]);
    void receive(state({}));
    expect(document.querySelector('.banner')).toBeNull();
    expect(document.activeElement?.getAttribute('role')).toBe('listbox');
  });

  it('cannot skip what the user has already committed', () => {
    open([state({ operation: 'cherryPick', progress: { commit: undefined, left: 1 } })]);
    expect(buttons()).toEqual(['Continue', 'Abort']);
    expect(banner().textContent).toContain('1 more commit');
  });
});

it('shows what comes from the repository as text', () => {
  const html = '<img src="x">';
  const { root } = open([
    state({ branch: html, groups: modified(`${html}/${html}`) }),
    {
      type: 'problem',
      problem: { repository: 'shop', action: 'commit', reason: undefined, details: html },
    },
  ]);
  expect(root.querySelector('img')).toBeNull();
  expect(root.textContent.split(html).length - 1).toBe(4);
});

describe('the files', () => {
  const target = { repository: 'shop', group: 'unstaged' } as const;

  it('open with a click, and stay open with a double click', () => {
    const { takeAsked } = open([state({ groups: modified('a', 'b') })]);
    takeAsked();
    void click(file('a'), { detail: 1 });
    expect(takeAsked()).toEqual([{ type: 'open', ...target, path: 'a', pin: false }]);
    expect(selected()).toEqual(['a']);

    void click(file('a'), { detail: 2 });
    void doubleClick(file('a'));
    expect(takeAsked()).toEqual([{ type: 'open', ...target, path: 'a', pin: true }]);
  });

  it('are staged together when they are selected', () => {
    const { takeAsked } = open([state({ groups: modified('a', 'b', 'c', 'd') })]);
    void click(file('a'));
    void click(file('c'), { shiftKey: true });
    void click(file('b'), { ctrlKey: true });
    expect(selected()).toEqual(['a', 'c']);
    takeAsked();

    void click(button('Stage 2 files'));
    expect(takeAsked()).toEqual([{ type: 'stage', ...target, paths: ['a', 'c'] }]);

    // The buttons of another file act on it alone.
    void click(find('[data-path="d"] [data-command="discard"]'));
    expect(takeAsked()).toEqual([{ type: 'discard', ...target, paths: ['d'] }]);
    expect(selected()).toEqual(['a', 'c']);
  });

  it('are put aside without the others, when Git can do it', () => {
    const groups = modified('a', 'b', 'c');
    const { takeAsked, receive } = open([state({ groups })]);
    void click(file('a'));
    void click(file('b'), { shiftKey: true });
    takeAsked();
    void click(button('Stash these 2 files only'));
    void click(find('[data-path="c"] [data-command="stash"]'));
    expect(takeAsked()).toEqual([
      { type: 'stashFiles', ...target, paths: ['a', 'b'] },
      { type: 'stashFiles', ...target, paths: ['c'] },
    ]);
    for (const changed of [{ operation: 'merge' }, { commit: undefined }] as const) {
      void receive(state({ groups, ...changed }));
      expect(document.querySelector('[data-command="stash"]')).toBeNull();
    }
  });

  it('are staged and unstaged all at once', () => {
    const { takeAsked } = open(scenarios.changes);
    takeAsked();
    void click(button('Unstage all'));
    void click(button('Stage all'));
    expect(takeAsked()).toMatchObject([
      { type: 'unstage', paths: ['src/cart/total.ts', 'src/cart/export.ts', 'docs/été 2026.md'] },
      { type: 'stage', group: 'unstaged', paths: { length: 3 } },
    ]);
  });

  it('work with the keyboard', () => {
    const { takeAsked } = open([state({ groups: modified('a', 'b', 'c') })]);
    takeAsked();
    file('a').focus();
    void press('ArrowUp');
    void press('ArrowDown');
    void press('ArrowDown', { shiftKey: true });
    expect(selected()).toEqual(['b', 'c']);
    expect(document.activeElement).toBe(file('c'));

    void press(' ');
    void press('Enter');
    expect(takeAsked()).toEqual([
      { type: 'open', ...target, path: 'c', pin: false },
      { type: 'open', ...target, path: 'c', pin: true },
    ]);

    void press('Home');
    void press(' ', { ctrlKey: true });
    expect(selected()).toEqual([]);
    find('[data-path="a"] [data-command="stage"]').focus();
    void press('a', { ctrlKey: true });
    expect(selected()).toEqual(['a', 'b', 'c']);
  });

  it('pass the focus on when they leave the list', () => {
    const { receive } = open([state({ groups: modified('a', 'b', 'c') })]);
    file('a').focus();
    void press('ArrowDown');
    find('[data-path="b"] [data-command="stage"]').focus();

    void receive(state({ groups: modified('a', 'c') }));
    expect(document.activeElement).toBe(find('[data-path="c"] [data-command="stage"]'));

    void receive(state({ groups: modified('a') }));
    expect(document.activeElement).toBe(find('[data-path="a"] [data-command="stage"]'));
  });

  it('have a name for a screen reader, which leaves their buttons out', () => {
    const { receive } = open(scenarios.changes);
    expect(rowNames('[data-list="staged"]')).toEqual([
      'total.ts, src/cart, Modified',
      'export.ts, src/cart, Renamed from src/export.ts',
      'été 2026.md, docs, Added',
    ]);
    expect(rowNames('[data-list="untracked"]')).toEqual([
      'discount.ts, src/cart, Untracked',
      'notes.txt, Untracked',
    ]);
    // On the row, a screen reader would read the tooltip after the name: the cells have it.
    const notes = '[data-list="untracked"] [data-path="notes.txt"]';
    expect(find(notes).title).toBe('');
    expect(find(`${notes} .path`).title).toBe('notes.txt\nUntracked');
    expect(find(`${notes} .status`).title).toBe('Untracked');

    void receive(...scenarios['merge in conflict']);
    expect(rowNames('[data-list="conflicts"]')).toEqual([
      'total.ts, src/cart, Changed on both sides',
      'cart.js, src/legacy, Deleted on their side',
    ]);
  });

  it('leave the focus where the user put it', () => {
    const { receive } = open([state({ groups: modified('a', 'b') })]);
    file('a').focus();
    messageBox().focus();
    void receive(state({ groups: modified('b') }));
    expect(document.activeElement).toBe(messageBox());
  });
});

describe('the commit', () => {
  const draft = (text: string, amend = false) => ({ repository: 'shop', draft: { text, amend } });
  /** The buttons that make a commit: another one only puts the changes aside. */
  const choices = () =>
    [...document.querySelectorAll<HTMLElement>('.commit button')].filter(({ textContent }) =>
      textContent.startsWith('Commit'),
    );

  it('takes the message that the user types', () => {
    const { receive, takeAsked } = open([state({ groups: modified('a') })]);
    takeAsked();
    type('Fix the total');
    // Other changes in the repository do not erase it.
    void receive(state({ groups: modified('a', 'b') }));
    expect(messageBox().value).toBe('Fix the total');

    void click(button('Commit all (2)'));
    expect(takeAsked()).toEqual([
      { type: 'draft', ...draft('Fix the total') },
      { type: 'commit', ...draft('Fix the total'), all: true, push: false },
    ]);

    void receive({ type: 'draft', ...draft('') });
    expect(messageBox().value).toBe('');
  });

  it('starts with Ctrl+Enter', () => {
    const { takeAsked } = open(scenarios.changes);
    takeAsked();
    messageBox().focus();
    void press('Enter');
    // The input method that writes Japanese or Chinese has not finished the word yet.
    void press('Enter', { ctrlKey: true, isComposing: true });
    expect(takeAsked()).toEqual([]);
    void press('Enter', { ctrlKey: true });
    expect(takeAsked()).toEqual([
      { type: 'commit', ...draft('Round the total'), all: false, push: false },
    ]);
  });

  it('can go to the remote at once', () => {
    const { takeAsked, receive } = open(scenarios.changes);
    takeAsked();
    const more = button('Commit, then push');
    more.focus();
    void click(more);
    expect(menuItems()).toEqual(['Commit staged (3), then push', 'Commit all (7), then push']);
    expect(document.activeElement).toBe(menuItem('Commit staged (3), then push'));
    void click(menuItem('Commit all (7), then push'));
    expect(takeAsked()).toEqual([
      { type: 'commit', ...draft('Round the total'), all: true, push: true },
    ]);
    expect(isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(more);

    void click(more);
    void receive({ type: 'activity', action: 'commit' });
    void click(menuItem('Commit staged (3), then push'));
    expect(takeAsked()).toEqual([]);

    void receive({ type: 'activity', action: undefined }, state({ upstream: undefined }));
    expect(document.querySelector('.split [aria-haspopup]')).not.toBeNull();
    for (const changed of [
      { hasRemote: false },
      { branch: undefined },
      { operation: 'revert' },
    ] as const) {
      void receive(state({ ...changed, groups: modified('a') }));
      expect(document.querySelector('.split [aria-haspopup]')).toBeNull();
    }
  });

  it('publishes a branch that the remote does not have', () => {
    open([...scenarios.changes, state({ upstream: undefined, groups: modified('a') })]);
    void click(button('Commit, then push'));
    expect(menuItems()).toEqual(['Commit all (1), then publish the branch']);
  });

  it('can replace the last one', () => {
    const { takeAsked } = open(scenarios['commit to amend']);
    takeAsked();
    expect(document.body.textContent).toContain('This commit is already on origin/main.');
    void click(button('Change only the message'));
    expect(takeAsked()).toMatchObject([
      { type: 'commit', draft: { amend: true }, all: false, push: false },
    ]);
    void click(find('[type="checkbox"]'));
    expect(takeAsked()).toMatchObject([{ type: 'draft', draft: { amend: false } }]);
  });

  it('warns that the next push will have to be forced, except where it never is', () => {
    const { receive } = open(scenarios['commit to amend']);
    expect(document.body.textContent).toContain('BlaiseDiff never forces a push on this branch');
    void receive({
      ...{ type: 'branches', repository: 'shop', all: [], shown: undefined },
      base: 'refs/heads/develop',
    });
    expect(document.body.textContent).toContain('the next push will have to be forced');
  });

  it('ends a merge that starts while the user wants to amend', () => {
    const { takeAsked } = open([...scenarios['commit to amend'], state({ operation: 'merge' })]);
    takeAsked();
    expect(document.querySelector('[type="checkbox"]')).toBeNull();
    messageBox().focus();
    void press('Enter', { ctrlKey: true });
    expect(takeAsked()).toMatchObject([
      { type: 'commit', draft: { amend: false }, all: false, push: false },
    ]);
  });

  it('tells a screen reader why it is impossible, on the buttons that would make it', () => {
    const { receive } = open(scenarios.changes);
    const reasons = () =>
      choices().map((choice) => {
        const hint = choice.getAttribute('aria-describedby');
        return hint === null ? undefined : document.getElementById(hint)?.textContent;
      });
    expect(reasons()).toEqual([undefined, undefined]);

    void receive(...scenarios['merge in conflict']);
    const why = 'Resolve the conflicts and stage the files before you commit.';
    expect(find('.commit .hint').textContent).toBe(why);
    expect(reasons()).toEqual([why]);
  });

  it.each<[string, HostMessage[]]>([
    ['without a message', [{ type: 'draft', ...draft(' \n') }]],
    ['while another action runs', [{ type: 'activity', action: 'stage' }]],
    ['in the middle of a rebase', [state({ operation: 'rebase' })]],
    ['with conflicts', scenarios['merge in conflict']],
  ])('is impossible %s', (_reason, messages) => {
    const { takeAsked } = open([...scenarios.changes, ...messages]);
    takeAsked();
    expect(choices()).not.toEqual([]);
    for (const choice of choices()) void click(choice);
    messageBox().focus();
    void press('Enter', { ctrlKey: true });
    expect(takeAsked()).toEqual([]);
  });
});

describe('the toolbar', () => {
  it('reaches the remote', () => {
    const { takeAsked } = open([state({})]);
    takeAsked();
    for (const name of ['Fetch', 'Pull', 'Push']) void click(button(name));
    expect(takeAsked().map((message) => message.type)).toEqual(['fetch', 'pull', 'push']);
  });

  it.each<[string, Partial<Repository>, string[]]>([
    ['nothing to push', { upstream: { name: 'o/main', ahead: 0, behind: 0 } }, ['Push']],
    ['no remote branch', { upstream: undefined }, ['Pull']],
    [
      'no remote and no commit',
      { upstream: undefined, hasRemote: false, commit: undefined },
      ['Fetch', 'Pull', 'Publish the branch'],
    ],
    ['a detached HEAD', { branch: undefined, upstream: undefined }, ['Pull', 'Push']],
    ['a merge to finish', { operation: 'merge' }, ['Pull', 'Push']],
  ])('disables what makes no sense with %s', (_situation, differences, disabled) => {
    open([state(differences)]);
    expect(textsOf('.sync button').filter(isDisabled)).toEqual(disabled);
  });

  it('says what the icons of the repository and of the branch stand for', () => {
    open([state({})]);
    expect(iconNames('.toolbar .repository')).toEqual(['Repository']);
    expect(iconNames('.toolbar .head')).toEqual(['Current branch']);
    expect(find('.toolbar .head').textContent).toContain('main');
  });

  it('switches to another repository', () => {
    const { takeAsked } = open(scenarios['several repositories']);
    takeAsked();
    choose(find('.toolbar select'), 'api');
    expect(takeAsked()).toEqual([{ type: 'show', repository: 'api' }]);
  });
});

it('explains a problem in the repository where it happens, until the user closes it', () => {
  const { receive, takeAsked } = open([...scenarios['push rejected'], state({ id: 'api' })]);
  expect(document.querySelector('[role="alert"]')).toBeNull();

  void receive(state({}));
  takeAsked();
  const alert = find('[role="alert"]');
  expect(alert.textContent).toContain('The push failed. The remote branch has commits');
  expect(alert.querySelector('pre')?.textContent).toContain('! [rejected]');

  void click(button('Close'));
  expect(takeAsked()).toEqual([{ type: 'closeProblem' }]);
});
