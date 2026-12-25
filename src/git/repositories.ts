import * as vscode from 'vscode';
import type { RepositoriesState } from '../protocol.ts';
import type { GitApi, GitExtension } from './gitExtension.ts';

/** Follows the Git repositories open in VS Code. */
export class GitRepositories implements vscode.Disposable {
  readonly #changed = new vscode.EventEmitter<RepositoriesState>();
  readonly onDidChange = this.#changed.event;

  readonly #git: GitExtension;
  readonly #enablement: vscode.Disposable;
  #api: GitApi | undefined;
  #subscriptions: vscode.Disposable | undefined;

  constructor(git: GitExtension) {
    this.#git = git;
    // VS Code announces that Git is on just before `getAPI` works: let it finish first.
    this.#enablement = git.onDidChangeEnablement(() => queueMicrotask(() => this.#connect()));
    this.#connect();
  }

  get state(): RepositoriesState {
    if (!this.#api) return { status: 'unavailable' };
    if (this.#api.state === 'uninitialized') return { status: 'loading' };
    return { status: 'ready', count: this.#api.repositories.length };
  }

  dispose(): void {
    this.#enablement.dispose();
    this.#subscriptions?.dispose();
    this.#changed.dispose();
  }

  #connect(): void {
    const notify = () => this.#changed.fire(this.state);

    this.#subscriptions?.dispose();
    this.#api = this.#git.enabled ? this.#git.getAPI(1) : undefined;
    this.#subscriptions =
      this.#api &&
      vscode.Disposable.from(
        this.#api.onDidChangeState(notify),
        this.#api.onDidOpenRepository(notify),
        this.#api.onDidCloseRepository(notify),
      );
    notify();
  }
}
