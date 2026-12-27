import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Uri } from 'vscode';
import {
  describeRepository,
  findProjects,
  groupChanges,
  idOf,
  nameRepositories,
  pathOf,
} from '../../src/git/changes.ts';
import {
  GitStatus,
  type GitChange,
  type GitHead,
  type GitRepository,
  type GitRepositoryState,
} from '../../src/git/gitExtension.ts';

const root = join(process.cwd(), 'shop');
const uri = (path: string) =>
  ({ fsPath: join(root, path), toString: () => path }) as unknown as Uri;

const change = (status: number, path: string, from = path): GitChange => ({
  uri: uri(path),
  originalUri: uri(from),
  status,
});

const main: GitHead = { type: 0, name: 'main', commit: 'abc' };

function makeRepository(state: Partial<GitRepositoryState>, path = '.'): GitRepository {
  const empty = {
    mergeChanges: [],
    indexChanges: [],
    workingTreeChanges: [],
    untrackedChanges: [],
  };
  return {
    rootUri: uri(path),
    state: { HEAD: main, remotes: [], ...empty, ...state },
  } as unknown as GitRepository;
}

describe('nameRepositories', () => {
  it('tells apart the folders that have the same name, in the order of their paths', () => {
    const paths = ['web/api', 'shop/vendor', 'mobile/api', 'shop'];
    const repositories = paths.map((path) => makeRepository({}, path));
    expect(nameRepositories(repositories)).toEqual([
      { id: 'mobile/api', name: 'mobile/api' },
      { id: 'shop', name: 'shop' },
      { id: 'shop/vendor', name: 'vendor' },
      { id: 'web/api', name: 'web/api' },
    ]);
  });
});

describe('pathOf', () => {
  it.each([
    [
      'a drive of Windows, which VS Code gives in lower case',
      'c:\\Users\\ana\\shop',
      'C:\\Users\\ana\\shop',
    ],
    ['a folder of Linux or macOS', '/home/ana/shop', '/home/ana/shop'],
    ['a shared folder', '\\\\server\\share\\shop', '\\\\server\\share\\shop'],
  ])('writes %s the way VS Code does', (_kind, fsPath, written) => {
    const repository = { rootUri: { fsPath } } as unknown as GitRepository;
    expect(pathOf(repository)).toBe(written);
  });
});

describe('groupChanges', () => {
  const modified = change(GitStatus.MODIFIED, 'a.txt');
  const untracked = change(GitStatus.UNTRACKED, 'b.txt');

  it.each([
    ['with the others', { workingTreeChanges: [modified, untracked] }],
    ['apart', { workingTreeChanges: [modified], untrackedChanges: [untracked] }],
  ])('finds the untracked files that VS Code gives %s', (_place, state) => {
    expect(groupChanges(makeRepository(state).state)).toEqual({
      conflicts: [],
      staged: [],
      unstaged: [modified],
      untracked: [untracked],
    });
  });
});

describe('describeRepository', () => {
  const describe = (state: Partial<GitRepositoryState>) =>
    describeRepository(makeRepository(state), undefined);

  it('gives the path of each file in the repository, and the old one when it moved', () => {
    const { groups } = describe({
      mergeChanges: [change(GitStatus.DELETED_BY_THEM, 'c.txt')],
      indexChanges: [change(GitStatus.INDEX_RENAMED, 'src/new.txt', 'src/old.txt')],
      workingTreeChanges: [change(GitStatus.DELETED, 'docs/été 2026.md')],
    });
    expect(groups).toEqual({
      conflicts: [{ path: 'c.txt', from: undefined, status: 'deletedByThem' }],
      staged: [{ path: 'src/new.txt', from: 'src/old.txt', status: 'renamed' }],
      unstaged: [{ path: 'docs/été 2026.md', from: undefined, status: 'deleted' }],
      untracked: [],
    });
  });

  it('compares the branch with the remote one', () => {
    const upstream = { remote: 'origin', name: 'main' };
    const HEAD = { ...main, upstream, ahead: 2, behind: 1 };
    expect(describe({ HEAD, remotes: [{ name: 'origin' }] })).toMatchObject({
      id: idOf(makeRepository({})),
      branch: 'main',
      hasRemote: true,
      upstream: { name: 'origin/main', ahead: 2, behind: 1 },
    });
  });

  it('finds the remotes that have web pages, the one of the branch first', () => {
    const on = (name: string, owner: string) => ({
      name,
      fetchUrl: `git@github.com:${owner}/shop.git`,
    });
    const remotes = [
      { name: 'backup', fetchUrl: '/srv/shop.git' },
      on('fork', 'ada'),
      on('origin', 'example'),
      { name: 'team', fetchUrl: 'git@gitlab.com:team/shop.git' },
    ];
    const upstream = { remote: 'team', name: 'main' };
    const names = (HEAD: GitHead) =>
      findProjects(makeRepository({ HEAD, remotes })).map(({ remote }) => remote);
    expect(names({ ...main, upstream })).toEqual(['team', 'origin', 'fork']);
    expect(names(main)).toEqual(['origin', 'fork', 'team']);
    expect(describe({ HEAD: { ...main, upstream }, remotes }).host).toBe('gitlab');
    expect(describe({ HEAD: main, remotes }).host).toBe('github');
    expect(describe({ HEAD: main, remotes: remotes.slice(0, 1) }).host).toBeUndefined();
  });

  it('does not take a local branch for a remote one', () => {
    const upstream = { remote: '.', name: 'develop' };
    expect(describe({ HEAD: { ...main, upstream, ahead: 2 } }).upstream).toBeUndefined();
  });

  it.each([
    ['a tag', { type: 2, name: 'v1.0', commit: 'abc' }, 'v1.0'],
    ['a commit', { type: 0, commit: 'abc' }, undefined],
  ])('sees that HEAD is detached on %s', (_place, HEAD, tag) => {
    expect(describe({ HEAD })).toMatchObject({ branch: undefined, tag, commit: 'abc' });
  });
});
