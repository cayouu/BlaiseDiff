// @vitest-environment happy-dom
import { act } from 'preact/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { aside, hashOf, lastStash, simulate } from '../../bench/page/commits.ts';
import { inConflict, scenarios } from '../../bench/page/scenarios.ts';
import type { HostMessage } from '../../src/protocol.ts';
import {
  button,
  click,
  find,
  isMenuOpen,
  menuItem,
  menuItems,
  open,
  press,
  reasonOf,
  rightClick,
  state,
  textsOf,
} from './tools.tsx';

const repository = 'shop';
const list = () => find('[role="listbox"]');
const label = (row: number, name: string) => find(`#commit-${row} .label[data-name="${name}"]`);
const isDisabled = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true';

/** Opens the page, and forgets what it asked first. */
function openQuiet(messages: readonly HostMessage[] = scenarios.changes) {
  const page = open(messages);
  page.takeAsked();
  return page;
}

describe('the menu of a commit', () => {
  it('has what the user can do about it, then about its branches and its tags', () => {
    openQuiet();
    void rightClick(find('#commit-3 .subject'));
    expect(find('[role="menu"]').getAttribute('aria-label')).toBe(
      `Actions on ${hashOf(2).slice(0, 7)}`,
    );
    expect(menuItems()).toEqual([
      ...['Checkout', 'New branch…', 'New tag…'],
      ...['Cherry-pick into main', 'Revert with a new commit'],
      ...['Rebase main onto this commit…', 'Reset main to this commit…'],
      ...['Compare with the working tree', 'Copy the hash', 'Open on GitHub'],
      ...['Checkout', 'Merge into main', 'Rebase main onto origin/main…', 'Compare with main'],
      ...['Show only this branch', 'Copy the name', 'Delete the remote branch…'],
      ...['Copy the name', 'Push the tag', 'Delete the tag…'],
    ]);
    expect(textsOf('.menu .heading')).toEqual(['origin/main', 'v1.0']);
    // The row stays marked: it is not always the selected one.
    expect(textsOf('.row[data-menu="true"] .label')).toEqual(['origin/main', 'v1.0']);
    expect(find('[aria-selected="true"]').id).toBe('commit-0');
  });

  it('does what the user chooses, then closes', () => {
    const { takeAsked } = openQuiet();
    const commit = hashOf(1);
    for (const name of ['Checkout', 'New branch…', 'New tag…', 'Copy the hash', 'Open on GitHub']) {
      void rightClick(find('#commit-2'));
      void click(menuItem(name));
      expect(isMenuOpen()).toBe(false);
    }
    expect(takeAsked()).toEqual([
      { type: 'checkout', repository, commit },
      { type: 'createBranch', repository, commit },
      { type: 'createTag', repository, commit },
      { type: 'copy', repository, commit },
      { type: 'openOnHost', repository, commit },
    ]);
  });

  it('leads to the host of the repository, if it knows it', () => {
    const { receive } = openQuiet();
    void receive(state({ host: 'azure' }));
    void rightClick(find('#commit-2'));
    expect(menuItems()).toContain('Open on Azure DevOps');

    void receive(state({ host: undefined }));
    void rightClick(find('#commit-2'));
    expect(menuItems().join()).not.toContain('Open on');
  });

  it('says why the user cannot check out the commit where they are', () => {
    const { takeAsked, receive } = openQuiet();
    void rightClick(find('#commit-1'));
    const checkout = menuItem('Checkout');
    expect(isDisabled(checkout)).toBe(true);
    expect(reasonOf(checkout)).toBe('You are already on this commit');
    void click(checkout);
    expect(takeAsked()).toEqual([]);
    expect(isMenuOpen()).toBe(true);

    // Nothing else than reading while an action is running.
    void receive({ type: 'activity', action: 'fetch' });
    expect(isDisabled(menuItem('New branch…'))).toBe(true);
    expect(isDisabled(menuItem('Copy the hash'))).toBe(false);
  });

  it('compares it with the files on the disk, or with the selected commit', () => {
    const { getPlace } = openQuiet();
    void rightClick(find('#commit-4'));
    void click(menuItem('Compare with the working tree'));
    expect(getPlace()).toMatchObject({
      selected: hashOf(3),
      comparison: { before: hashOf(3), after: 'workingTree', sinceFork: false },
    });

    void click(find('#commit-6'));
    void rightClick(find('#commit-2'));
    void click(menuItem(`Compare with ${hashOf(5).slice(0, 7)}`));
    // The oldest one first, whichever the user chose first.
    expect(getPlace()).toMatchObject({
      selected: hashOf(5),
      comparison: { before: hashOf(5), after: hashOf(1), sinceFork: false },
    });
    expect(
      [...document.querySelectorAll('[aria-selected="true"]')].map(({ id }) => id).sort(),
    ).toEqual(['commit-2', 'commit-6']);
  });

  it('also opens from its details', () => {
    const { takeAsked } = openQuiet();
    void click(find('#commit-5'));
    const more = button('More actions');
    expect(more.getAttribute('aria-haspopup')).toBe('menu');
    more.focus();
    void click(more);
    expect(textsOf('.menu .heading')).toEqual(['feature/export', 'origin/feature/export']);
    takeAsked();
    void click(menuItem('New branch…'));
    expect(takeAsked()).toEqual([{ type: 'createBranch', repository, commit: hashOf(4) }]);
    expect(document.activeElement).toBe(more);
  });
});

