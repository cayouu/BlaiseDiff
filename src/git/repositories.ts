import * as vscode from 'vscode';
import type { Repositories } from '../protocol.ts';
import { describeRepository, idOf, nameRepositories } from './changes.ts';
import type { GitApi, GitExtension, GitRepository } from './gitExtension.ts';
import { findOperation } from './operation.ts';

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

  find(id: string | undefined): GitRepository | undefined {
    return this.#api?.repositories.find((repository) => idOf(repository) === id);
  }

  show(id: string): void {
    void this.#memory.update(CHOSEN, id);
    this.#follow();
  }

  /** What the tab shows of the repositories. */
  async read(): Promise<Repositories> {
    if (!this.#api) return { status: 'unavailable' };

    const { shown } = this;
    const reading = shown !== undefined && shown.state.HEAD === undefined;
    if (this.#api.state === 'uninitialized' || reading) return { status: 'loading' };

    const operation = shown && (await findOperation(shown.rootUri.fsPath));
    return {
      status: 'ready',
      all: nameRepositories(this.#api.repositories),
      shown: shown && describeRepository(shown, operation),
    };
  }

  /** The address of a file as it is in a commit or in the index. */
  toGitUri(file: vscode.Uri, ref: string): vscode.Uri {
    if (!this.#api) throw new Error('Git is not available.');
    return this.#api.toGitUri(file, ref);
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
