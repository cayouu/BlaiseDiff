// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { aside, hashOf, lastStash, readHistory, simulate } from '../../bench/page/commits.ts';
import { noChanges, scenarios, shop } from '../../bench/page/scenarios.ts';
import type { HostMessage, Repository } from '../../src/protocol.ts';
import type { Place } from '../../webview/host.ts';
import {
  button,
  click,
  find,
  iconNames,
  messageBox,
  open,
  rowNames,
  state,
  textsOf,
  type,
} from './tools.tsx';

const repository = 'shop';
const { stashes = [] } = aside;
const [last, second] = stashes;
if (!last || !second) throw new Error('The bench has several stashes.');

/** What the page receives once these stashes are the only ones. */
const keep = (...kept: typeof stashes): HostMessage[] => [
  { type: 'stashes', repository, stashes: [...kept] },
  readHistory({ ...aside, stashes: kept }),
];

/** Opens the page, whose questions about the stashes then get their answers. */
function openAnswered(messages: readonly HostMessage[] = scenarios.stashes, place?: Place) {
  const answer = simulate(aside);
  const page = open(messages, place);
  const answerAll = () => {
    const asked = page.takeAsked();
    void page.receive(...asked.flatMap(answer));
    return asked;
  };
  answerAll();
  return { ...page, answerAll };
}

const isDisabled = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true';
const selected = () => document.querySelector('[role="option"][aria-selected="true"]')?.id;
const isShown = (selector: string) => document.querySelector(selector) !== null;

describe('the button that puts the changes aside', () => {
  const checkbox = () => find('.commit label:last-of-type input') as HTMLInputElement;

  it('takes the message that the user wrote, and leaves the untracked files', () => {
    const { takeAsked } = open(scenarios.changes);
    takeAsked();
    // One of the five files is both staged and not.
    void click(button('Stash (5)'));
    const stash = { type: 'stash', repository };
    expect(takeAsked()).toEqual([
      { ...stash, message: 'Round the total', includeUntracked: false },
    ]);

    type('');
    expect(checkbox().closest('label')?.textContent.trim()).toBe('Stash the untracked files too');
    void click(checkbox());
    takeAsked();
    void click(button('Stash (7)'));
    expect(takeAsked()).toEqual([{ ...stash, message: '', includeUntracked: true }]);
  });

  it('does not take the message of the commit that the user amends', () => {
    const { takeAsked } = open([
      ...scenarios['commit to amend'],
      state({ groups: { ...noChanges, unstaged: shop.groups.unstaged } }),
    ]);
    expect(messageBox().value).toContain('Round the total');
    takeAsked();
    void click(button('Stash (3)'));
    expect(takeAsked()).toMatchObject([{ type: 'stash', message: '' }]);
  });

  it.each<[string, number, Partial<Repository>]>([
    ['nothing changed', 0, { groups: noChanges }],
    ['every file is untracked', 0, { groups: { ...noChanges, untracked: shop.groups.untracked } }],
    ['there is no commit yet', 0, { commit: undefined }],
    // Git would forget it.
    ['a merge is in progress', 0, { operation: 'merge' }],
    [
      'there are conflicts',
      0,
      {
        groups: {
          ...shop.groups,
          conflicts: [{ path: 'a', from: undefined, status: 'bothModified' }],
        },
      },
    ],
  ])('does nothing when %s', (_case, count, differences) => {
    const { takeAsked } = open([state(differences)]);
    takeAsked();
    const stash = button(`Stash (${count})`);
    expect(isDisabled(stash)).toBe(true);
    void click(stash);
    expect(takeAsked()).toEqual([]);
  });

  it('waits for the end of the action in progress', () => {
    const { receive } = open(scenarios.changes);
    void receive({ type: 'activity', action: 'stash' });
    expect(isDisabled(button('Stash (5)'))).toBe(true);
    expect(messageBox().readOnly).toBe(true);
    expect(find('.progress').getAttribute('aria-label')).toBe('Stashing the changes…');
  });
});

describe('the stashes', () => {
  it('are listed below the files, even when nothing changed', () => {
    const { receive } = open(scenarios.stashes);
    expect(textsOf('.stashes h2, .stash .subject').slice(0, 3)).toEqual([
      'Stashes (3)',
      'Show the taxes in the total',
      `WIP on feature/export: ${hashOf(4).slice(0, 7)} Export the cart as a spreadsheet`,
    ]);
    expect(textsOf('.stash code')).toEqual(['stash@{0}', 'stash@{1}', 'stash@{2}']);
    void receive(state({ groups: noChanges }));
    expect(textsOf('.stash code')).toHaveLength(3);
    void receive(...keep());
    expect(isShown('.stashes')).toBe(false);
  });

  it('are among the commits, just before the one that they were made on', () => {
    open(scenarios.stashes);
    expect(textsOf('.history .subject').slice(0, 3)).toEqual([
      'Uncommitted changes (7)',
      'Show the taxes in the total',
      'Round the total to the nearest cent',
    ]);
    // The last one is on a commit that no branch has: it is only in the section.
    expect(textsOf('.history [data-kind="stash"]')).toEqual(['stash@{0}', 'stash@{1}']);
    expect(iconNames('#commit-1 .label')).toEqual(['Stash']);
    // Another shape, in a lane of its own, with a line to its commit.
    expect(isShown('#commit-1 .graph circle')).toBe(false);
    expect(find('#commit-1 .graph rect').getAttribute('class')).toBe('lane1');
    expect(isShown('#commit-2 .graph rect')).toBe(false);
    expect(document.querySelectorAll('#commit-2 .graph path')).toHaveLength(3);
    expect(textsOf('#commit-1 .hash')).toEqual([lastStash.slice(0, 7)]);
  });

  it('come back or go with their own buttons', () => {
    const { takeAsked } = open(scenarios.stashes);
    takeAsked();
    void click(button('Bring back these changes, and keep the stash (stash@{1})'));
    void click(button('Bring back these changes, then delete the stash (stash@{1})'));
    void click(button('Delete this stash, with its changes (stash@{0})'));
    expect(takeAsked()).toEqual([
      // Never the number: it changes when other stashes come and go.
      { type: 'applyStash', repository, stash: second.hash },
      { type: 'popStash', repository, stash: second.hash },
      { type: 'dropStash', repository, stash: last.hash },
    ]);
  });

  it('cannot come back while there are conflicts, but can go', () => {
    const { takeAsked } = open(scenarios['stashes during a merge']);
    takeAsked();
    const blocked = document.querySelectorAll<HTMLElement>(
      '.stashes li:first-child [title="Resolve the conflicts first"]',
    );
    expect(blocked).toHaveLength(2);
    for (const each of blocked) void click(each);
    expect(takeAsked()).toEqual([]);
    void click(button('Delete this stash, with its changes (stash@{0})'));
    expect(takeAsked()).toHaveLength(1);
  });

  it('pass the focus on when they go', () => {
    const { receive } = open(scenarios.stashes);
    const drop = (index: number) =>
      button(`Delete this stash, with its changes (stash@{${index}})`);
    drop(2).focus();
    void receive(...keep(last, second));
    expect(document.activeElement).toBe(drop(1));
    void receive(...keep());
    expect(document.activeElement).toBe(find('[role="listbox"]'));
  });
});

