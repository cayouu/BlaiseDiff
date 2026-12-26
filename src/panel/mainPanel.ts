import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { Locale } from '../core/i18n.ts';
import { pathIn } from '../git/changes.ts';
import type { GitRepository } from '../git/gitExtension.ts';
import type { Problem, Search } from '../protocol.ts';
import { Conversation, type ConversationDependencies } from './conversation.ts';
import { renderHtml } from './html.ts';

const TITLE = 'BlaiseDiff';

interface Dependencies extends ConversationDependencies {
  extensionUri: vscode.Uri;
  locale: Locale;
}

/** The BlaiseDiff tab. There is at most one per window. */
export class MainPanel implements vscode.Disposable, vscode.WebviewPanelSerializer {
  static readonly viewType = 'blaisediff.main';

  readonly #dependencies: Dependencies;
  readonly #assets: vscode.Uri;
  readonly #failures: vscode.Disposable;
  #panel: vscode.WebviewPanel | undefined;
  #conversation: Conversation | undefined;

  constructor(dependencies: Dependencies) {
    this.#dependencies = dependencies;
    this.#assets = vscode.Uri.joinPath(dependencies.extensionUri, 'dist', 'webview');
    this.#failures = dependencies.queue.onDidFail((problem) => this.#notify(problem));
  }

  /** Opens the tab, or brings it to the front when it is already open. */
  open(): void {
    if (this.#panel) {
      this.#panel.reveal();
      return;
    }
    this.#attach(
      vscode.window.createWebviewPanel(MainPanel.viewType, TITLE, vscode.ViewColumn.Active),
    );
  }

  /** Opens the tab on a repository. */
  showRepository(repository: GitRepository): void {
    this.open();
    this.#conversation?.showRepository(repository);
  }

  /** Opens the tab on the commits that changed a file or a folder, and only on them. */
  showFileHistory(file: vscode.Uri | undefined): void {
    const { repositories, t } = this.#dependencies;
    const repository = file && repositories.findFor(file);
    if (!repository) {
      void vscode.window.showInformationMessage(t('fileHistory.none'));
      return;
    }
    const path = pathIn(repository, file);
    this.showHistoryOf(repository, { text: '', author: undefined, path, lines: undefined });
  }

  /** Opens the tab on the only commits of a repository that the user looks for. */
  showHistoryOf(repository: GitRepository, search: Search): void {
    this.open();
    this.#conversation?.showHistoryOf(repository, search);
  }

  /** Opens the tab on a commit of a repository, among all the others. */
  showCommit(repository: GitRepository, commit: string): void {
    this.open();
    this.#conversation?.showCommit(repository, commit);
  }

  /** Called by VS Code to bring the tab back after the window reloads. */
  deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
    if (this.#panel) {
      // The user opened a new tab before VS Code restored this one: keep a single tab.
      panel.dispose();
    } else {
      this.#attach(panel);
    }
    return Promise.resolve();
  }

  dispose(): void {
    this.#failures.dispose();
    this.#panel?.dispose();
  }

  #attach(panel: vscode.WebviewPanel): void {
    const { webview } = panel;
    const assetUri = (name: string) =>
      webview.asWebviewUri(vscode.Uri.joinPath(this.#assets, name)).toString();

    this.#panel = panel;
    const conversation = new Conversation(panel, this.#dependencies);
    this.#conversation = conversation;
    panel.onDidDispose(() => {
      conversation.dispose();
      this.#panel = undefined;
      this.#conversation = undefined;
    });

    panel.iconPath = new vscode.ThemeIcon('git-commit');
    webview.options = {
      enableScripts: true,
      enableForms: false,
      localResourceRoots: [this.#assets],
    };
    webview.html = renderHtml({
      locale: this.#dependencies.locale,
      title: TITLE,
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('base64'),
      scriptUri: assetUri('webview.js'),
      styleUri: assetUri('webview.css'),
    });
  }

  /** Tells the user about a failure that they cannot see in the tab. */
  async #notify({ action }: Problem): Promise<void> {
    if (this.#panel?.visible) return;
    const { t } = this.#dependencies;
    const show = t('problem.show');
    const answer = await vscode.window.showErrorMessage(t(`failure.${action}`), show);
    if (answer === show) this.open();
  }
}