describe('the changes of a commit', () => {
  const pick = 'Cherry-pick into main';
  const both = 'Cherry-pick the selected commits into main';
  const revert = 'Revert with a new commit';
  const reset = 'Reset main to this commit…';

  it('are applied again, undone, or left behind', () => {
    const { takeAsked } = openQuiet();
    for (const name of [pick, revert, reset]) {
      void rightClick(find('#commit-5'));
      void click(menuItem(name));
    }
    const commit = hashOf(4);
    expect(takeAsked()).toEqual([
      { type: 'cherryPick', repository, commit, other: undefined },
      { type: 'revert', repository, commit },
      { type: 'reset', repository, commit },
    ]);
  });

  it('are applied with those of the other selected commit', () => {
    const { takeAsked } = openQuiet();
    void click(find('#commit-5'));
    void click(find('#commit-7'), { ctrlKey: true });
    takeAsked();
    for (const row of [5, 7]) {
      void rightClick(find(`#commit-${row}`));
      void click(menuItem(both));
    }
    expect(takeAsked()).toEqual([
      { type: 'cherryPick', repository, commit: hashOf(4), other: hashOf(6) },
      { type: 'cherryPick', repository, commit: hashOf(6), other: hashOf(4) },
    ]);
    void rightClick(find('#commit-4'));
    expect(menuItems()).not.toContain(both);
    void press('Escape');

    // The first row is not a commit.
    void click(find('#commit-5'));
    void click(find('#commit-0'), { ctrlKey: true });
    void rightClick(find('#commit-5'));
    expect(menuItems()).not.toContain(both);
  });

  it('are the place where those of the current branch go', () => {
    const { takeAsked, receive } = openQuiet();
    const onto = 'Rebase main onto this commit…';
    void rightClick(find('#commit-5'));
    void click(menuItem(onto));
    void rightClick(label(5, 'feature/export'));
    void click(menuItem('Rebase main onto feature/export…'));
    expect(takeAsked()).toEqual([
      { type: 'rebase', repository, onto: hashOf(4) },
      { type: 'rebase', repository, onto: 'refs/heads/feature/export' },
    ]);

    void rightClick(find('#commit-1'));
    expect(reasonOf(menuItem(onto))).toBe('You are already on this commit');
    void receive(state({ branch: undefined }));
    void rightClick(find('#commit-5'));
    const detached = menuItem(`Rebase ${hashOf(0).slice(0, 7)} onto this commit…`);
    expect(isDisabled(detached)).toBe(true);
    expect(reasonOf(detached)).toBe('You are not on a branch');
  });

  it('are not those of a merge, nor for the middle of something else', () => {
    const { receive } = openQuiet();
    const reasons = (row: number) => {
      void rightClick(find(`#commit-${row}`));
      const found = [pick, revert, reset].map((name) => reasonOf(menuItem(name)));
      void press('Escape');
      return found;
    };
    const merge = 'BlaiseDiff cannot do it with a merge commit';
    expect(reasons(3)).toEqual([merge, merge, null]);
    void receive(state({ operation: 'merge' }));
    expect(reasons(3)).toEqual(Array(3).fill('Finish or abort the operation in progress first'));
    void receive(state({ groups: inConflict }));
    expect(reasons(5)).toEqual(Array(3).fill('Resolve the conflicts first'));
  });
});

