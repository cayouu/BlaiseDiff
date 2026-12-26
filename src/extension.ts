import * as vscode from 'vscode';
import { isHash, isString } from './core/checks.ts';
import { createTranslator, resolveLocale } from './core/i18n.ts';
import { InlineBlame, SHOW_COMMIT, SHOW_LINE_HISTORY } from './editor/inlineBlame.ts';
import { showLineHistory } from './editor/lineHistory.ts';
import { ActionQueue } from './git/actionQueue.ts';
import { CommittedFiles } from './git/committedFiles.ts';
import { Drafts } from './git/drafts.ts';
import type { GitExtension } from './git/gitExtension.ts';
import { GitRepositories } from './git/repositories.ts';
import { MainPanel } from './panel/mainPanel.ts';
import { OPEN, RepositoryList } from './sidebar/repositoryList.ts';

/** What the extension tests can reach. Users of the extension get nothing. */
export interface TestApi {
  inlineBlame: InlineBlame;
  mainPanel: MainPanel;
  repositoryList: RepositoryList;
}

export async function activate(context: vscode.ExtensionContext): Promise<TestApi | undefined> {
  const git = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!git) throw new Error('The built-in Git extension of VS Code is missing.');

  const locale = resolveLocale(vscode.env.language);
  const log = vscode.window.createOutputChannel('BlaiseDiff', { log: true });
  const queue = new ActionQueue(log);
  const repositories = new GitRepositories(await git.activate(), context.workspaceState);
  const files = new CommittedFiles(repositories);
  const t = createTranslator(locale);
  const mainPanel = new MainPanel({
    drafts: new Drafts(),
    extensionUri: context.extensionUri,
    files,
    locale,
    log,
    queue,
    repositories,
    t,
  });
  const inlineBlame = new InlineBlame({ locale, log, repositories, t });
  const repositoryList = new RepositoryList({ repositories, t });

  /** Opens the tab, on this repository if it is open. */
  const openTab = (id: string | undefined) => {
    const repository = repositories.find(id);
    if (repository) mainPanel.showRepository(repository);
    else mainPanel.open();
  };

  context.subscriptions.push(
    log,
    queue,
    repositories,
    mainPanel,
    inlineBlame,
    repositoryList,
    // The icon of the activity bar shows the list. The tab comes with it, and leaves the focus
    // to the list: the keyboard still chooses a repository there.
    repositoryList.onDidAppear(() => mainPanel.accompany()),
    // The list of the activity bar gives the repository to open the tab on.
    vscode.commands.registerCommand(OPEN, (id?: unknown) => openTab(isString(id) ? id : undefined)),
    // Not in the palette: the button of the Source Control view, which has one for each repository.
    vscode.commands.registerCommand(
      'blaisediff.openFromSourceControl',
      (source?: vscode.SourceControl) => openTab(source?.rootUri?.toString()),
    ),
    vscode.commands.registerCommand('blaisediff.showFileHistory', (file?: vscode.Uri) =>
      mainPanel.showFileHistory(file ?? vscode.window.activeTextEditor?.document.uri),
    ),
    vscode.commands.registerCommand(SHOW_LINE_HISTORY, () =>
      showLineHistory({ log, mainPanel, repositories, t }),
    ),
    // Not in the palette: the link of a hover runs it, with what it knows of a commit.
    vscode.commands.registerCommand(SHOW_COMMIT, (id: unknown, commit: unknown) => {
      const repository = isString(id) ? repositories.find(id) : undefined;
      if (repository && isHash(commit)) mainPanel.showCommit(repository, commit);
    }),
    vscode.commands.registerCommand('blaisediff.toggleInlineBlame', toggleInlineBlame),
    vscode.window.registerWebviewPanelSerializer(MainPanel.viewType, mainPanel),
    vscode.workspace.registerFileSystemProvider(CommittedFiles.scheme, files, {
      isCaseSensitive: true,
      isReadonly: true,
    }),
  );

  const isTested = context.extensionMode === vscode.ExtensionMode.Test;
  return isTested ? { inlineBlame, mainPanel, repositoryList } : undefined;
}

/** Turns on or off the commit at the end of the line, where the user set it. */
async function toggleInlineBlame(): Promise<void> {
  const settings = vscode.workspace.getConfiguration('blaisediff');
  const isForWorkspace = settings.inspect('inlineBlame')?.workspaceValue !== undefined;
  const target = vscode.ConfigurationTarget[isForWorkspace ? 'Workspace' : 'Global'];
  await settings.update('inlineBlame', settings.get('inlineBlame') !== true, target);
}
