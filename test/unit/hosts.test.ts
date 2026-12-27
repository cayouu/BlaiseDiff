import { describe, expect, it } from 'vitest';
import { commitPage, findProject, nameOf, requestPage, type Host } from '../../src/core/hosts.ts';

const pages: [host: Host, page: string][] = [
  ['azure', 'https://dev.azure.com/example/Web%20shop/_git/shop'],
  ['bitbucket', 'https://bitbucket.org/example/shop'],
  ['gitee', 'https://gitee.com/example/shop'],
  ['github', 'https://github.com/example/shop'],
  ['gitlab', 'https://gitlab.com/example/web/shop'],
];
const pageOf = new Map(pages);

describe('findProject', () => {
  it.each<[Host, string[]]>([
    [
      'github',
      [
        'https://github.com/example/shop.git',
        'https://github.com/example/shop',
        'https://github.com/example/shop/',
        'https://www.github.com/example/shop.git',
        'https://GitHub.com/example/shop.git',
        'git@github.com:example/shop.git',
        'github.com:example/shop',
        'ssh://git@github.com/example/shop.git',
        'ssh://git@github.com:22/example/shop.git',
        'ssh://git@ssh.github.com:443/example/shop.git',
      ],
    ],
    [
      'gitlab',
      [
        'https://gitlab.com/example/web/shop.git',
        'git@gitlab.com:example/web/shop.git',
        'ssh://git@altssh.gitlab.com:443/example/web/shop.git',
      ],
    ],
    [
      'bitbucket',
      [
        'https://ada@bitbucket.org/example/shop.git',
        'git@bitbucket.org:example/shop.git',
        'ssh://git@altssh.bitbucket.org:443/example/shop.git',
      ],
    ],
    ['gitee', ['https://gitee.com/example/shop.git', 'git@gitee.com:example/shop.git']],
    [
      'azure',
      [
        'https://example@dev.azure.com/example/Web%20shop/_git/shop',
        'git@ssh.dev.azure.com:v3/example/Web%20shop/shop',
        'https://example.visualstudio.com/Web%20shop/_git/shop',
        'https://example.visualstudio.com/DefaultCollection/Web%20shop/_git/shop',
        'example@vs-ssh.visualstudio.com:v3/example/Web%20shop/shop',
      ],
    ],
  ])('knows the addresses of %s', (host, addresses) => {
    for (const address of addresses) {
      expect(findProject(address), address).toEqual({ host, page: pageOf.get(host) });
    }
  });

  it('never repeats a password', () => {
    for (const domain of ['github.com/example/shop.git', 'dev.azure.com/example/shop/_git/shop']) {
      expect(findProject(`https://ada:secret@${domain}`)?.page).not.toContain('secret');
    }
  });

  it('keeps the dots of a name', () => {
    expect(findProject('git@github.com:example/shop.js.git')?.page).toMatch(/\/shop\.js$/);
    expect(findProject('https://dev.azure.com/example/web/_git/a.git')?.page).toMatch(/\/a\.git$/);
  });

  it('finds the project of Azure DevOps that has the name of its repository', () => {
    expect(findProject('https://dev.azure.com/example/_git/shop')?.page).toBe(
      'https://dev.azure.com/example/shop/_git/shop',
    );
  });

  it.each([
    'https://example.com/example/shop.git',
    'https://github.com.example.com/example/shop.git',
    'https://example.com/github.com/example/shop.git',
    'https://example.com@evil.example/github.com/shop',
    'https://evil.example/x.visualstudio.com/web/_git/shop',
    'https://github.com/example',
    'https://github.com/example/web/shop',
    'https://gitlab.com/shop',
    'https://dev.azure.com/example/web/shop',
    'https://dev.azure.com/example/%/_git/shop',
    'https://notvisualstudio.com/web/_git/shop',
    'git@notgithub.com:example/shop.git',
    'C:\\github.com\\example\\shop',
    '../github.com/example/shop',
    'constructor:example/shop',
    '',
  ])('leaves %s alone', (address) => {
    expect(findProject(address)).toBeUndefined();
  });
});

it.each<[Host, name: string, commit: string, request: string]>([
  ['azure', 'Azure DevOps', '/commit/0123abc', '/pullrequestcreate?sourceRef=fix%2F%2342%20%C3%A9'],
  ['bitbucket', 'Bitbucket', '/commits/0123abc', '/pull-requests/new?source=fix%2F%2342%20%C3%A9'],
  [
    'gitee',
    'Gitee',
    '/commit/0123abc',
    '/pull/new/example:fix/%2342%20%C3%A9...example:release/1.x',
  ],
  ['github', 'GitHub', '/commit/0123abc', '/pull/new/fix/%2342%20%C3%A9'],
  [
    'gitlab',
    'GitLab',
    '/-/commit/0123abc',
    '/-/merge_requests/new?merge_request%5Bsource_branch%5D=fix%2F%2342%20%C3%A9',
  ],
])('knows the pages of %s', (host, name, commit, request) => {
  const project = { host, page: pageOf.get(host) ?? '' };
  expect(nameOf(host)).toBe(name);
  expect(commitPage(project, '0123abc')).toBe(`${project.page}${commit}`);
  expect(requestPage(project, 'fix/#42 é', 'release/1.x')).toBe(`${project.page}${request}`);
});
