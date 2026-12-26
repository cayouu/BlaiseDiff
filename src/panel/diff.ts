import { basename } from 'node:path';
import * as vscode from 'vscode';
import type { Difference, Version } from '../core/comparison.ts';
import type { Translate } from '../core/i18n.ts';
import { ask, hasMarkers } from '../git/actions.ts';
import { pathIn } from '../git/changes.ts';
import { GitStatus, type GitChange, type GitRepository } from '../git/gitExtension.ts';
import { WORKING_TREE, type GroupName, type WebviewMessage } from '../protocol.ts';

export interface ChangedFile {
  repository: GitRepository;
  change: GitChange;
  /** The list where the user chose it. */
  group: GroupName;
}

type ToGitUri = (uri: vscode.Uri, ref: string) => vscode.Uri;
type OpenDiff = Extract<WebviewMessage, { type: 'openDiff' }>;
type AddressOf = (version: Version) => vscode.Uri;

interface Versions {
  /** Missing when there is nothing to compare: `after` opens alone. */
  before?: vscode.Uri;
  after: vscode.Uri;
}

/**
 * Opens the changes of a file that is not committed in the editor of VS Code, next to the tab. A
 * file in conflict opens in the merge editor.
 */
export async function openChange(
  file: ChangedFile,
  toGitUri: ToGitUri,
  options: vscode.TextDocumentShowOptions,
  t: Translate,
): Promise<void> {
  const { change, group } = file;
  // Without the markers of Git, as in a picture, there is nothing to merge line by line.
  if (group === 'conflicts' && !isSubmodule(file) && (await hasMarkers(change.uri))) {
    await focusGroup(options.viewColumn);
    await vscode.commands.executeCommand('git.openMergeEditor', change.uri);
    return;
  }
  const { before, after } = isSubmodule(file)
    ? { after: describeSubmodule(file) }
    : findVersions(file, toGitUri);
  const title = `${basename(change.uri.fsPath)} (${t(`diff.${titleOf(change, group)}`)})`;
  if (before) {
    await vscode.commands.executeCommand('vscode.diff', before, after, title, options);
  } else {
    // With `override`, a file in conflict opens as text, where its markers are visible.
    const override = group === 'conflicts' ? false : undefined;
    await vscode.commands.executeCommand('vscode.open', after, { ...options, override }, title);
  }
}

/** Opens what differs in a file between two sides, next to the tab. */
export async function openDifference(
  { file, before, after }: Difference,
  { after: side, names }: Pick<OpenDiff, 'after' | 'names'>,
  addressOf: AddressOf,
  options: vscode.TextDocumentShowOptions,
  t: Translate,
): Promise<void> {
  const name = basename(file.path);
  if (before && after) {
    const title = `${name} (${names.before === undefined ? '' : `${names.before} ↔ `}${names.after})`;
    const [left, right] = [addressOf(before), addressOf(after)];
    await vscode.commands.executeCommand('vscode.diff', left, right, title, options);
    return;
  }
  const only = after ?? before;
  if (!only) return;
  const deleted =
    side === WORKING_TREE ? t('diff.deleted') : t('diff.deletedIn', { commit: names.after });
  const title = `${name} (${after ? names.after : deleted})`;
  await vscode.commands.executeCommand('vscode.open', addressOf(only), options, title);
}

/** Beyond that many files, VS Code takes several seconds to open them all. */
const MANY_FILES = 500;

/** Opens what changed in all these files, in a single editor next to the tab. */
export async function openDifferences(
  differences: readonly Difference[],
  title: string,
  root: vscode.Uri,
  addressOf: AddressOf,
  column: vscode.ViewColumn | undefined,
  t: Translate,
): Promise<void> {
  const count = differences.length;
  if (count > MANY_FILES) {
    const open = t('openAll.confirm');
    if ((await ask(t('openAll.question', { count }), t('openAll.detail'), open)) !== open) return;
  }
  const files = differences.map(({ file, before, after }) => [
    // The one that VS Code offers to open, from each diff.
    vscode.Uri.joinPath(root, file.path),
    before && addressOf(before),
    after && addressOf(after),
  ]);
  await focusGroup(findNeighbour(column));
  await vscode.commands.executeCommand('vscode.changes', title, files);
}

