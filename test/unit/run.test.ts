import { expect, it, vi } from 'vitest';
import { retryUnreadable } from '../../src/git/run.ts';

const warning = "warning: unable to access '.git/config': Permission denied\n";
const fatal = 'fatal: unknown error occurred while reading the configuration files\n';
const failure = (code: number, stderr: string) => Object.assign(new Error('No.'), { code, stderr });

it('runs Git again when another program was writing the settings', async () => {
  const run = vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(failure(128, warning + fatal))
    .mockRejectedValueOnce(failure(128, warning + warning + fatal))
    .mockResolvedValue('done');
  expect(await retryUnreadable(run)).toBe('done');
  expect(run).toHaveBeenCalledTimes(3);
});

it.each([
  ['something else is wrong', 128, 'fatal: not a git repository\n'],
  // As `git stash push` does when the command that it runs cannot read them.
  ['a command inside another one failed', 1, warning + fatal],
  ['Git had already said something', 128, `HEAD is now at 1234567\n${warning}${fatal}`],
])('does not run it again when %s', async (_, code, stderr) => {
  const run = vi.fn(() => Promise.reject(failure(code, stderr)));
  await expect(retryUnreadable(run)).rejects.toThrow('No.');
  expect(run).toHaveBeenCalledTimes(1);
});

it('gives up in the end', async () => {
  vi.useFakeTimers();
  try {
    const run = vi.fn(() => Promise.reject(failure(128, warning + fatal)));
    const result = expect(retryUnreadable(run)).rejects.toThrow('No.');
    await vi.runAllTimersAsync();
    await result;
    expect(run).toHaveBeenCalledTimes(6);
  } finally {
    vi.useRealTimers();
  }
});
