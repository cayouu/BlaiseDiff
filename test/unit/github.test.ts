import { describe, expect, it } from 'vitest';
import { commitPage, findGitHub, pullRequestPage } from '../../src/core/github.ts';

const shop = 'https://github.com/example/shop';

describe('findGitHub', () => {
  it.each([
    'https://github.com/example/shop.git',
    'https://github.com/example/shop',
    'https://github.com/example/shop/',
    'https://www.github.com/example/shop.git',
    'https://GitHub.com/example/shop.git',
    'git@github.com:example/shop.git',
    'github.com:example/shop',
    'ssh://git@github.com/example/shop.git',
    'ssh://git@github.com:22/example/shop.git',
  ])('knows %s', (address) => {
    expect(findGitHub(address)).toBe(shop);
  });

  it('never repeats a password', () => {
    expect(findGitHub('https://someone:secret@github.com/example/shop.git')).toBe(shop);
  });

  it('keeps the dots of a name', () => {
    expect(findGitHub('git@github.com:example/shop.js.git')).toBe(`${shop}.js`);
  });

  it.each([
    'https://gitlab.com/example/shop.git',
    'https://github.com.example.com/example/shop.git',
    'https://example.com/github.com/example/shop.git',
    'https://example.com@evil.example/github.com/shop',
    'https://github.com/example',
    'git@notgithub.com:example/shop.git',
    'C:\\github.com\\example\\shop',
    '../github.com/example/shop',
    '',
  ])('leaves %s alone', (address) => {
    expect(findGitHub(address)).toBeUndefined();
  });
});

it('gives the page of a commit, and the one that creates a pull request', () => {
  expect(commitPage(shop, '0123abc')).toBe(`${shop}/commit/0123abc`);
  expect(pullRequestPage(shop, 'feature/tax#2 é')).toBe(
    `${shop}/pull/new/feature/tax%232%20%C3%A9`,
  );
});
