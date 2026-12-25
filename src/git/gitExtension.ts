import type { Event } from 'vscode';

/**
 * The part of the built-in Git extension that BlaiseDiff uses.
 * Full definition: https://github.com/microsoft/vscode/blob/1.108.0/extensions/git/src/api/git.d.ts
 */
export interface GitExtension {
  /** False when the user turned Git off, and also when Git is not installed. */
  readonly enabled: boolean;
  readonly onDidChangeEnablement: Event<boolean>;
  /** Throws when the extension is not enabled. */
  getAPI(version: 1): GitApi;
}

type GitApiState = 'uninitialized' | 'initialized';

export interface GitApi {
  /** `uninitialized` while VS Code still looks for repositories. */
  readonly state: GitApiState;
  readonly onDidChangeState: Event<GitApiState>;
  readonly repositories: readonly unknown[];
  readonly onDidOpenRepository: Event<unknown>;
  readonly onDidCloseRepository: Event<unknown>;
}
