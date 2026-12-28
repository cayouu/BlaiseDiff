import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import { findBase, listBranches } from '../core/branches.ts';
import { findSource, type Difference, type Version } from '../core/comparison.ts';
import type { Translate } from '../core/i18n.ts';
import type { ActionQueue } from '../git/actionQueue.ts';
import * as actions from '../git/actions.ts';
import { describeHead, groupChanges, idOf, pathIn } from '../git/changes.ts';
import { resolveWithClaude } from '../git/claudeCode.ts';
import { compare, compareStash, findFork, readDetails } from '../git/commits.ts';
import type { CommittedFiles } from '../git/committedFiles.ts';
import type { Drafts } from '../git/drafts.ts';
import type { GitChange, GitRepository } from '../git/gitExtension.ts';
import { History, type Page } from '../git/history.ts';
import { offerRequest, openCommit } from '../git/hosts.ts';
import { explain } from '../git/problems.ts';
import { publish, push } from '../git/push.ts';
import { rebase } from '../git/rebase.ts';
import * as refs from '../git/refs.ts';
import * as replay from '../git/replay.ts';
import type { GitRepositories } from '../git/repositories.ts';
import { reset } from '../git/reset.ts';
import { restoreFile } from '../git/restore.ts';
import {
  parseWebviewMessage,
  WORKING_TREE,
  type Draft,
  type GroupName,
  type HostMessage,
  type Search,
  type Stash,
  type WebviewMessage,
} from '../protocol.ts';
import { findNeighbour, openChange, openDifference, openDifferences } from './diff.ts';

export interface ConversationDependencies {
  drafts: Drafts;
  files: CommittedFiles;
  log: vscode.LogOutputChannel;
  queue: ActionQueue;
  repositories: GitRepositories;
  t: Translate;
}

/** The messages about a repository. */
type RepositoryMessage = Extract<WebviewMessage, { repository: string }>;

/** The history of a repository. */
interface ShownHistory {
  id: string;
  commits: History;
}

/** How long the user must stay on a commit before the extension reads it, in milliseconds. */
const PAUSE = 50;

/** What the extension and an open tab say to each other. */
export class Conversation implements vscode.Disposable {
  readonly #panel: vscode.WebviewPanel;
  readonly #dependencies: ConversationDependencies;
  readonly #subscriptions: vscode.Disposable;
  /** How many times the repositories were read, to only send the latest state. */
  #readings = 0;
  /** The draft that the page shows. */
  #draft: Draft | undefined;
  /** The one that the page shows. */
  #history: ShownHistory | undefined;
  /** The commits to read in a repository, once the page shows it. */
  #wanted: { id: string; choose: (commits: History) => void } | undefined;
  /** Whether the page listens: VS Code discards it while the tab is hidden. */
  #isPageThere = false;
  /** The commit that the page will go to, once it listens. */
  #revealed: { id: string; commit: string } | undefined;
  /** The last question of each type about a commit. */
  readonly #questions = new Map<string, AbortController>();
  /** The last files that the page received: the user then opens them. */
  #comparison: { key: string; differences: Difference[] } | undefined;
  #isOver = false;

