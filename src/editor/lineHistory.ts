import * as vscode from 'vscode';
import { isHash } from '../core/checks.ts';
import type { Translate } from '../core/i18n.ts';
import { findLines } from '../git/blame.ts';
import { pathIn } from '../git/changes.ts';
import type { GitRepository } from '../git/gitExtension.ts';
import type { GitRepositories } from '../git/repositories.ts';
import type { Git } from '../git/run.ts';
import type { MainPanel } from '../panel/mainPanel.ts';
import { everything } from '../core/search.ts';
import type { Search } from '../protocol.ts';

interface Dependencies {
  log: vscode.LogOutputChannel;
  mainPanel: MainPanel;
  repositories: GitRepositories;
  t: Translate;
}

/** Opens the tab on the commits that changed the lines selected in the editor, and only on them. */
export async function showLineHistory(dependencies: Dependencies): Promise<void> {
  const { log, mainPanel, repositories, t } = dependencies;
  const editor = vscode.window.activeTextEditor;
  const isFile = editor?.document.uri.scheme === 'file';
  const repository = isFile ? repositories.findFor(editor.document.uri) : undefined;
  if (!editor || !repository) {
    void vscode.window.showInformationMessage(t('fileHistory.none'));
    return;
  }
  const search = await findSelection(editor, repository, repositories.gitIn(repository)).catch(
    (error: unknown) => {
      // Git fails for a file that the current commit does not have, and after its last line.
      log.debug('line history:', error);
      return undefined;
    },
  );
  if (search) mainPanel.showHistoryOf(repository, search);
  else void vscode.window.showInformationMessage(t('lineHistory.none'));
}

/**
 * What to look for to find the commits that changed the lines selected in an editor: where the
 * current commit has them. Nothing when it has none of them.
 */
async function findSelection(
  { document, selection: { start, end } }: vscode.TextEditor,
  repository: GitRepository,
  git: Git,
): Promise<Search | undefined> {
  const commit = repository.state.HEAD?.commit;
  if (!isHash(commit)) return undefined;
  // A selection that ends at the start of a line does not have that line.
  const last = end.line > start.line && end.character === 0 ? end.line - 1 : end.line;
  const selected = { from: start.line + 1, to: last + 1, commit };
  // Git reads the file on the disk, unless the editor has changes that are not saved.
  const contents = document.isDirty ? document.getText() : undefined;
  const found = await findLines(git, pathIn(repository, document.uri), selected, contents);
  return found && { ...everything, ...found };
}
