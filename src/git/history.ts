import {
  COMMIT_FORMAT,
  groupLabels,
  MESSAGE_FORMAT,
  parseDefaultBranch,
  parseMessages,
  parseRefs,
  REF_FORMAT,
  type Ref,
} from '../core/history.ts';
import { clean, createMatcher } from '../core/search.ts';
import type { Commit, Label, Search, Stash } from '../protocol.ts';
import { isAncestor, readStashes } from './commits.ts';
import type { Git } from './run.ts';

/** The first rows must come fast. Then, the more the user scrolls, the more they get at once. */
const SMALLEST_PAGE = 500;
const LARGEST_PAGE = 10_000;
/** How many commits Git lists at once, at most, for BlaiseDiff to look for some of them. */
const LARGEST_LIST = 50_000;

export interface Page {
  /** How many commits come before those of this page. */
  from: number;
  commits: Commit[];
  /** Whether the history ends with this page. */
  isComplete: boolean;
  /** The current commit, if the history has it. */
  head: string | undefined;
  /** What the user looked for. Missing when the history has every commit of its branches. */
  search: Search | undefined;
}

/**
 * The commits of all the branches and tags of a repository, or of a single branch, the most recent
 * ones first. Each one comes after all its children, as the graph needs. When the user looks for
 * some of them, they are the only ones, and they come as Git lists them. Lines of a file are those
 * of a commit: their history is the one of that commit, whatever the branches.
 *
 * Each stash comes just before the commit that its changes were on, if the history has it: Git
 * does not list the stashes, and the commits that they are made of mean nothing to the user.
 */
export class History {
  readonly #git: Git;
  /** Where the branches and the tags were at the last reading. */
  #refs: readonly Ref[] = [];
  #stashes: readonly Stash[] = [];
  /** Those that have not come yet: the commits of the next pages may be theirs. */
  #awaited: readonly Stash[] = [];
  /** What is on each commit, and the names of the stashes. */
  #labels: ReadonlyMap<string, readonly Label[]> = new Map();
  #defaultBranch: string | undefined;
  /** The full name of the only branch to show, if the user chose one. */
  #wanted: string | undefined;
  #search: Search | undefined;
  /** The commits that every page starts from. */
  #tips: readonly string[] = [];
  #head: string | undefined;
  /** Whether the last reading succeeded, and the page still has it. */
  #isRead = false;
  /** How many commits were read. */
  #count = 0;
  /** How many commits Git listed to find them: more, when the user looks for some of them. */
  #listed = 0;
  /** Only one reading at a time: each one depends on what the previous one found. */
  #last: Promise<unknown> = Promise.resolve();
  /** Stops the reading in progress. */
  #reading: AbortController | undefined;

  constructor(git: Git) {
    this.#git = git;
  }

  /** The branches and the tags, at the last reading. */
  get refs(): readonly Ref[] {
    return this.#refs;
  }

  /** What the user put aside, at the last reading. The last one first. */
  get stashes(): readonly Stash[] {
    return this.#stashes;
  }

  /** The full name of the default branch of the remote, at the last reading. */
  get defaultBranch(): string | undefined {
    return this.#defaultBranch;
  }

  /** The full name of the only branch whose commits the history has. Missing for all of them. */
  get shown(): string | undefined {
    return this.#find(this.#wanted)?.ref;
  }