/** Some commands only open an editor in the group that has the focus. */
async function focusGroup(neighbour = vscode.ViewColumn.Beside): Promise<void> {
  const settings = vscode.workspace.getConfiguration('workbench.editor');
  const side = settings.get('openSideBySideDirection') === 'down' ? 'Below' : 'Right';
  const command =
    neighbour === vscode.ViewColumn.Beside
      ? `newGroup${side}`
      : `focus${groupNames[neighbour - 1]}EditorGroup`;
  await vscode.commands.executeCommand(`workbench.action.${command}`);
}

/** How the commands of VS Code name the groups of editors. */
const groupNames = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'];

/** The group next to the one of the tab, or a new one if the tab is alone. */
export function findNeighbour(column: vscode.ViewColumn | undefined): vscode.ViewColumn {
  if (column === undefined) return vscode.ViewColumn.Beside;
  const columns = vscode.window.tabGroups.all.map(({ viewColumn }) => viewColumn);
  return (
    columns.find((other) => other > column) ??
    columns.findLast((other) => other < column) ??
    vscode.ViewColumn.Beside
  );
}

/**
 * Uses the references of the Git extension: `''` for the index, `~` for the index or else HEAD, and
 * `~1`, `~2`, `~3` for the common version, ours and theirs in a conflict.
 * VS Code can only stage a part of a diff when its left side is `~`.
 */
function findVersions({ change, group }: ChangedFile, toGitUri: ToGitUri): Versions {
  const { status, uri, originalUri } = change;
  switch (status) {
    case GitStatus.INDEX_MODIFIED:
    case GitStatus.INDEX_RENAMED:
      return { before: toGitUri(originalUri, 'HEAD'), after: toGitUri(uri, '') };
    case GitStatus.INDEX_ADDED:
    case GitStatus.INDEX_COPIED:
      return { after: toGitUri(uri, '') };
    case GitStatus.INDEX_DELETED:
      return { after: toGitUri(uri, 'HEAD') };

    case GitStatus.MODIFIED:
      return { before: toGitUri(uri, '~'), after: uri };
    case GitStatus.DELETED:
      return { after: toGitUri(uri, '~') };
    case GitStatus.INTENT_TO_RENAME:
      return { before: toGitUri(originalUri, 'HEAD'), after: uri };
    case GitStatus.TYPE_CHANGED:
      return group === 'staged'
        ? { before: toGitUri(uri, 'HEAD'), after: toGitUri(uri, '') }
        : { before: toGitUri(uri, '~'), after: uri };

    case GitStatus.DELETED_BY_US:
      return { before: toGitUri(uri, '~1'), after: toGitUri(uri, '~3') };
    case GitStatus.DELETED_BY_THEM:
      return { before: toGitUri(uri, '~1'), after: toGitUri(uri, '~2') };
    case GitStatus.BOTH_DELETED:
      return { after: toGitUri(uri, '~1') };

    default:
      return { after: uri };
  }
}

function isSubmodule({ repository, change }: ChangedFile): boolean {
  const path = pathIn(repository, change.uri);
  return repository.state.submodules.some((submodule) => submodule.path === path);
}

/** A text that tells which commit a submodule is at. The Git extension writes it at this address. */
function describeSubmodule({ repository, change: { uri }, group }: ChangedFile): vscode.Uri {
  const query = {
    path: uri.fsPath,
    ref: group === 'staged' ? 'index' : 'wt',
    submoduleOf: repository.rootUri.fsPath,
  };
  return uri.with({ scheme: 'git', path: `${uri.path}.diff`, query: JSON.stringify(query) });
}

function titleOf({ status }: GitChange, group: GroupName) {
  return status === GitStatus.INDEX_DELETED || status === GitStatus.DELETED ? 'deleted' : group;
}