describe('the menu of a branch or of a tag', () => {
  it('is only about it', () => {
    const { takeAsked } = openQuiet();
    void rightClick(label(5, 'feature/export').querySelector('bdi') ?? list());
    expect(textsOf('.menu .heading')).toEqual(['feature/export']);
    const branch = 'refs/heads/feature/export';
    for (const name of ['Checkout', 'Show only this branch', 'Copy the name']) {
      void rightClick(label(5, 'feature/export'));
      void click(menuItem(name));
    }
    expect(takeAsked()).toEqual([
      { type: 'checkoutBranch', repository, branch },
      { type: 'filter', repository, branch },
      { type: 'copyName', repository, ref: branch },
    ]);

    void rightClick(label(3, 'v1.0'));
    expect(menuItems()).toEqual(['Copy the name', 'Push the tag', 'Delete the tag…']);
    void click(menuItem('Copy the name'));
    void rightClick(label(3, 'origin/main'));
    void click(menuItem('Checkout'));
    expect(takeAsked()).toEqual([
      { type: 'copyName', repository, ref: 'refs/tags/v1.0' },
      { type: 'checkoutBranch', repository, branch: 'refs/remotes/origin/main' },
    ]);
  });

  it('merges it into the current one, or deletes it', () => {
    const { takeAsked, receive } = openQuiet();
    const target = { repository, ref: 'refs/heads/feature/export' };
    void rightClick(label(5, 'feature/export'));
    void click(menuItem('Merge into main'));
    void rightClick(label(5, 'feature/export'));
    void click(menuItem('Delete the branch…'));
    expect(takeAsked()).toEqual([
      { type: 'merge', ...target },
      { type: 'deleteBranch', ...target },
    ]);

    void receive(state({ operation: 'rebase', branch: undefined }));
    void rightClick(label(5, 'feature/export'));
    const merge = menuItem(`Merge into ${hashOf(0).slice(0, 7)}`);
    expect(isDisabled(merge)).toBe(true);
    expect(reasonOf(merge)).toBe('Finish or abort the operation in progress first');
  });

  it('deletes one of the remote, unless the others are merged into it', () => {
    const { takeAsked } = openQuiet();
    const remove = 'Delete the remote branch…';
    void rightClick(label(5, 'origin/feature/export'));
    expect(menuItems()).not.toContain('Delete the branch…');
    void click(menuItem(remove));
    const ref = 'refs/remotes/origin/feature/export';
    expect(takeAsked()).toEqual([{ type: 'deleteRemoteBranch', repository, ref }]);

    void rightClick(label(3, 'origin/main'));
    expect(isDisabled(menuItem(remove))).toBe(true);
    expect(reasonOf(menuItem(remove))).toBe(
      'The others are merged into this branch: BlaiseDiff never deletes it on the remote',
    );
    void click(menuItem(remove));
    expect(takeAsked()).toEqual([]);
  });

  it('deletes all those that are merged, from any local one', () => {
    const { takeAsked, receive } = openQuiet();
    const cleanUp = 'Delete the merged branches…';
    void rightClick(label(1, 'main'));
    void click(menuItem(cleanUp));
    // Once, however many branches the commit has.
    void rightClick(find('#commit-5 .subject'));
    expect(menuItems().filter((name) => name === cleanUp)).toHaveLength(1);
    void click(menuItem(cleanUp));
    expect(takeAsked()).toEqual([
      { type: 'cleanUp', repository },
      { type: 'cleanUp', repository },
    ]);
    void rightClick(label(5, 'origin/feature/export'));
    expect(menuItems()).not.toContain(cleanUp);
    void press('Escape');

    void receive(state({ operation: 'rebase', branch: undefined }));
    void rightClick(label(5, 'feature/export'));
    expect(reasonOf(menuItem(cleanUp))).toBe('Finish or abort the operation in progress first');
    void press('Escape');
    void receive(state({}));
    void receive({ type: 'branches', repository, all: [], base: undefined, shown: undefined });
    void rightClick(label(5, 'feature/export'));
    expect(reasonOf(menuItem(cleanUp))).toBe(
      'BlaiseDiff does not know which branch the others are merged into: choose it in the blaisediff.baseBranch setting',
    );
  });

  it('renames a local one, the current one too, but not during a rebase', () => {
    const { takeAsked, receive } = openQuiet();
    const rename = 'Rename the branch…';
    void rightClick(label(1, 'main'));
    void click(menuItem(rename));
    void rightClick(label(5, 'feature/export'));
    void click(menuItem(rename));
    expect(takeAsked()).toEqual([
      { type: 'renameBranch', repository, ref: 'refs/heads/main' },
      { type: 'renameBranch', repository, ref: 'refs/heads/feature/export' },
    ]);
    void rightClick(label(5, 'origin/feature/export'));
    expect(menuItems()).not.toContain(rename);
    void press('Escape');

    // A merge leaves the branches where they are.
    void receive(state({ operation: 'merge' }));
    void rightClick(label(5, 'feature/export'));
    expect(isDisabled(menuItem(rename))).toBe(false);
    void receive(state({ operation: 'rebase', branch: undefined }));
    expect(isDisabled(menuItem(rename))).toBe(true);
    expect(reasonOf(menuItem(rename))).toBe('Finish or abort the operation in progress first');
  });

  it('pushes or deletes a tag', () => {
    const { takeAsked, receive } = openQuiet();
    const target = { repository, ref: 'refs/tags/v1.0' };
    void rightClick(label(3, 'v1.0'));
    void click(menuItem('Push the tag'));
    void rightClick(label(3, 'v1.0'));
    void click(menuItem('Delete the tag…'));
    expect(takeAsked()).toEqual([
      { type: 'pushTag', ...target },
      { type: 'deleteTag', ...target },
    ]);
    void receive(state({ hasRemote: false }));
    void rightClick(label(3, 'v1.0'));
    expect(menuItems()).toEqual(['Copy the name', 'Delete the tag…']);
  });

  it('says why the user cannot delete the current branch', () => {
    const { takeAsked } = openQuiet();
    void rightClick(label(1, 'main'));
    expect(menuItems()).toEqual([
      ...['Show only this branch', 'Copy the name', 'Rename the branch…', 'Delete the branch…'],
      'Delete the merged branches…',
    ]);
    const remove = menuItem('Delete the branch…');
    expect(isDisabled(remove)).toBe(true);
    expect(reasonOf(remove)).toBe('This is your current branch: go to another one first');
    void click(remove);
    expect(takeAsked()).toEqual([]);
    expect(isMenuOpen()).toBe(true);
  });

  it('compares it with the current branch, or with the commit when HEAD is detached', () => {
    const { getPlace, receive } = openQuiet();
    const after = 'refs/heads/feature/export';
    void rightClick(label(5, 'feature/export'));
    void click(menuItem('Compare with main'));
    expect(getPlace()?.comparison).toEqual({ before: 'refs/heads/main', after, sinceFork: true });

    void receive(state({ branch: undefined }));
    void rightClick(label(5, 'feature/export'));
    void click(menuItem(`Compare with ${hashOf(0).slice(0, 7)}`));
    expect(getPlace()?.comparison).toEqual({ before: hashOf(0), after, sinceFork: true });
  });

  it('shows all the branches again when it is the only one', () => {
    const { takeAsked, receive } = openQuiet();
    const branch = 'refs/heads/feature/export';
    void receive(...simulate()({ type: 'filter', repository, branch }));
    void rightClick(label(1, 'feature/export'));
    void click(menuItem('Show all the branches'));
    expect(takeAsked()).toEqual([{ type: 'filter', repository, branch: undefined }]);
  });
});