  /** The next `refresh` will only read the commits of this branch. Without it, all of them. */
  show(branch: string | undefined): void {
    this.#wanted = branch;
    // The branch may not have the lines that the user followed: their file remains.
    if (branch !== undefined && this.#search) this.#search = { ...this.#search, lines: undefined };
    this.forget();
  }

  /** Goes on with the only branch to show under its new full name, if it is this one. */
  rename(from: string, to: string): void {
    if (this.#wanted === from) this.#wanted = to;
  }

  /** The next `refresh` will only read the commits that the user looks for. */
  search(search: Search | undefined): void {
    this.#search = clean(search);
    // Lines are those of a commit, which the branch that the user chose may not have.
    if (this.#search?.lines) this.#wanted = undefined;
    this.forget();
  }

  /**
   * The next `refresh` will read the commits, even if no branch moves. The reading in progress
   * stops: what it would find is no longer wanted.
   */
  forget(): void {
    this.#isRead = false;
    this.#reading?.abort();
  }

  /**
   * Reads again the commits that were already read. Returns nothing if no branch, no tag and no
   * stash moved, or if the commits are no longer wanted. `head` is the current commit.
   */
  refresh(head: string | undefined): Promise<Page | undefined> {
    return this.#queue((signal) => this.#refresh(head, signal));
  }

  /** Reads the commits that follow the first `from` ones. */
  readMore(from: number): Promise<Page | undefined> {
    return this.#queue(async (signal) => {
      // The history changed since the page asked: what it receives makes it ask again.
      if (!this.#isRead || from !== this.#count) return undefined;
      return this.#read(from, Math.min(Math.max(from, SMALLEST_PAGE), LARGEST_PAGE), signal);
    });
  }

  #queue(read: (signal: AbortSignal) => Promise<Page | undefined>): Promise<Page | undefined> {
    const start = async () => {
      const reading = new AbortController();
      this.#reading = reading;
      try {
        return await read(reading.signal);
      } catch (error) {
        if (reading.signal.aborted) return undefined;
        throw error;
      } finally {
        this.#reading = undefined;
      }
    };
    const reading = this.#last.then(start, start);
    this.#last = reading;
    return reading;
  }

  async #refresh(head: string | undefined, signal: AbortSignal): Promise<Page | undefined> {
    const folders = ['refs/heads', 'refs/remotes', 'refs/tags'];
    const [output, stashes] = await Promise.all([
      this.#git(['for-each-ref', `--format=${REF_FORMAT}`, ...folders], { signal }),
      readStashes(this.#git, signal),
    ]);
    const refs = parseRefs(String(output));
    const isDetached = !refs.some(({ label }) => label.kind === 'currentBranch');
    if (isDetached && head !== undefined) {
      refs.push({ ref: 'HEAD', commit: head, label: { kind: 'head', name: 'HEAD' } });
    }
    const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
    if (this.#isRead && isSame(refs, this.#refs) && isSame(stashes, this.#stashes)) {
      return undefined;
    }

    this.#isRead = false;
    this.#refs = refs;
    this.#stashes = stashes;
    this.#labels = groupLabels([...refs, ...stashes.map(nameStash)]);
    this.#defaultBranch = parseDefaultBranch(String(output));
    // The branch that the user chose may be gone: the history then has them all again.
    const shown = this.#find(this.#wanted);
    this.#tips = shown ? [shown.commit] : [...new Set(refs.map(({ commit }) => commit))];
    const current = refs.find(
      ({ label }) => label.kind === 'currentBranch' || label.kind === 'head',
    );
    const isShown =
      current !== undefined &&
      (!shown || current.commit === shown.commit || (await this.#has(current.commit, shown)));
    this.#head = isShown ? current.commit : undefined;
    return this.#read(0, Math.max(this.#count, SMALLEST_PAGE), signal);
  }

  #find(ref: string | undefined): Ref | undefined {
    return this.#refs.find((each) => each.ref === ref);
  }

  /** Whether the commits of a branch include this one. */
  #has(commit: string, { commit: last }: Ref): Promise<boolean> {
    return isAncestor(this.#git, commit, last);
  }

  /** Reads `size` commits after the first `from` ones, or fewer when the history ends. */
  async #read(from: number, size: number, signal: AbortSignal): Promise<Page> {
    this.#isRead = false;
    const search = this.#search;
    const isSought = search ? createMatcher(search) : () => true;
    const commits: Commit[] = [];
    // What the user looks for has no graph, and a stash is not a commit that they made.
    if (from === 0) this.#awaited = search ? [] : this.#stashes;
    let listed = from === 0 ? 0 : this.#listed;
    let isComplete = false;
    // The fewer commits the user looks for, the more Git lists at once to find them.
    for (let wanted = size; commits.length < size && !isComplete; wanted *= 2) {
      const count = search ? Math.min(wanted, LARGEST_LIST) : wanted;
      const found = await this.#list(listed, count, search, signal);
      const kept = await this.#keepChanging(
        search,
        found.filter(([commit, body]) => isSought(commit, body)).map(([commit]) => commit),
        signal,
      );
      let used = 0;
      while (used < found.length && commits.length < size) {
        const [commit] = found[used++] ?? [];
        if (commit && kept.has(commit)) commits.push(...this.#takeStashes(commit), commit);
      }
      listed += used;
      isComplete = used === found.length && found.length < count;
    }
    // Git may have ended just before `forget` could stop it: the next reading would then find that
    // nothing moved, and the page would never have what the user wants.
    signal.throwIfAborted();
    this.#isRead = true;
    this.#count = from + commits.length;
    this.#listed = listed;
    return { from, commits, isComplete, head: this.#head, search };
  }

  /**
   * Those of these commits that added or removed the text that the user looks for. Git compares all
   * their files: it is slow, so the other criteria come first.
   */
  async #keepChanging(
    search: Search | undefined,
    commits: readonly Commit[],
    signal: AbortSignal,
  ): Promise<ReadonlySet<Commit>> {
    const { content, path } = search ?? {};
    // In a single file, Git has already done it.
    if (content === undefined || path !== undefined || commits.length === 0) {
      return new Set(commits);
    }
    const output = await this.#git(
      [
        ...['-c', 'log.showSignature=false', 'log', '--no-walk=unsorted', '--stdin'],
        ...['--format=%H', ...lookFor(content)],
      ],
      { input: commits.map(({ hash }) => hash).join('\n'), signal },
    );
    const found = new Set(String(output).split('\n'));
    return new Set(commits.filter(({ hash }) => found.has(hash)));
  }

