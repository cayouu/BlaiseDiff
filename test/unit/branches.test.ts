import { describe, expect, it } from 'vitest';
import { hashOf } from '../../bench/page/commits.ts';
import {
  cleanName,
  findBase,
  isBaseBranch,
  isRemoteBase,
  isSame,
  listBases,
  listBranches,
  nameAtHome,
} from '../../src/core/branches.ts';
import type { Ref } from '../../src/core/history.ts';

const commit = hashOf(1);
const ref = (name: string, kind: Ref['label']['kind']): Ref => {
  const folder = {
    head: '',
    currentBranch: 'heads',
    branch: 'heads',
    remoteBranch: 'remotes',
    tag: 'tags',
    stash: '',
  };
  return { ref: `refs/${folder[kind]}/${name}`, commit, label: { kind, name } };
};

const branches = listBranches([
  ref('HEAD', 'head'),
  ref('origin/main', 'remoteBranch'),
  ref('develop', 'branch'),
  ref('main', 'currentBranch'),
  ref('v1.0', 'tag'),
  ref('stash', 'stash'),
]);

describe('listBranches', () => {
  it('leaves out the tags, the stashes and HEAD, and starts with the local branches', () => {
    expect(branches).toEqual([
      { ref: 'refs/heads/develop', name: 'develop', isRemote: false, commit },
      { ref: 'refs/heads/main', name: 'main', isRemote: false, commit },
      { ref: 'refs/remotes/origin/main', name: 'origin/main', isRemote: true, commit },
    ]);
  });
});

describe('findBase', () => {
  it.each([
    ['the one that the user wants', 'develop', 'refs/remotes/origin/main', 'refs/heads/develop'],
    ['the default one of the remote', '', 'refs/remotes/origin/main', 'refs/remotes/origin/main'],
    ['the usual one', '', undefined, 'refs/remotes/origin/main'],
    [
      'another one when the first two are gone',
      'gone',
      'refs/remotes/origin/gone',
      'refs/remotes/origin/main',
    ],
  ])('takes %s', (_case, wanted, defaultBranch, expected) => {
    expect(findBase(branches, wanted, defaultBranch)).toBe(expected);
  });

  it('takes a local branch when there is no remote', () => {
    expect(findBase(branches.slice(0, 2), '', undefined)).toBe('refs/heads/main');
    expect(findBase(branches.slice(0, 1), '', undefined)).toBeUndefined();
  });
});

describe('listBases', () => {
  const [local, remote] = ['refs/heads/main', 'refs/remotes/origin/main'];
  const all = listBranches([
    { ...ref('main', 'branch'), upstream: remote },
    // A new branch follows the one that it starts from.
    { ...ref('feature/shop', 'branch'), upstream: remote },
    ref('origin/main', 'remoteBranch'),
  ]);

  it('has both sides of the base, and not the branches that start from it', () => {
    expect(listBases(remote, all)).toEqual([local, remote]);
    expect(listBases(local, all)).toEqual([local, remote]);
  });

  it('only has those that exist', () => {
    const alone = listBranches([ref('main', 'branch')]);
    expect(listBases(local, alone)).toEqual([local]);
  });
});

describe('isRemoteBase', () => {
  const main = { ...ref('main', 'branch'), upstream: 'refs/remotes/fork/trunk' };
  const names = ['origin/main', 'fork/main', 'fork/trunk', 'fork/shop'];
  const all = listBranches([main, ...names.map((name) => ref(name, 'remoteBranch'))]);
  const found = (base: string | undefined) =>
    names.filter((name) => isRemoteBase(`refs/remotes/${name}`, base, all));

  it('only knows the remote branch that the others are merged into', () => {
    expect(found('refs/remotes/origin/main')).toEqual(['origin/main']);
    expect(found(undefined)).toEqual([]);
    expect(found('refs/heads/gone')).toEqual([]);
  });

  it('also knows the one that a local branch follows, and those that have its name', () => {
    expect(found('refs/heads/main')).toEqual(['origin/main', 'fork/main', 'fork/trunk']);
  });
});

it.each([
  ['refs/heads/feature/shop', 'feature/shop'],
  ['refs/remotes/origin/feature/shop', 'feature/shop'],
  ['refs/remotes/origin/main', 'main'],
])('finds the name of %s in its own repository', (full, expected) => {
  expect(nameAtHome(full)).toBe(expected);
});

describe('cleanName', () => {
  const others = ['main', 'Feature/Cart/total', 'feature/export', 'docs'];

  it('replaces the spaces, which Git refuses', () => {
    expect(cleanName('  my new  branch ', others, false)).toBe('my-new-branch');
  });

  it.each([
    // The same folder, whatever the user typed, but the name that they want.
    ['FEATURE/Shop', 'Feature/Shop'],
    ['feature/cart/Shop', 'Feature/Cart/Shop'],
    ['feature/other/Shop', 'Feature/other/Shop'],
    // A branch is not a folder.
    ['Docs/shop', 'Docs/shop'],
    ['Main', 'Main'],
    ['shop', 'shop'],
  ])('puts %s with the others where the files ignore case', (typed, expected) => {
    expect(cleanName(typed, others, true)).toBe(expected);
    expect(cleanName(typed, others, false)).toBe(typed);
  });
});

it('only takes two cases for the same name where the files ignore it', () => {
  expect(isSame('Shop', 'shop', true)).toBe(true);
  expect(isSame('Shop', 'shop', false)).toBe(false);
  expect(isSame('shop', 'shops', true)).toBe(false);
});

describe('isBaseBranch', () => {
  const upstream = { name: 'origin/main', ahead: 0, behind: 0 };

  it('knows it by its own name, or by the one of the remote', () => {
    expect(isBaseBranch({ branch: 'main', upstream: undefined }, 'refs/heads/main')).toBe(true);
    expect(isBaseBranch({ branch: 'mine', upstream }, 'refs/remotes/origin/main')).toBe(true);
  });

  it('leaves the other ones out', () => {
    expect(isBaseBranch({ branch: 'mine', upstream }, 'refs/heads/main')).toBe(false);
    expect(isBaseBranch({ branch: 'main', upstream: undefined }, undefined)).toBe(false);
    expect(isBaseBranch({ branch: undefined, upstream }, 'refs/remotes/origin/main')).toBe(false);
  });
});
