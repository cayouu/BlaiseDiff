import {
  COMMIT_FORMAT,
  groupLabels,
  parseCommits,
  parseDefaultBranch,
  parseRefs,
  REF_FORMAT,
  type Ref,
} from '../core/history.ts';
import type { Commit } from '../protocol.ts';
import type { Git } from './run.ts';

/** The first rows must come fast. Then, the more the user scrolls, the more they get at once. */
const SMALLEST_PAGE = 500;
const LARGEST_PAGE = 10_000;

export interface Page {
  /** How many commits come before those of this page. */
  from: number;
  commits: Commit[];
  /** Whether the history ends with this page. */
  isComplete: boolean;
}

/** The commits of all the branches and tags of a repository, the most recent ones first. */
export class History {
  readonly #git: Git;
  /** Where the branches and the tags were at the last reading: every page starts from there. */
  #refs: readonly Ref[] = [];
  #defaultBranch: string | undefined;
  /** Whether the last reading succeeded, and the page still has it. */
  #isRead = false;
  /** How many commits were read. */
  #count = 0;
  /** Only one reading at a time: each one depends on what the previous one found. */
  #last: Promise<unknown> = Promise.resolve();

  constructor(git: Git) {
    this.#git = git;
  }

  /** The branches and the tags, at the last reading. */
  get refs(): readonly Ref[] {
    return this.#refs;
  }

  /** The full name of the default branch of the remote, at the last reading. */
  get defaultBranch(): string | undefined {
    return this.#defaultBranch;
  }

  /** The next `refresh` will read the commits, even if no branch moves. */
  forget(): void {
    this.#isRead = false;
  }

  /**
   * Reads again the commits that were already read. Returns nothing if no branch and no tag moved.
   * `head` is the current commit.
   */
  refresh(head: string | undefined): Promise<Page | undefined> {
    return this.#queue(() => this.#refresh(head));
  }

  /** Reads the commits that follow the first `from` ones. */
  readMore(from: number): Promise<Page | undefined> {
    return this.#queue(async () => {
      // The history changed since the page asked: what it receives makes it ask again.
      if (from !== this.#count) return undefined;
      return this.#read(from, Math.min(Math.max(from, SMALLEST_PAGE), LARGEST_PAGE));
    });
  }

  #queue<Result>(read: () => Promise<Result>): Promise<Result> {
    const reading = this.#last.then(read, read);
    this.#last = reading;
    return reading;
  }

  async #refresh(head: string | undefined): Promise<Page | undefined> {
    const folders = ['refs/heads', 'refs/remotes', 'refs/tags'];
    const output = await this.#git(['for-each-ref', `--format=${REF_FORMAT}`, ...folders]);
    const refs = parseRefs(String(output));
    const isDetached = !refs.some(({ label }) => label.kind === 'currentBranch');
    if (isDetached && head !== undefined) {
      refs.push({ ref: 'HEAD', commit: head, label: { kind: 'head', name: 'HEAD' } });
    }
    if (this.#isRead && JSON.stringify(refs) === JSON.stringify(this.#refs)) return undefined;

    this.#refs = refs;
    this.#defaultBranch = parseDefaultBranch(String(output));
    return this.#read(0, Math.max(this.#count, SMALLEST_PAGE));
  }

  async #read(from: number, size: number): Promise<Page> {
    this.#isRead = false;
    const commits = await this.#log(from, size);
    this.#isRead = true;
    this.#count = from + commits.length;
    return { from, commits, isComplete: commits.length < size };
  }

  async #log(from: number, size: number): Promise<Commit[]> {
    // Git refuses to list the commits of a repository that has none.
    if (this.#refs.length === 0) return [];
    const output = await this.#git(
      [
        // With this setting, Git would write the signatures among the commits.
        ...['-c', 'log.showSignature=false'],
        ...['log', '-z', `--format=${COMMIT_FORMAT}`, '--encoding=UTF-8'],
        ...[`--skip=${from}`, `--max-count=${size}`, '--stdin'],
      ],
      { input: [...new Set(this.#refs.map(({ commit }) => commit))].join('\n') },
    );
    return parseCommits(String(output), groupLabels(this.#refs));
  }
}
