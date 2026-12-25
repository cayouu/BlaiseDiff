// @vitest-environment happy-dom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it } from 'vitest';
import { noChanges, scenarios, shop } from '../../bench/page/scenarios.ts';
import { createTranslator } from '../../src/core/i18n.ts';
import type { FileChange, HostMessage, Repository, WebviewMessage } from '../../src/protocol.ts';
import { App } from '../../webview/app.tsx';

/** Opens the tab, which receives these messages. */
function open(messages: readonly HostMessage[]) {
  const asked: WebviewMessage[] = [];
  let listener: (message: HostMessage) => void = () => undefined;
  const host = {
    post: (message: WebviewMessage) => void asked.push(message),
    subscribe(newListener: typeof listener) {
      listener = newListener;
      return () => undefined;
    },
  };
  const root = document.createElement('div');
  document.body.replaceChildren(root);

  const receive = (...received: readonly HostMessage[]) =>
    act(() => {
      for (const message of received) listener(message);
    });
  void act(() => render(<App host={host} t={createTranslator('en')} />, root));
  void receive(...messages);

  return {
    root,
    receive,
    /** What the tab asked since the last call. */
    takeAsked: () => asked.splice(0),
  };
}

/** The state of the repository when it differs from `shop` by these properties. */
const state = (differences: Partial<Repository>): HostMessage => ({
  type: 'repositories',
  repositories: {
    status: 'ready',
    all: [{ id: 'shop', name: 'shop' }],
    shown: { ...shop, ...differences },
  },
});

const modified = (...paths: string[]) => ({
  ...noChanges,
  unstaged: paths.map((path): FileChange => ({ path, from: undefined, status: 'modified' })),
});

function find(selector: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Nothing matches ${selector}.`);
  return element;
}

const file = (path: string) => find(`[data-path="${path}"]`);
const messageBox = () => find('textarea') as HTMLTextAreaElement;

function button(name: string): HTMLElement {
  const all = [...document.querySelectorAll('button')];
  const found = all.find(
    (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent).trim() === name,
  );
  if (!found) throw new Error(`No button is named "${name}".`);
  return found;
}

const isDisabled = (name: string) => button(name).getAttribute('aria-disabled') === 'true';

const click = (element: HTMLElement, keys: MouseEventInit = {}) =>
  act(() => void element.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys })));

/** Presses a key where the focus is. */
const press = (key: string, keys: KeyboardEventInit = {}) =>
  act(() => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...keys });
    document.activeElement?.dispatchEvent(event);
  });

function type(text: string): void {
  messageBox().value = text;
  void act(() => void messageBox().dispatchEvent(new InputEvent('input', { bubbles: true })));
}

const selected = () =>
  [...document.querySelectorAll<HTMLElement>('[aria-selected="true"]')].map(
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
    void act(() => void file('a').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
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
      { type: 'commit', ...draft('Fix the total'), all: true },
    ]);

    void receive({ type: 'draft', ...draft('') });
    expect(messageBox().value).toBe('');
  });

  it('starts with Ctrl+Enter', () => {
    const { takeAsked } = open(scenarios.changes);
    takeAsked();
    messageBox().focus();
    void press('Enter');
    expect(takeAsked()).toEqual([]);
    void press('Enter', { ctrlKey: true });
    expect(takeAsked()).toEqual([{ type: 'commit', ...draft('Round the total'), all: false }]);
  });

  it('can replace the last one', () => {
    const { takeAsked } = open(scenarios['commit to amend']);
    takeAsked();
    expect(document.body.textContent).toContain('This commit is already on origin/main.');
    void click(button('Change only the message'));
    expect(takeAsked()).toMatchObject([{ type: 'commit', draft: { amend: true }, all: false }]);
    void click(find('[type="checkbox"]'));
    expect(takeAsked()).toMatchObject([{ type: 'draft', draft: { amend: false } }]);
  });

  it('ends a merge that starts while the user wants to amend', () => {
    const { takeAsked } = open([...scenarios['commit to amend'], state({ operation: 'merge' })]);
    takeAsked();
    expect(document.querySelector('[type="checkbox"]')).toBeNull();
    messageBox().focus();
    void press('Enter', { ctrlKey: true });
    expect(takeAsked()).toMatchObject([{ type: 'commit', draft: { amend: false }, all: false }]);
  });

  it.each<[string, HostMessage[]]>([
    ['without a message', [{ type: 'draft', ...draft(' \n') }]],
    ['while another action runs', [{ type: 'activity', action: 'stage' }]],
    ['in the middle of a rebase', [state({ operation: 'rebase' })]],
    ['with conflicts', scenarios['merge in conflict']],
  ])('is impossible %s', (_reason, messages) => {
    const { takeAsked } = open([...scenarios.changes, ...messages]);
    takeAsked();
    for (const choice of document.querySelectorAll<HTMLElement>('.commit button')) {
      void click(choice);
    }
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
    const names = [...document.querySelectorAll('.sync button')].map((it) => it.textContent.trim());
    expect(names.filter(isDisabled)).toEqual(disabled);
  });

  it('switches to another repository', () => {
    const { takeAsked } = open(scenarios['several repositories']);
    takeAsked();
    const list = find('select') as HTMLSelectElement;
    list.value = 'api';
    void act(() => void list.dispatchEvent(new Event('change', { bubbles: true })));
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