  /** The stashes to show just before a commit: those whose changes were on it. */
  #takeStashes({ hash }: Commit): Commit[] {
    if (this.#awaited.length === 0) return [];
    const taken = this.#awaited.filter(({ base }) => base === hash);
    // With a branch on it, a stash is also one of the commits: it does not come twice.
    this.#awaited = this.#awaited.filter((stash) => stash.base !== hash && stash.hash !== hash);
    return taken.map(({ hash: stash, base, message, author, date }) => ({
      hash: stash,
      parents: [base],
      subject: message,
      author,
      date,
      labels: [...(this.#labels.get(stash) ?? [])],
    }));
  }

  /** The `size` commits that Git lists after the first `from` ones, each with its message. */
  async #list(
    from: number,
    size: number,
    search: Search | undefined,
    signal: AbortSignal,
  ): Promise<[Commit, string][]> {
    // Git refuses to list the commits of a repository that has none.
    if (this.#tips.length === 0) return [];
    const { text = '', path } = search ?? {};
    const hasBody = text !== '';
    const output = await this.#git(
      [
        // With this setting, Git would write the signatures among the commits.
        ...['-c', 'log.showSignature=false'],
        ...['log', '-z', `--format=${hasBody ? MESSAGE_FORMAT : COMMIT_FORMAT}`],
        '--encoding=UTF-8',
        // The graph needs each commit after its children. What the user looks for has no graph.
        ...(search ? [] : ['--date-order']),
        ...this.#limit(from, size, search),
      ],
      { input: this.#tips.join('\n'), signal },
    );
    const commits = parseMessages(String(output), this.#labels, hasBody ? 6 : 5);
    return path === undefined ? commits : commits.slice(from);
  }

  /** What tells Git which commits to list, and from which ones. */
  #limit(from: number, size: number, search: Search | undefined): string[] {
    const { path, lines, content } = search ?? {};
    if (path === undefined) return [`--skip=${from}`, `--max-count=${size}`, '--stdin'];
    // Git only follows a file under its old names from the first commit that it lists.
    const count = `--max-count=${from + size}`;
    return lines
      ? // Without the changes of the lines, which Git would write after each commit.
        ['--no-patch', count, `-L${lines.from},${lines.to}:${path}`, lines.commit]
      : [
          ...(content === undefined ? [] : lookFor(content)),
          ...['--follow', count, '--stdin', '--', `:(literal)${path}`],
        ];
  }
}

/** Tells Git to only list the commits that add or remove a text, in the files as it has them. */
const lookFor = (content: string) => ['--no-textconv', `-S${content}`];

const nameStash = ({ index, hash }: Stash): Ref => ({
  ref: 'refs/stash',
  commit: hash,
  label: { kind: 'stash', name: `stash@{${index}}` },
});
