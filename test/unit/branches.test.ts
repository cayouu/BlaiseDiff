import { describe, expect, it } from 'vitest';
import { hashOf } from '../../bench/page/commits.ts';
import { findBase, isBaseBranch, listBranches } from '../../src/core/branches.ts';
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