  constructor(panel: vscode.WebviewPanel, dependencies: ConversationDependencies) {
    this.#panel = panel;
    this.#dependencies = dependencies;
    this.#subscriptions = vscode.Disposable.from(
      panel.webview.onDidReceiveMessage((data: unknown) => this.#receive(data)),
      panel.onDidChangeViewState(() => {
        if (!panel.visible) this.#isPageThere = false;
      }),
      dependencies.repositories.onDidChange(() => void this.#update()),
      dependencies.queue.onDidChange(() => this.#sendActivity()),
      vscode.workspace.onDidChangeConfiguration((change) => {
        if (change.affectsConfiguration('blaisediff.baseBranch')) this.#sendBranches();
        if (change.affectsConfiguration('blaisediff.detailsPosition')) this.#sendSettings();
      }),
    );
  }

  dispose(): void {
    this.#isOver = true;
    this.#subscriptions.dispose();
    for (const question of this.#questions.values()) question.abort();
  }

  /** Shows a repository. The page then needs the message that the user was writing for it. */
  showRepository(repository: GitRepository): void {
    this.#draft = undefined;
    this.#dependencies.repositories.show(idOf(repository));
  }

  /** Shows the commits of a repository that changed a file, a folder or lines, and only them. */
  showHistoryOf(repository: GitRepository, search: Search): void {
    this.#read(repository, (commits) => commits.search(search));
  }

  /** Shows a commit of a repository among all the others. */
  showCommit(repository: GitRepository, commit: string): void {
    this.#read(repository, (commits) => {
      commits.search(undefined);
      commits.show(undefined);
    });
    this.#revealed = { id: idOf(repository), commit };
    if (this.#isPageThere) this.#reveal();
  }

  /** Reads other commits of a repository than those that the page has, and shows them. */
  #read(repository: GitRepository, choose: (commits: History) => void): void {
    const id = idOf(repository);
    if (this.#history?.id === id) {
      choose(this.#history.commits);
      this.#send({ type: 'reading', repository: id });
      this.#refreshHistory(repository);
    } else {
      this.#wanted = { id, choose };
      this.#dependencies.repositories.show(id);
    }
  }

  #reveal(): void {
    if (!this.#revealed) return;
    const { id, commit } = this.#revealed;
    this.#revealed = undefined;
    this.#send({ type: 'reveal', repository: id, commit });
  }

  #receive(data: unknown): void {
    const { log, repositories } = this.#dependencies;
    const message = parseWebviewMessage(data);
    if (!message) {
      log.warn('Ignored an invalid message from the tab:', data);
      return;
    }
    if (!('repository' in message)) {
      this.#answer(message);
      return;
    }
    // The repository may have been closed since the tab showed it.
    const repository = repositories.find(message.repository);
    if (!repository) return;
    this.#act(repository, message).catch((error: unknown) => log.error(`${message.type}:`, error));
  }

  #answer(message: Exclude<WebviewMessage, RepositoryMessage>): void {
    switch (message.type) {
      case 'ready':
        // The page is new: VS Code discards it while the tab is hidden.
        this.#isPageThere = true;
        this.#draft = undefined;
        this.#history?.commits.forget();
        this.#sendSettings();
        void this.#update();
        this.#sendActivity();
        this.#reveal();
        break;
      case 'closeProblem':
        this.#dependencies.queue.closeProblem();
        break;
    }
  }

  async #act(repository: GitRepository, message: RepositoryMessage): Promise<void> {
    const { drafts, files, queue, repositories, t } = this.#dependencies;
    const id = message.repository;

