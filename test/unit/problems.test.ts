import { describe, expect, it } from 'vitest';
import { explain } from '../../src/git/problems.ts';

/** What Git and the usual hosts say. The other problems are tested with the real Git. */
describe('explain', () => {
  it.each([
    [
      'authentication',
      "remote: Invalid username or token. Password authentication is not supported for Git operations.\nfatal: Authentication failed for 'https://github.com/example/shop.git/'",
    ],
    [
      'authentication',
      "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    ],
    [
      'authentication',
      "remote: Permission to example/shop.git denied to luc.\nfatal: unable to access 'https://github.com/example/shop.git/': The requested URL returned error: 403",
    ],
    [
      'authentication',
      'git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.',
    ],
    [
      'locked',
      "warning: unable to access '.git/config': Permission denied\nfatal: unknown error occurred while reading the configuration files",
    ],
    [
      'remoteNotFound',
      "remote: Repository not found.\nfatal: repository 'https://github.com/example/shop.git/' not found",
    ],
    [
      'remoteNotFound',
      'ERROR: Repository not found.\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.',
    ],
    [
      'unreachable',
      "fatal: unable to access 'https://github.com/example/shop.git/': Could not resolve host: github.com",
    ],
    [
      'unreachable',
      'ssh: connect to host github.com port 22: Connection timed out\nfatal: Could not read from remote repository.',
    ],
    [
      'refused',
      'remote: error: GH013: Repository rule violations found for refs/heads/main.\nTo https://github.com/example/shop.git\n ! [remote rejected] main -> main (push declined due to repository rule violations)\nerror: failed to push some refs',
    ],
  ])('recognises: %s', (reason, stderr) => {
    const problem = explain({ stderr: `${stderr}\n`, exitCode: 1 });
    expect(problem).toEqual({ reason, details: stderr });
  });

  it.each([
    ['BaseBranch', 'baseBranch'],
    ['NoRemoteFound', 'remoteNotFound'],
    ['Overtaken', 'overtaken'],
  ])('knows why BlaiseDiff itself gives up: %s', (gitErrorCode, reason) => {
    expect(explain(Object.assign(new Error('No.'), { gitErrorCode })).reason).toBe(reason);
  });

  it.each(['fix/BaseBranch', 'Overtaken'])('is not misled by the name of a branch: %s', (name) => {
    const stderr = ` ! [rejected]        ${name} -> ${name} (fetch first)`;
    expect(explain(Object.assign(new Error('No.'), { exitCode: 1, stderr })).reason).toBe('behind');
  });

  it('trusts what the Git extension recognised', () => {
    const error = { gitErrorCode: 'RepositoryIsLocked', stderr: 'fatal: …', exitCode: 128 };
    expect(explain(error).reason).toBe('locked');
  });

  it.each([
    { gitErrorCode: 'NoStashFound' },
    { stderr: "fatal: log for 'stash' only has 1 entries\n", exitCode: 128 },
  ])('knows that a stash is gone (%#)', (error) => {
    expect(explain(error).reason).toBe('stashGone');
  });

  it('keeps the words of an error that is not from Git', () => {
    expect(explain(new Error('The disk is full.'))).toEqual({
      reason: undefined,
      details: 'Error: The disk is full.',
    });
  });
});
