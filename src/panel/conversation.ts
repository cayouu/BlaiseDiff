import * as vscode from 'vscode';
import type { Translate } from '../core/i18n.ts';
import type { ActionQueue } from '../git/actionQueue.ts';
import * as actions from '../git/actions.ts';
import { groupChanges, idOf, pathIn } from '../git/changes.ts';
import type { Drafts } from '../git/drafts.ts';
import type { GitChange, GitRepository } from '../git/gitExtension.ts';
import type { GitRepositories } from '../git/repositories.ts';
import {
  parseWebviewMessage,
  type Draft,
  type GroupName,
  type HostMessage,
  type WebviewMessage,
} from '../protocol.ts';
import { findNeighbour, openDiff, type ChangedFile } from './diff.ts';

export interface ConversationDependencies {
  drafts: Drafts;
  log: vscode.LogOutputChannel;
  queue: ActionQueue;
  repositories: GitRepositories;
  t: Translate;
}

/** The messages about a repository. */
type RepositoryMessage = Extract<WebviewMessage, { repository: string }>;

/** What the extension and an open tab say to each other. */
export class Conversation implements vscode.Disposable {
  readonly #panel: vscode.WebviewPanel;
  readonly #dependencies: ConversationDependencies;
  readonly #subscriptions: vscode.Disposable;
  /** How many times the repositories were read, to only send the latest state. */
  #readings = 0;
  /** The draft that the page shows. */
  #draft: Draft | undefined;
  #isOver = false;

  constructor(panel: vscode.WebviewPanel, dependencies: ConversationDependencies) {
    this.#panel = panel;
    this.#dependencies = dependencies;
    this.#subscriptions = vscode.Disposable.from(
      panel.webview.onDidReceiveMessage((data: unknown) => this.#receive(data)),
      dependencies.repositories.onDidChange(() => void this.#update()),
      dependencies.queue.onDidChange(() => this.#sendActivity()),
    );
  }

  dispose(): void {
    this.#isOver = true;
    this.#subscriptions.dispose();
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
        this.#draft = undefined;
        void this.#update();
        this.#sendActivity();
        break;
      case 'closeProblem':
        this.#dependencies.queue.closeProblem();
        break;
      case 'openSourceControl':
        void vscode.commands.executeCommand('workbench.view.scm');
        break;
    }
  }

  async #act(repository: GitRepository, message: RepositoryMessage): Promise<void> {
    const { drafts, queue, repositories, t } = this.#dependencies;
    const id = message.repository;

    switch (message.type) {
      case 'show':
        this.#draft = undefined;
        repositories.show(id);
        break;
      case 'open': {
        const [change] = findChanges(repository, message.group, [message.path]);
        if (change) await this.#open({ repository, change, group: message.group }, message.pin);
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
      case 'commit':
        await queue.add(id, 'commit', () =>
          actions.commit(repository, message.draft, message.all, t),
        );
        break;
      case 'fetch':
        await queue.add(id, 'fetch', () => repository.fetch());
        break;
      case 'pull':
        await queue.add(id, 'pull', () => actions.pull(repository, t));
        break;
      case 'push':
        await queue.add(id, 'push', () => actions.push(repository));
        break;
      case 'publish':
        await queue.add(id, 'publish', () => actions.publish(repository, t));
        break;
    }
  }

  #open(file: ChangedFile, pin: boolean): Promise<void> {
    const { repositories, t } = this.#dependencies;
    const options = {
      viewColumn: findNeighbour(this.#panel.viewColumn),
      preview: !pin,
      preserveFocus: !pin,
    };
    return openDiff(file, (uri, ref) => repositories.toGitUri(uri, ref), options, t);
  }

  async #update(): Promise<void> {
    const { drafts, repositories } = this.#dependencies;
    const reading = ++this.#readings;
    if (repositories.shown) await drafts.propose(repositories.shown);
    const state = await repositories.read();
    if (reading !== this.#readings) return;
    this.#send({ type: 'repositories', repositories: state });
    this.#sendDraft();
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