describe('a stash', () => {
  const show = () => click(find('.stash'));

  it('shows what it has: its files, and where the user was', () => {
    const { answerAll } = openAnswered();
    void show();
    expect(selected()).toBe('commit-1');
    // The button that the user pressed is hidden now.
    expect(document.activeElement).toBe(find('[role="listbox"]'));
    expect(answerAll()).toEqual([
      { type: 'compare', repository, before: hashOf(0), after: lastStash },
    ]);
    expect(textsOf('.details h1, .details .label')).toEqual([
      'Show the taxes in the total',
      'stash@{0}',
    ]);
    expect(textsOf('.details dt')).toEqual(['Date', 'Branch', 'Made on', 'Stash']);
    expect(textsOf('.details dd').slice(1)).toEqual(['main', hashOf(0).slice(0, 7), lastStash]);
    expect(rowNames('.details')).toEqual([
      'total.ts, src/cart, Modified, 12 lines added, 3 lines removed',
      'logo.png, images, Modified, Binary',
      'taxes.ts, src/cart, Untracked',
    ]);
    // Neither a checkout nor a branch: it is not a commit for the user.
    expect(textsOf('.details .buttons button')).toEqual(['Apply', 'Pop', 'Drop']);
    expect(isShown('.details select')).toBe(false);
  });

  it('opens the changes of a file, or of all of them', () => {
    const { answerAll } = openAnswered();
    void show();
    answerAll();
    void click(find('.details [data-path="src/cart/taxes.ts"]'), { detail: 1 });
    void click(button('Open all changes'));
    const compared = { repository, before: hashOf(0), after: lastStash };
    expect(answerAll()).toEqual([
      {
        type: 'openDiff',
        ...compared,
        path: 'src/cart/taxes.ts',
        names: { before: undefined, after: 'stash@{0}' },
        pin: false,
      },
      { type: 'openAll', ...compared, title: 'stash@{0} Show the taxes in the total' },
    ]);
  });

  it('comes back or goes from there, and leads to its commit', () => {
    const { answerAll } = openAnswered();
    void show();
    answerAll();
    for (const name of ['Apply', 'Pop', 'Drop', 'Copy the hash']) void click(button(name));
    expect(answerAll()).toEqual([
      { type: 'applyStash', repository, stash: lastStash },
      { type: 'popStash', repository, stash: lastStash },
      { type: 'dropStash', repository, stash: lastStash },
      { type: 'copy', repository, commit: lastStash },
    ]);
    void click(button(hashOf(0).slice(0, 7)));
    expect(selected()).toBe('commit-2');
    expect(find('.details h1').textContent).toBe('Round the total to the nearest cent');
  });

  it('is also there when its commit is on no branch', () => {
    openAnswered();
    void click(button(textsOf('.stash')[2] ?? ''));
    expect(selected()).toBeUndefined();
    expect(textsOf('.details dt')).toEqual(['Date', 'Made on', 'Stash']);
  });

  it('gives way to the uncommitted changes when it is gone', () => {
    const { receive, takeAsked, getPlace } = openAnswered();
    void show();
    button('Pop').focus();
    takeAsked();
    void receive(...keep(second));
    // Git can still read its commit, which means nothing to the user.
    expect(takeAsked()).toEqual([]);
    expect(isShown('.details')).toBe(false);
    expect(find('.uncommitted').hidden).toBe(false);
    expect(getPlace()?.selected).toBeUndefined();
    expect(document.activeElement).toBe(find('[role="listbox"]'));
  });

  it('stays selected when its number changes', () => {
    const { receive } = openAnswered();
    void show();
    const newer = { ...second, index: 0, base: hashOf(1) };
    void receive(...keep(newer, { ...last, index: 1 }));
    expect(textsOf('.details h1, .details .label')).toEqual([
      'Show the taxes in the total',
      'stash@{1}',
    ]);
  });

  it('is still there when the tab comes back', () => {
    const place = { repository, selected: lastStash, comparison: undefined, top: undefined };
    openAnswered(scenarios.stash, place);
    expect(selected()).toBe('commit-1');
    expect(textsOf('.details .buttons button')).toEqual(['Apply', 'Pop', 'Drop']);
  });
});
