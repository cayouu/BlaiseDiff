import * as vscode from 'vscode';
import { resolveLocale } from './core/i18n.ts';
import type { GitExtension } from './git/gitExtension.ts';
import { GitRepositories } from './git/repositories.ts';
import { MainPanel } from './panel/mainPanel.ts';

/** What the extension tests can reach. Users of the extension get nothing. */
export interface TestApi {
  mainPanel: MainPanel;
  repositories: GitRepositories;
}

export async function activate(context: vscode.ExtensionContext): Promise<TestApi | undefined> {
  const git = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!git) throw new Error('The built-in Git extension of VS Code is missing.');

  const log = vscode.window.createOutputChannel('BlaiseDiff', { log: true });
  const repositories = new GitRepositories(await git.activate());
  const mainPanel = new MainPanel({
    extensionUri: context.extensionUri,
    locale: resolveLocale(vscode.env.language),
    log,
    repositories,
  });

  context.subscriptions.push(
    log,
    repositories,
    mainPanel,
    vscode.commands.registerCommand('blaisediff.open', () => mainPanel.open()),
    vscode.window.registerWebviewPanelSerializer(MainPanel.viewType, mainPanel),
  );

  return context.extensionMode === vscode.ExtensionMode.Test
    ? { mainPanel, repositories }
    : undefined;
}
