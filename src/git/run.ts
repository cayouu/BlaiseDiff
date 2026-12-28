import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

interface Options {
  /** What Git reads on its standard input. */
  input?: string | Buffer | undefined;
  signal?: AbortSignal | undefined;
  /** Environment variables, for this command alone. */
  variables?: Readonly<Record<string, string>> | undefined;
}

/** Runs Git in a repository, and returns what it writes. */
export type Git = (args: readonly string[], options?: Options) => Promise<Buffer>;

/** In milliseconds, before each new try. */
const PAUSES = [50, 100, 200, 400, 800];

/**
 * On Windows, Git cannot read the settings of a repository while another program writes them, as
 * VS Code does after a checkout. It then stops at once, so the same command can run again. Nothing
 * else must be in what it says: a command inside another one can fail for the same reason, once the
 * first one has already changed something.
 */
export async function retryUnreadable<T>(run: () => Promise<T>): Promise<T> {
  for (const pause of PAUSES) {
    try {
      return await run();
    } catch (error) {
      if (!stoppedAtOnce(error)) throw error;
    }
    await delay(pause);
  }
  return run();
}

function stoppedAtOnce(error: unknown): boolean {
  const { code, stderr = '' } = error as { code?: unknown; stderr?: string | Buffer };
  const unreadable =
    /^(warning: unable to access '.+': Permission denied\s+)+fatal: unknown error occurred while reading the configuration files\s*$/;
  return code === 128 && unreadable.test(String(stderr));
}

/**
 * Only for what the Git extension does not give, and only to read.
 * `path` is the Git that VS Code found.
 */
export function createGit(
  path: string,
  directory: string,
  variables: Readonly<Record<string, string>> = {},
): Git {
  const run: Git = async (args, { input = '', variables: others, ...options } = {}) => {
    const running = promisify(execFile)(path, args, {
      ...options,
      cwd: directory,
      encoding: 'buffer',
      // The user would not see the questions of Git: it fails instead.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...variables, ...others },
      maxBuffer: Infinity,
      windowsHide: true,
    });
    running.child.stdin?.on('error', () => {
      // Git may end without reading its input. Its exit code tells whether it failed.
    });
    running.child.stdin?.end(input);
    return (await running).stdout;
  };
  return (args, options) => retryUnreadable(() => run(args, options));
}

/**
 * To write what the Git extension cannot. Only one command at a time in a repository. A name that
 * the user chose only comes after `--`: a hash or a full name cannot be taken for an option.
 */
export function createWriter(path: string, directory: string): Git {
  return createGit(path, directory, {
    // Accepts the messages that Git prepares, instead of opening an editor that nobody would see.
    GIT_EDITOR: 'true',
    // BlaiseDiff recognises the usual problems in English, as VS Code does.
    LC_ALL: 'en_US.UTF-8',
    LANG: 'en_US.UTF-8',
  });
}