describe('the menu of a stash', () => {
  it('brings it back or drops it, and offers no checkout', () => {
    const { takeAsked } = openQuiet(scenarios.stashes);
    void rightClick(find('#commit-1'));
    expect(menuItems()).toEqual([
      ...['Apply', 'Pop', 'Drop', 'Compare with the working tree', 'Copy the hash'],
    ]);
    void click(menuItem('Pop'));
    // Its label is the stash itself.
    void rightClick(find('#commit-1 .label'));
    void click(menuItem('Drop'));
    expect(takeAsked()).toEqual([
      { type: 'popStash', repository, stash: lastStash },
      { type: 'dropStash', repository, stash: lastStash },
    ]);
    expect(aside.stashes?.[0]?.hash).toBe(lastStash);
  });

  it('says why it cannot come back while there are conflicts', () => {
    openQuiet(scenarios['stashes during a merge']);
    void rightClick(find('#commit-1'));
    expect(menuItems().map((name) => reasonOf(menuItem(name)))).toEqual([
      ...['Resolve the conflicts first', 'Resolve the conflicts first', null, null, null],
    ]);
  });
});

describe('the menu', () => {
  it('opens and is used with the keyboard', () => {
    const { takeAsked } = openQuiet();
    void click(find('#commit-2'));
    takeAsked();
    list().focus();
    void press('F10');
    expect(isMenuOpen()).toBe(false);
    void press('F10', { shiftKey: true });
    expect(document.activeElement).toBe(menuItem('Checkout'));
    void press('ArrowDown');
    expect(document.activeElement).toBe(menuItem('New branch…'));
    void press('End');
    expect(document.activeElement).toBe(menuItem('Open on GitHub'));
    void press('ArrowDown');
    expect(document.activeElement).toBe(menuItem('Checkout'));
    void press('ArrowUp');
    expect(document.activeElement).toBe(menuItem('Open on GitHub'));
    void press('Home');
    void press('ArrowDown');
    // A letter goes to the next item that starts with it.
    void press('c');
    expect(document.activeElement).toBe(menuItem('Cherry-pick into main'));
    void press('c');
    expect(document.activeElement).toBe(menuItem('Compare with the working tree'));
    void press('C');
    expect(document.activeElement).toBe(menuItem('Copy the hash'));

    void press('Escape');
    expect(isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(list());
    // Escape and the arrows were for the menu alone.
    expect(find('[aria-selected="true"]').id).toBe('commit-2');
    expect(takeAsked()).toEqual([]);
  });

  it('is about the selected commit with the Menu key, and about nothing without one', () => {
    openQuiet();
    list().focus();
    void rightClick(list());
    expect(isMenuOpen()).toBe(false);
    void rightClick(find('#commit-0'));
    expect(isMenuOpen()).toBe(false);

    void click(find('#commit-3'));
    void rightClick(list());
    expect(find('[role="menu"]').getAttribute('aria-label')).toContain(hashOf(2).slice(0, 7));
    void press('Tab');
    expect(isMenuOpen()).toBe(false);
  });

  it('closes when the user does something else', () => {
    openQuiet();
    const elsewhere = [
      () => list().dispatchEvent(new Event('pointerdown', { bubbles: true })),
      () => list().dispatchEvent(new Event('wheel', { bubbles: true })),
      () => window.dispatchEvent(new Event('blur')),
      () => window.dispatchEvent(new Event('resize')),
    ];
    for (const leave of elsewhere) {
      void rightClick(find('#commit-2'));
      void act(() => void find('.menu').dispatchEvent(new Event('pointerdown', { bubbles: true })));
      expect(isMenuOpen()).toBe(true);
      void act(() => void leave());
      expect(isMenuOpen()).toBe(false);
    }
  });

  it('stays in the window', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
    openQuiet();
    const place = () => {
      const { insetInlineStart, insetBlockStart } = find('.menu').style;
      return [insetInlineStart, insetBlockStart];
    };
    void rightClick(find('#commit-2'), { clientX: 40, clientY: 50 });
    expect(place()).toEqual(['40px', '50px']);
    const { innerWidth, innerHeight } = window;
    void rightClick(find('#commit-2'), { clientX: innerWidth - 5, clientY: innerHeight - 5 });
    expect(place()).toEqual([`${innerWidth - 200}px`, `${innerHeight - 300}px`]);
    vi.restoreAllMocks();
  });
});
