import * as vscode from 'vscode';
import type { Action, Problem } from '../protocol.ts';
import { explain } from './problems.ts';

/** Does what the user asks one action at a time, and keeps the last problem until the next one. */
export class ActionQueue implements vscode.Disposable {
  readonly #changed = new vscode.EventEmitter<void>();
  /** Fired when an action starts, ends or fails. */
  readonly onDidChange = this.#changed.event;

  readonly #failed = new vscode.EventEmitter<Problem>();
  readonly onDidFail = this.#failed.event;

  readonly #log: vscode.LogOutputChannel;
  #last: Promise<unknown> = Promise.resolve();
  #action: Action | undefined;
  #problem: Problem | undefined;

  constructor(log: vscode.LogOutputChannel) {
    this.#log = log;
  }

  /** The action being done. */
  get action(): Action | undefined {
    return this.#action;
  }

  /** Why the last action failed, if it did. */
  get problem(): Problem | undefined {
    return this.#problem;
  }

  /** Never rejects: a failure becomes the current problem, and gives no result. */
  add<Result>(
    repository: string,
    action: Action,
    work: () => Promise<Result>,
  ): Promise<Result | undefined> {
    const done = this.#last.then(() => this.#do(repository, action, work));
    this.#last = done;
    return done;
  }

  closeProblem(): void {
    this.#problem = undefined;
    this.#changed.fire();
  }

  dispose(): void {
    this.#changed.dispose();
    this.#failed.dispose();
  }

  async #do<Result>(
    repository: string,
    action: Action,
    work: () => Promise<Result>,
  ): Promise<Result | undefined> {
    let result: Result | undefined;
    this.#action = action;
    this.#problem = undefined;
    this.#changed.fire();
    try {
      result = await work();
    } catch (error) {
      this.#log.error(`${action}:`, error);
      this.#problem = { repository, action, ...explain(error) };
      this.#failed.fire(this.#problem);
    }
    this.#action = undefined;
    this.#changed.fire();
    return result;
  }
}
