import * as vscode from 'vscode';
import { createTranslator, resolveLocale } from './core/i18n.ts';
import { ActionQueue } from './git/actionQueue.ts';
import { CommittedFiles } from './git/committedFiles.ts';
import { Drafts } from './git/drafts.ts';
import type { GitExtension } from './git/gitExtension.ts';
import { GitRepositories } from './git/repositories.ts';
import { MainPanel } from './panel/mainPanel.ts';

/** What the extension tests can reach. Users of the extension get nothing. */
export interface TestApi {
  mainPanel: MainPanel;
}

export async function activate(context: vscode.ExtensionContext): Promise<TestApi | undefined> {
  const git = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!git) throw new Error('The built-in Git extension of VS Code is missing.');

  const locale = resolveLocale(vscode.env.language);
  const log = vscode.window.createOutputChannel('BlaiseDiff', { log: true });
  const queue = new ActionQueue(log);
  const repositories = new GitRepositories(await git.activate(), context.workspaceState);
  const files = new CommittedFiles(repositories);
  const mainPanel = new MainPanel({
    drafts: new Drafts(),
    extensionUri: context.extensionUri,
    files,
    locale,
    log,
    queue,
    repositories,
    t: createTranslator(locale),
  });

  context.subscriptions.push(
    log,
    queue,
    repositories,
    mainPanel,
    vscode.commands.registerCommand('blaisediff.open', () => mainPanel.open()),
    vscode.commands.registerCommand('blaisediff.showFileHistory', (file?: vscode.Uri) =>
      mainPanel.showFileHistory(file ?? vscode.window.activeTextEditor?.document.uri),
    ),
    vscode.window.registerWebviewPanelSerializer(MainPanel.viewType, mainPanel),
    vscode.workspace.registerFileSystemProvider(CommittedFiles.scheme, files, {
      isCaseSensitive: true,
      isReadonly: true,
    }),
  );

  return context.extensionMode === vscode.ExtensionMode.Test ? { mainPanel } : undefined;
}
