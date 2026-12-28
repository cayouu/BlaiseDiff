import { basename } from 'node:path';
import * as vscode from 'vscode';
import type { Version } from '../core/comparison.ts';
import { ask, ignoresCase, keyOf } from './actions.ts';
import type { GitRepository } from './gitExtension.ts';
import type { Tools } from './replay.ts';
import { bringBack, findObstacle, hasOwnChanges, isAlready } from './versions.ts';

/**
 * Brings back a file as a commit has it, among the changes that are not staged. Asks first when the
 * one on the disk has changes that would be lost. `name` is what the user calls the commit.
 */
export async function restoreFile(
  repository: GitRepository,
  { git, write, t }: Tools,
  commit: string,
  version: Version,
  name: string,
): Promise<void> {
  const { path, isSubmodule } = version;
  const root = repository.rootUri.fsPath;
  const names = { name: basename(path), commit: name };
  if (isSubmodule) {
    void vscode.window.showInformationMessage(t('restoreFile.submodule', names));
    return;
  }
  const obstacle = await findObstacle(root, path);
  if (obstacle === path) throw new Error(`There is a folder named ${path}.`);
  if (obstacle !== undefined) throw new Error(`${obstacle} is not a folder.`);

  const file = keyOf(vscode.Uri.joinPath(repository.rootUri, path));
  const unsaved = vscode.workspace.textDocuments.find(
    ({ isDirty, uri }) => isDirty && keyOf(uri) === file,
  );
  if (!unsaved && (await isAlready(git, root, version))) {
    void vscode.window.showInformationMessage(t('restoreFile.nothing', names));
    return;
  }
  if (unsaved || (await hasOwnChanges(git, root, path, ignoresCase))) {
    const question = t('restoreFile.question', names);
    const answer = await ask(question, t('restoreFile.detail'), t('restoreFile.confirm'));
    if (answer === undefined) return;
  }
  // An editor only takes what comes on the disk when it has nothing to save.
  if (unsaved?.isDirty && !(await unsaved.save())) return;
  await bringBack(write, commit, path);
  // The tab still shows the commit, and not the changes where the file now is.
  vscode.window.setStatusBarMessage(t('restoreFile.done', names), 5000);
}
