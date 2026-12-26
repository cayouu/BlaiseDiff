import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

interface Options {
  /** What Git reads on its standard input. */
  input?: string | undefined;
  signal?: AbortSignal | undefined;
}

/** Runs Git in a repository, and returns what it writes. */
export type Git = (args: readonly string[], options?: Options) => Promise<Buffer>;

/**
 * Only for what the Git extension does not give, and only to read.
 * `path` is the Git that VS Code found.
 */
export function createGit(path: string, directory: string): Git {
  return async (args, { input = '', ...options } = {}) => {
    const running = promisify(execFile)(path, args, {
      ...options,
      cwd: directory,
      encoding: 'buffer',
      // The user would not see the questions of Git: it fails instead.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      maxBuffer: Infinity,
      windowsHide: true,
    });
    running.child.stdin?.on('error', () => {
      // Git may end without reading its input. Its exit code tells whether it failed.
    });
    running.child.stdin?.end(input);
    return (await running).stdout;
  };
}
