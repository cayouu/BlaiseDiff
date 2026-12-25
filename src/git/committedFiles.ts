import * as vscode from 'vscode';
import { isHash, isOptional, isShape, isString } from '../core/checks.ts';
import type { Version } from '../core/comparison.ts';
import { idOf } from './changes.ts';
import type { GitRepository } from './gitExtension.ts';
import { GitObjects } from './objects.ts';
import type { GitRepositories } from './repositories.ts';

const isAddress = isShape({
  hash: isHash,
  /** Missing for a submodule, whose hash says everything. */
  repository: isOptional(isString),
});

const refuse = (): never => {
  throw vscode.FileSystemError.NoPermissions();
};

/**
 * Gives VS Code the files as they are in a commit. The Git extension can do it too, but it runs Git
 * several times for each file, and does not know the submodules in every version of VS Code.
 */
export class CommittedFiles implements vscode.FileSystemProvider {
  static readonly scheme = 'blaisediff';

  readonly #repositories: GitRepositories;
  readonly #objects = new Map<string, GitObjects>();

  /** Never fired: an address contains the hash of the content, which cannot change. */
  readonly onDidChangeFile = new vscode.EventEmitter<vscode.FileChangeEvent[]>().event;
  readonly watch = () => new vscode.Disposable(() => undefined);

  readonly readDirectory = refuse;
  readonly createDirectory = refuse;
  readonly writeFile = refuse;
  readonly delete = refuse;
  readonly rename = refuse;

  constructor(repositories: GitRepositories) {
    this.#repositories = repositories;
  }

  /** Where VS Code finds this version of a file: on the disk when it is there. */
  addressOf(repository: GitRepository, { path, hash, isSubmodule }: Version): vscode.Uri {
    const file = vscode.Uri.joinPath(repository.rootUri, path);
    if (hash === undefined) return file;
    const query = { hash, repository: isSubmodule ? undefined : idOf(repository) };
    return file.with({ scheme: CommittedFiles.scheme, query: JSON.stringify(query) });
  }

  async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    const { hash, repository } = readAddress(uri);
    const size =
      repository === undefined
        ? describeSubmodule(hash).length
        : await (await this.#find(repository))?.readSize(hash);
    if (size === undefined) throw vscode.FileSystemError.FileNotFound(uri);
    return { type: vscode.FileType.File, ctime: 0, mtime: 0, size };
  }

  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    const { hash, repository } = readAddress(uri);
    const content =
      repository === undefined
        ? describeSubmodule(hash)
        : await (await this.#find(repository))?.readContent(hash);
    if (!content) throw vscode.FileSystemError.FileNotFound(uri);
    return content;
  }

  /** Only in the repositories open in VS Code: an address can come from anywhere. */
  async #find(id: string): Promise<GitObjects | undefined> {
    const repository = await this.#repositories.whenFound(id);
    if (!repository) return undefined;
    const objects = this.#objects.get(id) ?? new GitObjects(this.#repositories.gitIn(repository));
    this.#objects.set(id, objects);
    return objects;
  }
}

function readAddress(uri: vscode.Uri) {
  const address: unknown = JSON.parse(uri.query);
  if (!isAddress(address)) throw vscode.FileSystemError.FileNotFound(uri);
  return address;
}

/** What Git shows of a submodule: the commit it is at. */
function describeSubmodule(commit: string): Uint8Array {
  return new TextEncoder().encode(`Subproject commit ${commit}\n`);
}