    switch (message.type) {
      case 'show':
        this.showRepository(repository);
        break;
      case 'open': {
        const { group, path, pin } = message;
        const [change] = findChanges(repository, group, [path]);
        if (!change) break;
        const toGitUri = (uri: vscode.Uri, ref: string) => repositories.toGitUri(uri, ref);
        await openChange({ repository, change, group }, toGitUri, this.#placeOf(pin), t);
        break;
      }
      case 'draft':
        this.#draft = message.draft;
        await drafts.write(repository, message.draft);
        this.#sendDraft();
        break;
      case 'stage': {
        const changes = findChanges(repository, message.group, message.paths);
        await queue.add(id, 'stage', () => actions.stage(repository, changes, t));
        break;
      }
      case 'unstage': {
        const changes = findChanges(repository, 'staged', message.paths);
        await queue.add(id, 'unstage', () => actions.unstage(repository, changes));
        break;
      }
      case 'discard': {
        const changes = findChanges(repository, message.group, message.paths);
        await queue.add(id, 'discard', () => actions.discard(repository, changes, t));
        break;
      }
      case 'commit': {
        const isDone = await queue.add(id, 'commit', () =>
          actions.commit(repository, message.draft, message.all, t),
        );
        if (isDone !== true || !message.push) break;
        await (describeHead(repository).upstream
          ? this.#push(repository)
          : this.#publish(repository));
        break;
      }
      case 'stash': {
        const { message: text, includeUntracked } = message;
        const { write } = this.#toolsFor(repository);
        await queue.add(id, 'stash', () =>
          actions.stash(repository, write, text, includeUntracked, t),
        );
        // The message that the user was writing is now the one of the stash.
        this.#sendDraft();
        break;
      }
      case 'stashFiles': {
        const { group } = message;
        const changes = findChanges(repository, group, message.paths);
        const { write } = this.#toolsFor(repository);
        await queue.add(id, 'stash', () => actions.stashFiles(repository, write, changes, t));
        break;
      }
      case 'applyStash':
      case 'popStash':
      case 'dropStash': {
        const git = repositories.gitIn(repository);
        const { type, stash } = message;
        await queue.add(id, type, () => actions[type](repository, git, stash, t));
        break;
      }
      case 'fetch':
        await queue.add(id, 'fetch', () => repository.fetch());
        break;
      case 'pull':
        await queue.add(id, 'pull', () => actions.pull(repository, t));
        break;
      case 'push':
        await this.#push(repository);
        break;
      case 'publish':
        await this.#publish(repository);
        break;
      case 'more':
        if (this.#history?.id !== id) break;
        await this.#sendHistory(this.#history, this.#history.commits.readMore(message.from));
        break;
      case 'filter':
        if (this.#history?.id !== id) break;
        this.#history.commits.show(message.branch);
        // At once, for the page not to show the previous choice while Git reads the commits.
        this.#sendBranches();
        this.#send({ type: 'reading', repository: id });
        this.#refreshHistory(repository);
        break;
      case 'search':
        if (this.#history?.id !== id) break;
        this.#history.commits.search(message);
        this.#send({ type: 'reading', repository: id });
        this.#refreshHistory(repository);
        break;
      case 'checkout': {
        const git = repositories.gitIn(repository);
        await queue.add(id, 'checkout', () => actions.checkout(repository, git, message.commit, t));
        break;
      }
      case 'checkoutBranch': {
        const git = repositories.gitIn(repository);
        await queue.add(id, 'checkout', () =>
          actions.checkoutBranch(repository, git, message.branch, t),
        );
        break;
      }
      case 'createBranch': {
        const git = repositories.gitIn(repository);
        await queue.add(id, 'createBranch', () =>
          actions.createBranch(repository, git, message.commit, t),
        );
        break;
      }
      case 'createTag': {
        const git = repositories.gitIn(repository);
        const { commit } = message;
        await queue.add(id, 'createTag', () => refs.createTag(repository, git, commit, t));
        break;
      }
      case 'renameBranch': {
        const tools = this.#toolsFor(repository);
        // The list still shows only this branch, if that is what the user chose.
        const follow = (from: string, to: string) => {
          if (this.#history?.id === id) this.#history.commits.rename(from, to);
        };
        await queue.add(id, 'renameBranch', () =>
          refs.renameBranch(repository, tools, message.ref, follow),
        );
        break;
      }
      case 'deleteBranch':
      case 'deleteTag': {
        const git = repositories.gitIn(repository);
        const { type, ref } = message;
        await queue.add(id, type, () => refs.deleteRef(repository, git, ref, t));
        break;
      }
      case 'deleteRemoteBranch': {
        const tools = this.#toolsFor(repository);
        await queue.add(id, 'deleteRemoteBranch', () =>
          refs.deleteRemoteBranch(repository, tools, message.ref),
        );
        break;
      }
      case 'cleanUp': {
        const tools = this.#toolsFor(repository);
        await queue.add(id, 'cleanUp', () => refs.cleanUp(repository, tools));
        break;
      }
      case 'merge':
      case 'pushTag': {
        const git = repositories.gitIn(repository);
        const { type, ref } = message;
        await queue.add(id, type, () => refs[type](repository, git, ref, t));
        break;
      }
      case 'cherryPick': {
        const { commit, other } = message;
        const tools = this.#toolsFor(repository);
        await queue.add(id, 'cherryPick', () =>
          replay.cherryPick(repository, tools, commit, other),
        );
        break;
      }
      case 'revert': {
        const tools = this.#toolsFor(repository);
        await queue.add(id, 'revert', () => replay.revertCommit(repository, tools, message.commit));
        break;
      }
      case 'rebase': {
        const tools = this.#toolsFor(repository);
        const wantsClaude = await queue.add(id, 'rebase', () =>
          rebase(repository, tools, message.onto),
        );
        // Not before the end of the action: Claude Code may take its time to open.
        if (wantsClaude) await resolveWithClaude(repository, tools.git, t);
        break;
      }
      case 'resolveWithClaude':
        await resolveWithClaude(repository, repositories.gitIn(repository), t);
        break;
      case 'reset': {
        const tools = this.#toolsFor(repository);
        await queue.add(id, 'reset', () => reset(repository, tools, message.commit));
        break;
      }
      case 'resume':
      case 'skip':
      case 'abort': {
        const { type } = message;
        const tools = this.#toolsFor(repository);
        await queue.add(id, type, () => replay[type](repository, tools));
        break;
      }
      case 'openOnHost':
        await openCommit(repository, repositories.gitIn(repository), message.commit, t);
        break;
      case 'copy':
        await this.#copy(message.commit, message.commit.slice(0, 7));
        break;
      case 'copyName': {
        const { refs: known = [] } = this.#history?.id === id ? this.#history.commits : {};
        const name = known.find(({ ref }) => ref === message.ref)?.label.name;
        if (name !== undefined) await this.#copy(name, name);
        break;
      }
      case 'inspect':
        await this.#answerLast(message.type, id, message.commit, async (signal) => {
          const git = repositories.gitIn(repository);
          const details = await readDetails(git, message.commit, signal);
          this.#send({ type: 'details', repository: id, details });
        });
        break;
      case 'findFork': {
        const { one, other } = message;
        await this.#answerLast(message.type, id, other, async (signal) => {
          const fork = await findFork(repositories.gitIn(repository), one, other, signal);
          this.#send({ type: 'fork', repository: id, one, other, fork });
        });
        break;
      }
      case 'compare': {
        const { before, after } = message;
        const isOnDisk = after === WORKING_TREE;
        await this.#answerLast(message.type, id, isOnDisk ? before : after, async (signal) => {
          // The files on the disk may have changed since the last time.
          if (isOnDisk) this.#comparison = undefined;
          const differences = await this.#compare(repository, before, after, signal);
          const files = differences.map(({ file }) => file);
          this.#send({ type: 'files', repository: id, before, after, files });
        });
        break;
      }
      case 'openDiff': {
        const { before, after, path, pin } = message;
        const differences = await this.#compare(repository, before, after);
        const difference = differences.find(({ file }) => file.path === path);
        if (!difference) break;
        const addressOf = (version: Version) => files.addressOf(repository, version);
        await openDifference(difference, message, addressOf, this.#placeOf(pin), t);
        break;
      }
      case 'restoreFile': {
        const { before, after, path, name } = message;
        const differences = await this.#compare(repository, before, after);
        const difference = differences.find(({ file }) => file.path === path);
        const source = difference && findSource(difference.file, after);
        if (!source) break;
        const version = difference[source];
        // The untracked files of a stash are in a commit of their own.
        const isApart = difference.file.status === 'untracked';
        const apart = isApart ? this.#findStash(id, before, after)?.untracked : undefined;
        const commit = isApart ? apart : { before, after }[source];
        if (!version || commit === undefined) break;
        const tools = this.#toolsFor(repository);
        await queue.add(id, 'restoreFile', () =>
          restoreFile(repository, tools, commit, version, name),
        );
        break;
      }
      case 'openAll': {
        const { before, after, title } = message;
        const differences = await this.#compare(repository, before, after);
        const addressOf = (version: Version) => files.addressOf(repository, version);
        const { viewColumn } = this.#panel;
        await openDifferences(differences, title, repository.rootUri, addressOf, viewColumn, t);
        break;
      }
    }
  }

