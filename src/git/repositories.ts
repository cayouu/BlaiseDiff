import * as vscode from 'vscode';
import type { Repositories, Repository } from '../protocol.ts';
import { describeRepository, idOf, nameRepositories } from './changes.ts';
import type { GitApi, GitExtension, GitRepository } from './gitExtension.ts';
import { readSubject } from './commits.ts';
import { findOperation, readProgress } from './operation.ts';
import { createGit, createWriter, type Git } from './run.ts';

const CHOSEN = 'repository';

/** Follows the Git repositories open in VS Code, and the one that the tab shows. */
export class GitRepositories implements vscode.Disposable {
  readonly #changed = new vscode.EventEmitter<void>();
  /** Fired when a repository opens or closes, and when the shown one changes. */
  readonly onDidChange = this.#changed.event;

  readonly #git: GitExtension;
  readonly #memory: vscode.Memento;
  readonly #enablement: vscode.Disposable;
  #api: GitApi | undefined;
  #subscriptions: vscode.Disposable | undefined;
  #shownState: vscode.Disposable | undefined;

  constructor(git: GitExtension, memory: vscode.Memento) {
    this.#git = git;
    this.#memory = memory;
    // VS Code announces that Git is on just before `getAPI` works: let it finish first.
    this.#enablement = git.onDidChangeEnablement(() => queueMicrotask(() => this.#connect()));
    this.#connect();
  }

  /** The repository that the user chose, or else the one of the workspace. */
  get shown(): GitRepository | undefined {
    const folder = vscode.workspace.workspaceFolders?.[0];
    return (
      this.find(this.#memory.get(CHOSEN)) ??
      (folder && this.#api?.getRepository(folder.uri)) ??
      this.#api?.repositories[0]
    );
  }

  /** The repositories that are open, in the order in which VS Code found them. */
  get all(): readonly GitRepository[] {
    return this.#api?.repositories ?? [];
  }

  /** Whether VS Code has Git, and whether it has finished looking for the repositories. */
  get status(): Repositories['status'] {
    if (!this.#api) return 'unavailable';
    return this.#api.state === 'uninitialized' ? 'loading' : 'ready';
  }

  find(id: string | undefined): GitRepository | undefined {
    return this.all.find((repository) => idOf(repository) === id);
  }

  /** The repository that a file or a folder is in, if it is open. */
  findFor(file: vscode.Uri): GitRepository | undefined {
    return this.#api?.getRepository(file) ?? undefined;
  }

  /** Waits for VS Code to open this repository, if it is still looking for them. */
  async whenFound(id: string): Promise<GitRepository | undefined> {
    while (!this.find(id) && this.#api?.state === 'uninitialized') {
      await new Promise<void>((resolve) => {
        const subscription = this.onDidChange(() => {
          subscription.dispose();
          resolve();
        });
      });
    }
    return this.find(id);
  }

  show(id: string): void {
    void this.#memory.update(CHOSEN, id);
    this.#follow();
  }

  /** What the tab shows of the repositories. */
  async read(): Promise<Repositories> {
    const { shown, status } = this;
    if (status === 'unavailable') return { status };

    const reading = shown !== undefined && shown.state.HEAD === undefined;
    if (status === 'loading' || reading) return { status: 'loading' };

    const operation = shown && (await findOperation(shown.rootUri.fsPath));
    const progress = operation && (await this.#readProgress(shown, operation));
    return {
      status: 'ready',
      all: nameRepositories(this.all),
      shown: shown && describeRepository(shown, operation, progress),
    };
  }

  async #readProgress(
    repository: GitRepository,
    operation: NonNullable<Repository['operation']>,
  ): Promise<Repository['progress']> {
    if (operation === 'merge') return undefined;
    const { commit: hash, left } = await readProgress(repository.rootUri.fsPath, operation);
    // The user may finish the operation while Git reads the commit.
    const subject = hash && (await readSubject(this.gitIn(repository), hash).catch(() => ''));
    return { commit: hash === undefined ? undefined : { hash, subject: subject ?? '' }, left };
  }

  /** The address of a file as it is in a commit or in the index. */
  toGitUri(file: vscode.Uri, ref: string): vscode.Uri {
    return this.#connected.toGitUri(file, ref);
  }

  /** Runs Git in this repository. */
  gitIn(repository: GitRepository): Git {
    return createGit(this.#connected.git.path, repository.rootUri.fsPath);
  }

  /** Runs a command of Git that writes in this repository, then tells VS Code to look at it. */
  writerIn(repository: GitRepository): Git {
    const git = createWriter(this.#connected.git.path, repository.rootUri.fsPath);
    return async (args, options) => {
      try {
        return await git(args, options);
      } finally {
        await this.refresh(repository);
      }
    };
  }

  /**
   * Makes VS Code look at a repository. When Git fails and VS Code was asked again in the meantime,
   * it then gives this same failure for ever, without looking, until the window reloads: only its
   * Refresh button still works. That one opens an error box if it fails, so Git has to be able to
   * read the repository first.
   */
  async refresh(repository: GitRepository): Promise<void> {
    const look = () =>
      repository.status().then(
        () => undefined,
        (error: unknown) => error,
      );
    const failure = await look();
    if (failure === undefined) return;
    try {
      await this.gitIn(repository)(['rev-parse', '--git-dir']);
      if ((await look()) !== failure || !this.find(idOf(repository))) return;
      await vscode.commands.executeCommand('git.refresh', repository);
    } catch {
      // Git cannot read the repository, or VS Code no longer has Git: there is nothing to show.
    }
  }

  get #connected(): GitApi {
    if (!this.#api) throw new Error('Git is not available.');
    return this.#api;
  }

  dispose(): void {
    this.#enablement.dispose();
    this.#subscriptions?.dispose();
    this.#shownState?.dispose();
    this.#changed.dispose();
  }

  #connect(): void {
    const follow = () => this.#follow();

    this.#subscriptions?.dispose();
    this.#api = this.#git.enabled ? this.#git.getAPI(1) : undefined;
    this.#subscriptions =
      this.#api &&
      vscode.Disposable.from(
        this.#api.onDidChangeState(follow),
        this.#api.onDidOpenRepository(follow),
        this.#api.onDidCloseRepository(follow),
      );
    follow();
  }

  #follow(): void {
    this.#shownState?.dispose();
    this.#shownState = this.shown?.state.onDidChange(() => this.#changed.fire());
    this.#changed.fire();
  }
}
