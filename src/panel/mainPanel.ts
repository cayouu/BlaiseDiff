import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { Locale } from '../core/i18n.ts';
import type { GitRepositories } from '../git/repositories.ts';
import { parseWebviewMessage, type HostMessage } from '../protocol.ts';
import { renderHtml } from './html.ts';

const TITLE = 'BlaiseDiff';

interface Dependencies {
  extensionUri: vscode.Uri;
  locale: Locale;
  log: vscode.LogOutputChannel;
  repositories: GitRepositories;
}

/** The BlaiseDiff tab. There is at most one per window. */
export class MainPanel implements vscode.Disposable, vscode.WebviewPanelSerializer {
  static readonly viewType = 'blaisediff.main';

  readonly #dependencies: Dependencies;
  readonly #assets: vscode.Uri;
  #panel: vscode.WebviewPanel | undefined;

  constructor(dependencies: Dependencies) {
    this.#dependencies = dependencies;
    this.#assets = vscode.Uri.joinPath(dependencies.extensionUri, 'dist', 'webview');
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
    this.#panel?.dispose();
  }

  #attach(panel: vscode.WebviewPanel): void {
    const { locale, repositories } = this.#dependencies;
    const { webview } = panel;
    const assetUri = (name: string) =>
      webview.asWebviewUri(vscode.Uri.joinPath(this.#assets, name)).toString();

    this.#panel = panel;
    const subscriptions = vscode.Disposable.from(
      webview.onDidReceiveMessage((data: unknown) => this.#receive(data)),
      repositories.onDidChange(() => this.#sendRepositories()),
    );
    panel.onDidDispose(() => {
      subscriptions.dispose();
      this.#panel = undefined;
    });

    panel.iconPath = new vscode.ThemeIcon('git-commit');
    webview.options = {
      enableScripts: true,
      enableForms: false,
      localResourceRoots: [this.#assets],
    };
    webview.html = renderHtml({
      locale,
      title: TITLE,
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('base64'),
      scriptUri: assetUri('webview.js'),
      styleUri: assetUri('webview.css'),
    });
  }

  #receive(data: unknown): void {
    const message = parseWebviewMessage(data);
    switch (message?.type) {
      case 'ready':
        // Sent each time the page loads: VS Code discards the page while the tab is hidden.
        this.#sendRepositories();
        break;
      case undefined:
        this.#dependencies.log.warn('Ignored an invalid message from the tab:', data);
        break;
    }
  }

  #sendRepositories(): void {
    this.#send({ type: 'repositories', state: this.#dependencies.repositories.state });
  }

  #send(message: HostMessage): void {
    void this.#panel?.webview.postMessage(message);
  }
}