  async #push(repository: GitRepository): Promise<void> {
    const { queue, repositories, t } = this.#dependencies;
    const git = repositories.gitIn(repository);
    await queue.add(idOf(repository), 'push', () => push(repository, git, t));
  }

  async #publish(repository: GitRepository): Promise<void> {
    const { queue, repositories, t } = this.#dependencies;
    const remote = await queue.add(idOf(repository), 'publish', () => publish(repository, t));
    if (remote === undefined) return;
    await offerRequest(repository, repositories.gitIn(repository), remote, t);
  }

  /** What writes with Git itself, instead of the Git extension. */
  #toolsFor(repository: GitRepository): replay.Tools {
    const { repositories, t } = this.#dependencies;
    return {
      git: repositories.gitIn(repository),
      write: repositories.writerIn(repository),
      refresh: () => repositories.refresh(repository),
      t,
    };
  }

  async #copy(text: string, name: string): Promise<void> {
    await vscode.env.clipboard.writeText(text);
    vscode.window.setStatusBarMessage(this.#dependencies.t('copy.done', { name }), 3000);
  }

  /** Where an editor opens. Without `pin`, the next one takes its place. */
  #placeOf(pin: boolean): vscode.TextDocumentShowOptions {
    const viewColumn = findNeighbour(this.#panel.viewColumn);
    return { viewColumn, preview: !pin, preserveFocus: !pin };
  }

  /**
   * Answers a question about a commit, unless the page asks the same about another one: with the
   * arrow keys, the user goes through many commits every second.
   */
  async #answerLast(
    type: string,
    repository: string,
    commit: string | undefined,
    answer: (signal: AbortSignal) => Promise<void>,
  ): Promise<void> {
    this.#questions.get(type)?.abort();
    const question = new AbortController();
    this.#questions.set(type, question);
    const { signal } = question;
    try {
      await delay(PAUSE, undefined, { signal });
      await answer(signal);
    } catch (error) {
      if (!signal.aborted) this.#sendFailure(repository, commit, error);
    }
  }

  async #compare(
    repository: GitRepository,
    before: string | undefined,
    after: string,
    signal?: AbortSignal,
  ): Promise<Difference[]> {
    const id = idOf(repository);
    const stash = this.#findStash(id, before, after);
    const key = [id, before, after, stash?.untracked].join(' ');
    if (this.#comparison?.key === key) return this.#comparison.differences;
    const git = this.#dependencies.repositories.gitIn(repository);
    const differences = stash
      ? await compareStash(git, stash, signal)
      : await compare(git, before, after, signal);
    this.#comparison = { key, differences };
    return differences;
  }

  /** The stash that a comparison is about: the untracked files are not in its commit. */
  #findStash(repository: string, before: string | undefined, after: string): Stash | undefined {
    if (this.#history?.id !== repository) return undefined;
    const { stashes } = this.#history.commits;
    return stashes.find(({ base, hash }) => base === before && hash === after);
  }

  async #update(): Promise<void> {
    const { drafts, repositories } = this.#dependencies;
    const reading = ++this.#readings;
    if (repositories.shown) await drafts.propose(repositories.shown);
    const state = await repositories.read();
    if (reading !== this.#readings) return;
    this.#send({ type: 'repositories', repositories: state });
    this.#sendDraft();
    if (state.status === 'ready' && repositories.shown) this.#refreshHistory(repositories.shown);
  }

  #refreshHistory(repository: GitRepository): void {
    const id = idOf(repository);
    if (this.#history?.id !== id) {
      const git = this.#dependencies.repositories.gitIn(repository);
      this.#history = { id, commits: new History(git) };
      if (this.#wanted?.id === id) this.#wanted.choose(this.#history.commits);
      this.#wanted = undefined;
    }
    const head = repository.state.HEAD?.commit;
    void this.#sendHistory(this.#history, this.#history.commits.refresh(head));
  }

  async #sendHistory(history: ShownHistory, reading: Promise<Page | undefined>): Promise<void> {
    const { id } = history;
    try {
      const page = await reading;
      // The user may have chosen another repository in the meantime.
      if (!page || this.#history !== history) return;
      if (page.from === 0) {
        this.#sendBranches();
        const stashes = [...history.commits.stashes];
        this.#send({ type: 'stashes', repository: id, stashes });
      }
      this.#send({ type: 'history', repository: id, ...page });
    } catch (error) {
      if (this.#history === history) this.#sendFailure(id, undefined, error);
    }
  }

  #sendBranches(): void {
    if (!this.#history) return;
    const { id, commits } = this.#history;
    const repository = this.#dependencies.repositories.find(id);
    if (!repository) return;
    const all = listBranches(commits.refs);
    const settings = vscode.workspace.getConfiguration('blaisediff', repository.rootUri);
    const base = findBase(all, settings.get('baseBranch', ''), commits.defaultBranch);
    this.#send({ type: 'branches', repository: id, all, base, shown: commits.shown });
  }

  #sendSettings(): void {
    const settings = vscode.workspace.getConfiguration('blaisediff');
    const details = settings.get('detailsPosition') === 'below' ? 'below' : 'beside';
    this.#send({ type: 'settings', settings: { details } });
  }

  #sendFailure(repository: string, commit: string | undefined, error: unknown): void {
    this.#dependencies.log.error(commit ?? 'history', error);
    this.#send({ type: 'unreadable', repository, commit, reason: explain(error).details });
  }

  /** Never sends back to the page what the user is typing in it. */
  #sendDraft(): void {
    const { drafts, repositories } = this.#dependencies;
    if (!repositories.shown) return;
    const draft = drafts.read(repositories.shown);
    if (draft.text === this.#draft?.text && draft.amend === this.#draft.amend) return;
    this.#draft = draft;
    this.#send({ type: 'draft', repository: idOf(repositories.shown), draft });
  }

  #sendActivity(): void {
    const { action, problem } = this.#dependencies.queue;
    this.#send({ type: 'activity', action });
    this.#send({ type: 'problem', problem });
  }

  #send(message: HostMessage): void {
    // The user can close the tab while the extension reads the repository.
    if (!this.#isOver) void this.#panel.webview.postMessage(message);
  }
}

function findChanges(
  repository: GitRepository,
  group: GroupName,
  paths: readonly string[],
): GitChange[] {
  const wanted = new Set(paths);
  return groupChanges(repository.state)[group].filter(({ uri }) =>
    wanted.has(pathIn(repository, uri)),
  );
}
